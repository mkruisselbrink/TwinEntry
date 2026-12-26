// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Consistency audit rules for posted transactions & splits, implied/missing commodity
 * prices, post-statement reconciled splits, and scheduled transactions.
 */

import { computeAccountBalances } from '../balances.js';
import { stripUndefinedProps, validateTransactionSplits } from '../commands/split-normalization.js';
import type { Account, LedgerState, PriceEntry } from '../entities.js';
import { getLedgerIndex } from '../index-cache.js';
import { isKmyAutoCalcSentinel } from '../loans.js';
import { formatCommodityMoney } from '../lookup.js';
import { findExchangeRate } from '../prices.js';
import { absRational, divRational, formatRational } from '../rational.js';
import { isScheduleFinished } from '../schedules.js';
import {
  isKnownCommodity,
  primaryRegisterTargetForTx,
  type AddConsistencyFinding,
  type CheckLedgerConsistencyOptions,
} from './types.js';

export interface TransactionAuditCounts {
  readonly transactionCount: number;
  readonly splitCount: number;
}

export function auditTransactionsPricesAndSchedules(
  state: LedgerState,
  options: CheckLedgerConsistencyOptions,
  addFinding: AddConsistencyFinding,
): TransactionAuditCounts {
  const { sortedTransactions } = getLedgerIndex(state);
  let totalSplits = 0;
  const impliedPriceAddedKeys = new Set<string>();
  const impliedPrices: PriceEntry[] = [];

  for (const tx of sortedTransactions) {
    totalSplits += tx.splits.length;
    const navTarget = primaryRegisterTargetForTx(state, tx);
    const balanceCheck = validateTransactionSplits(tx.splits);
    const missingAccountSplits = tx.splits.filter((sp) => !state.accounts[sp.accountId]);
    const txStructurallyValid = balanceCheck.valid && missingAccountSplits.length === 0;

    if (!balanceCheck.valid) {
      const ccy = isKnownCommodity(state, tx.commodity)
        ? tx.commodity
        : state.fileMeta.baseCurrencyId;
      const formattedImbalance =
        balanceCheck.imbalance.num !== 0n
          ? formatCommodityMoney(state, ccy, balanceCheck.imbalance)
          : formatRational(balanceCheck.imbalance);
      addFinding({
        id: `tx-unbalanced:${tx.id}`,
        severity: 'error',
        category: 'unbalanced-transaction',
        title: `Unbalanced transaction ${tx.id} on ${tx.postDate}`,
        detail:
          tx.splits.length === 0
            ? 'Transaction contains zero splits.'
            : `Split values sum to ${formattedImbalance} instead of zero.`,
        entityId: tx.id,
        date: tx.postDate,
        target: navTarget,
        repairable: false,
      });
    }

    if (!isKnownCommodity(state, tx.commodity)) {
      addFinding({
        id: `tx-commodity:${tx.id}`,
        severity: 'error',
        category: 'dangling-reference',
        title: `Transaction ${tx.id} uses unknown commodity "${tx.commodity || '(empty)'}"`,
        detail: `Posted ${tx.postDate}; commodity is missing from Currencies and Securities.`,
        entityId: tx.id,
        date: tx.postDate,
        target: navTarget,
        repairable: false,
      });
    }

    for (const sp of missingAccountSplits) {
      addFinding({
        id: `tx-missing-acct:${tx.id}:${sp.id}`,
        severity: 'error',
        category: 'dangling-reference',
        title: `Transaction ${tx.id} split ${sp.id} references missing account ${sp.accountId || '(empty)'}`,
        detail: `Posted ${tx.postDate}${tx.memo ? ` (${tx.memo})` : ''}.`,
        entityId: tx.id,
        date: tx.postDate,
        target: navTarget,
        repairable: false,
      });
    }

    const hasDanglingPayeeOrTag = tx.splits.some(
      (sp) =>
        Boolean(sp.payeeId && !state.payees[sp.payeeId]) ||
        sp.tagIds.some((tId) => !state.tags[tId]),
    );
    if (hasDanglingPayeeOrTag) {
      const badPayees = Array.from(
        new Set(
          tx.splits
            .map((s) => s.payeeId)
            .filter((pId): pId is string => Boolean(pId && !state.payees[pId])),
        ),
      );
      const badTags = Array.from(
        new Set(tx.splits.flatMap((s) => s.tagIds).filter((tId) => !state.tags[tId])),
      );
      const parts = [
        badPayees.length > 0 ? `missing payee(s): ${badPayees.join(', ')}` : '',
        badTags.length > 0 ? `missing tag(s): ${badTags.join(', ')}` : '',
      ].filter(Boolean);
      const findingId = `tx-dangling-meta:${tx.id}`;
      addFinding(
        {
          id: findingId,
          severity: 'warning',
          category: 'dangling-reference',
          title: `Transaction ${tx.id} (${tx.postDate}) references deleted payee or tag`,
          detail: `Contains ${parts.join('; ')}.`,
          entityId: tx.id,
          date: tx.postDate,
          target: navTarget,
          repairable: txStructurallyValid,
          repairLabel: txStructurallyValid ? 'Scrub missing payee/tag' : undefined,
        },
        (cur) => {
          const latestTx = cur.transactions[tx.id];
          if (!latestTx) return null;
          return {
            type: 'upsert-transaction',
            transaction: {
              ...latestTx,
              splits: latestTx.splits.map((s) =>
                stripUndefinedProps({
                  ...s,
                  payeeId: s.payeeId && cur.payees[s.payeeId] ? s.payeeId : undefined,
                  tagIds: s.tagIds.filter((tId) => Boolean(cur.tags[tId])),
                }),
              ),
            },
          };
        },
      );
    }

    for (const sp of tx.splits) {
      const acct = state.accounts[sp.accountId];
      if (!acct) continue;

      if (
        acct.currencyId !== tx.commodity &&
        isKnownCommodity(state, acct.currencyId) &&
        isKnownCommodity(state, tx.commodity) &&
        sp.value.num !== 0n &&
        sp.shares.num !== 0n &&
        sp.action !== 'return-of-capital' &&
        sp.action !== 'split-shares' &&
        sp.action !== 'add-shares'
      ) {
        const knownRate = findExchangeRate(state, acct.currencyId, tx.commodity, tx.postDate);
        const pairDateKey = `${acct.currencyId}\u0000${tx.commodity}\u0000${tx.postDate}`;
        if (!knownRate && !impliedPriceAddedKeys.has(pairDateKey)) {
          impliedPriceAddedKeys.add(pairDateKey);
          const impliedRate = divRational(absRational(sp.value), absRational(sp.shares));
          const impliedEntry: PriceEntry = {
            fromId: acct.currencyId,
            toId: tx.commodity,
            date: tx.postDate,
            rate: impliedRate,
            source: 'Consistency Check',
          };
          impliedPrices.push(impliedEntry);
          const sym = state.securities[acct.currencyId]?.symbol ?? acct.currencyId;
          const findingId = `missing-split-price:${acct.currencyId}:${tx.commodity}:${tx.postDate}`;
          addFinding(
            {
              id: findingId,
              severity: 'warning',
              category: 'missing-price',
              title: `Missing ${sym} -> ${tx.commodity} price on or before ${tx.postDate}`,
              detail: `Required by cross-commodity split in "${acct.name}" (${tx.id}); implied rate is ${formatRational(impliedRate)}.`,
              entityId: tx.id,
              date: tx.postDate,
              target: {
                kind: 'prices',
                fromId: acct.currencyId,
                toId: tx.commodity,
                date: tx.postDate,
              },
              repairable: true,
              repairLabel: 'Record implied price',
            },
            () => ({
              type: 'upsert-price',
              price: impliedEntry,
            }),
          );
        }
      }

      if (sp.reconcileState === 'reconciled') {
        const histDates = Object.keys(acct.reconciliationHistory ?? {}).sort();
        const latestHist = histDates[histDates.length - 1];
        const latestStmt =
          acct.lastReconciledDate && latestHist
            ? acct.lastReconciledDate >= latestHist
              ? acct.lastReconciledDate
              : latestHist
            : (acct.lastReconciledDate ?? latestHist);

        if (
          latestStmt &&
          (tx.postDate > latestStmt || (sp.reconcileDate && sp.reconcileDate > latestStmt))
        ) {
          addFinding({
            id: `rec-after-stmt:${tx.id}:${sp.id}`,
            severity: 'warning',
            category: 'reconciliation-anomaly',
            title: `Reconciled split in "${acct.name}" is dated after latest statement (${latestStmt})`,
            detail: `Transaction ${tx.id} posted ${tx.postDate}${sp.reconcileDate ? ` (reconcileDate ${sp.reconcileDate})` : ''} exceeds latest reconciled statement ${latestStmt}.`,
            entityId: tx.id,
            date: tx.postDate,
            target: primaryRegisterTargetForTx(state, tx, sp.id),
            repairable: false,
          });
        }
      }
    }
  }

  // Non-zero foreign-currency / security accounts unpriced in baseCurrencyId as of asOfDate
  const effectiveAsOf = options.asOfDate;
  const balanceSummary = computeAccountBalances(state, effectiveAsOf);
  const baseId = state.fileMeta.baseCurrencyId;
  const stateWithImplied: LedgerState =
    impliedPrices.length > 0 ? { ...state, prices: [...state.prices, ...impliedPrices] } : state;

  for (const acctId of balanceSummary.unpricedAccountIds) {
    const acct = state.accounts[acctId];
    if (!acct || !isKnownCommodity(state, acct.currencyId) || !isKnownCommodity(state, baseId)) {
      continue;
    }
    if (findExchangeRate(stateWithImplied, acct.currencyId, baseId, effectiveAsOf) !== null) {
      continue;
    }

    const sym = state.securities[acct.currencyId]?.symbol ?? acct.currencyId;
    addFinding({
      id: `unpriced-account:${acct.id}`,
      severity: 'warning',
      category: 'missing-price',
      title: `Account "${acct.name}" (${sym}) has no exchange rate into ${baseId}`,
      detail: `Non-zero ${sym} balance cannot be converted into ${baseId}${effectiveAsOf ? ` as of ${effectiveAsOf}` : ''}; add a price quote in Prices / FX.`,
      entityId: acct.id,
      date: effectiveAsOf,
      target: {
        kind: 'prices',
        fromId: acct.currencyId,
        toId: baseId,
        date: effectiveAsOf,
      },
      repairable: false,
    });
  }

  // Scheduled Transactions
  for (const sch of Object.values(state.schedules).sort((a, b) => a.id.localeCompare(b.id))) {
    const tmplSplits = sch.templateTransaction.splits;
    const hasAutoCalcSplit = tmplSplits.some(
      (sp) => isKmyAutoCalcSentinel(sp.value) || isKmyAutoCalcSentinel(sp.shares),
    );
    const tmplBalance = validateTransactionSplits(tmplSplits);
    const tmplBalanceOk = tmplSplits.length > 0 && (hasAutoCalcSplit || tmplBalance.valid);
    const missingTmplAccts = tmplSplits.filter((sp) => !state.accounts[sp.accountId]);
    const schStructurallyValid = tmplBalanceOk && missingTmplAccts.length === 0;

    if (missingTmplAccts.length > 0) {
      const missingList = Array.from(new Set(missingTmplAccts.map((s) => s.accountId))).join(', ');
      addFinding({
        id: `sch-missing-acct:${sch.id}`,
        severity: 'error',
        category: 'orphaned-schedule',
        title: `Schedule "${sch.name}" references deleted account (${missingList})`,
        detail: `Edit or delete schedule ${sch.id} so future occurrences point to existing accounts.`,
        entityId: sch.id,
        date: sch.nextDueDate,
        target: { kind: 'schedule', scheduleId: sch.id },
        repairable: false,
      });
    }

    if (!tmplBalanceOk) {
      addFinding({
        id: `sch-unbalanced:${sch.id}`,
        severity: 'error',
        category: 'orphaned-schedule',
        title: `Schedule "${sch.name}" has unbalanced template splits`,
        detail: tmplBalance.reason ?? 'Template splits do not sum to zero.',
        entityId: sch.id,
        date: sch.nextDueDate,
        target: { kind: 'schedule', scheduleId: sch.id },
        repairable: false,
      });
    }

    if (!isScheduleFinished(sch)) {
      const closedAccts = Array.from(
        new Set(
          tmplSplits
            .map((s) => state.accounts[s.accountId])
            .filter((a): a is Account => Boolean(a?.closed))
            .map((a) => a.name),
        ),
      );
      if (closedAccts.length > 0) {
        addFinding({
          id: `sch-closed-acct:${sch.id}`,
          severity: 'warning',
          category: 'orphaned-schedule',
          title: `Active schedule "${sch.name}" posts to closed account (${closedAccts.join(', ')})`,
          detail: `Next due ${sch.nextDueDate}; update the schedule's account or mark the schedule finished.`,
          entityId: sch.id,
          date: sch.nextDueDate,
          target: { kind: 'schedule', scheduleId: sch.id },
          repairable: false,
        });
      }
    }

    const hasDanglingSchMeta = tmplSplits.some(
      (sp) =>
        Boolean(sp.payeeId && !state.payees[sp.payeeId]) ||
        sp.tagIds.some((tId) => !state.tags[tId]),
    );
    if (hasDanglingSchMeta) {
      const findingId = `sch-dangling-meta:${sch.id}`;
      addFinding(
        {
          id: findingId,
          severity: 'warning',
          category: 'orphaned-schedule',
          title: `Schedule "${sch.name}" template references deleted payee or tag`,
          detail: `Scrubbing removes missing payee/tag IDs while keeping all schedule amounts intact.`,
          entityId: sch.id,
          date: sch.nextDueDate,
          target: { kind: 'schedule', scheduleId: sch.id },
          repairable: schStructurallyValid,
          repairLabel: schStructurallyValid ? 'Scrub schedule payee/tag' : undefined,
        },
        (cur) => {
          const latestSch = cur.schedules[sch.id];
          if (!latestSch) return null;
          return {
            type: 'upsert-schedule',
            schedule: {
              ...latestSch,
              templateTransaction: {
                ...latestSch.templateTransaction,
                splits: latestSch.templateTransaction.splits.map((s) =>
                  stripUndefinedProps({
                    ...s,
                    payeeId: s.payeeId && cur.payees[s.payeeId] ? s.payeeId : undefined,
                    tagIds: s.tagIds.filter((tId) => Boolean(cur.tags[tId])),
                  }),
                ),
              },
            },
          };
        },
      );
    }
  }

  return {
    transactionCount: sortedTransactions.length,
    splitCount: totalSplits,
  };
}
