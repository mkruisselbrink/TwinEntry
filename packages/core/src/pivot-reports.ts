// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure KMyMoney-compatible 2D Pivot Table builders (`computeIncomeExpensePivot` and
 * `computeNetWorthPivot`) aligned with `KDE/kmymoney` (`pivottable.cpp`).
 */

import { computeAccountBalances } from './balances.js';
import type { IsoDate } from './calendar.js';
import {
  accountGroupForType,
  isCategoryAccountType,
  isStandardRootAccountId,
  type AccountType,
  type LedgerState,
  type TransactionFilterSpec,
} from './entities.js';
import { getLedgerIndex, sliceTransactionsByDateRange } from './index-cache.js';
import { formatAccountPath } from './lookup.js';
import {
  buildPivotGroupSection,
  combinePivotGrandTotals,
  splitAccountAndCategoryFilterIds,
  sumNullableRationals,
  type PivotColumn,
  type PivotReportGrid,
  type PivotReportOptions,
  type PivotRow,
  type PivotSection,
} from './pivot-grid.js';
import { convertCommodityAmount } from './prices.js';
import { ZERO_RATIONAL, addRational, negRational, type Rational } from './rational.js';
import { buildPeriodBuckets, type PeriodBucket } from './reports.js';
import {
  isEmptyTransactionFilter,
  matchesAccountGroupFilter,
  matchesTransactionFilter,
} from './transaction-filter.js';

export {
  PIVOT_AUTO_MAX_COLUMNS,
  extractPivotChartSeries,
  resolveEffectivePivotLayout,
  type ExtractedPivotSeries,
  type PivotColumn,
  type PivotReportGrid,
  type PivotReportOptions,
  type PivotRow,
  type PivotRowKind,
  type PivotSection,
  type PivotSectionKey,
  type PivotTableLayoutMode,
} from './pivot-grid.js';

function findBucketIndex(buckets: readonly PeriodBucket[], date: IsoDate): number {
  let lo = 0;
  let hi = buckets.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const b = buckets[mid];
    if (date < b.startDate) {
      hi = mid - 1;
    } else if (date > b.endDate) {
      lo = mid + 1;
    } else {
      return mid;
    }
  }
  return -1;
}

export function computeIncomeExpensePivot(
  state: LedgerState,
  startDate: IsoDate,
  endDate: IsoDate,
  options?: PivotReportOptions,
): PivotReportGrid {
  const interval = options?.interval ?? 'month';
  const fiscalStartMonth = options?.fiscalStartMonth ?? 1;
  const detailLevel = options?.detailLevel ?? 'all';
  const showRowTotals = options?.showRowTotals ?? true;
  const showColumnTotals = options?.showColumnTotals ?? true;
  const includeUnused = options?.includeUnused ?? false;
  const negateExpenses = options?.negateExpenses ?? false;
  const convertCurrency = options?.convertCurrency ?? true;
  const filter = options?.filter;
  const baseId = state.fileMeta.baseCurrencyId;

  const buckets = buildPeriodBuckets(startDate, endDate, interval, fiscalStartMonth);
  const columns: PivotColumn[] = buckets.map((b) => ({
    key: `${b.startDate}..${b.endDate}`,
    label: b.label,
    startDate: b.startDate,
    endDate: b.endDate,
  }));
  const colCount = columns.length;

  const { acctIds, catIds } = splitAccountAndCategoryFilterIds(state, filter);
  const includeTransfers = filter?.includeTransfers === true;
  const catGroups =
    filter?.accountGroups && filter.accountGroups.some((g) => g === 'income' || g === 'expense')
      ? filter.accountGroups.filter(
          (g): g is 'income' | 'expense' => g === 'income' || g === 'expense',
        )
      : null;

  const normalizedTxFilter: TransactionFilterSpec | undefined =
    filter && !isEmptyTransactionFilter(filter)
      ? {
          ...filter,
          dateFrom: undefined,
          dateTo: undefined,
          accountIds: acctIds ? Array.from(acctIds) : undefined,
          categoryIds: catIds ? Array.from(catIds) : undefined,
          accountGroups: includeTransfers
            ? filter.accountGroups?.filter((g) => g !== 'income' && g !== 'expense')
            : filter.accountGroups,
        }
      : undefined;

  const payeeFilter =
    filter?.payeeIds && filter.payeeIds.length > 0 ? new Set(filter.payeeIds) : null;
  const tagFilter = filter?.tagIds && filter.tagIds.length > 0 ? new Set(filter.tagIds) : null;

  const directByAccount = new Map<string, Rational[]>();
  const transferByAccount = new Map<string, Rational[]>();
  const ensureRow = (map: Map<string, Rational[]>, id: string): Rational[] => {
    let row = map.get(id);
    if (!row) {
      row = Array.from({ length: colCount }, () => ZERO_RATIONAL);
      map.set(id, row);
    }
    return row;
  };

  const slice = sliceTransactionsByDateRange(
    getLedgerIndex(state).sortedTransactions,
    startDate,
    endDate,
  );
  for (const tx of slice) {
    if (normalizedTxFilter && !matchesTransactionFilter(state, tx, normalizedTxFilter)) continue;
    const colIdx = findBucketIndex(buckets, tx.postDate);
    if (colIdx < 0) continue;

    const txHasSplitPayees = Boolean(
      payeeFilter && tx.splits.some((s) => s.payeeId && payeeFilter.has(s.payeeId)),
    );
    const txHasSplitTags = Boolean(
      tagFilter && tx.splits.some((s) => s.tagIds.some((t) => tagFilter.has(t))),
    );

    for (const split of tx.splits) {
      const acct = state.accounts[split.accountId];
      if (!acct) continue;
      const grp = accountGroupForType(acct.type);
      if (payeeFilter && txHasSplitPayees && split.payeeId && !payeeFilter.has(split.payeeId)) {
        continue;
      }
      if (
        tagFilter &&
        txHasSplitTags &&
        split.tagIds.length > 0 &&
        !split.tagIds.some((t) => tagFilter.has(t))
      ) {
        continue;
      }

      if (grp === 'income' || grp === 'expense') {
        if (catIds && !catIds.has(acct.id)) continue;
        if (catGroups && !catGroups.includes(grp)) continue;
        const rawAmt = convertCurrency
          ? convertCommodityAmount(state, split.value, tx.commodity, baseId, tx.postDate)
          : split.shares;
        const signed =
          grp === 'income' ? negRational(rawAmt) : negateExpenses ? negRational(rawAmt) : rawAmt;
        const row = ensureRow(directByAccount, acct.id);
        row[colIdx] = addRational(row[colIdx], signed);
      } else if (includeTransfers && (grp === 'asset' || grp === 'liability')) {
        const hasCatSplit = tx.splits.some((s) => {
          const a = state.accounts[s.accountId];
          return a ? isCategoryAccountType(a.type) : false;
        });
        if (hasCatSplit) continue;
        if (acctIds && acctIds.has(acct.id)) continue;
        const rawAmt = convertCurrency
          ? convertCommodityAmount(state, split.value, tx.commodity, baseId, tx.postDate)
          : split.shares;
        const signed = acctIds ? negRational(rawAmt) : rawAmt;
        const row = ensureRow(transferByAccount, acct.id);
        row[colIdx] = addRational(row[colIdx], signed);
      }
    }
  }

  const eligibleCatIds = new Set<string>();
  for (const acct of Object.values(state.accounts)) {
    if (isStandardRootAccountId(acct.id) || !isCategoryAccountType(acct.type)) continue;
    const grp = accountGroupForType(acct.type) as 'income' | 'expense';
    if (catIds && !catIds.has(acct.id)) continue;
    if (catGroups && !catGroups.includes(grp)) continue;
    eligibleCatIds.add(acct.id);
  }

  const sections: PivotSection[] = [];
  const incSection = buildPivotGroupSection({
    state,
    group: 'income',
    key: 'income',
    title: 'Income',
    totalLabel: 'Total Income',
    invertedInGrandTotal: false,
    colCount,
    directByAccount,
    eligibleIds: eligibleCatIds,
    unpricedIds: new Set(),
    convertCurrency,
    detailLevel,
    showRowTotals,
    includeUnused,
  });
  if (incSection) sections.push(incSection);

  const expSection = buildPivotGroupSection({
    state,
    group: 'expense',
    key: 'expense',
    title: 'Expenses',
    totalLabel: 'Total Expenses',
    invertedInGrandTotal: !negateExpenses,
    colCount,
    directByAccount,
    eligibleIds: eligibleCatIds,
    unpricedIds: new Set(),
    convertCurrency,
    detailLevel,
    showRowTotals,
    includeUnused,
  });
  if (expSection) sections.push(expSection);

  if (includeTransfers && transferByAccount.size > 0) {
    const xferRows: PivotRow[] = Array.from(transferByAccount.entries())
      .filter(([, cells]) => cells.some((c) => c.num !== 0n))
      .sort(([a], [b]) =>
        (state.accounts[a]?.name ?? a).localeCompare(state.accounts[b]?.name ?? b),
      )
      .map(([acctId, cells]) => ({
        kind: 'item' as const,
        id: `xfer:${acctId}`,
        accountId: acctId,
        label: state.accounts[acctId]?.name ?? acctId,
        fullPath: formatAccountPath(state.accounts, acctId),
        depth: 0,
        commodityId: convertCurrency ? baseId : (state.accounts[acctId]?.currencyId ?? baseId),
        cells,
        rowTotal: showRowTotals ? sumNullableRationals(cells) : null,
      }));
    if (xferRows.length > 0) {
      const sectionTotals = Array.from({ length: colCount }, (_, idx) => {
        let sum = ZERO_RATIONAL;
        for (const r of xferRows)
          sum = addRational(sum, r.cells[colIdxOrZero(idx)] ?? ZERO_RATIONAL);
        return sum;
      });
      sections.push({
        key: 'transfer',
        title: 'Transfers',
        totalLabel: 'Total Transfers',
        invertedInGrandTotal: false,
        commodityId: baseId,
        rows: detailLevel === 'groups' || detailLevel === 'total' ? [] : xferRows,
        sectionTotals,
        sectionRowTotal: showRowTotals ? sumNullableRationals(sectionTotals) : null,
      });
    }
  }

  const { grandTotals, grandRowTotal } = combinePivotGrandTotals(
    sections,
    colCount,
    convertCurrency,
    showRowTotals,
  );

  return {
    mode: 'income-expense',
    baseCurrencyId: baseId,
    convertCurrency,
    detailLevel,
    showRowTotals,
    showColumnTotals,
    negateExpenses,
    columns,
    sections,
    grandTotalLabel: 'Grand Total',
    grandTotals,
    grandRowTotal,
    hasUnpricedValues: false,
  };
}

function colIdxOrZero(idx: number): number {
  return idx;
}

export function computeNetWorthPivot(
  state: LedgerState,
  startDate: IsoDate,
  endDate: IsoDate,
  options?: PivotReportOptions,
): PivotReportGrid {
  const interval = options?.interval ?? 'month';
  const fiscalStartMonth = options?.fiscalStartMonth ?? 1;
  const detailLevel = options?.detailLevel ?? 'all';
  const showRowTotals = options?.showRowTotals ?? false;
  const showColumnTotals = options?.showColumnTotals ?? true;
  const includeUnused = options?.includeUnused ?? false;
  const convertCurrency = options?.convertCurrency ?? true;
  const filter = options?.filter;
  const baseId = state.fileMeta.baseCurrencyId;

  const buckets = buildPeriodBuckets(startDate, endDate, interval, fiscalStartMonth);
  const columns: PivotColumn[] = buckets.map((b) => ({
    key: b.endDate,
    label: b.label,
    startDate: b.startDate,
    endDate: b.endDate,
  }));
  const colCount = columns.length;

  const { acctIds } = splitAccountAndCategoryFilterIds(state, filter);
  const acctGroups: readonly AccountType[] | null =
    filter?.accountGroups && filter.accountGroups.length > 0 ? filter.accountGroups : null;

  const hasExplicitStockChild = new Set<string>();
  if (acctIds) {
    for (const id of acctIds) {
      const a = state.accounts[id];
      if (a?.type === 'stock' && a.parentId) hasExplicitStockChild.add(a.parentId);
    }
  }

  const eligibleIds = new Set<string>();
  for (const acct of Object.values(state.accounts)) {
    if (isStandardRootAccountId(acct.id)) continue;
    const grp = accountGroupForType(acct.type);
    if (grp !== 'asset' && grp !== 'liability') continue;
    const matchesId =
      !acctIds ||
      acctIds.has(acct.id) ||
      (acct.type === 'stock' &&
        Boolean(acct.parentId) &&
        acctIds.has(acct.parentId!) &&
        !hasExplicitStockChild.has(acct.parentId!));
    if (!matchesId) continue;
    if (acctGroups && !matchesAccountGroupFilter(acct.type, acctGroups)) continue;
    eligibleIds.add(acct.id);
  }

  const directByAccount = new Map<string, Rational[]>();
  const unpricedIds = new Set<string>();
  for (let colIdx = 0; colIdx < colCount; colIdx++) {
    const snap = computeAccountBalances(state, columns[colIdx].endDate);
    for (const id of eligibleIds) {
      const bal = snap.byAccount[id];
      if (!bal) continue;
      const acct = state.accounts[id]!;
      const grp = accountGroupForType(acct.type);
      const raw = convertCurrency ? bal.baseTotal : bal.nativeTotal;
      const signed = grp === 'liability' ? negRational(raw) : raw;
      let row = directByAccount.get(id);
      if (!row) {
        row = Array.from({ length: colCount }, () => ZERO_RATIONAL);
        directByAccount.set(id, row);
      }
      row[colIdx] = signed;
      if (convertCurrency && bal.unpriced) unpricedIds.add(id);
    }
  }

  const sections: PivotSection[] = [];
  const assetSection = buildPivotGroupSection({
    state,
    group: 'asset',
    key: 'asset',
    title: 'Assets',
    totalLabel: 'Total Assets',
    invertedInGrandTotal: false,
    colCount,
    directByAccount,
    eligibleIds,
    unpricedIds,
    convertCurrency,
    detailLevel,
    showRowTotals,
    includeUnused,
  });
  if (assetSection) sections.push(assetSection);

  const liabilitySection = buildPivotGroupSection({
    state,
    group: 'liability',
    key: 'liability',
    title: 'Liabilities',
    totalLabel: 'Total Liabilities',
    invertedInGrandTotal: true,
    colCount,
    directByAccount,
    eligibleIds,
    unpricedIds,
    convertCurrency,
    detailLevel,
    showRowTotals,
    includeUnused,
  });
  if (liabilitySection) sections.push(liabilitySection);

  const { grandTotals, grandRowTotal } = combinePivotGrandTotals(
    sections,
    colCount,
    convertCurrency,
    showRowTotals,
  );

  return {
    mode: 'net-worth',
    baseCurrencyId: baseId,
    convertCurrency,
    detailLevel,
    showRowTotals,
    showColumnTotals,
    negateExpenses: false,
    columns,
    sections,
    grandTotalLabel: 'Net Worth',
    grandTotals,
    grandRowTotal,
    hasUnpricedValues: unpricedIds.size > 0,
  };
}
