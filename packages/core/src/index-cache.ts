// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Memoized derived-data index (`WeakMap<LedgerState, LedgerIndex>`) caching:
 * - chronologically sorted transactions,
 * - ordered transaction+split entries per account with running share/currency balances
 *   and cumulative unique transaction counts,
 * - child account lists by parent,
 * - commodity price series grouped by `fromId -> toId` and sorted by date for binary search.
 */

import { compareIsoDates, type IsoDate } from './calendar.js';
import type { LedgerState, PriceEntry, Split, Transaction } from './entities.js';
import { ZERO_RATIONAL, addRational, mulRational, type Rational } from './rational.js';

export interface IndexedAccountSplitEntry {
  readonly transaction: Transaction;
  readonly split: Split;
  readonly runningShares: Rational;
  readonly runningClearedShares: Rational;
  readonly runningReconciledShares: Rational;
  readonly runningTxCount: number;
}

export interface LedgerIndex {
  readonly sortedTransactions: readonly Transaction[];
  readonly accountEntries: ReadonlyMap<string, readonly IndexedAccountSplitEntry[]>;
  readonly childrenByParent: ReadonlyMap<string, readonly string[]>;
  readonly pricesByPair: ReadonlyMap<string, readonly PriceEntry[]>;
}

const INDEX_CACHE = new WeakMap<LedgerState, LedgerIndex>();

export function sortTransactionsChronologically(
  transactions: Iterable<Transaction>
): Transaction[] {
  return Array.from(transactions).sort((a, b) => {
    const cmp = compareIsoDates(a.postDate, b.postDate);
    if (cmp !== 0) return cmp;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

export function applySplitToShareBalance(currentBalance: Rational, split: Split): Rational {
  if (split.action === 'split-shares') {
    return mulRational(currentBalance, split.shares);
  }
  return addRational(currentBalance, split.shares);
}

export function pricePairKey(fromId: string, toId: string): string {
  return `${fromId}\u0000${toId}`;
}

/**
 * Returns the slice `[startIdx, endIdx)` of `sortedTransactions` whose `postDate` lies within
 * `[startDate, endDate]` inclusive using binary search ($O(\log N)$).
 */
export function sliceTransactionsByDateRange(
  sortedTransactions: readonly Transaction[],
  startDate?: IsoDate,
  endDate?: IsoDate
): readonly Transaction[] {
  if (sortedTransactions.length === 0) return sortedTransactions;

  let lo = 0;
  if (startDate) {
    let l = 0;
    let r = sortedTransactions.length;
    while (l < r) {
      const mid = (l + r) >>> 1;
      if (sortedTransactions[mid].postDate < startDate) {
        l = mid + 1;
      } else {
        r = mid;
      }
    }
    lo = l;
  }

  let hi = sortedTransactions.length;
  if (endDate) {
    let l = lo;
    let r = sortedTransactions.length;
    while (l < r) {
      const mid = (l + r) >>> 1;
      if (sortedTransactions[mid].postDate <= endDate) {
        l = mid + 1;
      } else {
        r = mid;
      }
    }
    hi = l;
  }

  if (lo === 0 && hi === sortedTransactions.length) {
    return sortedTransactions;
  }
  return sortedTransactions.slice(lo, hi);
}

function buildLedgerIndex(state: LedgerState): LedgerIndex {
  const sortedTransactions = sortTransactionsChronologically(
    Object.values(state.transactions)
  );

  const mutableEntries = new Map<string, IndexedAccountSplitEntry[]>();
  const runningTotal = new Map<string, Rational>();
  const runningCleared = new Map<string, Rational>();
  const runningReconciled = new Map<string, Rational>();
  const runningTxCount = new Map<string, number>();
  const lastTxId = new Map<string, string>();

  for (const id of Object.keys(state.accounts)) {
    mutableEntries.set(id, []);
    runningTotal.set(id, ZERO_RATIONAL);
    runningCleared.set(id, ZERO_RATIONAL);
    runningReconciled.set(id, ZERO_RATIONAL);
    runningTxCount.set(id, 0);
  }

  for (const tx of sortedTransactions) {
    for (const sp of tx.splits) {
      const list = mutableEntries.get(sp.accountId);
      if (!list) continue;

      const nextTotal = applySplitToShareBalance(runningTotal.get(sp.accountId)!, sp);
      runningTotal.set(sp.accountId, nextTotal);

      const isClearedOrBetter =
        sp.action === 'split-shares' ||
        sp.reconcileState === 'cleared' ||
        sp.reconcileState === 'reconciled' ||
        sp.reconcileState === 'frozen';
      const nextCleared = isClearedOrBetter
        ? applySplitToShareBalance(runningCleared.get(sp.accountId)!, sp)
        : runningCleared.get(sp.accountId)!;
      runningCleared.set(sp.accountId, nextCleared);

      const isReconciledOrFrozen =
        sp.action === 'split-shares' ||
        sp.reconcileState === 'reconciled' ||
        sp.reconcileState === 'frozen';
      const nextReconciled = isReconciledOrFrozen
        ? applySplitToShareBalance(runningReconciled.get(sp.accountId)!, sp)
        : runningReconciled.get(sp.accountId)!;
      runningReconciled.set(sp.accountId, nextReconciled);

      let nextCount = runningTxCount.get(sp.accountId)!;
      if (lastTxId.get(sp.accountId) !== tx.id) {
        nextCount += 1;
        lastTxId.set(sp.accountId, tx.id);
        runningTxCount.set(sp.accountId, nextCount);
      }

      list.push({
        transaction: tx,
        split: sp,
        runningShares: nextTotal,
        runningClearedShares: nextCleared,
        runningReconciledShares: nextReconciled,
        runningTxCount: nextCount,
      });
    }
  }

  const childrenByParent = new Map<string, string[]>();
  for (const acct of Object.values(state.accounts)) {
    if (acct.parentId && state.accounts[acct.parentId]) {
      let arr = childrenByParent.get(acct.parentId);
      if (!arr) {
        arr = [];
        childrenByParent.set(acct.parentId, arr);
      }
      arr.push(acct.id);
    }
  }

  const pricesByPair = new Map<string, PriceEntry[]>();
  for (const p of state.prices) {
    if (p.rate.num === 0n) continue;
    const key = pricePairKey(p.fromId, p.toId);
    let arr = pricesByPair.get(key);
    if (!arr) {
      arr = [];
      pricesByPair.set(key, arr);
    }
    arr.push(p);
  }
  for (const arr of pricesByPair.values()) {
    arr.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  }

  return {
    sortedTransactions,
    accountEntries: mutableEntries,
    childrenByParent,
    pricesByPair,
  };
}

export function getLedgerIndex(state: LedgerState): LedgerIndex {
  const existing = INDEX_CACHE.get(state);
  if (existing) return existing;
  const built = buildLedgerIndex(state);
  INDEX_CACHE.set(state, built);
  return built;
}
