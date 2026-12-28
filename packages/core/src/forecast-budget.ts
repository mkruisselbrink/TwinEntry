// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Monthly category-level Budget Forecast calculator (`computeBudgetForecastSection`)
 * comparing projected scheduled or moving-average actuals against an active `Budget`.
 */

import { monthlyBudgetAmountForAllocation } from './budget-builders.js';
import {
  addDaysIso,
  addMonthsIso,
  compareIsoDates,
  daysBetweenIso,
  endOfMonthIso,
  startOfMonthIso,
  type IsoDate,
} from './calendar.js';
import {
  accountGroupForType,
  isCategoryAccountType,
  type Account,
  type Budget,
  type LedgerState,
  type Split,
} from './entities.js';
import type { ForecastMethod, ProjectedScheduleEvent } from './forecast-projection.js';
import { getLedgerIndex, sliceTransactionsByDateRange } from './index-cache.js';
import { formatAccountPath } from './lookup.js';
import { convertCommodityAmount } from './prices.js';
import {
  ZERO_RATIONAL,
  addRational,
  cmpRational,
  isZeroRational,
  mulRational,
  negRational,
  rational,
  subRational,
  type Rational,
} from './rational.js';

export interface ForecastBudgetMonth {
  readonly monthStart: IsoDate;
  readonly label: string;
}

export interface ForecastBudgetMonthCell {
  readonly monthStart: IsoDate;
  readonly label: string;
  readonly budgeted: Rational;
  readonly projected: Rational;
  readonly variance: Rational;
  readonly isOverBudget: boolean;
}

export interface ForecastBudgetRow {
  readonly accountId: string;
  readonly accountName: string;
  readonly accountPath: string;
  readonly group: 'income' | 'expense';
  readonly months: readonly ForecastBudgetMonthCell[];
  readonly totalBudgeted: Rational;
  readonly totalProjected: Rational;
  readonly totalVariance: Rational;
  readonly isOverBudget: boolean;
}

function resolveBudgetOwnerId(
  state: LedgerState,
  budget: Budget,
  accountId: string,
): string | null {
  if (budget.allocations[accountId]) return accountId;
  let cursor: Account | undefined = state.accounts[accountId];
  for (let guard = 0; cursor?.parentId && guard < 32; guard++) {
    if (budget.allocations[cursor.parentId]?.includeSubaccounts) return cursor.parentId;
    cursor = state.accounts[cursor.parentId];
  }
  return null;
}

/** Computes category-level monthly projected actuals vs. the active (or specified) budget. */
export function computeBudgetForecastSection(params: {
  readonly state: LedgerState;
  readonly startDate: IsoDate;
  readonly endDate: IsoDate;
  readonly method: ForecastMethod;
  readonly budgetId?: string;
  readonly projectedEvents: readonly ProjectedScheduleEvent[];
  readonly categoryDailyBase: ReadonlyMap<string, Rational>;
}): {
  readonly budgetId: string | null;
  readonly budgetName: string | null;
  readonly budgetMonths: readonly ForecastBudgetMonth[];
  readonly budgetForecastRows: readonly ForecastBudgetRow[];
} {
  const { state, startDate, endDate, method, budgetId, projectedEvents, categoryDailyBase } =
    params;
  const activeBudget =
    (budgetId ? state.budgets[budgetId] : undefined) ??
    Object.values(state.budgets).sort((a, b) => a.id.localeCompare(b.id))[0];
  if (!activeBudget || compareIsoDates(startDate, endDate) > 0) {
    return {
      budgetId: activeBudget?.id ?? null,
      budgetName: activeBudget?.name ?? null,
      budgetMonths: [],
      budgetForecastRows: [],
    };
  }

  const budgetMonths: ForecastBudgetMonth[] = [];
  const lastMonth = startOfMonthIso(endDate);
  for (
    let m = startOfMonthIso(startDate);
    compareIsoDates(m, lastMonth) <= 0 && budgetMonths.length < 240;
    m = addMonthsIso(m, 1, 1)
  ) {
    budgetMonths.push({ monthStart: m, label: m.slice(0, 7) });
  }

  const baseId = state.fileMeta.baseCurrencyId;
  const sortedTx = getLedgerIndex(state).sortedTransactions;
  const monthActuals = budgetMonths.map((bm) => {
    const mEnd = endOfMonthIso(bm.monthStart);
    const clippedEnd = compareIsoDates(mEnd, endDate) < 0 ? mEnd : endDate;
    const postedEnd =
      method === 'moving-average' && compareIsoDates(startDate, clippedEnd) < 0
        ? startDate
        : clippedEnd;
    const rolled = new Map<string, Rational>();
    const addSplit = (sp: Split, commodity: string, postDate: IsoDate) => {
      const acct = state.accounts[sp.accountId];
      if (!acct || !isCategoryAccountType(acct.type)) return;
      const baseVal = convertCommodityAmount(state, sp.value, commodity, baseId, postDate);
      const signed = accountGroupForType(acct.type) === 'income' ? negRational(baseVal) : baseVal;
      const owner = resolveBudgetOwnerId(state, activeBudget, acct.id) ?? acct.id;
      rolled.set(owner, addRational(rolled.get(owner) ?? ZERO_RATIONAL, signed));
    };

    if (compareIsoDates(bm.monthStart, postedEnd) <= 0) {
      for (const tx of sliceTransactionsByDateRange(sortedTx, bm.monthStart, postedEnd)) {
        for (const sp of tx.splits) addSplit(sp, tx.commodity, tx.postDate);
      }
    }
    if (method === 'scheduled') {
      for (const ev of projectedEvents) {
        if (
          compareIsoDates(ev.postDate, bm.monthStart) >= 0 &&
          compareIsoDates(ev.postDate, clippedEnd) <= 0
        ) {
          for (const sp of ev.transaction.splits) {
            addSplit(sp, ev.transaction.commodity, ev.postDate);
          }
        }
      }
    } else if (compareIsoDates(clippedEnd, startDate) > 0) {
      const fStart =
        compareIsoDates(bm.monthStart, startDate) > 0 ? bm.monthStart : addDaysIso(startDate, 1);
      const fDays = daysBetweenIso(fStart, clippedEnd) + 1;
      if (fDays > 0) {
        const mult = rational(fDays, 1);
        for (const [catId, daily] of categoryDailyBase) {
          const owner = resolveBudgetOwnerId(state, activeBudget, catId) ?? catId;
          rolled.set(
            owner,
            addRational(rolled.get(owner) ?? ZERO_RATIONAL, mulRational(daily, mult)),
          );
        }
      }
    }
    return rolled;
  });

  const candidateIds = new Set<string>(Object.keys(activeBudget.allocations));
  for (const map of monthActuals) {
    for (const [id, v] of map) if (!isZeroRational(v)) candidateIds.add(id);
  }

  const budgetForecastRows: ForecastBudgetRow[] = [];
  for (const acctId of candidateIds) {
    const acct = state.accounts[acctId];
    if (!acct) continue;
    const grp = accountGroupForType(acct.type);
    if (grp !== 'income' && grp !== 'expense') continue;
    const alloc = activeBudget.allocations[acctId];
    let totalBudgeted = ZERO_RATIONAL;
    let totalProjected = ZERO_RATIONAL;
    const months: ForecastBudgetMonthCell[] = budgetMonths.map((bm, idx) => {
      const budgeted = alloc
        ? monthlyBudgetAmountForAllocation(alloc, activeBudget.startDate, bm.monthStart)
        : ZERO_RATIONAL;
      const projected = monthActuals[idx].get(acctId) ?? ZERO_RATIONAL;
      const variance =
        grp === 'income' ? subRational(projected, budgeted) : subRational(budgeted, projected);
      totalBudgeted = addRational(totalBudgeted, budgeted);
      totalProjected = addRational(totalProjected, projected);
      return {
        monthStart: bm.monthStart,
        label: bm.label,
        budgeted,
        projected,
        variance,
        isOverBudget:
          grp === 'expense' && !isZeroRational(projected) && cmpRational(projected, budgeted) > 0,
      };
    });
    const totalVariance =
      grp === 'income'
        ? subRational(totalProjected, totalBudgeted)
        : subRational(totalBudgeted, totalProjected);
    budgetForecastRows.push({
      accountId: acctId,
      accountName: acct.name,
      accountPath: formatAccountPath(state.accounts, acctId),
      group: grp,
      months,
      totalBudgeted,
      totalProjected,
      totalVariance,
      isOverBudget:
        grp === 'expense' &&
        !isZeroRational(totalProjected) &&
        cmpRational(totalProjected, totalBudgeted) > 0,
    });
  }
  budgetForecastRows.sort(
    (a, b) => a.group.localeCompare(b.group) || a.accountPath.localeCompare(b.accountPath),
  );
  return {
    budgetId: activeBudget.id,
    budgetName: activeBudget.name,
    budgetMonths,
    budgetForecastRows,
  };
}
