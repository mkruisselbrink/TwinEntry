// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Shared 8-dimension transaction filter engine (`TransactionFilterSpec`) and
 * Itemized Transaction Report builder (`computeItemizedTransactionReport`) with
 * exact `Rational` subtotals, grand totals, and automatic Running Balance.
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
  type TransactionReportGroupBy,
  type TransactionTypeFilter,
} from './entities.js';
import { applySplitToShareBalance, getLedgerIndex } from './index-cache.js';
import { formatAccountPath, smallestFractionForCommodity } from './lookup.js';
import { convertCommodityAmount } from './prices.js';
import {
  ZERO_RATIONAL,
  absRational,
  addRational,
  decimalsForSmallestFraction,
  formatDecimal,
  negRational,
  sumRationals,
  type Rational,
} from './rational.js';

function compareRational(a: Rational, b: Rational): number {
  const lhs = a.num * b.denom;
  const rhs = b.num * a.denom;
  return lhs < rhs ? -1 : lhs > rhs ? 1 : 0;
}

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

export interface ItemizedTransactionGroup {
  readonly groupKey: string;
  readonly groupLabel: string;
  readonly rows: readonly FilteredTransactionHit[];
  readonly subtotalBase: Rational;
  readonly subtotalNative?: Rational;
  readonly nativeCurrencyId?: string;
}

export interface ItemizedTransactionReport {
  readonly groupBy: TransactionReportGroupBy;
  readonly baseCurrencyId: string;
  readonly showRunningBalance: boolean;
  readonly groups: readonly ItemizedTransactionGroup[];
  readonly totalRowCount: number;
  readonly grandTotalBase: Rational;
}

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

function resolvePrimarySplit(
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

function buildHitForSplit(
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

const RECONCILE_LABELS: Record<ReconcileState, string> = {
  'not-reconciled': 'Not Reconciled',
  cleared: 'Cleared (C)',
  reconciled: 'Reconciled (R)',
  frozen: 'Frozen (F)',
};

function hasNonAccountNonDateFilters(filter?: TransactionFilterSpec): boolean {
  if (!filter) return false;
  const { dateFrom: _df, dateTo: _dt, accountIds: _a, ...rest } = filter;
  return !isEmptyTransactionFilter(rest);
}

export function computeItemizedTransactionReport(
  state: LedgerState,
  filter?: TransactionFilterSpec,
  options?: {
    readonly groupBy?: TransactionReportGroupBy;
    readonly convertCurrency?: boolean;
  },
): ItemizedTransactionReport {
  const groupBy: TransactionReportGroupBy = options?.groupBy ?? 'account';
  const baseCurrencyId = state.fileMeta.baseCurrencyId;
  const singleAccountId =
    filter?.accountIds && filter.accountIds.length === 1 ? filter.accountIds[0] : undefined;
  const continuousFilter = !hasNonAccountNonDateFilters(filter);
  const showRunningBalance =
    continuousFilter && (groupBy === 'account' || (groupBy === 'none' && Boolean(singleAccountId)));

  // Under groupBy='account', emit one hit per matching non-category split so both legs of a
  // transfer (e.g. Checking -> Savings) appear under their respective account groups.
  // Under groupBy='category', emit one hit per matching counter-split on multi-split transactions
  // so each category group receives its own split amount rather than attributing the full total
  // to counterSplits[0].
  const hits: FilteredTransactionHit[] =
    groupBy === 'account'
      ? (() => {
          const { sortedTransactions } = getLedgerIndex(state);
          const acctFilter =
            filter?.accountIds && filter.accountIds.length > 0 ? new Set(filter.accountIds) : null;
          const acctGroups =
            filter?.accountGroups && filter.accountGroups.length > 0 ? filter.accountGroups : null;
          const out: FilteredTransactionHit[] = [];
          for (const tx of sortedTransactions) {
            if (!matchesTransactionFilter(state, tx, filter)) continue;
            const nonCatSplits = tx.splits.filter((s) => {
              const a = state.accounts[s.accountId];
              if (!a || isCategoryAccountType(a.type)) return false;
              if (acctFilter && !acctFilter.has(a.id)) return false;
              if (acctGroups && !matchesAccountGroupFilter(a.type, acctGroups)) return false;
              return true;
            });
            const targets =
              nonCatSplits.length > 0 ? nonCatSplits : tx.splits.length > 0 ? [tx.splits[0]] : [];
            for (const sp of targets) {
              out.push(buildHitForSplit(state, tx, sp));
            }
          }
          return out;
        })()
      : groupBy === 'category'
        ? (() => {
            const { sortedTransactions } = getLedgerIndex(state);
            const preferredAccounts =
              filter?.accountIds && filter.accountIds.length > 0
                ? new Set(filter.accountIds)
                : undefined;
            const catFilter =
              filter?.categoryIds && filter.categoryIds.length > 0
                ? new Set(filter.categoryIds)
                : null;
            const out: FilteredTransactionHit[] = [];
            for (const tx of sortedTransactions) {
              if (!matchesTransactionFilter(state, tx, filter)) continue;
              const primary = resolvePrimarySplit(state, tx, preferredAccounts);
              if (!primary) continue;
              const counterSplits = tx.splits.filter((s) => s.id !== primary.id);
              if (counterSplits.length <= 1) {
                out.push(buildHitForSplit(state, tx, primary));
                continue;
              }
              const baseHit = buildHitForSplit(state, tx, primary);
              const matchingCounters = catFilter
                ? counterSplits.filter((s) => catFilter.has(s.accountId))
                : counterSplits;
              for (const cs of matchingCounters) {
                const signedVal = negRational(cs.value);
                const splitBase = convertCommodityAmount(
                  state,
                  signedVal,
                  tx.commodity,
                  baseCurrencyId,
                  tx.postDate,
                );
                out.push({
                  ...baseHit,
                  currencyId: tx.commodity,
                  counterAccountId: cs.accountId,
                  counterLabel: formatAccountPath(state.accounts, cs.accountId),
                  memo: cs.memo || baseHit.memo,
                  nativeAmount: signedVal,
                  baseAmount: splitBase,
                });
              }
            }
            return out;
          })()
        : queryFilteredTransactions(state, filter, { sortOrder: 'asc' });

  // Pre-compute opening balances before filter.dateFrom when showing running balance per account
  const openingByAccount = new Map<string, Rational>();
  if (showRunningBalance && filter?.dateFrom) {
    const index = getLedgerIndex(state);
    const acctIds = new Set(hits.map((h) => h.primaryAccountId));
    if (singleAccountId) acctIds.add(singleAccountId);
    for (const acctId of acctIds) {
      const entries = index.accountEntries.get(acctId) ?? [];
      let bal = ZERO_RATIONAL;
      for (const { transaction, split } of entries) {
        if (transaction.postDate >= filter.dateFrom) break;
        bal = applySplitToShareBalance(bal, split);
      }
      openingByAccount.set(acctId, bal);
    }
  }

  const groupMap = new Map<string, { label: string; rows: FilteredTransactionHit[] }>();
  const pushToGroup = (key: string, label: string, hit: FilteredTransactionHit) => {
    let bucket = groupMap.get(key);
    if (!bucket) {
      bucket = { label, rows: [] };
      groupMap.set(key, bucket);
    }
    bucket.rows.push(hit);
  };

  for (const hit of hits) {
    switch (groupBy) {
      case 'account':
        pushToGroup(hit.primaryAccountId, hit.primaryAccountPath, hit);
        break;
      case 'category':
        pushToGroup(hit.counterAccountId || '__uncat__', hit.counterLabel || 'Uncategorized', hit);
        break;
      case 'payee':
        pushToGroup(hit.payeeId || '__nopayee__', hit.payeeName || '(No Payee)', hit);
        break;
      case 'tag':
        if (hit.tagIds.length === 0) {
          pushToGroup('__notag__', '(Untagged)', hit);
        } else {
          for (let i = 0; i < hit.tagIds.length; i++) {
            pushToGroup(hit.tagIds[i], hit.tagNames[i] ?? hit.tagIds[i], hit);
          }
        }
        break;
      case 'month': {
        const ym = hit.postDate.slice(0, 7);
        pushToGroup(ym, ym, hit);
        break;
      }
      case 'reconcile-state':
        pushToGroup(hit.reconcileState, RECONCILE_LABELS[hit.reconcileState], hit);
        break;
      case 'none':
        pushToGroup('all', 'All Matching Transactions', hit);
        break;
    }
  }

  const groups: ItemizedTransactionGroup[] = [];
  const sortedEntries = Array.from(groupMap.entries()).sort((a, b) =>
    groupBy === 'month' ? a[0].localeCompare(b[0]) : a[1].label.localeCompare(b[1].label),
  );

  for (const [groupKey, bucket] of sortedEntries) {
    let running =
      showRunningBalance && (groupBy === 'account' || singleAccountId)
        ? (openingByAccount.get(groupBy === 'account' ? groupKey : singleAccountId!) ??
          ZERO_RATIONAL)
        : ZERO_RATIONAL;

    const enrichedRows = bucket.rows.map((row) => {
      if (!showRunningBalance) return row;
      const tx = state.transactions[row.transactionId];
      const sp = tx?.splits.find((s) => s.id === row.primarySplitId);
      running = sp ? applySplitToShareBalance(running, sp) : addRational(running, row.nativeAmount);
      return { ...row, runningBalance: running };
    });

    const subtotalBase = sumRationals(enrichedRows.map((r) => r.baseAmount));
    const singleCcy =
      enrichedRows.length > 0 &&
      enrichedRows.every((r) => r.currencyId === enrichedRows[0].currencyId)
        ? enrichedRows[0].currencyId
        : undefined;
    const subtotalNative = singleCcy
      ? sumRationals(enrichedRows.map((r) => r.nativeAmount))
      : undefined;

    groups.push({
      groupKey,
      groupLabel: bucket.label,
      rows: enrichedRows,
      subtotalBase,
      subtotalNative,
      nativeCurrencyId: singleCcy,
    });
  }

  // Compute deduplicated grand total & unique transaction count so multi-tag, multi-split,
  // and dual-leg transfer rows report consistent totals across groupBy modes.
  const grandTotalBase = sumRationals(hits.map((h) => h.baseAmount));
  const totalRowCount = new Set(hits.map((h) => h.transactionId)).size;

  return {
    groupBy,
    baseCurrencyId,
    showRunningBalance,
    groups,
    totalRowCount,
    grandTotalBase,
  };
}

function escapeCsvCell(v: string): string {
  const safe = /^[=+\-@\t\r]/.test(v) && !/^[+-]?\d+(?:\.\d+)?%?$/.test(v) ? `'${v}` : v;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replaceAll('"', '""')}"`;
  }
  return safe;
}

export function exportItemizedTransactionReportCsv(
  report: ItemizedTransactionReport,
  state?: LedgerState,
): string {
  const baseDecimals = state
    ? decimalsForSmallestFraction(smallestFractionForCommodity(state, report.baseCurrencyId))
    : 2;
  const headers = [
    'Group',
    'Date',
    'Number',
    'Account',
    'Payee',
    'Category / Transfer',
    'Memo',
    'Tags',
    'Status',
    `Amount (${report.baseCurrencyId})`,
  ];
  if (report.showRunningBalance) {
    headers.push('Running Balance');
  }

  const lines: string[] = [headers.map(escapeCsvCell).join(',')];
  for (const g of report.groups) {
    for (const r of g.rows) {
      const nativeDecimals = state
        ? decimalsForSmallestFraction(smallestFractionForCommodity(state, r.currencyId))
        : 2;
      const cells = [
        g.groupLabel,
        r.postDate,
        r.number,
        r.primaryAccountPath,
        r.payeeName,
        r.counterLabel,
        r.memo,
        r.tagNames.join('; '),
        r.reconcileState,
        formatDecimal(r.baseAmount, baseDecimals, { groupThousands: false }),
      ];
      if (report.showRunningBalance) {
        cells.push(
          r.runningBalance
            ? formatDecimal(r.runningBalance, nativeDecimals, { groupThousands: false })
            : '',
        );
      }
      lines.push(cells.map(escapeCsvCell).join(','));
    }
  }
  return lines.join('\n') + '\n';
}
