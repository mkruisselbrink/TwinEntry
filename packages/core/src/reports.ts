// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure financial reporting & portfolio holdings engine supporting Net Worth timelines,
 * Income vs. Expense period bucketing, Category/Payee/Tag breakdowns, and Investment
 * returns backed by `LedgerIndex` binary-searched date ranges.
 */

import { computeAccountBalances } from './balances.js';
import {
  addMonthsIso,
  compareIsoDates,
  endOfMonthIso,
  endOfYearIso,
  parseIsoDateParts,
  startOfMonthIso,
  startOfYearIso,
  type IsoDate,
} from './calendar.js';
import {
  accountGroupForType,
  type LedgerState,
  type ReportInterval,
  type TransactionFilterSpec,
} from './entities.js';
import { getLedgerIndex, sliceTransactionsByDateRange } from './index-cache.js';
import { formatAccountPath } from './lookup.js';
import {
  convertCommodityAmount,
  convertCommodityAmountWithStatus,
  findExchangeRate,
} from './prices.js';
import {
  ZERO_RATIONAL,
  absRational,
  addRational,
  mulRational,
  negRational,
  subRational,
  type Rational,
} from './rational.js';
import {
  isEmptyTransactionFilter,
  matchesAccountGroupFilter,
  matchesTransactionFilter,
} from './transaction-filter.js';

export interface LedgerDateBounds {
  readonly earliestDate: IsoDate;
  readonly latestDate: IsoDate;
}

export function getLedgerDateBounds(
  state: LedgerState,
  fallbackDate: IsoDate
): LedgerDateBounds {
  const { sortedTransactions } = getLedgerIndex(state);
  if (sortedTransactions.length === 0) {
    return { earliestDate: fallbackDate, latestDate: fallbackDate };
  }
  const earliestDate = sortedTransactions[0].postDate;
  const lastTxDate = sortedTransactions[sortedTransactions.length - 1].postDate;
  const latestDate =
    compareIsoDates(earliestDate, fallbackDate) <= 0 ? fallbackDate : lastTxDate;
  return { earliestDate, latestDate };
}

export function resolveAutoReportInterval(
  startDate: IsoDate,
  endDate: IsoDate,
  reportKind: 'net-worth' | 'income-expense' = 'income-expense'
): ReportInterval {
  const s = parseIsoDateParts(startDate);
  const e = parseIsoDateParts(endDate);
  if (!s || !e) return 'month';
  const totalMonths = (e.year - s.year) * 12 + (e.month - s.month) + 1;
  if (reportKind === 'net-worth') {
    if (totalMonths <= 48) return 'month';
    if (totalMonths <= 144) return 'quarter';
    return 'year';
  }
  if (totalMonths <= 24) return 'month';
  if (totalMonths <= 72) return 'quarter';
  return 'year';
}

export interface PeriodBucket {
  readonly label: string;
  readonly startDate: IsoDate;
  readonly endDate: IsoDate;
}

function formatFiscalYearLabel(startYear: number, fiscalStartMonth: number): string {
  if (fiscalStartMonth === 1) {
    return `${startYear}`;
  }
  const endYearShort = String((startYear + 1) % 100).padStart(2, '0');
  return `FY ${startYear}–${endYearShort}`;
}

export function fiscalYearStartForDate(
  date: IsoDate,
  fiscalStartMonth: number = 1
): IsoDate {
  const m = Math.min(12, Math.max(1, Math.trunc(fiscalStartMonth) || 1));
  if (m === 1) return startOfYearIso(date);
  const p = parseIsoDateParts(date);
  if (!p) return date;
  const startYear = p.month >= m ? p.year : p.year - 1;
  return `${String(startYear).padStart(4, '0')}-${String(m).padStart(2, '0')}-01`;
}

export function buildPeriodBuckets(
  startDate: IsoDate,
  endDate: IsoDate,
  interval: ReportInterval,
  fiscalStartMonth: number = 1
): PeriodBucket[] {
  const buckets: PeriodBucket[] = [];
  if (compareIsoDates(startDate, endDate) > 0) return buckets;
  const fyMonth = Math.min(12, Math.max(1, Math.trunc(fiscalStartMonth) || 1));

  let cursor =
    interval === 'year'
      ? fiscalYearStartForDate(startDate, fyMonth)
      : interval === 'quarter'
        ? (() => {
            const p = parseIsoDateParts(startDate)!;
            const offsetFromFy = (p.month - fyMonth + 12) % 12;
            const qOffset = offsetFromFy - (offsetFromFy % 3);
            return addMonthsIso(
              `${String(p.year).padStart(4, '0')}-${String(p.month).padStart(2, '0')}-01`,
              -(offsetFromFy - qOffset),
              1
            );
          })()
        : startOfMonthIso(startDate);

  let guard = 0;
  while (compareIsoDates(cursor, endDate) <= 0 && guard++ < 1200) {
    const p = parseIsoDateParts(cursor)!;
    let bucketEnd: IsoDate;
    let label: string;
    let nextCursor: IsoDate;

    if (interval === 'year') {
      bucketEnd =
        fyMonth === 1
          ? endOfYearIso(cursor)
          : endOfMonthIso(addMonthsIso(cursor, 11, 1));
      label = formatFiscalYearLabel(p.year, fyMonth);
      nextCursor = addMonthsIso(cursor, 12, 1);
    } else if (interval === 'quarter') {
      bucketEnd = endOfMonthIso(addMonthsIso(cursor, 2, 1));
      if (fyMonth === 1) {
        const q = Math.floor((p.month - 1) / 3) + 1;
        label = `${p.year} Q${q}`;
      } else {
        const fyStart = parseIsoDateParts(fiscalYearStartForDate(cursor, fyMonth))!;
        const fq = Math.floor(((p.month - fyMonth + 12) % 12) / 3) + 1;
        const endShort = String((fyStart.year + 1) % 100).padStart(2, '0');
        label = `FY${String(fyStart.year % 100).padStart(2, '0')}–${endShort} Q${fq}`;
      }
      nextCursor = addMonthsIso(cursor, 3, 1);
    } else {
      bucketEnd = endOfMonthIso(cursor);
      label = `${p.year}-${String(p.month).padStart(2, '0')}`;
      nextCursor = addMonthsIso(cursor, 1, 1);
    }

    const clippedStart = compareIsoDates(cursor, startDate) < 0 ? startDate : cursor;
    const clippedEnd = compareIsoDates(bucketEnd, endDate) > 0 ? endDate : bucketEnd;
    buckets.push({ label, startDate: clippedStart, endDate: clippedEnd });
    cursor = nextCursor;
  }

  return buckets;
}

export interface NetWorthPoint {
  readonly label: string;
  readonly asOfDate: IsoDate;
  readonly assets: Rational;
  readonly liabilities: Rational;
  readonly netWorth: Rational;
}

export function computeNetWorthTimeline(
  state: LedgerState,
  startDate: IsoDate,
  endDate: IsoDate,
  interval: ReportInterval = 'month',
  fiscalStartMonth: number = 1,
  filter?: TransactionFilterSpec
): NetWorthPoint[] {
  const buckets = buildPeriodBuckets(startDate, endDate, interval, fiscalStartMonth);
  const acctFilter =
    filter?.accountIds && filter.accountIds.length > 0 ? new Set(filter.accountIds) : null;
  const acctGroups =
    filter?.accountGroups && filter.accountGroups.length > 0 ? filter.accountGroups : null;
  return buckets.map((b) => {
    const snap = computeAccountBalances(state, b.endDate);
    if (!acctFilter && !acctGroups) {
      return {
        label: b.label,
        asOfDate: b.endDate,
        assets: snap.totalAssets,
        liabilities: snap.totalLiabilities,
        netWorth: snap.netWorth,
      };
    }
    let assets = ZERO_RATIONAL;
    let liabilities = ZERO_RATIONAL;
    for (const [acctId, bal] of Object.entries(snap.byAccount)) {
      if (acctFilter && !acctFilter.has(acctId)) continue;
      const acct = state.accounts[acctId];
      if (!acct) continue;
      if (acctGroups && !matchesAccountGroupFilter(acct.type, acctGroups)) continue;
      const grp = accountGroupForType(acct.type);
      if (grp === 'asset') {
        assets = addRational(assets, bal.baseTotal);
      } else if (grp === 'liability') {
        liabilities = addRational(liabilities, negRational(bal.baseTotal));
      }
    }
    return {
      label: b.label,
      asOfDate: b.endDate,
      assets,
      liabilities,
      netWorth: subRational(assets, liabilities),
    };
  });
}

export interface IncomeExpenseBucketRow {
  readonly label: string;
  readonly startDate: IsoDate;
  readonly endDate: IsoDate;
  readonly income: Rational;
  readonly expense: Rational;
  readonly netSavings: Rational;
}

export function computeIncomeExpenseByPeriod(
  state: LedgerState,
  startDate: IsoDate,
  endDate: IsoDate,
  interval: ReportInterval = 'month',
  fiscalStartMonth: number = 1,
  filter?: TransactionFilterSpec
): IncomeExpenseBucketRow[] {
  const buckets = buildPeriodBuckets(startDate, endDate, interval, fiscalStartMonth);
  const baseId = state.fileMeta.baseCurrencyId;
  const { sortedTransactions } = getLedgerIndex(state);
  const activeFilter =
    filter && !isEmptyTransactionFilter(filter)
      ? { ...filter, dateFrom: undefined, dateTo: undefined }
      : null;
  const catFilter =
    activeFilter?.categoryIds && activeFilter.categoryIds.length > 0
      ? new Set(activeFilter.categoryIds)
      : null;
  const catGroups =
    activeFilter?.accountGroups &&
    activeFilter.accountGroups.some((g) => g === 'income' || g === 'expense')
      ? activeFilter.accountGroups.filter((g) => g === 'income' || g === 'expense')
      : null;

  return buckets.map((bucket) => {
    let income = ZERO_RATIONAL;
    let expense = ZERO_RATIONAL;
    const slice = sliceTransactionsByDateRange(
      sortedTransactions,
      bucket.startDate,
      bucket.endDate
    );

    for (const tx of slice) {
      if (activeFilter && !matchesTransactionFilter(state, tx, activeFilter)) continue;
      for (const sp of tx.splits) {
        const acct = state.accounts[sp.accountId];
        if (!acct) continue;
        const group = accountGroupForType(acct.type);
        if (group !== 'income' && group !== 'expense') continue;
        if (catFilter && !catFilter.has(acct.id)) continue;
        if (catGroups && !catGroups.includes(group)) continue;

        const baseVal = convertCommodityAmount(
          state,
          sp.value,
          tx.commodity,
          baseId,
          tx.postDate
        );
        if (group === 'income') {
          income = addRational(income, negRational(baseVal));
        } else {
          expense = addRational(expense, baseVal);
        }
      }
    }

    return {
      label: bucket.label,
      startDate: bucket.startDate,
      endDate: bucket.endDate,
      income,
      expense,
      netSavings: subRational(income, expense),
    };
  });
}

export interface CategoryBreakdownRow {
  readonly categoryId: string;
  readonly categoryPath: string;
  readonly group: 'income' | 'expense';
  readonly total: Rational;
  readonly transactionCount: number;
}

export function computeCategoryBreakdown(
  state: LedgerState,
  startDate: IsoDate,
  endDate: IsoDate,
  filter?: TransactionFilterSpec
): {
  readonly baseCurrencyId: string;
  readonly totalIncome: Rational;
  readonly totalExpense: Rational;
  readonly rows: readonly CategoryBreakdownRow[];
} {
  const baseId = state.fileMeta.baseCurrencyId;
  const sums = new Map<string, Rational>();
  const counts = new Map<string, number>();
  const slice = sliceTransactionsByDateRange(
    getLedgerIndex(state).sortedTransactions,
    startDate,
    endDate
  );
  const activeFilter =
    filter && !isEmptyTransactionFilter(filter)
      ? { ...filter, dateFrom: undefined, dateTo: undefined }
      : null;
  const catFilter =
    activeFilter?.categoryIds && activeFilter.categoryIds.length > 0
      ? new Set(activeFilter.categoryIds)
      : null;
  const catGroups =
    activeFilter?.accountGroups &&
    activeFilter.accountGroups.some((g) => g === 'income' || g === 'expense')
      ? activeFilter.accountGroups.filter((g) => g === 'income' || g === 'expense')
      : null;

  for (const tx of slice) {
    if (activeFilter && !matchesTransactionFilter(state, tx, activeFilter)) continue;
    const seenCat = new Set<string>();
    for (const sp of tx.splits) {
      const acct = state.accounts[sp.accountId];
      if (!acct) continue;
      const group = accountGroupForType(acct.type);
      if (group !== 'income' && group !== 'expense') continue;
      if (catFilter && !catFilter.has(acct.id)) continue;
      if (catGroups && !catGroups.includes(group)) continue;

      const baseVal = convertCommodityAmount(
        state,
        sp.value,
        tx.commodity,
        baseId,
        tx.postDate
      );
      const displayVal = group === 'income' ? negRational(baseVal) : baseVal;
      sums.set(acct.id, addRational(sums.get(acct.id) ?? ZERO_RATIONAL, displayVal));
      if (!seenCat.has(acct.id)) {
        seenCat.add(acct.id);
        counts.set(acct.id, (counts.get(acct.id) ?? 0) + 1);
      }
    }
  }

  const rows: CategoryBreakdownRow[] = [];
  let totalIncome = ZERO_RATIONAL;
  let totalExpense = ZERO_RATIONAL;

  for (const [catId, total] of sums.entries()) {
    if (total.num === 0n) continue;
    const acct = state.accounts[catId]!;
    const group = accountGroupForType(acct.type) as 'income' | 'expense';
    if (group === 'income') {
      totalIncome = addRational(totalIncome, total);
    } else {
      totalExpense = addRational(totalExpense, total);
    }
    rows.push({
      categoryId: catId,
      categoryPath: formatAccountPath(state.accounts, catId),
      group,
      total,
      transactionCount: counts.get(catId) ?? 0,
    });
  }

  rows.sort((a, b) => {
    const absA = absRational(a.total);
    const absB = absRational(b.total);
    const lhs = absB.num * absA.denom;
    const rhs = absA.num * absB.denom;
    if (lhs !== rhs) return lhs > rhs ? 1 : -1;
    return a.categoryPath.localeCompare(b.categoryPath);
  });

  return { baseCurrencyId: baseId, totalIncome, totalExpense, rows };
}

export interface EntitySummaryRow {
  readonly entityId: string;
  readonly name: string;
  readonly netOutflow: Rational;
  readonly transactionCount: number;
}

export function computePayeeSummary(
  state: LedgerState,
  startDate: IsoDate,
  endDate: IsoDate,
  filter?: TransactionFilterSpec
): EntitySummaryRow[] {
  const baseId = state.fileMeta.baseCurrencyId;
  const sums = new Map<string, Rational>();
  const counts = new Map<string, number>();
  const slice = sliceTransactionsByDateRange(
    getLedgerIndex(state).sortedTransactions,
    startDate,
    endDate
  );
  const activeFilter =
    filter && !isEmptyTransactionFilter(filter)
      ? { ...filter, dateFrom: undefined, dateTo: undefined }
      : null;
  const catFilter =
    activeFilter?.categoryIds && activeFilter.categoryIds.length > 0
      ? new Set(activeFilter.categoryIds)
      : null;

  for (const tx of slice) {
    if (activeFilter && !matchesTransactionFilter(state, tx, activeFilter)) continue;
    const seenPayees = new Set<string>();
    for (const sp of tx.splits) {
      const acct = state.accounts[sp.accountId];
      if (!acct) continue;
      const group = accountGroupForType(acct.type);
      if (group !== 'income' && group !== 'expense') continue;
      if (catFilter && !catFilter.has(acct.id)) continue;

      const payeeId =
        sp.payeeId || tx.splits.find((cand) => Boolean(cand.payeeId))?.payeeId || '';
      if (!payeeId) continue;

      const baseVal = convertCommodityAmount(
        state,
        sp.value,
        tx.commodity,
        baseId,
        tx.postDate
      );
      sums.set(payeeId, addRational(sums.get(payeeId) ?? ZERO_RATIONAL, baseVal));
      if (!seenPayees.has(payeeId)) {
        seenPayees.add(payeeId);
        counts.set(payeeId, (counts.get(payeeId) ?? 0) + 1);
      }
    }
  }

  return Array.from(sums.entries())
    .filter(([, total]) => total.num !== 0n)
    .map(([payeeId, netOutflow]) => ({
      entityId: payeeId,
      name: state.payees[payeeId]?.name ?? payeeId,
      netOutflow,
      transactionCount: counts.get(payeeId) ?? 0,
    }))
    .sort((a, b) => {
      const absA = absRational(a.netOutflow);
      const absB = absRational(b.netOutflow);
      const lhs = absB.num * absA.denom;
      const rhs = absA.num * absB.denom;
      return lhs !== rhs ? (lhs > rhs ? 1 : -1) : a.name.localeCompare(b.name);
    });
}

export function computeTagSummary(
  state: LedgerState,
  startDate: IsoDate,
  endDate: IsoDate,
  filter?: TransactionFilterSpec
): EntitySummaryRow[] {
  const baseId = state.fileMeta.baseCurrencyId;
  const sums = new Map<string, Rational>();
  const counts = new Map<string, number>();
  const slice = sliceTransactionsByDateRange(
    getLedgerIndex(state).sortedTransactions,
    startDate,
    endDate
  );
  const activeFilter =
    filter && !isEmptyTransactionFilter(filter)
      ? { ...filter, dateFrom: undefined, dateTo: undefined }
      : null;
  const catFilter =
    activeFilter?.categoryIds && activeFilter.categoryIds.length > 0
      ? new Set(activeFilter.categoryIds)
      : null;

  for (const tx of slice) {
    if (activeFilter && !matchesTransactionFilter(state, tx, activeFilter)) continue;
    const seenTags = new Set<string>();
    for (const sp of tx.splits) {
      const acct = state.accounts[sp.accountId];
      if (!acct) continue;
      const group = accountGroupForType(acct.type);
      if (group !== 'income' && group !== 'expense') continue;
      if (catFilter && !catFilter.has(acct.id)) continue;
      if (sp.tagIds.length === 0) continue;

      const baseVal = convertCommodityAmount(
        state,
        sp.value,
        tx.commodity,
        baseId,
        tx.postDate
      );
      for (const tagId of sp.tagIds) {
        sums.set(tagId, addRational(sums.get(tagId) ?? ZERO_RATIONAL, baseVal));
        if (!seenTags.has(tagId)) {
          seenTags.add(tagId);
          counts.set(tagId, (counts.get(tagId) ?? 0) + 1);
        }
      }
    }
  }

  return Array.from(sums.entries())
    .filter(([, total]) => total.num !== 0n)
    .map(([tagId, netOutflow]) => ({
      entityId: tagId,
      name: state.tags[tagId]?.name ?? tagId,
      netOutflow,
      transactionCount: counts.get(tagId) ?? 0,
    }))
    .sort((a, b) => {
      const absA = absRational(a.netOutflow);
      const absB = absRational(b.netOutflow);
      const lhs = absB.num * absA.denom;
      const rhs = absA.num * absB.denom;
      return lhs !== rhs ? (lhs > rhs ? 1 : -1) : a.name.localeCompare(b.name);
    });
}

export interface InvestmentHoldingRow {
  readonly stockAccountId: string;
  readonly investmentParentId: string;
  readonly securityId: string;
  readonly symbol: string;
  readonly name: string;
  readonly tradingCurrency: string;
  readonly shares: Rational;
  readonly latestPrice: Rational;
  readonly unpriced: boolean;
  readonly marketValueTrading: Rational;
  readonly marketValueBase: Rational;
  readonly netInvestedTrading: Rational;
  readonly dividendsTrading: Rational;
  readonly unrealizedGainTrading: Rational;
  readonly unrealizedGainBase: Rational;
  readonly totalReturnTrading: Rational;
  readonly totalReturnBase: Rational;
}

export function computeInvestmentHoldings(
  state: LedgerState,
  investmentAccountId?: string,
  asOfDate?: IsoDate
): InvestmentHoldingRow[] {
  const stockAccounts = Object.values(state.accounts).filter(
    (a) =>
      a.type === 'stock' &&
      (!investmentAccountId || a.parentId === investmentAccountId)
  );
  if (stockAccounts.length === 0) return [];

  const index = getLedgerIndex(state);
  const baseId = state.fileMeta.baseCurrencyId;
  const rows: InvestmentHoldingRow[] = [];

  for (const stockAcct of stockAccounts) {
    const sec = state.securities[stockAcct.currencyId];
    const tradingCurrency = sec?.tradingCurrency ?? baseId;
    const entries = index.accountEntries.get(stockAcct.id) ?? [];

    let shares = ZERO_RATIONAL;
    let netInvestedTrading = ZERO_RATIONAL;
    let dividendsTrading = ZERO_RATIONAL;

    for (const { transaction: tx, split: stockSplit } of entries) {
      if (asOfDate && tx.postDate > asOfDate) break;

      if (stockSplit.action === 'split-shares') {
        shares = mulRational(shares, stockSplit.shares);
        continue;
      }

      shares = addRational(shares, stockSplit.shares);

      const valInTrading = convertCommodityAmount(
        state,
        stockSplit.value,
        tx.commodity,
        tradingCurrency,
        tx.postDate
      );

      if (stockSplit.action === 'dividend' || stockSplit.action === 'yield') {
        const incomeSplits = tx.splits.filter((s) => {
          const a = state.accounts[s.accountId];
          return a && accountGroupForType(a.type) === 'income';
        });
        for (const inc of incomeSplits) {
          const divVal = convertCommodityAmount(
            state,
            negRational(inc.value),
            tx.commodity,
            tradingCurrency,
            tx.postDate
          );
          dividendsTrading = addRational(dividendsTrading, divVal);
        }
      } else if (stockSplit.action === 'reinvest-dividend') {
        dividendsTrading = addRational(dividendsTrading, valInTrading);
        netInvestedTrading = addRational(netInvestedTrading, valInTrading);
      } else {
        netInvestedTrading = addRational(netInvestedTrading, valInTrading);
      }
    }

    const foundPrice = findExchangeRate(
      state,
      stockAcct.currencyId,
      tradingCurrency,
      asOfDate
    );
    const latestPrice = foundPrice ?? ZERO_RATIONAL;
    const marketValueTrading = mulRational(shares, latestPrice);
    const mvBaseResult = convertCommodityAmountWithStatus(
      state,
      marketValueTrading,
      tradingCurrency,
      baseId,
      asOfDate
    );
    const unpriced =
      shares.num !== 0n && (foundPrice === null || mvBaseResult.unpriced);

    const unrealizedGainTrading = subRational(marketValueTrading, netInvestedTrading);
    const totalReturnTrading = addRational(unrealizedGainTrading, dividendsTrading);
    const unrealizedGainBase = convertCommodityAmount(
      state,
      unrealizedGainTrading,
      tradingCurrency,
      baseId,
      asOfDate
    );
    const totalReturnBase = convertCommodityAmount(
      state,
      totalReturnTrading,
      tradingCurrency,
      baseId,
      asOfDate
    );

    rows.push({
      stockAccountId: stockAcct.id,
      investmentParentId: stockAcct.parentId ?? '',
      securityId: stockAcct.currencyId,
      symbol: sec?.symbol ?? stockAcct.currencyId,
      name: sec?.name ?? stockAcct.name,
      tradingCurrency,
      shares,
      latestPrice,
      unpriced,
      marketValueTrading,
      marketValueBase: mvBaseResult.value,
      netInvestedTrading,
      dividendsTrading,
      unrealizedGainTrading,
      unrealizedGainBase,
      totalReturnTrading,
      totalReturnBase,
    });
  }

  return rows;
}
