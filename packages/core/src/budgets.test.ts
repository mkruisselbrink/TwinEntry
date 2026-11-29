// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  STANDARD_ACCOUNT_IDS,
  annualBudgetAmountForAllocation,
  applyLedgerCommand,
  budgetEndDate,
  budgetMonthStarts,
  buildSeededBudgetFromActuals,
  cloneBudgetForNewPeriod,
  computeBudgetVsActual,
  createEmptyLedgerState,
  eqRational,
  monthlyBudgetAmountForAllocation,
  normalizeAndApplyLedgerCommand,
  rational,
  type Budget,
  type LedgerState,
} from './index.js';

function createFixtureLedger(): {
  state: LedgerState;
  checkingId: string;
  salaryId: string;
  foodId: string;
  groceriesId: string;
  diningId: string;
  travelId: string;
} {
  let state = createEmptyLedgerState('USD', '2025-01-01');

  const addAcct = (
    name: string,
    type: 'checking' | 'income' | 'expense',
    parentId: string,
  ): string => {
    const res = normalizeAndApplyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        name,
        type,
        parentId,
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: false,
      },
    });
    state = res.state;
    return res.createdIds.accountId!;
  };

  const checkingId = addAcct('Checking', 'checking', STANDARD_ACCOUNT_IDS.asset);
  const salaryId = addAcct('Salary', 'income', STANDARD_ACCOUNT_IDS.income);
  const foodId = addAcct('Food', 'expense', STANDARD_ACCOUNT_IDS.expense);
  const groceriesId = addAcct('Groceries', 'expense', foodId);
  const diningId = addAcct('Dining', 'expense', foodId);
  const travelId = addAcct('Travel', 'expense', STANDARD_ACCOUNT_IDS.expense);

  const post = (date: string, categoryId: string, amountCents: bigint, isIncome = false) => {
    const val = rational(amountCents, 100n);
    const catVal = isIncome ? rational(-amountCents, 100n) : val;
    const chkVal = isIncome ? val : rational(-amountCents, 100n);
    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        postDate: date,
        commodity: 'USD',
        splits: [
          {
            accountId: checkingId,
            value: chkVal,
            shares: chkVal,
            reconcileState: 'not-reconciled',
            tagIds: [],
          },
          {
            accountId: categoryId,
            value: catVal,
            shares: catVal,
            reconcileState: 'not-reconciled',
            tagIds: [],
          },
        ],
      },
    });
  };

  // Calendar year 2026 activity (Jan & Feb)
  post('2026-01-15', salaryId, 5000_00n, true);
  post('2026-02-15', salaryId, 5200_00n, true);
  post('2026-01-10', groceriesId, 450_00n);
  post('2026-01-20', diningId, 200_00n);
  post('2026-02-10', groceriesId, 600_00n);
  post('2026-02-18', travelId, 300_00n);

  // Fiscal year FY 2025-26 (Jul 2025 – Jun 2026) activity in Aug 2025
  post('2025-08-12', groceriesId, 400_00n);

  return { state, checkingId, salaryId, foodId, groceriesId, diningId, travelId };
}

describe('budgets engine & commands', () => {
  it('computes 12 month starts and inclusive end date for calendar and fiscal years', () => {
    const cal = budgetMonthStarts('2026-01-01');
    expect(cal).toHaveLength(12);
    expect(cal[0]).toBe('2026-01-01');
    expect(cal[11]).toBe('2026-12-01');
    expect(budgetEndDate('2026-01-01')).toBe('2026-12-31');

    // PTA fiscal year starting Jul 1, 2025 → Jun 30, 2026
    const fy = budgetMonthStarts('2025-07-01');
    expect(fy[0]).toBe('2025-07-01');
    expect(fy[5]).toBe('2025-12-01');
    expect(fy[6]).toBe('2026-01-01');
    expect(fy[11]).toBe('2026-06-01');
    expect(budgetEndDate('2025-07-01')).toBe('2026-06-30');

    // Leap year February ending
    expect(budgetEndDate('2027-03-01')).toBe('2028-02-29');
  });

  it('computes exact Rational monthly and annual amounts for all 3 allocation levels', () => {
    const monthly = {
      accountId: 'A1',
      level: 'monthly' as const,
      includeSubaccounts: false,
      periods: { '2026-01-01': rational(500n, 1n) },
    };
    expect(monthlyBudgetAmountForAllocation(monthly, '2026-01-01', '2026-05-01')).toEqual(
      rational(500n, 1n),
    );
    expect(annualBudgetAmountForAllocation(monthly, '2026-01-01')).toEqual(rational(6000n, 1n));

    const yearly = {
      accountId: 'A2',
      level: 'yearly' as const,
      includeSubaccounts: false,
      periods: { '2026-01-01': rational(1000n, 1n) },
    };
    // Exact 1000 / 12 = 250 / 3
    expect(monthlyBudgetAmountForAllocation(yearly, '2026-01-01', '2026-03-01')).toEqual(
      rational(250n, 3n),
    );
    expect(annualBudgetAmountForAllocation(yearly, '2026-01-01')).toEqual(rational(1000n, 1n));

    const mbm = {
      accountId: 'A3',
      level: 'month-by-month' as const,
      includeSubaccounts: false,
      periods: {
        '2026-01-01': rational(100n, 1n),
        '2026-02-01': rational(250n, 1n),
      },
    };
    expect(monthlyBudgetAmountForAllocation(mbm, '2026-01-01', '2026-01-01')).toEqual(
      rational(100n, 1n),
    );
    expect(monthlyBudgetAmountForAllocation(mbm, '2026-01-01', '2026-03-01')).toEqual(
      rational(0n, 1n),
    );
    expect(annualBudgetAmountForAllocation(mbm, '2026-01-01')).toEqual(rational(350n, 1n));
  });

  it('allocates B000001 IDs on upsert-budget and removes on delete-budget', () => {
    const empty = createEmptyLedgerState('USD', '2026-01-01');
    const created = normalizeAndApplyLedgerCommand(empty, {
      type: 'upsert-budget',
      budget: {
        name: '2026 Household Budget',
        startDate: '2026-01-01',
        version: 2,
        allocations: {},
      },
    });
    expect(created.createdIds.budgetId).toBe('B000001');
    expect(created.state.budgets['B000001']?.name).toBe('2026 Household Budget');
    expect(created.state.fileMeta.nextCounters.budget).toBe(2);

    const updated = applyLedgerCommand(created.state, {
      type: 'upsert-budget',
      budget: {
        id: 'B000001',
        name: '2026 Revised Budget',
        startDate: '2026-01-01',
        version: 2,
        allocations: {},
      },
    });
    expect(updated.budgets['B000001']?.name).toBe('2026 Revised Budget');

    const deleted = applyLedgerCommand(updated, {
      type: 'delete-budget',
      budgetId: 'B000001',
    });
    expect(deleted.budgets['B000001']).toBeUndefined();
  });

  it('computes Budget vs. Actual with includeSubaccounts rollup without double-counting', () => {
    const fx = createFixtureLedger();
    // Food has includeSubaccounts: true ($300/mo), Groceries ALSO has its own explicit $500/mo.
    // Dining has NO explicit allocation → its actuals roll into Food, while Groceries stays separate.
    const res = normalizeAndApplyLedgerCommand(fx.state, {
      type: 'upsert-budget',
      budget: {
        name: '2026 Plan',
        startDate: '2026-01-01',
        version: 2,
        allocations: {
          [fx.salaryId]: {
            accountId: fx.salaryId,
            level: 'monthly',
            includeSubaccounts: false,
            periods: { '2026-01-01': rational(5000n, 1n) },
          },
          [fx.foodId]: {
            accountId: fx.foodId,
            level: 'monthly',
            includeSubaccounts: true,
            periods: { '2026-01-01': rational(300n, 1n) },
          },
          [fx.groceriesId]: {
            accountId: fx.groceriesId,
            level: 'monthly',
            includeSubaccounts: false,
            periods: { '2026-01-01': rational(500n, 1n) },
          },
        },
      },
    });

    const budgetId = res.createdIds.budgetId!;

    // Single month: January 2026 (index 0)
    const jan = computeBudgetVsActual(res.state, budgetId, {
      period: { mode: 'month', monthIndex: 0 },
      asOfDate: '2026-02-28',
      includeUnbudgeted: true,
    })!;

    expect(jan.incomeRows).toHaveLength(1);
    expect(jan.incomeRows[0].periodBudget).toEqual(rational(5000n, 1n));
    expect(jan.incomeRows[0].periodActual).toEqual(rational(5000n, 1n));
    expect(jan.incomeRows[0].ytdActual).toEqual(rational(10200n, 1n));

    // Expense rows: Food (rolled Dining $200), Groceries ($450), Travel (unbudgeted, $0 in Jan, $300 YTD)
    const foodRow = jan.expenseRows.find((r) => r.accountId === fx.foodId)!;
    const grocRow = jan.expenseRows.find((r) => r.accountId === fx.groceriesId)!;
    const diningRow = jan.expenseRows.find((r) => r.accountId === fx.diningId);
    const travelRow = jan.expenseRows.find((r) => r.accountId === fx.travelId)!;

    expect(diningRow).toBeUndefined(); // Absorbed by Food (includeSubaccounts: true)
    expect(foodRow.periodActual).toEqual(rational(200n, 1n));
    expect(foodRow.periodVariance).toEqual(rational(100n, 1n)); // $300 - $200 remaining
    expect(foodRow.isOverBudget).toBe(false);

    expect(grocRow.periodActual).toEqual(rational(450n, 1n));
    expect(grocRow.periodVariance).toEqual(rational(50n, 1n));

    expect(travelRow.isUnbudgeted).toBe(true);
    expect(travelRow.ytdActual).toEqual(rational(300n, 1n));

    // February (index 1): Groceries $600 > $500 → over budget!
    const feb = computeBudgetVsActual(res.state, budgetId, {
      period: { mode: 'month', monthIndex: 1 },
      asOfDate: '2026-02-28',
      includeUnbudgeted: false,
    })!;
    expect(feb.expenseRows.find((r) => r.accountId === fx.travelId)).toBeUndefined();
    const febGroc = feb.expenseRows.find((r) => r.accountId === fx.groceriesId)!;
    expect(febGroc.isOverBudget).toBe(true);
    expect(febGroc.periodVariance).toEqual(rational(-100n, 1n));
    expect(febGroc.percentUsed).not.toBeNull();
    expect(eqRational(febGroc.percentUsed!, rational(6, 5))).toBe(true);

    // Net variance identity: incomeVariance + expenseVariance === netVariance
    expect(feb.netTotals.periodVariance).toEqual(
      rational(
        feb.incomeTotals.periodVariance.num * feb.expenseTotals.periodVariance.denom +
          feb.expenseTotals.periodVariance.num * feb.incomeTotals.periodVariance.denom,
        feb.incomeTotals.periodVariance.denom * feb.expenseTotals.periodVariance.denom,
      ),
    );
  });

  it('clones a budget to a new fiscal period and seeds from prior-year actuals', () => {
    const fx = createFixtureLedger();
    const src: Budget = {
      id: 'B000001',
      uuid: 'u1',
      name: 'FY 2025-26',
      startDate: '2025-07-01',
      version: 2,
      allocations: {
        [fx.groceriesId]: {
          accountId: fx.groceriesId,
          level: 'month-by-month',
          includeSubaccounts: false,
          periods: {
            '2025-08-01': rational(420n, 1n),
            '2026-01-01': rational(500n, 1n),
          },
        },
      },
    };

    const cloned = cloneBudgetForNewPeriod(src, 'FY 2026-27', '2026-07-01');
    expect(cloned.startDate).toBe('2026-07-01');
    expect(cloned.allocations[fx.groceriesId].periods['2026-08-01']).toEqual(rational(420n, 1n));
    expect(cloned.allocations[fx.groceriesId].periods['2027-01-01']).toEqual(rational(500n, 1n));

    // Seed FY 2026-27 from FY 2025-26 actuals (Aug 2025: $400, Jan 2026: $450, Feb 2026: $600 → $1,450 total)
    const seededMonthly = buildSeededBudgetFromActuals(
      fx.state,
      'FY 2026-27 Seeded',
      '2026-07-01',
      '2025-07-01',
      'monthly',
    );
    // $1,450 / 12 = $120.8333... → quantized to $120.83
    expect(seededMonthly.allocations[fx.groceriesId].periods['2026-07-01']).toEqual(
      rational(12083n, 100n),
    );

    const seededSeasonal = buildSeededBudgetFromActuals(
      fx.state,
      'FY 2026-27 Seasonal',
      '2026-07-01',
      '2025-07-01',
      'month-by-month',
    );
    expect(seededSeasonal.allocations[fx.groceriesId].periods['2026-08-01']).toEqual(
      rational(400n, 1n),
    );
    expect(seededSeasonal.allocations[fx.groceriesId].periods['2027-01-01']).toEqual(
      rational(450n, 1n),
    );
  });
});
