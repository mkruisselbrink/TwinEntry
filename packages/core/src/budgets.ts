// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure budgeting & Budget-vs.-Actual engine using exact `Rational` arithmetic.
 *
 * Supports any 12-month start date (`YYYY-MM-01`, e.g. Jan 1 calendar year or
 * Jul 1 PTA/nonprofit fiscal year), KMyMoney-compatible allocation levels
 * (`monthly`, `yearly`, `month-by-month`), `includeSubaccounts` rollup without
 * double-counting, multi-currency conversion to `baseCurrencyId`, cloning, and
 * seeding from prior-year actuals.
 */

import {
  addMonthsIso,
  compareIsoDates,
  endOfMonthIso,
  startOfMonthIso,
  type IsoDate,
} from './calendar.js';
import {
  accountGroupForType,
  isStandardRootAccountId,
  type Account,
  type Budget,
  type BudgetAccountAllocation,
  type LedgerState,
} from './entities.js';
import { getLedgerIndex, sliceTransactionsByDateRange } from './index-cache.js';
import { formatAccountPath } from './lookup.js';
import { convertCommodityAmount } from './prices.js';
import {
  ZERO_RATIONAL,
  addRational,
  cmpRational,
  divRational,
  isZeroRational,
  mulRational,
  negRational,
  quantizeRational,
  rational,
  rationalToApproxNumber,
  subRational,
  type Rational,
} from './rational.js';

const TWELVE = rational(12n, 1n);

/** Returns the 12 `YYYY-MM-01` month-start dates covered by a budget starting at `budgetStart`. */
export function budgetMonthStarts(budgetStart: IsoDate): IsoDate[] {
  const first = startOfMonthIso(budgetStart);
  const months: IsoDate[] = [];
  for (let i = 0; i < 12; i++) {
    months.push(addMonthsIso(first, i, 1));
  }
  return months;
}

/** Returns the inclusive end date (`YYYY-MM-DD`, end of the 12th month) of a budget. */
export function budgetEndDate(budgetStart: IsoDate): IsoDate {
  const first = startOfMonthIso(budgetStart);
  return endOfMonthIso(addMonthsIso(first, 11, 1));
}

/**
 * Computes the exact budgeted amount for a single month (`monthStart`, `YYYY-MM-01`)
 * given an allocation and the budget's start date.
 */
export function monthlyBudgetAmountForAllocation(
  allocation: BudgetAccountAllocation,
  budgetStart: IsoDate,
  monthStart: IsoDate
): Rational {
  const normalizedStart = startOfMonthIso(budgetStart);
  const normalizedMonth = startOfMonthIso(monthStart);

  if (allocation.level === 'monthly') {
    return (
      allocation.periods[normalizedStart] ??
      Object.values(allocation.periods)[0] ??
      ZERO_RATIONAL
    );
  }

  if (allocation.level === 'yearly') {
    const annual =
      allocation.periods[normalizedStart] ??
      Object.values(allocation.periods)[0] ??
      ZERO_RATIONAL;
    return divRational(annual, TWELVE);
  }

  // month-by-month
  return allocation.periods[normalizedMonth] ?? ZERO_RATIONAL;
}

/** Computes the exact 12-month annual budgeted total for an allocation. */
export function annualBudgetAmountForAllocation(
  allocation: BudgetAccountAllocation,
  budgetStart: IsoDate
): Rational {
  const normalizedStart = startOfMonthIso(budgetStart);
  if (allocation.level === 'monthly') {
    const monthly =
      allocation.periods[normalizedStart] ??
      Object.values(allocation.periods)[0] ??
      ZERO_RATIONAL;
    return mulRational(monthly, TWELVE);
  }
  if (allocation.level === 'yearly') {
    return (
      allocation.periods[normalizedStart] ??
      Object.values(allocation.periods)[0] ??
      ZERO_RATIONAL
    );
  }
  let total = ZERO_RATIONAL;
  for (const m of budgetMonthStarts(normalizedStart)) {
    total = addRational(total, allocation.periods[m] ?? ZERO_RATIONAL);
  }
  return total;
}

/** Computes the budgeted amount summed across an inclusive range of 0-based month indices `[startIdx, endIdx]`. */
function rangeBudgetAmountForAllocation(
  allocation: BudgetAccountAllocation,
  budgetStart: IsoDate,
  months: readonly IsoDate[],
  startIdx: number,
  endIdx: number
): Rational {
  if (startIdx > endIdx) return ZERO_RATIONAL;
  if (startIdx === 0 && endIdx === 11) {
    return annualBudgetAmountForAllocation(allocation, budgetStart);
  }
  let total = ZERO_RATIONAL;
  for (let i = startIdx; i <= endIdx; i++) {
    total = addRational(
      total,
      monthlyBudgetAmountForAllocation(allocation, budgetStart, months[i])
    );
  }
  return total;
}

export type BudgetPeriodSelection =
  | { readonly mode: 'full-year' }
  | { readonly mode: 'ytd'; readonly asOfDate: IsoDate }
  | { readonly mode: 'month'; readonly monthIndex: number };

export interface ComputeBudgetVsActualOptions {
  readonly period?: BudgetPeriodSelection;
  /** Reference date used for YTD calculations (defaults to the budget end date). */
  readonly asOfDate?: IsoDate;
  /** Include active Income/Expense categories that have actuals but no budget allocation (default: true). */
  readonly includeUnbudgeted?: boolean;
}

export interface BudgetVsActualRow {
  readonly accountId: string;
  readonly accountName: string;
  readonly accountPath: string;
  readonly group: 'income' | 'expense';
  readonly depth: number;
  readonly hasAllocation: boolean;
  readonly includeSubaccounts: boolean;
  readonly annualBudget: Rational;
  readonly periodBudget: Rational;
  readonly periodActual: Rational;
  /** Favorable variance: `actual - budget` for income, `budget - actual` for expense. */
  readonly periodVariance: Rational;
  readonly ytdBudget: Rational;
  readonly ytdActual: Rational;
  readonly ytdVariance: Rational;
  /** `periodActual / periodBudget` (0..∞), or `null` when `periodBudget` is 0. */
  readonly percentUsed: number | null;
  readonly isOverBudget: boolean;
  readonly isUnbudgeted: boolean;
}

export interface BudgetVsActualTotals {
  readonly annualBudget: Rational;
  readonly periodBudget: Rational;
  readonly periodActual: Rational;
  readonly periodVariance: Rational;
  readonly ytdBudget: Rational;
  readonly ytdActual: Rational;
  readonly ytdVariance: Rational;
}

export interface BudgetVsActualReport {
  readonly budgetId: string;
  readonly budgetName: string;
  readonly budgetStart: IsoDate;
  readonly budgetEnd: IsoDate;
  readonly periodStart: IsoDate;
  readonly periodEnd: IsoDate;
  readonly ytdStart: IsoDate;
  readonly ytdEnd: IsoDate;
  readonly currencyId: string;
  readonly incomeRows: readonly BudgetVsActualRow[];
  readonly expenseRows: readonly BudgetVsActualRow[];
  readonly incomeTotals: BudgetVsActualTotals;
  readonly expenseTotals: BudgetVsActualTotals;
  readonly netTotals: BudgetVsActualTotals;
}

function emptyTotals(): BudgetVsActualTotals {
  return {
    annualBudget: ZERO_RATIONAL,
    periodBudget: ZERO_RATIONAL,
    periodActual: ZERO_RATIONAL,
    periodVariance: ZERO_RATIONAL,
    ytdBudget: ZERO_RATIONAL,
    ytdActual: ZERO_RATIONAL,
    ytdVariance: ZERO_RATIONAL,
  };
}

function sumRowTotals(rows: readonly BudgetVsActualRow[]): BudgetVsActualTotals {
  let annualBudget = ZERO_RATIONAL;
  let periodBudget = ZERO_RATIONAL;
  let periodActual = ZERO_RATIONAL;
  let periodVariance = ZERO_RATIONAL;
  let ytdBudget = ZERO_RATIONAL;
  let ytdActual = ZERO_RATIONAL;
  let ytdVariance = ZERO_RATIONAL;

  for (const r of rows) {
    annualBudget = addRational(annualBudget, r.annualBudget);
    periodBudget = addRational(periodBudget, r.periodBudget);
    periodActual = addRational(periodActual, r.periodActual);
    periodVariance = addRational(periodVariance, r.periodVariance);
    ytdBudget = addRational(ytdBudget, r.ytdBudget);
    ytdActual = addRational(ytdActual, r.ytdActual);
    ytdVariance = addRational(ytdVariance, r.ytdVariance);
  }

  return {
    annualBudget,
    periodBudget,
    periodActual,
    periodVariance,
    ytdBudget,
    ytdActual,
    ytdVariance,
  };
}

function resolveMonthIndexForDate(months: readonly IsoDate[], date: IsoDate): number {
  if (compareIsoDates(date, months[0]) < 0) return -1;
  const end = endOfMonthIso(months[11]);
  if (compareIsoDates(date, end) >= 0) return 11;
  const targetMonth = startOfMonthIso(date);
  for (let i = 0; i < months.length; i++) {
    if (months[i] === targetMonth) return i;
  }
  return 11;
}

/**
 * Resolves which budget row owns an account's actuals:
 * - If the account itself has an allocation, it owns its own actuals.
 * - Otherwise, walk up `parentId` to find the nearest ancestor that has an allocation
 *   with `includeSubaccounts: true`. If found, that ancestor absorbs this account's actuals.
 * - Otherwise, returns `null` (the account is unbudgeted).
 */
function resolveBudgetOwnerAccountId(
  state: LedgerState,
  budget: Budget,
  accountId: string
): string | null {
  if (budget.allocations[accountId]) return accountId;
  let cursor: Account | undefined = state.accounts[accountId];
  let guard = 0;
  while (cursor?.parentId && guard++ < 32) {
    const parentId: string = cursor.parentId;
    const parentAlloc = budget.allocations[parentId];
    if (parentAlloc?.includeSubaccounts) {
      return parentId;
    }
    cursor = state.accounts[parentId];
  }
  return null;
}

function accountDepth(state: LedgerState, accountId: string): number {
  let depth = 0;
  let cursor = state.accounts[accountId];
  let guard = 0;
  while (cursor?.parentId && !isStandardRootAccountId(cursor.parentId) && guard++ < 32) {
    depth++;
    cursor = state.accounts[cursor.parentId];
  }
  return depth;
}

function collectActualsByAccount(
  state: LedgerState,
  startDate: IsoDate,
  endDate: IsoDate
): Map<string, Rational> {
  const actuals = new Map<string, Rational>();
  if (compareIsoDates(startDate, endDate) > 0) return actuals;

  const baseId = state.fileMeta.baseCurrencyId;
  const { sortedTransactions } = getLedgerIndex(state);
  const slice = sliceTransactionsByDateRange(sortedTransactions, startDate, endDate);

  for (const tx of slice) {
    for (const sp of tx.splits) {
      const acct = state.accounts[sp.accountId];
      if (!acct) continue;
      const group = accountGroupForType(acct.type);
      if (group !== 'income' && group !== 'expense') continue;

      const baseVal = convertCommodityAmount(
        state,
        sp.value,
        tx.commodity,
        baseId,
        tx.postDate
      );
      const signedPositive = group === 'income' ? negRational(baseVal) : baseVal;
      actuals.set(acct.id, addRational(actuals.get(acct.id) ?? ZERO_RATIONAL, signedPositive));
    }
  }
  return actuals;
}

/**
 * Computes a complete Budget vs. Actual report for the given `budgetId`.
 */
export function computeBudgetVsActual(
  state: LedgerState,
  budgetId: string,
  options: ComputeBudgetVsActualOptions = {}
): BudgetVsActualReport | null {
  const budget = state.budgets[budgetId];
  if (!budget) return null;

  const baseId = state.fileMeta.baseCurrencyId;
  const months = budgetMonthStarts(budget.startDate);
  const bStart = months[0];
  const bEnd = endOfMonthIso(months[11]);
  const includeUnbudgeted = options.includeUnbudgeted ?? true;

  const periodSel: BudgetPeriodSelection = options.period ?? { mode: 'full-year' };
  const effectiveAsOf =
    options.asOfDate ??
    (periodSel.mode === 'ytd' ? periodSel.asOfDate : bEnd);

  // Determine YTD window (clamped to budget year)
  const ytdMonthIdx = resolveMonthIndexForDate(months, effectiveAsOf);
  const ytdStart = bStart;
  const ytdEnd =
    ytdMonthIdx < 0
      ? bStart
      : compareIsoDates(effectiveAsOf, bEnd) > 0
        ? bEnd
        : effectiveAsOf;

  // Determine selected period window
  let periodStartIdx = 0;
  let periodEndIdx = 11;
  let periodStart = bStart;
  let periodEnd = bEnd;

  if (periodSel.mode === 'month') {
    const idx = Math.max(0, Math.min(11, Math.trunc(periodSel.monthIndex)));
    periodStartIdx = idx;
    periodEndIdx = idx;
    periodStart = months[idx];
    periodEnd = endOfMonthIso(months[idx]);
  } else if (periodSel.mode === 'ytd') {
    periodStartIdx = 0;
    periodEndIdx = ytdMonthIdx;
    periodStart = ytdStart;
    periodEnd = ytdEnd;
  }

  const rawPeriodActuals =
    periodEndIdx < 0
      ? new Map<string, Rational>()
      : collectActualsByAccount(state, periodStart, periodEnd);
  const rawYtdActuals =
    ytdMonthIdx < 0
      ? new Map<string, Rational>()
      : collectActualsByAccount(state, ytdStart, ytdEnd);

  // Roll up actuals to their budget owner (without double-counting)
  const periodRolled = new Map<string, Rational>();
  const ytdRolled = new Map<string, Rational>();
  const unbudgetedAccountIds = new Set<string>();

  const rollInto = (
    raw: Map<string, Rational>,
    target: Map<string, Rational>
  ): void => {
    for (const [acctId, amount] of raw) {
      if (isZeroRational(amount)) continue;
      const owner = resolveBudgetOwnerAccountId(state, budget, acctId);
      if (owner) {
        target.set(owner, addRational(target.get(owner) ?? ZERO_RATIONAL, amount));
      } else {
        target.set(acctId, addRational(target.get(acctId) ?? ZERO_RATIONAL, amount));
        unbudgetedAccountIds.add(acctId);
      }
    }
  };

  rollInto(rawPeriodActuals, periodRolled);
  rollInto(rawYtdActuals, ytdRolled);

  // Build candidate account set: all allocated accounts + optionally unbudgeted active accounts
  const rowAccountIds = new Set<string>(Object.keys(budget.allocations));
  if (includeUnbudgeted) {
    for (const id of unbudgetedAccountIds) {
      rowAccountIds.add(id);
    }
  }

  const incomeRows: BudgetVsActualRow[] = [];
  const expenseRows: BudgetVsActualRow[] = [];

  for (const acctId of rowAccountIds) {
    const acct = state.accounts[acctId];
    if (!acct) continue;
    const group = accountGroupForType(acct.type);
    if (group !== 'income' && group !== 'expense') continue;

    const alloc = budget.allocations[acctId];
    const hasAllocation = Boolean(alloc);
    const annualBudget = alloc
      ? annualBudgetAmountForAllocation(alloc, bStart)
      : ZERO_RATIONAL;
    const periodBudget = alloc
      ? rangeBudgetAmountForAllocation(alloc, bStart, months, periodStartIdx, periodEndIdx)
      : ZERO_RATIONAL;
    const ytdBudget = alloc
      ? rangeBudgetAmountForAllocation(alloc, bStart, months, 0, ytdMonthIdx)
      : ZERO_RATIONAL;

    const periodActual = periodRolled.get(acctId) ?? ZERO_RATIONAL;
    const ytdActual = ytdRolled.get(acctId) ?? ZERO_RATIONAL;

    const periodVariance =
      group === 'income'
        ? subRational(periodActual, periodBudget)
        : subRational(periodBudget, periodActual);
    const ytdVariance =
      group === 'income'
        ? subRational(ytdActual, ytdBudget)
        : subRational(ytdBudget, ytdActual);

    const percentUsed = isZeroRational(periodBudget)
      ? null
      : rationalToApproxNumber(divRational(periodActual, periodBudget));

    const isOverBudget =
      group === 'expense' &&
      !isZeroRational(periodActual) &&
      cmpRational(periodActual, periodBudget) > 0;
    const isUnbudgeted =
      !hasAllocation && (!isZeroRational(periodActual) || !isZeroRational(ytdActual));

    const row: BudgetVsActualRow = {
      accountId: acctId,
      accountName: acct.name,
      accountPath: formatAccountPath(state.accounts, acctId),
      group,
      depth: accountDepth(state, acctId),
      hasAllocation,
      includeSubaccounts: alloc?.includeSubaccounts ?? false,
      annualBudget,
      periodBudget,
      periodActual,
      periodVariance,
      ytdBudget,
      ytdActual,
      ytdVariance,
      percentUsed,
      isOverBudget,
      isUnbudgeted,
    };

    if (group === 'income') {
      incomeRows.push(row);
    } else {
      expenseRows.push(row);
    }
  }

  incomeRows.sort((a, b) => a.accountPath.localeCompare(b.accountPath));
  expenseRows.sort((a, b) => a.accountPath.localeCompare(b.accountPath));

  const incomeTotals = incomeRows.length > 0 ? sumRowTotals(incomeRows) : emptyTotals();
  const expenseTotals = expenseRows.length > 0 ? sumRowTotals(expenseRows) : emptyTotals();

  const netTotals: BudgetVsActualTotals = {
    annualBudget: subRational(incomeTotals.annualBudget, expenseTotals.annualBudget),
    periodBudget: subRational(incomeTotals.periodBudget, expenseTotals.periodBudget),
    periodActual: subRational(incomeTotals.periodActual, expenseTotals.periodActual),
    periodVariance: addRational(incomeTotals.periodVariance, expenseTotals.periodVariance),
    ytdBudget: subRational(incomeTotals.ytdBudget, expenseTotals.ytdBudget),
    ytdActual: subRational(incomeTotals.ytdActual, expenseTotals.ytdActual),
    ytdVariance: addRational(incomeTotals.ytdVariance, expenseTotals.ytdVariance),
  };

  return {
    budgetId: budget.id,
    budgetName: budget.name,
    budgetStart: bStart,
    budgetEnd: bEnd,
    periodStart,
    periodEnd,
    ytdStart,
    ytdEnd,
    currencyId: baseId,
    incomeRows,
    expenseRows,
    incomeTotals,
    expenseTotals,
    netTotals,
  };
}

/**
 * Clones an existing budget's allocations into a new 12-month start date
 * (shifting month-by-month period keys by the exact month offset).
 */
export function cloneBudgetForNewPeriod(
  source: Budget,
  newName: string,
  newStartDate: IsoDate
): Omit<Budget, 'id' | 'uuid'> {
  const oldMonths = budgetMonthStarts(source.startDate);
  const newMonths = budgetMonthStarts(newStartDate);
  const normalizedNewStart = newMonths[0];

  const allocations: Record<string, BudgetAccountAllocation> = {};
  for (const [acctId, alloc] of Object.entries(source.allocations)) {
    const newPeriods: Record<IsoDate, Rational> = {};
    if (alloc.level === 'month-by-month') {
      for (let i = 0; i < 12; i++) {
        const val = alloc.periods[oldMonths[i]];
        if (val !== undefined) {
          newPeriods[newMonths[i]] = val;
        }
      }
    } else {
      const val =
        alloc.periods[oldMonths[0]] ??
        Object.values(alloc.periods)[0] ??
        ZERO_RATIONAL;
      newPeriods[normalizedNewStart] = val;
    }

    allocations[acctId] = {
      accountId: acctId,
      level: alloc.level,
      includeSubaccounts: alloc.includeSubaccounts,
      periods: newPeriods,
    };
  }

  return {
    name: newName,
    startDate: normalizedNewStart,
    version: source.version ?? 2,
    allocations,
  };
}

/**
 * Seeds a new budget from actual Income & Expense activity recorded during a
 * source 12-month period (for example, seeding FY 2026–27 from FY 2025–26 actuals).
 *
 * Each active category is initialized with `level: 'monthly'` using its average
 * monthly actual (quantized to the base currency's smallest fraction) or
 * `level: 'month-by-month'` preserving exact monthly seasonality.
 */
export function buildSeededBudgetFromActuals(
  state: LedgerState,
  name: string,
  targetStartDate: IsoDate,
  sourceStartDate: IsoDate,
  level: 'monthly' | 'month-by-month' = 'monthly'
): Omit<Budget, 'id' | 'uuid'> {
  const sourceMonths = budgetMonthStarts(sourceStartDate);
  const targetMonths = budgetMonthStarts(targetStartDate);
  const normalizedTargetStart = targetMonths[0];
  const baseId = state.fileMeta.baseCurrencyId;
  const smallestFraction = state.currencies[baseId]?.smallestAccountFraction ?? 100;

  const allocations: Record<string, BudgetAccountAllocation> = {};

  if (level === 'month-by-month') {
    const byAcct = new Map<string, Record<IsoDate, Rational>>();
    for (let i = 0; i < 12; i++) {
      const mActuals = collectActualsByAccount(
        state,
        sourceMonths[i],
        endOfMonthIso(sourceMonths[i])
      );
      for (const [acctId, amount] of mActuals) {
        if (cmpRational(amount, ZERO_RATIONAL) <= 0) continue;
        let periods = byAcct.get(acctId);
        if (!periods) {
          periods = {};
          byAcct.set(acctId, periods);
        }
        periods[targetMonths[i]] = quantizeRational(amount, smallestFraction);
      }
    }
    for (const [acctId, periods] of byAcct) {
      allocations[acctId] = {
        accountId: acctId,
        level: 'month-by-month',
        includeSubaccounts: false,
        periods,
      };
    }
  } else {
    const annualActuals = collectActualsByAccount(
      state,
      sourceMonths[0],
      endOfMonthIso(sourceMonths[11])
    );
    for (const [acctId, annual] of annualActuals) {
      if (cmpRational(annual, ZERO_RATIONAL) <= 0) continue;
      const avgMonthly = quantizeRational(divRational(annual, TWELVE), smallestFraction);
      if (isZeroRational(avgMonthly)) continue;
      allocations[acctId] = {
        accountId: acctId,
        level: 'monthly',
        includeSubaccounts: false,
        periods: { [normalizedTargetStart]: avgMonthly },
      };
    }
  }

  return {
    name,
    startDate: normalizedTargetStart,
    version: 2,
    allocations,
  };
}
