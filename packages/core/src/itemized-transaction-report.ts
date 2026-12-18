// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Itemized Transaction Report builder (`computeItemizedTransactionReport`) and CSV
 * exporter (`exportItemizedTransactionReportCsv`) with exact `Rational` subtotals,
 * grand totals, and automatic Running Balance.
 */

import {
  isCategoryAccountType,
  type LedgerState,
  type ReconcileState,
  type TransactionFilterSpec,
  type TransactionReportGroupBy,
} from './entities.js';
import { applySplitToShareBalance, getLedgerIndex } from './index-cache.js';
import { formatAccountPath, smallestFractionForCommodity } from './lookup.js';
import { convertCommodityAmount } from './prices.js';
import {
  ZERO_RATIONAL,
  addRational,
  decimalsForSmallestFraction,
  formatDecimal,
  negRational,
  sumRationals,
  type Rational,
} from './rational.js';
import {
  buildHitForSplit,
  isEmptyTransactionFilter,
  matchesAccountGroupFilter,
  matchesTransactionFilter,
  queryFilteredTransactions,
  resolvePrimarySplit,
  type FilteredTransactionHit,
} from './transaction-filter-match.js';

/** Grouped subtotal bucket inside an `ItemizedTransactionReport`. */
export interface ItemizedTransactionGroup {
  readonly groupKey: string;
  readonly groupLabel: string;
  readonly rows: readonly FilteredTransactionHit[];
  readonly subtotalBase: Rational;
  readonly subtotalNative?: Rational;
  readonly nativeCurrencyId?: string;
}

/** Complete itemized transaction report output across all groups and totals. */
export interface ItemizedTransactionReport {
  readonly groupBy: TransactionReportGroupBy;
  readonly baseCurrencyId: string;
  readonly showRunningBalance: boolean;
  readonly groups: readonly ItemizedTransactionGroup[];
  readonly totalRowCount: number;
  readonly grandTotalBase: Rational;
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

/** Builds a grouped itemized transaction report with subtotals, grand total, and running balances. */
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

/** Formats an `ItemizedTransactionReport` as a formula-injection-safe CSV string. */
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
