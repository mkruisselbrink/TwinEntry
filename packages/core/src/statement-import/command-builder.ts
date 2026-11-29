// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Auto-created payee ^name$ match rule verified against KMyMoney
// mymoneystatementreader.cpp (GPL-2.0-or-later).

/**
 * Atomic undoable `batch` command builder (`buildStatementImportBatchCommand`) for
 * evaluated bank statement import plans.
 */

import type { LedgerCommandInput } from '../commands/types.js';
import {
  isCategoryAccountType,
  isStandardRootAccountId,
  type Account,
  type LedgerState,
  type Transaction,
} from '../entities.js';
import { smallestFractionForCommodity } from '../lookup.js';
import { escapePayeeMatchRegExp } from '../payee-matching.js';
import { findExchangeRate } from '../prices.js';
import {
  absRational,
  divRational,
  mulRational,
  negRational,
  quantizeRational,
  type Rational,
} from '../rational.js';
import type { EvaluatedImportRow, StatementImportPlan } from './types.js';

export interface BuildStatementImportCommandResult {
  readonly command: LedgerCommandInput | null;
  readonly newTransactionCount: number;
  readonly matchedExistingCount: number;
  readonly linkedTransferCount: number;
  readonly createdPayeeCount: number;
  readonly unmappedRowIndices: readonly number[];
}

function buildCounterSplitSharesAndPrice(
  state: LedgerState,
  txCommodityId: string,
  counterAcct: Account,
  counterValue: Rational,
  postDate: string,
): { readonly shares: Rational; readonly price?: Rational } {
  if (counterAcct.currencyId === txCommodityId || counterValue.num === 0n) {
    return { shares: counterValue };
  }
  const rate = findExchangeRate(state, txCommodityId, counterAcct.currencyId, postDate);
  if (!rate || rate.num === 0n) {
    return { shares: counterValue };
  }
  const sf = smallestFractionForCommodity(state, counterAcct.currencyId);
  const convertedShares = quantizeRational(mulRational(counterValue, rate), sf);
  if (convertedShares.num === 0n) {
    return { shares: counterValue };
  }
  return {
    shares: convertedShares,
    price: divRational(absRational(counterValue), absRational(convertedShares)),
  };
}

export function buildStatementImportBatchCommand(
  state: LedgerState,
  plan: StatementImportPlan,
): BuildStatementImportCommandResult {
  const targetAcct = state.accounts[plan.targetAccountId];
  if (!targetAcct) {
    return {
      command: null,
      newTransactionCount: 0,
      matchedExistingCount: 0,
      linkedTransferCount: 0,
      createdPayeeCount: 0,
      unmappedRowIndices: [],
    };
  }

  const unmappedRowIndices: number[] = [];
  for (const r of plan.rows) {
    if (r.disposition === 'new') {
      const counter = state.accounts[r.counterAccountId];
      if (!counter || counter.id === targetAcct.id || isStandardRootAccountId(counter.id)) {
        unmappedRowIndices.push(r.candidate.index);
      }
    }
  }
  if (unmappedRowIndices.length > 0) {
    return {
      command: null,
      newTransactionCount: 0,
      matchedExistingCount: 0,
      linkedTransferCount: 0,
      createdPayeeCount: 0,
      unmappedRowIndices,
    };
  }

  const commands: LedgerCommandInput[] = [];
  const createdPayeeLowerNames = new Set<string>();
  const newPayeeDefaultCategory = new Map<string, string>();

  const rowNeedsNewPayee = (r: EvaluatedImportRow): boolean => {
    if (r.payeeId || !r.newPayeeName) return false;
    if (r.disposition === 'new') return true;
    if (r.disposition === 'match-existing' && r.matchedTransactionId && r.matchedSplitId) {
      const existingTx = state.transactions[r.matchedTransactionId];
      const existingSp = existingTx?.splits.find((s) => s.id === r.matchedSplitId);
      return Boolean(existingSp && !existingSp.payeeId);
    }
    return false;
  };

  for (const r of plan.rows) {
    if (!rowNeedsNewPayee(r) || !r.newPayeeName) continue;
    const key = r.newPayeeName.toLowerCase();
    if (!newPayeeDefaultCategory.has(key) && r.disposition === 'new') {
      const counter = state.accounts[r.counterAccountId];
      if (counter && isCategoryAccountType(counter.type)) {
        newPayeeDefaultCategory.set(key, counter.id);
      }
    }
  }

  for (const r of plan.rows) {
    if (!rowNeedsNewPayee(r) || !r.newPayeeName) continue;
    const lower = r.newPayeeName.toLowerCase();
    const alreadyExists = Object.values(state.payees).some(
      (p) => p.name.trim().toLowerCase() === lower,
    );
    if (!alreadyExists && !createdPayeeLowerNames.has(lower)) {
      createdPayeeLowerNames.add(lower);
      commands.push({
        type: 'upsert-payee',
        payee: {
          name: r.newPayeeName,
          defaultAccountId: newPayeeDefaultCategory.get(lower),
          matchType: 'keys',
          matchIgnoreCase: true,
          matchKeys: [`^${escapePayeeMatchRegExp(r.newPayeeName)}$`],
        },
      });
    }
  }

  const updatedTxSnapshots = new Map<string, Transaction>();
  const txCmdIndexById = new Map<string, number>();
  let newTransactionCount = 0;
  let matchedExistingCount = 0;
  let linkedTransferCount = 0;

  for (const r of plan.rows) {
    const cand = r.candidate;
    if (r.disposition === 'duplicate' || r.disposition === 'skip') continue;

    if (r.disposition === 'match-existing' && r.matchedTransactionId && r.matchedSplitId) {
      const baseTx =
        updatedTxSnapshots.get(r.matchedTransactionId) ??
        state.transactions[r.matchedTransactionId];
      if (!baseTx) continue;
      const targetSp = baseTx.splits.find((s) => s.id === r.matchedSplitId);

      const updatedTx: Transaction = {
        ...baseTx,
        memo: baseTx.memo || cand.rawMemo || undefined,
        splits: baseTx.splits.map((sp) => {
          if (sp.id !== r.matchedSplitId) return sp;
          return {
            ...sp,
            reconcileState: 'cleared',
            bankId: cand.bankId,
            payeeId: sp.payeeId || r.payeeId || undefined,
            number: sp.number || cand.number || undefined,
            memo: sp.memo || cand.rawMemo || undefined,
          };
        }),
      };
      updatedTxSnapshots.set(baseTx.id, updatedTx);
      const cmd: LedgerCommandInput = {
        type: 'upsert-transaction',
        newPayeeName: !targetSp?.payeeId && !r.payeeId ? r.newPayeeName : undefined,
        transaction: updatedTx,
      };
      const prevIdx = txCmdIndexById.get(baseTx.id);
      if (prevIdx !== undefined) {
        commands[prevIdx] = cmd;
      } else {
        txCmdIndexById.set(baseTx.id, commands.length);
        commands.push(cmd);
      }
      matchedExistingCount++;
      continue;
    }

    if (r.disposition === 'link-transfer' && r.matchedTransactionId && r.matchedSplitId) {
      const baseTx =
        updatedTxSnapshots.get(r.matchedTransactionId) ??
        state.transactions[r.matchedTransactionId];
      if (!baseTx) continue;

      const peerSplit = baseTx.splits.find((s) => s.id !== r.matchedSplitId);
      if (!peerSplit) continue;

      const crossCommodityPrice =
        baseTx.commodity !== targetAcct.currencyId &&
        cand.amount.num !== 0n &&
        peerSplit.value.num !== 0n
          ? divRational(absRational(peerSplit.value), absRational(cand.amount))
          : undefined;

      const updatedTx: Transaction = {
        ...baseTx,
        splits: baseTx.splits.map((sp) => {
          if (sp.id !== r.matchedSplitId) return sp;
          return {
            ...sp,
            accountId: targetAcct.id,
            reconcileState: 'cleared',
            bankId: cand.bankId,
            payeeId: sp.payeeId || r.payeeId || peerSplit.payeeId || undefined,
            number: cand.number || sp.number || undefined,
            action: 'transfer',
            memo: sp.memo || cand.rawMemo || undefined,
            value: negRational(peerSplit.value),
            shares: cand.amount,
            price: crossCommodityPrice,
          };
        }),
      };
      updatedTxSnapshots.set(baseTx.id, updatedTx);
      const cmd: LedgerCommandInput = {
        type: 'upsert-transaction',
        transaction: updatedTx,
      };
      const prevIdx = txCmdIndexById.get(baseTx.id);
      if (prevIdx !== undefined) {
        commands[prevIdx] = cmd;
      } else {
        txCmdIndexById.set(baseTx.id, commands.length);
        commands.push(cmd);
      }
      linkedTransferCount++;
      continue;
    }

    if (r.disposition === 'new') {
      const counterAcct = state.accounts[r.counterAccountId];
      if (!counterAcct) continue;
      const counterValue = negRational(cand.amount);
      const { shares: counterShares, price: counterPrice } = buildCounterSplitSharesAndPrice(
        state,
        targetAcct.currencyId,
        counterAcct,
        counterValue,
        cand.postDate,
      );
      const isTransfer = !isCategoryAccountType(counterAcct.type);
      const memoText = cand.rawMemo || undefined;

      commands.push({
        type: 'upsert-transaction',
        newPayeeName: !r.payeeId ? r.newPayeeName : undefined,
        transaction: {
          postDate: cand.postDate,
          commodity: targetAcct.currencyId,
          memo: memoText,
          splits: [
            {
              accountId: targetAcct.id,
              payeeId: r.payeeId,
              tagIds: [],
              reconcileState: 'cleared',
              value: cand.amount,
              shares: cand.amount,
              number: cand.number || undefined,
              action: isTransfer ? 'transfer' : cand.action,
              bankId: cand.bankId,
              memo: memoText,
            },
            {
              accountId: counterAcct.id,
              payeeId: r.payeeId,
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: counterValue,
              shares: counterShares,
              price: counterPrice,
              action: isTransfer ? 'transfer' : undefined,
              memo: memoText,
            },
          ],
        },
      });
      newTransactionCount++;
    }
  }

  if (commands.length === 0) {
    return {
      command: null,
      newTransactionCount: 0,
      matchedExistingCount: 0,
      linkedTransferCount: 0,
      createdPayeeCount: 0,
      unmappedRowIndices: [],
    };
  }

  const totalAffected = newTransactionCount + matchedExistingCount + linkedTransferCount;
  return {
    command:
      commands.length === 1
        ? commands[0]
        : {
            type: 'batch',
            label: `Import ${totalAffected} statement transaction${totalAffected === 1 ? '' : 's'}`,
            commands,
          },
    newTransactionCount,
    matchedExistingCount,
    linkedTransferCount,
    createdPayeeCount: createdPayeeLowerNames.size,
    unmappedRowIndices: [],
  };
}
