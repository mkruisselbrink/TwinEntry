// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Budget period helpers, allocation calculators, actual-collection helpers,
 * cloning (`cloneBudgetForNewPeriod`), and seeding (`buildSeededBudgetFromActuals`)
 * using exact `Rational` arithmetic.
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
  type Budget,
  type BudgetAccountAllocation,
  type LedgerState,
} from './entities.js';
import { getLedgerIndex, sliceTransactionsByDateRange } from './index-cache.js';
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
  monthStart: IsoDate,
): Rational {
  const normalizedStart = startOfMonthIso(budgetStart);
  const normalizedMonth = startOfMonthIso(monthStart);

  if (allocation.level === 'monthly') {
    return (
      allocation.periods[normalizedStart] ?? Object.values(allocation.periods)[0] ?? ZERO_RATIONAL
    );
  }

  if (allocation.level === 'yearly') {
    const annual =
      allocation.periods[normalizedStart] ?? Object.values(allocation.periods)[0] ?? ZERO_RATIONAL;
    return divRational(annual, TWELVE);
  }

  // month-by-month
  return allocation.periods[normalizedMonth] ?? ZERO_RATIONAL;
}

/** Computes the exact 12-month annual budgeted total for an allocation. */
export function annualBudgetAmountForAllocation(
  allocation: BudgetAccountAllocation,
  budgetStart: IsoDate,
): Rational {
  const normalizedStart = startOfMonthIso(budgetStart);
  if (allocation.level === 'monthly') {
    const monthly =
      allocation.periods[normalizedStart] ?? Object.values(allocation.periods)[0] ?? ZERO_RATIONAL;
    return mulRational(monthly, TWELVE);
  }
  if (allocation.level === 'yearly') {
    return (
      allocation.periods[normalizedStart] ?? Object.values(allocation.periods)[0] ?? ZERO_RATIONAL
    );
  }
  let total = ZERO_RATIONAL;
  for (const m of budgetMonthStarts(normalizedStart)) {
    total = addRational(total, allocation.periods[m] ?? ZERO_RATIONAL);
  }
  return total;
}

/**
 * Collects net base-currency actuals per income/expense category account across `[startDate, endDate]`.
 */
export function collectActualsByAccount(
  state: LedgerState,
  startDate: IsoDate,
  endDate: IsoDate,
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

      const baseVal = convertCommodityAmount(state, sp.value, tx.commodity, baseId, tx.postDate);
      const signedPositive = group === 'income' ? negRational(baseVal) : baseVal;
      actuals.set(acct.id, addRational(actuals.get(acct.id) ?? ZERO_RATIONAL, signedPositive));
    }
  }
  return actuals;
}

/**
 * Clones an existing budget's allocations into a new 12-month start date
 * (shifting month-by-month period keys by the exact month offset).
 */
export function cloneBudgetForNewPeriod(
  source: Budget,
  newName: string,
  newStartDate: IsoDate,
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
      const val = alloc.periods[oldMonths[0]] ?? Object.values(alloc.periods)[0] ?? ZERO_RATIONAL;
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
  level: 'monthly' | 'month-by-month' = 'monthly',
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
        endOfMonthIso(sourceMonths[i]),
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
      endOfMonthIso(sourceMonths[11]),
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
