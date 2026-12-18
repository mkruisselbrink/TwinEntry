// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure Budget-vs.-Actual comparison engine using exact `Rational` arithmetic,
 * supporting 12-month calendar or fiscal periods, `includeSubaccounts` rollup
 * without double-counting, and multi-currency conversion to `baseCurrencyId`.
 */

import {
  annualBudgetAmountForAllocation,
  budgetMonthStarts,
  collectActualsByAccount,
  monthlyBudgetAmountForAllocation,
} from './budget-builders.js';
import { compareIsoDates, endOfMonthIso, startOfMonthIso, type IsoDate } from './calendar.js';
import {
  accountGroupForType,
  isStandardRootAccountId,
  type Account,
  type Budget,
  type BudgetAccountAllocation,
  type LedgerState,
} from './entities.js';
import { formatAccountPath } from './lookup.js';
import {
  ZERO_RATIONAL,
  addRational,
  cmpRational,
  divRational,
  isZeroRational,
  subRational,
  type Rational,
} from './rational.js';

/** Computes the budgeted amount summed across an inclusive range of 0-based month indices `[startIdx, endIdx]`. */
function rangeBudgetAmountForAllocation(
  allocation: BudgetAccountAllocation,
  budgetStart: IsoDate,
  months: readonly IsoDate[],
  startIdx: number,
  endIdx: number,
): Rational {
  if (startIdx > endIdx) return ZERO_RATIONAL;
  if (startIdx === 0 && endIdx === 11) {
    return annualBudgetAmountForAllocation(allocation, budgetStart);
  }
  let total = ZERO_RATIONAL;
  for (let i = startIdx; i <= endIdx; i++) {
    total = addRational(
      total,
      monthlyBudgetAmountForAllocation(allocation, budgetStart, months[i]),
    );
  }
  return total;
}

/** Period slice evaluated by `computeBudgetVsActual` (`full-year`, `ytd`, or single `month`). */
export type BudgetPeriodSelection =
  | { readonly mode: 'full-year' }
  | { readonly mode: 'ytd'; readonly asOfDate: IsoDate }
  | { readonly mode: 'month'; readonly monthIndex: number };

/** Options controlling period selection, YTD cutoff, and unbudgeted category inclusion. */
export interface ComputeBudgetVsActualOptions {
  readonly period?: BudgetPeriodSelection;
  /** Reference date used for YTD calculations (defaults to the budget end date). */
  readonly asOfDate?: IsoDate;
  /** Include active Income/Expense categories that have actuals but no budget allocation (default: true). */
  readonly includeUnbudgeted?: boolean;
}

/** Single category row in a `BudgetVsActualReport`. */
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
  readonly percentUsed: Rational | null;
  readonly isOverBudget: boolean;
  readonly isUnbudgeted: boolean;
}

/** Aggregated budget, actual, and variance totals across a section or net summary. */
export interface BudgetVsActualTotals {
  readonly annualBudget: Rational;
  readonly periodBudget: Rational;
  readonly periodActual: Rational;
  readonly periodVariance: Rational;
  readonly ytdBudget: Rational;
  readonly ytdActual: Rational;
  readonly ytdVariance: Rational;
}

/** Complete Budget-vs.-Actual report for a single 12-month budget. */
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
  accountId: string,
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

/**
 * Computes a complete Budget vs. Actual report for the given `budgetId`.
 */
export function computeBudgetVsActual(
  state: LedgerState,
  budgetId: string,
  options: ComputeBudgetVsActualOptions = {},
): BudgetVsActualReport | null {
  const budget = state.budgets[budgetId];
  if (!budget) return null;

  const baseId = state.fileMeta.baseCurrencyId;
  const months = budgetMonthStarts(budget.startDate);
  const bStart = months[0];
  const bEnd = endOfMonthIso(months[11]);
  const includeUnbudgeted = options.includeUnbudgeted ?? true;

  const periodSel: BudgetPeriodSelection = options.period ?? { mode: 'full-year' };
  const effectiveAsOf = options.asOfDate ?? (periodSel.mode === 'ytd' ? periodSel.asOfDate : bEnd);

  // Determine YTD window (clamped to budget year)
  const ytdMonthIdx = resolveMonthIndexForDate(months, effectiveAsOf);
  const ytdStart = bStart;
  const ytdEnd =
    ytdMonthIdx < 0 ? bStart : compareIsoDates(effectiveAsOf, bEnd) > 0 ? bEnd : effectiveAsOf;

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

  const rollInto = (raw: Map<string, Rational>, target: Map<string, Rational>): void => {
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
    const annualBudget = alloc ? annualBudgetAmountForAllocation(alloc, bStart) : ZERO_RATIONAL;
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
      group === 'income' ? subRational(ytdActual, ytdBudget) : subRational(ytdBudget, ytdActual);

    const percentUsed = isZeroRational(periodBudget)
      ? null
      : divRational(periodActual, periodBudget);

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
