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
const CHILDREN_CACHE = new WeakMap<
  LedgerState['accounts'],
  ReadonlyMap<string, readonly string[]>
>();
const PRICES_CACHE = new WeakMap<
  LedgerState['prices'],
  ReadonlyMap<string, readonly PriceEntry[]>
>();

function compareTransactionOrder(
  aPostDate: IsoDate,
  aId: string,
  bPostDate: IsoDate,
  bId: string,
): number {
  const cmp = compareIsoDates(aPostDate, bPostDate);
  if (cmp !== 0) return cmp;
  return aId < bId ? -1 : aId > bId ? 1 : 0;
}

function isSplitClearedOrBetter(sp: Split): boolean {
  return (
    sp.action === 'split-shares' ||
    sp.reconcileState === 'cleared' ||
    sp.reconcileState === 'reconciled' ||
    sp.reconcileState === 'frozen'
  );
}

function isSplitReconciledOrFrozen(sp: Split): boolean {
  return (
    sp.action === 'split-shares' ||
    sp.reconcileState === 'reconciled' ||
    sp.reconcileState === 'frozen'
  );
}

function getOrBuildChildrenByParent(
  accounts: LedgerState['accounts'],
): ReadonlyMap<string, readonly string[]> {
  const cached = CHILDREN_CACHE.get(accounts);
  if (cached) return cached;
  const childrenByParent = new Map<string, string[]>();
  for (const acct of Object.values(accounts)) {
    if (acct.parentId && accounts[acct.parentId]) {
      let arr = childrenByParent.get(acct.parentId);
      if (!arr) {
        arr = [];
        childrenByParent.set(acct.parentId, arr);
      }
      arr.push(acct.id);
    }
  }
  CHILDREN_CACHE.set(accounts, childrenByParent);
  return childrenByParent;
}

function getOrBuildPricesByPair(
  prices: LedgerState['prices'],
): ReadonlyMap<string, readonly PriceEntry[]> {
  const cached = PRICES_CACHE.get(prices);
  if (cached) return cached;
  const pricesByPair = new Map<string, PriceEntry[]>();
  for (const p of prices) {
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
  PRICES_CACHE.set(prices, pricesByPair);
  return pricesByPair;
}

export function sortTransactionsChronologically(
  transactions: Iterable<Transaction>,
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
  endDate?: IsoDate,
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
  const sortedTransactions = sortTransactionsChronologically(Object.values(state.transactions));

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

      const nextCleared = isSplitClearedOrBetter(sp)
        ? applySplitToShareBalance(runningCleared.get(sp.accountId)!, sp)
        : runningCleared.get(sp.accountId)!;
      runningCleared.set(sp.accountId, nextCleared);

      const nextReconciled = isSplitReconciledOrFrozen(sp)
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

  return {
    sortedTransactions,
    accountEntries: mutableEntries,
    childrenByParent: getOrBuildChildrenByParent(state.accounts),
    pricesByPair: getOrBuildPricesByPair(state.prices),
  };
}

function findSortedTransactionIndex(
  sorted: readonly Transaction[],
  postDate: IsoDate,
  txId: string,
): number {
  let lo = 0;
  let hi = sorted.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const cmp = compareTransactionOrder(sorted[mid].postDate, sorted[mid].id, postDate, txId);
    if (cmp === 0) return mid;
    if (cmp < 0) lo = mid + 1;
    else hi = mid - 1;
  }
  return -1;
}

function findFirstAccountEntryForTx(
  entries: readonly IndexedAccountSplitEntry[],
  postDate: IsoDate,
  txId: string,
): number {
  let lo = 0;
  let hi = entries.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    const cmp = compareTransactionOrder(
      entries[mid].transaction.postDate,
      entries[mid].transaction.id,
      postDate,
      txId,
    );
    if (cmp < 0) lo = mid + 1;
    else hi = mid;
  }
  return lo < entries.length && entries[lo].transaction.id === txId ? lo : -1;
}

/**
 * Incrementally patches a cached `LedgerIndex` from `prevState` into `nextState` when a single
 * split transitions between `'not-reconciled'` and `'cleared'` without altering transaction dates,
 * ordering, amounts, accounts, or prices. Leaves `prevState`'s cached index untouched for Undo.
 */
export function tryPatchLedgerIndexForSplitReconcile(
  prevState: LedgerState,
  nextState: LedgerState,
  prevTx: Transaction,
  nextTx: Transaction,
  prevSplit: Split,
  nextSplit: Split,
): void {
  const prevIndex = INDEX_CACHE.get(prevState);
  if (!prevIndex) return;
  if (
    prevState.accounts !== nextState.accounts ||
    prevState.prices !== nextState.prices ||
    prevTx.id !== nextTx.id ||
    prevTx.postDate !== nextTx.postDate ||
    prevSplit.accountId !== nextSplit.accountId ||
    isSplitReconciledOrFrozen(prevSplit) !== isSplitReconciledOrFrozen(nextSplit)
  ) {
    return;
  }

  const txIdx = findSortedTransactionIndex(
    prevIndex.sortedTransactions,
    prevTx.postDate,
    prevTx.id,
  );
  if (txIdx < 0 || prevIndex.sortedTransactions[txIdx] !== prevTx) return;

  const nextSortedTransactions = prevIndex.sortedTransactions.slice();
  nextSortedTransactions[txIdx] = nextTx;

  const nextSplitById = new Map<string, Split>();
  const touchedAccountIds = new Set<string>();
  for (const sp of nextTx.splits) {
    nextSplitById.set(sp.id, sp);
    touchedAccountIds.add(sp.accountId);
  }

  const nextAccountEntries = new Map(prevIndex.accountEntries);
  const clearedChanged = isSplitClearedOrBetter(prevSplit) !== isSplitClearedOrBetter(nextSplit);

  for (const accountId of touchedAccountIds) {
    const prevEntries = prevIndex.accountEntries.get(accountId);
    if (!prevEntries) continue;
    const firstIdx = findFirstAccountEntryForTx(prevEntries, prevTx.postDate, prevTx.id);
    if (firstIdx < 0) return;

    const nextEntries = prevEntries.slice();
    let changedEntryIdx = -1;
    let j = firstIdx;
    while (j < nextEntries.length && nextEntries[j].transaction.id === prevTx.id) {
      const updatedSplit = nextSplitById.get(nextEntries[j].split.id);
      if (!updatedSplit) return;
      if (accountId === nextSplit.accountId && updatedSplit.id === nextSplit.id) {
        changedEntryIdx = j;
      }
      nextEntries[j] = {
        ...nextEntries[j],
        transaction: nextTx,
        split: updatedSplit,
      };
      j += 1;
    }

    if (accountId === nextSplit.accountId) {
      if (changedEntryIdx < 0) return;
      if (clearedChanged) {
        let runningCleared =
          changedEntryIdx > 0
            ? nextEntries[changedEntryIdx - 1].runningClearedShares
            : ZERO_RATIONAL;
        for (let k = changedEntryIdx; k < nextEntries.length; k++) {
          const entry = nextEntries[k];
          runningCleared = isSplitClearedOrBetter(entry.split)
            ? applySplitToShareBalance(runningCleared, entry.split)
            : runningCleared;
          nextEntries[k] = {
            ...entry,
            runningClearedShares: runningCleared,
          };
        }
      }
    }

    nextAccountEntries.set(accountId, nextEntries);
  }

  INDEX_CACHE.set(nextState, {
    sortedTransactions: nextSortedTransactions,
    accountEntries: nextAccountEntries,
    childrenByParent: prevIndex.childrenByParent,
    pricesByPair: prevIndex.pricesByPair,
  });
}

export function getLedgerIndex(state: LedgerState): LedgerIndex {
  const existing = INDEX_CACHE.get(state);
  if (existing) return existing;
  const built = buildLedgerIndex(state);
  INDEX_CACHE.set(state, built);
  return built;
}
