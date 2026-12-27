// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Auto-created payee ^name$ match rule verified against KMyMoney
// mymoneystatementreader.cpp (GPL-2.0-or-later).

/**
 * Atomic undoable `batch` command builder (`buildStatementImportBatchCommand`) for
 * evaluated bank statement import plans.
 */

import { stripUndefinedProps } from '../commands/split-normalization.js';
import type { LedgerCommandInput } from '../commands/types.js';
import { formatKmyId } from '../defaults.js';
import {
  isCategoryAccountType,
  isStandardRootAccountId,
  type Account,
  type LedgerState,
  type MatchedImportRecord,
  type Transaction,
} from '../entities.js';
import {
  KVP_IMPORT_REVIEW,
  KVP_IMPORT_REVIEW_PENDING,
  KVP_MATCHED_IMPORT,
  readMatchedImportRecords,
  serializeMatchedImportRecords,
  withUpdatedTransactionKvp,
} from '../import-matching.js';
import { smallestFractionForCommodity } from '../lookup.js';
import { escapePayeeMatchRegExp } from '../payee-matching.js';
import { findExchangeRate } from '../prices.js';
import {
  ZERO_RATIONAL,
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
  readonly missingFxRowIndices: readonly number[];
}

export function isValidImportCounterAccount(
  state: LedgerState,
  accountId: string | undefined,
  targetAccountId: string,
): boolean {
  if (!accountId || accountId === targetAccountId || isStandardRootAccountId(accountId)) {
    return false;
  }
  const acct = state.accounts[accountId];
  if (!acct || acct.closed || acct.type === 'investment' || acct.type === 'stock') {
    return false;
  }
  return true;
}

function buildCounterSplitSharesAndPrice(
  state: LedgerState,
  txCommodityId: string,
  counterAcct: Account,
  counterValue: Rational,
  postDate: string,
):
  | { readonly ok: true; readonly shares: Rational; readonly price?: Rational }
  | { readonly ok: false } {
  if (counterAcct.currencyId === txCommodityId || counterValue.num === 0n) {
    return { ok: true, shares: counterValue };
  }
  const rate = findExchangeRate(state, txCommodityId, counterAcct.currencyId, postDate);
  if (!rate || rate.num === 0n) {
    return { ok: false };
  }
  const sf = smallestFractionForCommodity(state, counterAcct.currencyId);
  const convertedShares = quantizeRational(mulRational(counterValue, rate), sf);
  if (convertedShares.num === 0n) {
    return { ok: true, shares: ZERO_RATIONAL };
  }
  return {
    ok: true,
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
      missingFxRowIndices: [],
    };
  }

  const targetSf = smallestFractionForCommodity(state, targetAcct.currencyId);
  const unmappedRowIndices: number[] = [];
  const missingFxRowIndices: number[] = [];

  for (const r of plan.rows) {
    if (r.disposition === 'new') {
      if (!isValidImportCounterAccount(state, r.counterAccountId, targetAcct.id)) {
        unmappedRowIndices.push(r.candidate.index);
        continue;
      }
      const counterAcct = state.accounts[r.counterAccountId]!;
      const quantizedAmt = quantizeRational(r.candidate.amount, targetSf);
      if (counterAcct.currencyId !== targetAcct.currencyId && quantizedAmt.num !== 0n) {
        const fx = findExchangeRate(
          state,
          targetAcct.currencyId,
          counterAcct.currencyId,
          r.candidate.postDate,
        );
        if (!fx || fx.num === 0n) {
          missingFxRowIndices.push(r.candidate.index);
        }
      }
    }
  }

  if (unmappedRowIndices.length > 0 || missingFxRowIndices.length > 0) {
    return {
      command: null,
      newTransactionCount: 0,
      matchedExistingCount: 0,
      linkedTransferCount: 0,
      createdPayeeCount: 0,
      unmappedRowIndices,
      missingFxRowIndices,
    };
  }

  const commands: LedgerCommandInput[] = [];
  const allocatedPayeeIdByLowerName = new Map<string, string>();
  const newPayeeExplicitDefaultCategory = new Map<string, string>();
  let nextPayeeCounter = Math.max(1, state.fileMeta.nextCounters.payee);
  const allocatedPayeeIds = new Set<string>();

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
    // Only stamp `defaultAccountId` on auto-created payees when explicitly chosen via override or CSV hint
    if (
      !newPayeeExplicitDefaultCategory.has(key) &&
      r.disposition === 'new' &&
      (r.counterAccountSource === 'override' || r.counterAccountSource === 'csv-hint')
    ) {
      const counter = state.accounts[r.counterAccountId];
      if (counter && isCategoryAccountType(counter.type)) {
        newPayeeExplicitDefaultCategory.set(key, counter.id);
      }
    }
  }

  for (const r of plan.rows) {
    if (!rowNeedsNewPayee(r) || !r.newPayeeName) continue;
    const lower = r.newPayeeName.toLowerCase();
    const existingPayee = Object.values(state.payees).find(
      (p) => p.name.trim().toLowerCase() === lower,
    );
    if (existingPayee) {
      allocatedPayeeIdByLowerName.set(lower, existingPayee.id);
      continue;
    }
    if (!allocatedPayeeIdByLowerName.has(lower)) {
      while (
        state.payees[formatKmyId('P', nextPayeeCounter)] ||
        allocatedPayeeIds.has(formatKmyId('P', nextPayeeCounter))
      ) {
        nextPayeeCounter++;
      }
      const allocatedId = formatKmyId('P', nextPayeeCounter++);
      allocatedPayeeIds.add(allocatedId);
      allocatedPayeeIdByLowerName.set(lower, allocatedId);
      commands.push({
        type: 'upsert-payee',
        payee: {
          id: allocatedId,
          name: r.newPayeeName,
          defaultAccountId: newPayeeExplicitDefaultCategory.get(lower),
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

    const effectivePayeeId =
      r.payeeId ??
      (r.newPayeeName ? allocatedPayeeIdByLowerName.get(r.newPayeeName.toLowerCase()) : undefined);

    if (r.disposition === 'match-existing' && r.matchedTransactionId && r.matchedSplitId) {
      const baseTx =
        updatedTxSnapshots.get(r.matchedTransactionId) ??
        state.transactions[r.matchedTransactionId];
      if (!baseTx) continue;
      const matchedSp = baseTx.splits.find((sp) => sp.id === r.matchedSplitId);
      if (!matchedSp) continue;

      const matchRecord: MatchedImportRecord = stripUndefinedProps<MatchedImportRecord>({
        version: 1,
        targetAccountId: targetAcct.id,
        matchedSplitId: matchedSp.id,
        postDate: cand.postDate,
        amount: quantizeRational(cand.amount, targetSf),
        rawPayee: cand.rawPayee,
        rawMemo: cand.rawMemo,
        number: cand.number,
        bankId: cand.bankId,
        action: cand.action,
        counterAccountId: isValidImportCounterAccount(state, r.counterAccountId, targetAcct.id)
          ? r.counterAccountId
          : undefined,
        previousTxMemo: baseTx.memo,
        previousSplitNumber: matchedSp.number,
        previousSplitMemo: matchedSp.memo,
        previousSplitPayeeId: matchedSp.payeeId,
      });
      const nextRecords = [...readMatchedImportRecords(baseTx), matchRecord];

      const updatedTx = withUpdatedTransactionKvp(
        {
          ...baseTx,
          memo: baseTx.memo || cand.rawMemo || undefined,
          splits: baseTx.splits.map((sp) => {
            if (sp.id !== r.matchedSplitId) return sp;
            return {
              ...sp,
              reconcileState: 'cleared',
              bankId: cand.bankId,
              payeeId: sp.payeeId || effectivePayeeId || undefined,
              number: sp.number || cand.number || undefined,
              memo: sp.memo || cand.rawMemo || undefined,
            };
          }),
        },
        (kvp) => {
          kvp[KVP_MATCHED_IMPORT] = serializeMatchedImportRecords(nextRecords);
          kvp[KVP_IMPORT_REVIEW] = KVP_IMPORT_REVIEW_PENDING;
        },
      );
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

      const quantizedAmt = quantizeRational(cand.amount, targetSf);
      const crossCommodityPrice =
        baseTx.commodity !== targetAcct.currencyId &&
        quantizedAmt.num !== 0n &&
        peerSplit.value.num !== 0n
          ? divRational(absRational(peerSplit.value), absRational(quantizedAmt))
          : undefined;

      const updatedTx = withUpdatedTransactionKvp(
        {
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
              shares: quantizedAmt,
              price: crossCommodityPrice,
            };
          }),
        },
        (kvp) => {
          kvp[KVP_IMPORT_REVIEW] = KVP_IMPORT_REVIEW_PENDING;
        },
      );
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
      const quantizedAmt = quantizeRational(cand.amount, targetSf);
      const counterValue = negRational(quantizedAmt);
      const converted = buildCounterSplitSharesAndPrice(
        state,
        targetAcct.currencyId,
        counterAcct,
        counterValue,
        cand.postDate,
      );
      if (!converted.ok) continue;

      const isTransfer = !isCategoryAccountType(counterAcct.type);
      const memoText = cand.rawMemo || undefined;

      commands.push({
        type: 'upsert-transaction',
        transaction: {
          postDate: cand.postDate,
          commodity: targetAcct.currencyId,
          memo: memoText,
          kmyMeta: { kvp: { [KVP_IMPORT_REVIEW]: KVP_IMPORT_REVIEW_PENDING } },
          splits: [
            {
              accountId: targetAcct.id,
              payeeId: effectivePayeeId,
              tagIds: [],
              reconcileState: 'cleared',
              value: quantizedAmt,
              shares: quantizedAmt,
              number: cand.number || undefined,
              action: isTransfer ? 'transfer' : cand.action,
              bankId: cand.bankId,
              memo: memoText,
            },
            {
              accountId: counterAcct.id,
              payeeId: effectivePayeeId,
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: counterValue,
              shares: converted.shares,
              price: converted.price,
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
      missingFxRowIndices: [],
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
    createdPayeeCount: allocatedPayeeIds.size,
    unmappedRowIndices: [],
    missingFxRowIndices: [],
  };
}
