// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Shared 8-dimension transaction filter matching engine (`TransactionFilterSpec`)
 * and chronological filtered transaction query (`queryFilteredTransactions`).
 */

import type { IsoDate } from './calendar.js';
import {
  accountGroupForType,
  isCategoryAccountType,
  type AccountType,
  type LedgerState,
  type ReconcileState,
  type Split,
  type Transaction,
  type TransactionFilterSpec,
  type TransactionTypeFilter,
} from './entities.js';
import { getLedgerIndex } from './index-cache.js';
import { formatAccountPath } from './lookup.js';
import { convertCommodityAmount } from './prices.js';
import { absRational, sumRationals, type Rational } from './rational.js';

function compareRational(a: Rational, b: Rational): number {
  const lhs = a.num * b.denom;
  const rhs = b.num * a.denom;
  return lhs < rhs ? -1 : lhs > rhs ? 1 : 0;
}

/** Normalized transaction hit returned by filtered queries and itemized transaction reports. */
export interface FilteredTransactionHit {
  readonly transactionId: string;
  readonly primarySplitId: string;
  readonly postDate: IsoDate;
  readonly number: string;
  readonly primaryAccountId: string;
  readonly primaryAccountPath: string;
  readonly counterAccountId: string;
  readonly counterLabel: string;
  readonly payeeId: string;
  readonly payeeName: string;
  readonly memo: string;
  readonly tagIds: readonly string[];
  readonly tagNames: readonly string[];
  readonly reconcileState: ReconcileState;
  readonly transactionType: TransactionTypeFilter;
  readonly currencyId: string;
  readonly nativeAmount: Rational;
  readonly baseAmount: Rational;
  readonly runningBalance?: Rational;
}

/** Returns whether `acctType` satisfies any entry in `accountGroups` (exact type or group). */
export function matchesAccountGroupFilter(
  acctType: AccountType,
  accountGroups: readonly AccountType[],
): boolean {
  if (accountGroups.includes(acctType)) return true;
  const grp = accountGroupForType(acctType);
  return (
    (grp === 'asset' && accountGroups.includes('asset')) ||
    (grp === 'liability' && accountGroups.includes('liability')) ||
    (grp === 'income' && accountGroups.includes('income')) ||
    (grp === 'expense' && accountGroups.includes('expense')) ||
    (grp === 'equity' && accountGroups.includes('equity'))
  );
}

/** Returns `true` when `filter` has no active constraints across all 8 dimensions. */
export function isEmptyTransactionFilter(filter?: TransactionFilterSpec): boolean {
  if (!filter) return true;
  return (
    !filter.dateFrom &&
    !filter.dateTo &&
    !(filter.text && filter.text.trim()) &&
    !(filter.accountIds && filter.accountIds.length > 0) &&
    !(filter.accountGroups && filter.accountGroups.length > 0) &&
    !(filter.categoryIds && filter.categoryIds.length > 0) &&
    !(filter.payeeIds && filter.payeeIds.length > 0) &&
    !filter.includeNoPayee &&
    !(filter.tagIds && filter.tagIds.length > 0) &&
    !filter.minAmount &&
    !filter.maxAmount &&
    !(filter.reconcileStates && filter.reconcileStates.length > 0) &&
    !(filter.transactionTypes && filter.transactionTypes.length > 0) &&
    (!filter.validity || filter.validity === 'any') &&
    filter.includeTransfers !== false
  );
}

function classifyTransactionType(
  state: LedgerState,
  tx: Transaction,
  primarySplit: Split,
): TransactionTypeFilter {
  const hasCategorySplit = tx.splits.some((s) => {
    const a = state.accounts[s.accountId];
    return a ? isCategoryAccountType(a.type) : false;
  });
  if (!hasCategorySplit && tx.splits.length >= 2) {
    return 'transfer';
  }
  return primarySplit.value.num < 0n ? 'payment' : 'deposit';
}

/** Selects the representative primary split for `tx`, preferring `preferredAccountIds` or non-category splits. */
export function resolvePrimarySplit(
  state: LedgerState,
  tx: Transaction,
  preferredAccountIds?: ReadonlySet<string>,
): Split {
  if (preferredAccountIds && preferredAccountIds.size > 0) {
    const preferred = tx.splits.find((s) => preferredAccountIds.has(s.accountId));
    if (preferred) return preferred;
  }
  const nonCategory = tx.splits.find((s) => {
    const a = state.accounts[s.accountId];
    return a ? !isCategoryAccountType(a.type) : false;
  });
  return nonCategory ?? tx.splits[0];
}

function buildTextMatcher(filter: TransactionFilterSpec): ((haystack: string) => boolean) | null {
  const raw = filter.text?.trim();
  if (!raw) return null;

  let baseMatch: (haystack: string) => boolean;
  if (filter.textRegex) {
    try {
      const re = new RegExp(raw, filter.textCaseSensitive ? '' : 'i');
      baseMatch = (h) => re.test(h);
    } catch {
      const needle = filter.textCaseSensitive ? raw : raw.toLowerCase();
      baseMatch = (h) => (filter.textCaseSensitive ? h : h.toLowerCase()).includes(needle);
    }
  } else {
    const needle = filter.textCaseSensitive ? raw : raw.toLowerCase();
    baseMatch = (h) => (filter.textCaseSensitive ? h : h.toLowerCase()).includes(needle);
  }

  return filter.textInvert ? (h) => !baseMatch(h) : baseMatch;
}

/** Returns whether `tx` matches every active constraint in `filter`. */
export function matchesTransactionFilter(
  state: LedgerState,
  tx: Transaction,
  filter?: TransactionFilterSpec,
): boolean {
  if (!filter || isEmptyTransactionFilter(filter)) return true;
  if (tx.splits.length === 0) return false;

  if (filter.dateFrom && tx.postDate < filter.dateFrom) return false;
  if (filter.dateTo && tx.postDate > filter.dateTo) return false;

  if (filter.accountIds && filter.accountIds.length > 0) {
    const acctSet = new Set(filter.accountIds);
    if (!tx.splits.some((s) => acctSet.has(s.accountId))) return false;
  }

  if (filter.accountGroups && filter.accountGroups.length > 0) {
    const matchesAnyGroup = tx.splits.some((s) => {
      const a = state.accounts[s.accountId];
      return a ? matchesAccountGroupFilter(a.type, filter.accountGroups!) : false;
    });
    if (!matchesAnyGroup) return false;
  }

  if (filter.categoryIds && filter.categoryIds.length > 0) {
    const catSet = new Set(filter.categoryIds);
    if (!tx.splits.some((s) => catSet.has(s.accountId))) return false;
  }

  if ((filter.payeeIds && filter.payeeIds.length > 0) || filter.includeNoPayee) {
    const payeeSet = new Set(filter.payeeIds ?? []);
    const txPayeeIds = tx.splits.map((s) => s.payeeId).filter((id): id is string => Boolean(id));
    const hasMatch =
      (txPayeeIds.length === 0 && Boolean(filter.includeNoPayee)) ||
      txPayeeIds.some((id) => payeeSet.has(id));
    if (!hasMatch) return false;
  }

  if (filter.tagIds && filter.tagIds.length > 0) {
    const tagSet = new Set(filter.tagIds);
    if (!tx.splits.some((s) => s.tagIds.some((tid) => tagSet.has(tid)))) return false;
  }

  if (filter.reconcileStates && filter.reconcileStates.length > 0) {
    const stateSet = new Set(filter.reconcileStates);
    const primary = resolvePrimarySplit(
      state,
      tx,
      filter.accountIds ? new Set(filter.accountIds) : undefined,
    );
    if (!stateSet.has(primary.reconcileState)) return false;
  }

  if (
    (filter.transactionTypes && filter.transactionTypes.length > 0) ||
    filter.includeTransfers === false
  ) {
    const primary = resolvePrimarySplit(
      state,
      tx,
      filter.accountIds ? new Set(filter.accountIds) : undefined,
    );
    const txType = classifyTransactionType(state, tx, primary);
    if (filter.includeTransfers === false && txType === 'transfer') return false;
    if (
      filter.transactionTypes &&
      filter.transactionTypes.length > 0 &&
      !filter.transactionTypes.includes(txType)
    ) {
      return false;
    }
  }

  if (filter.validity && filter.validity !== 'any') {
    const sum = sumRationals(tx.splits.map((s) => s.value));
    const isBalanced = sum.num === 0n;
    if (filter.validity === 'valid' && !isBalanced) return false;
    if (filter.validity === 'unbalanced' && isBalanced) return false;
  }

  if (filter.minAmount || filter.maxAmount) {
    const primary = resolvePrimarySplit(
      state,
      tx,
      filter.accountIds ? new Set(filter.accountIds) : undefined,
    );
    const mag = absRational(primary.value);
    if (filter.minAmount && compareRational(mag, absRational(filter.minAmount)) < 0) {
      return false;
    }
    if (filter.maxAmount && compareRational(mag, absRational(filter.maxAmount)) > 0) {
      return false;
    }
  }

  const textMatch = buildTextMatcher(filter);
  if (textMatch) {
    const parts: string[] = [tx.memo ?? ''];
    for (const s of tx.splits) {
      if (s.memo) parts.push(s.memo);
      if (s.number) parts.push(s.number);
      if (s.payeeId && state.payees[s.payeeId]) {
        parts.push(state.payees[s.payeeId].name);
      }
      if (state.accounts[s.accountId]) {
        parts.push(state.accounts[s.accountId].name);
      }
      for (const tid of s.tagIds) {
        if (state.tags[tid]) parts.push(state.tags[tid].name);
      }
    }
    if (!textMatch(parts.join(' '))) return false;
  }

  return true;
}

/** Projects a transaction and its chosen `primary` split into a `FilteredTransactionHit`. */
export function buildHitForSplit(
  state: LedgerState,
  tx: Transaction,
  primary: Split,
): FilteredTransactionHit {
  const baseId = state.fileMeta.baseCurrencyId;
  const primaryAcct = state.accounts[primary.accountId];
  const currencyId = primaryAcct?.currencyId ?? tx.commodity;
  const counterSplits = tx.splits.filter((s) => s.id !== primary.id);
  const firstCounter = counterSplits[0];
  const counterLabel =
    counterSplits.length === 0
      ? '—'
      : counterSplits.length === 1
        ? formatAccountPath(state.accounts, firstCounter.accountId)
        : `Split (${counterSplits.length}): ${counterSplits
            .map((s) => state.accounts[s.accountId]?.name ?? s.accountId)
            .join(', ')}`;

  const payeeId = primary.payeeId || tx.splits.find((s) => Boolean(s.payeeId))?.payeeId || '';
  const payeeName = payeeId ? (state.payees[payeeId]?.name ?? payeeId) : '';
  const tagIds = Array.from(new Set(tx.splits.flatMap((s) => s.tagIds)));
  const tagNames = tagIds.map((id) => state.tags[id]?.name ?? id);
  const memo = primary.memo || tx.memo || counterSplits.find((s) => s.memo)?.memo || '';
  const number = primary.number || tx.splits.find((s) => s.number)?.number || '';
  const baseAmount = convertCommodityAmount(
    state,
    primary.value,
    tx.commodity,
    baseId,
    tx.postDate,
  );

  return {
    transactionId: tx.id,
    primarySplitId: primary.id,
    postDate: tx.postDate,
    number,
    primaryAccountId: primary.accountId,
    primaryAccountPath: formatAccountPath(state.accounts, primary.accountId),
    counterAccountId: firstCounter?.accountId ?? '',
    counterLabel,
    payeeId,
    payeeName,
    memo,
    tagIds,
    tagNames,
    reconcileState: primary.reconcileState,
    transactionType: classifyTransactionType(state, tx, primary),
    currencyId,
    nativeAmount: primary.shares,
    baseAmount,
  };
}

/** Queries all matching transactions in chronological (`asc`) or reverse-chronological (`desc`) order. */
export function queryFilteredTransactions(
  state: LedgerState,
  filter?: TransactionFilterSpec,
  options?: { readonly sortOrder?: 'asc' | 'desc' },
): FilteredTransactionHit[] {
  const { sortedTransactions } = getLedgerIndex(state);
  const preferredAccounts =
    filter?.accountIds && filter.accountIds.length > 0 ? new Set(filter.accountIds) : undefined;

  const hits: FilteredTransactionHit[] = [];
  for (const tx of sortedTransactions) {
    if (!matchesTransactionFilter(state, tx, filter)) continue;
    const primary = resolvePrimarySplit(state, tx, preferredAccounts);
    if (!primary) continue;
    hits.push(buildHitForSplit(state, tx, primary));
  }

  if (options?.sortOrder === 'desc') {
    hits.reverse();
  }
  return hits;
}
