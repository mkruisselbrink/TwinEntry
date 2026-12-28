// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  STANDARD_ACCOUNT_IDS,
  ZERO_RATIONAL,
  applyLedgerCommand,
  computeCashFlowForecast,
  computeIncomeExpensePivot,
  computeNetWorthPivot,
  createEmptyLedgerState,
  eqRational,
  exportSummaryReportCsv,
  formatDecimal,
  normalizeAndApplyLedgerCommand,
  parseRational,
  rational,
  type LedgerState,
} from './index.js';

function createForecastFixtureLedger(): {
  state: LedgerState;
  checkingId: string;
  cardId: string;
  loanId: string;
  salaryId: string;
  rentId: string;
  interestId: string;
  groceriesId: string;
  diningId: string;
  foodId: string;
} {
  let state = createEmptyLedgerState('USD', '2026-01-01');
  state = {
    ...state,
    fileMeta: { ...state.fileMeta, lastModifiedDate: '2026-04-15' },
  };

  const addAcct = (
    name: string,
    type: 'checking' | 'credit-card' | 'loan' | 'income' | 'expense',
    parentId: string,
    extra: Partial<{
      balanceLimits: {
        minBalanceEarly?: ReturnType<typeof rational>;
        minBalanceAbsolute?: ReturnType<typeof rational>;
        maxCreditEarly?: ReturnType<typeof rational>;
        maxCreditAbsolute?: ReturnType<typeof rational>;
      };
      loan: {
        interestRatePercent: ReturnType<typeof rational>;
        interestRateType: 'fixed';
        termMonths: number;
        periodicPayment: ReturnType<typeof rational>;
        compoundingFrequency: number;
        interestCategoryId: string;
      };
    }> = {},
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
        ...extra,
      },
    });
    state = res.state;
    return res.createdIds.accountId!;
  };

  const salaryId = addAcct('Salary', 'income', STANDARD_ACCOUNT_IDS.income);
  const rentId = addAcct('Rent', 'expense', STANDARD_ACCOUNT_IDS.expense);
  const interestId = addAcct('Loan Interest', 'expense', STANDARD_ACCOUNT_IDS.expense);
  const foodId = addAcct('Food', 'expense', STANDARD_ACCOUNT_IDS.expense);
  const groceriesId = addAcct('Groceries', 'expense', foodId);
  const diningId = addAcct('Dining', 'expense', foodId);

  const checkingId = addAcct('Checking', 'checking', STANDARD_ACCOUNT_IDS.asset, {
    balanceLimits: {
      minBalanceEarly: rational(500, 1),
      minBalanceAbsolute: rational(100, 1),
    },
  });
  const cardId = addAcct('Visa Card', 'credit-card', STANDARD_ACCOUNT_IDS.liability, {
    balanceLimits: {
      maxCreditEarly: rational(1000, 1),
      maxCreditAbsolute: rational(1500, 1),
    },
  });
  const loanId = addAcct('Auto Loan', 'loan', STANDARD_ACCOUNT_IDS.liability, {
    loan: {
      interestRatePercent: rational(6, 1),
      interestRateType: 'fixed',
      termMonths: 24,
      periodicPayment: rational(500, 1),
      compoundingFrequency: 12,
      interestCategoryId: interestId,
    },
  });

  // Opening / historical balances as of 2026-04-15:
  // Checking = $5,000, Visa Card = -$800 ($800 owed), Auto Loan = -$10,000 ($10,000 owed)
  const post = (
    date: string,
    fromId: string,
    toId: string,
    amount: ReturnType<typeof rational>,
    memo = '',
  ) => {
    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        postDate: date,
        commodity: 'USD',
        memo,
        splits: [
          {
            accountId: fromId,
            value: rational(-amount.num, amount.denom),
            shares: rational(-amount.num, amount.denom),
            reconcileState: 'not-reconciled',
            tagIds: [],
          },
          {
            accountId: toId,
            value: amount,
            shares: amount,
            reconcileState: 'not-reconciled',
            tagIds: [],
          },
        ],
      },
    });
  };

  post('2026-01-16', salaryId, checkingId, rational(5000, 1), 'Opening Checking');
  post('2026-01-16', cardId, groceriesId, rational(800, 1), 'Initial Card Balance');
  post('2026-01-16', loanId, rentId, rational(10000, 1), 'Loan Principal');

  return {
    state,
    checkingId,
    cardId,
    loanId,
    salaryId,
    rentId,
    interestId,
    groceriesId,
    diningId,
    foodId,
  };
}

describe('@twinentry/core Cash Flow Forecast & Forecast Pivot Reports', () => {
  it('projects scheduled transactions, already-posted future transactions, and sequentially evolving loan amortization splits', () => {
    const fix = createForecastFixtureLedger();
    let s = fix.state;

    // Already-posted future bonus on 2026-04-20 (+$300 to Checking)
    s = applyLedgerCommand(s, {
      type: 'upsert-transaction',
      transaction: {
        postDate: '2026-04-20',
        commodity: 'USD',
        memo: 'Future posted bonus',
        splits: [
          {
            accountId: fix.checkingId,
            value: rational(300, 1),
            shares: rational(300, 1),
            reconcileState: 'not-reconciled',
            tagIds: [],
          },
          {
            accountId: fix.salaryId,
            value: rational(-300, 1),
            shares: rational(-300, 1),
            reconcileState: 'not-reconciled',
            tagIds: [],
          },
        ],
      },
    });

    // Monthly auto-calc loan payment on the 1st starting 2026-05-01 ($500 P&I)
    const autoCalc = parseRational('-9223372036854775808/100');
    s = applyLedgerCommand(s, {
      type: 'upsert-schedule',
      schedule: {
        name: 'Auto Loan Payment',
        type: 'loan-payment',
        occurrence: 'monthly',
        occurrenceMultiplier: 1,
        startDate: '2026-05-01',
        nextDueDate: '2026-05-01',
        weekendOption: 'move-nothing',
        fixed: false,
        autoEnter: true,
        finished: false,
        recordedDates: [],
        templateTransaction: {
          id: '',
          uuid: '',
          postDate: '2026-05-01',
          commodity: 'USD',
          splits: [
            {
              id: 'S0001',
              accountId: fix.checkingId,
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: rational(-500, 1),
              shares: rational(-500, 1),
            },
            {
              id: 'S0002',
              accountId: fix.loanId,
              tagIds: [],
              reconcileState: 'not-reconciled',
              action: 'amortization',
              value: autoCalc,
              shares: autoCalc,
            },
            {
              id: 'S0003',
              accountId: fix.interestId,
              tagIds: [],
              reconcileState: 'not-reconciled',
              action: 'interest',
              value: autoCalc,
              shares: autoCalc,
            },
          ],
        },
      },
    });

    // Monthly rent bill of $1,200 on the 5th starting 2026-05-05
    s = applyLedgerCommand(s, {
      type: 'upsert-schedule',
      schedule: {
        name: 'Rent',
        type: 'bill',
        occurrence: 'monthly',
        occurrenceMultiplier: 1,
        startDate: '2026-05-05',
        nextDueDate: '2026-05-05',
        weekendOption: 'move-nothing',
        fixed: true,
        autoEnter: false,
        finished: false,
        recordedDates: [],
        templateTransaction: {
          id: '',
          uuid: '',
          postDate: '2026-05-05',
          commodity: 'USD',
          splits: [
            {
              id: 'S0001',
              accountId: fix.checkingId,
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: rational(-1200, 1),
              shares: rational(-1200, 1),
            },
            {
              id: 'S0002',
              accountId: fix.rentId,
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: rational(1200, 1),
              shares: rational(1200, 1),
            },
          ],
        },
      },
    });

    // Budget for Budget Forecast tab (including includeSubaccounts rollup on Food -> Groceries)
    s = applyLedgerCommand(s, {
      type: 'upsert-budget',
      budget: {
        name: '2026 Budget',
        startDate: '2026-01-01',
        version: 2,
        allocations: {
          [fix.rentId]: {
            accountId: fix.rentId,
            level: 'monthly',
            includeSubaccounts: false,
            periods: { '2026-01-01': rational(1000, 1) },
          },
          [fix.interestId]: {
            accountId: fix.interestId,
            level: 'monthly',
            includeSubaccounts: false,
            periods: { '2026-01-01': rational(60, 1) },
          },
        },
      },
    });

    const fc = computeCashFlowForecast(s, {
      startDate: '2026-04-15',
      endDate: '2026-07-14',
      cycleDays: 30,
      method: 'scheduled',
    });

    expect(fc.cycles).toHaveLength(3);
    expect(fc.cycles[0]).toMatchObject({ startDate: '2026-04-15', endDate: '2026-05-15' });
    expect(fc.cycles[1]).toMatchObject({ startDate: '2026-05-16', endDate: '2026-06-14' });
    expect(fc.cycles[2]).toMatchObject({ startDate: '2026-06-15', endDate: '2026-07-14' });

    const fmt = (r: ReturnType<typeof rational>) => formatDecimal(r, 2, { groupThousands: false });

    const checkingSummary = fc.summaryRows.find((r) => r.accountId === fix.checkingId)!;
    // Start 5000 -> +300 (Apr 20) - 500 (May 1) - 1200 (May 5) - 500 (Jun 1) - 1200 (Jun 5) - 500 (Jul 1) - 1200 (Jul 5) = 200
    expect(fmt(checkingSummary.startingBalance)).toBe('5000.00');
    expect(fmt(checkingSummary.cycleEndBalances[0])).toBe('3600.00');
    expect(fmt(checkingSummary.cycleEndBalances[1])).toBe('1900.00');
    expect(fmt(checkingSummary.endingBalance)).toBe('200.00');
    expect(fmt(checkingSummary.netChange)).toBe('-4800.00');

    // Sequential loan principal evolution:
    // May 1: interest = 10000*0.005 = 50.00 -> principal = 450.00 -> -9550.00
    // Jun 1: interest = 9550*0.005 = 47.75 -> principal = 452.25 -> -9097.75
    // Jul 1: interest = 9097.75*0.005 = 45.49 -> principal = 454.51 -> -8643.24
    const loanSummary = fc.summaryRows.find((r) => r.accountId === fix.loanId)!;
    expect(fmt(loanSummary.cycleEndBalances[0])).toBe('-9550.00');
    expect(fmt(loanSummary.cycleEndBalances[1])).toBe('-9097.75');
    expect(fmt(loanSummary.endingBalance)).toBe('-8643.24');
    expect(fmt(loanSummary.displayEndingBalance)).toBe('8643.24');

    // Details tab
    expect(fc.detailColumns.length).toBe(91);
    const loanDetail = fc.detailRows.find((r) => r.accountId === fix.loanId)!;
    const may1Cell = loanDetail.cells.find((c) => c.date === '2026-05-01')!;
    const jun1Cell = loanDetail.cells.find((c) => c.date === '2026-06-01')!;
    expect(fmt(may1Cell.netChange)).toBe('450.00');
    expect(fmt(jun1Cell.netChange)).toBe('452.25');

    // Advanced tab (min/max/avg per cycle)
    const chkAdv = fc.advancedRows.find((r) => r.accountId === fix.checkingId)!;
    expect(fmt(chkAdv.cycles[0].maxBalance)).toBe('5300.00');
    expect(fmt(chkAdv.cycles[0].minBalance)).toBe('3600.00');
    expect(chkAdv.cycles[0].averageBalance.denom > 0n).toBe(true);

    // Budget Forecast tab: Rent is $1,200 vs $1,000 budget (over budget); Loan Interest declines monthly
    const rentBudgetRow = fc.budgetForecastRows.find((r) => r.accountId === fix.rentId)!;
    const mayRent = rentBudgetRow.months.find((m) => m.label === '2026-05')!;
    expect(fmt(mayRent.budgeted)).toBe('1000.00');
    expect(fmt(mayRent.projected)).toBe('1200.00');
    expect(mayRent.isOverBudget).toBe(true);

    const intBudgetRow = fc.budgetForecastRows.find((r) => r.accountId === fix.interestId)!;
    expect(fmt(intBudgetRow.months.find((m) => m.label === '2026-05')!.projected)).toBe('50.00');
    expect(fmt(intBudgetRow.months.find((m) => m.label === '2026-06')!.projected)).toBe('47.75');
    expect(fmt(intBudgetRow.months.find((m) => m.label === '2026-07')!.projected)).toBe('45.49');

    // Chart tab: per-account + Net Worth series compatible with @twinentry/charts
    const nwSeries = fc.chartSeries.find((ser) => ser.key === '__net_worth__')!;
    expect(nwSeries).toBeDefined();
    expect(nwSeries.values).toHaveLength(fc.chartXLabels.length);
    expect(nwSeries.formattedValues).toHaveLength(fc.chartXLabels.length);
    // Start Net Worth: 5000 - 800 - 10000 = -5800
    expect(nwSeries.values[0]).toBeCloseTo(-5800, 2);
  });

  it('computes exact Rational history-based moving-average cash flows without float drift', () => {
    let s = createEmptyLedgerState('USD', '2026-01-01');
    const chk = normalizeAndApplyLedgerCommand(s, {
      type: 'upsert-account',
      account: {
        name: 'Checking',
        type: 'checking',
        parentId: STANDARD_ACCOUNT_IDS.asset,
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: false,
      },
    });
    s = chk.state;
    const checkingId = chk.createdIds.accountId!;
    const sal = normalizeAndApplyLedgerCommand(s, {
      type: 'upsert-account',
      account: {
        name: 'Salary',
        type: 'income',
        parentId: STANDARD_ACCOUNT_IDS.income,
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: false,
      },
    });
    s = sal.state;
    const salaryId = sal.createdIds.accountId!;

    // $1,000 net inflow over 90-day history [2026-01-15 .. 2026-04-15] => 100/9 per day (repeating decimal!)
    s = applyLedgerCommand(s, {
      type: 'upsert-transaction',
      transaction: {
        postDate: '2026-02-15',
        commodity: 'USD',
        splits: [
          {
            accountId: checkingId,
            value: rational(1000, 1),
            shares: rational(1000, 1),
            reconcileState: 'not-reconciled',
            tagIds: [],
          },
          {
            accountId: salaryId,
            value: rational(-1000, 1),
            shares: rational(-1000, 1),
            reconcileState: 'not-reconciled',
            tagIds: [],
          },
        ],
      },
    });

    const fc = computeCashFlowForecast(s, {
      startDate: '2026-04-15',
      endDate: '2026-07-14', // 90 days forward
      cycleDays: 30,
      method: 'moving-average',
      historyDays: 90,
    });

    const row = fc.summaryRows.find((r) => r.accountId === checkingId)!;
    // Exact Rational: 1000 + 90 * (1000 / 90) = 2000 exactly!
    expect(eqRational(row.startingBalance, rational(1000, 1))).toBe(true);
    expect(eqRational(row.endingBalance, rational(2000, 1))).toBe(true);
    expect(eqRational(row.netChange, rational(1000, 1))).toBe(true);
  });

  it('triggers M3 Balance Limit alerts for min-early, min-absolute, max-credit-early, and max-credit-absolute', () => {
    const fix = createForecastFixtureLedger();
    let s = fix.state;

    // Set Checking balance to $600 (currently $5000, spend $4400 on 2026-04-10)
    s = applyLedgerCommand(s, {
      type: 'upsert-transaction',
      transaction: {
        postDate: '2026-04-10',
        commodity: 'USD',
        splits: [
          {
            accountId: fix.checkingId,
            value: rational(-4400, 1),
            shares: rational(-4400, 1),
            reconcileState: 'not-reconciled',
            tagIds: [],
          },
          {
            accountId: fix.rentId,
            value: rational(4400, 1),
            shares: rational(4400, 1),
            reconcileState: 'not-reconciled',
            tagIds: [],
          },
        ],
      },
    });

    const addOneTimeBill = (name: string, date: string, acctId: string, amount: number) => {
      s = applyLedgerCommand(s, {
        type: 'upsert-schedule',
        schedule: {
          name,
          type: 'bill',
          occurrence: 'once',
          occurrenceMultiplier: 1,
          startDate: date,
          nextDueDate: date,
          weekendOption: 'move-nothing',
          fixed: true,
          autoEnter: false,
          finished: false,
          recordedDates: [],
          templateTransaction: {
            id: '',
            uuid: '',
            postDate: date,
            commodity: 'USD',
            splits: [
              {
                id: 'S0001',
                accountId: acctId,
                tagIds: [],
                reconcileState: 'not-reconciled',
                value: rational(-amount, 1),
                shares: rational(-amount, 1),
              },
              {
                id: 'S0002',
                accountId: fix.groceriesId,
                tagIds: [],
                reconcileState: 'not-reconciled',
                value: rational(amount, 1),
                shares: rational(amount, 1),
              },
            ],
          },
        },
      });
    };

    // Checking starts at $600 (limits: early=500, abs=100)
    addOneTimeBill('Check Drop 1', '2026-04-20', fix.checkingId, 200); // -> $400 (min-early)
    addOneTimeBill('Check Drop 2', '2026-05-05', fix.checkingId, 350); // -> $50 (min-absolute)

    // Visa starts at $800 owed (limits: early=1000, abs=1500)
    addOneTimeBill('Card Charge 1', '2026-04-25', fix.cardId, 400); // -> $1,200 owed (max-credit-early)
    addOneTimeBill('Card Charge 2', '2026-05-10', fix.cardId, 400); // -> $1,600 owed (max-credit-absolute)

    const fc = computeCashFlowForecast(s, {
      startDate: '2026-04-15',
      endDate: '2026-05-30',
      cycleDays: 30,
      method: 'scheduled',
    });

    expect(fc.alerts).toHaveLength(4);
    expect(fc.alerts.map((a) => [a.limitKind, a.date])).toEqual([
      ['min-early', '2026-04-20'],
      ['max-credit-early', '2026-04-25'],
      ['min-absolute', '2026-05-05'],
      ['max-credit-absolute', '2026-05-10'],
    ]);
    expect(eqRational(fc.alerts[0].projectedBalance, rational(400, 1))).toBe(true);
    expect(eqRational(fc.alerts[1].limitValue, rational(1000, 1))).toBe(true);
    expect(eqRational(fc.alerts[2].projectedBalance, rational(50, 1))).toBe(true);
    expect(eqRational(fc.alerts[3].limitValue, rational(1500, 1))).toBe(true);

    // CSV export includes forecast rows & alert tags
    const csv = exportSummaryReportCsv({
      state: s,
      kind: 'forecast',
      startDate: '2026-04-15',
      endDate: '2026-05-30',
      interval: 'month',
      fiscalStartMonth: 1,
      forecastCycleDays: 30,
    });
    expect(csv).not.toBeNull();
    expect(csv).toContain('Account,Currency,Starting Balance');
    expect(csv).toContain('2026-04-20 min-early');
    expect(csv).toContain('2026-05-10 max-credit-absolute');
  });

  it('projects Income/Expense and Net Worth pivots with forecastStartDate boundary, dynamic loan splits, moving average, and includeActuals=false', () => {
    const fix = createForecastFixtureLedger();
    let s = fix.state;

    // Historical actual rent on 2026-03-05 ($1,100) and 2026-04-05 ($1,100)
    for (const d of ['2026-03-05', '2026-04-05']) {
      s = applyLedgerCommand(s, {
        type: 'upsert-transaction',
        transaction: {
          postDate: d,
          commodity: 'USD',
          splits: [
            {
              accountId: fix.checkingId,
              value: rational(-1100, 1),
              shares: rational(-1100, 1),
              reconcileState: 'not-reconciled',
              tagIds: [],
            },
            {
              accountId: fix.rentId,
              value: rational(1100, 1),
              shares: rational(1100, 1),
              reconcileState: 'not-reconciled',
              tagIds: [],
            },
          ],
        },
      });
    }

    // Monthly auto-calc loan schedule starting 2026-05-01
    const autoCalc = parseRational('-9223372036854775808/100');
    s = applyLedgerCommand(s, {
      type: 'upsert-schedule',
      schedule: {
        name: 'Auto Loan Payment',
        type: 'loan-payment',
        occurrence: 'monthly',
        occurrenceMultiplier: 1,
        startDate: '2026-05-01',
        nextDueDate: '2026-05-01',
        weekendOption: 'move-nothing',
        fixed: false,
        autoEnter: true,
        finished: false,
        recordedDates: [],
        templateTransaction: {
          id: '',
          uuid: '',
          postDate: '2026-05-01',
          commodity: 'USD',
          splits: [
            {
              id: 'S0001',
              accountId: fix.checkingId,
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: rational(-500, 1),
              shares: rational(-500, 1),
            },
            {
              id: 'S0002',
              accountId: fix.loanId,
              tagIds: [],
              reconcileState: 'not-reconciled',
              action: 'amortization',
              value: autoCalc,
              shares: autoCalc,
            },
            {
              id: 'S0003',
              accountId: fix.interestId,
              tagIds: [],
              reconcileState: 'not-reconciled',
              action: 'interest',
              value: autoCalc,
              shares: autoCalc,
            },
          ],
        },
      },
    });

    // 1. Scheduled pivot spanning 2026-03 .. 2026-06 with forecastStartDate = '2026-04-15'
    const ieSched = computeIncomeExpensePivot(s, '2026-03-01', '2026-06-30', {
      interval: 'month',
      forecastStartDate: '2026-04-15',
      includeForecast: true,
      includeSchedules: true,
      includeActuals: true,
    });
    const expSec = ieSched.sections.find((sec) => sec.key === 'expense')!;
    const rentRow = expSec.rows.find((r) => r.accountId === fix.rentId)!;
    const intRow = expSec.rows.find((r) => r.accountId === fix.interestId)!;
    const fmt = (r: ReturnType<typeof rational> | null) =>
      formatDecimal(r ?? ZERO_RATIONAL, 2, { groupThousands: false });
    // Mar & Apr actual rent = 1100; May & Jun = 0
    expect(rentRow.cells.map(fmt)).toEqual(['1100.00', '1100.00', '0.00', '0.00']);
    // Loan interest evolves dynamically: May = $50.00, Jun = $47.75
    expect(intRow.cells.map(fmt)).toEqual(['0.00', '0.00', '50.00', '47.75']);

    // 2. includeActuals: false suppresses Mar/Apr actuals while preserving May/Jun forecast
    const ieNoActuals = computeIncomeExpensePivot(s, '2026-03-01', '2026-06-30', {
      interval: 'month',
      forecastStartDate: '2026-04-15',
      includeForecast: true,
      includeSchedules: true,
      includeActuals: false,
    });
    const noActExp = ieNoActuals.sections.find((sec) => sec.key === 'expense')!;
    expect(noActExp.rows.find((r) => r.accountId === fix.rentId)).toBeUndefined();
    const noActInt = noActExp.rows.find((r) => r.accountId === fix.interestId)!;
    expect(noActInt.cells.map(fmt)).toEqual(['0.00', '0.00', '50.00', '47.75']);

    // 3. Net Worth pivot with dynamic loan amortization & omitted forecastStartDate (defaults to lastModifiedDate '2026-04-15')
    const nwSched = computeNetWorthPivot(s, '2026-03-01', '2026-06-30', {
      interval: 'month',
      includeForecast: true,
      includeSchedules: true,
    });
    const liabSec = nwSched.sections.find((sec) => sec.key === 'liability')!;
    const loanNwRow = liabSec.rows.find((r) => r.accountId === fix.loanId)!;
    // Display owed in Net Worth Liabilities section: Mar=10000, Apr=10000, May=9550, Jun=9097.75
    expect(loanNwRow.cells.map(fmt)).toEqual(['10000.00', '10000.00', '9550.00', '9097.75']);

    // 4. Moving-average pivot projection
    const ieMa = computeIncomeExpensePivot(s, '2026-04-01', '2026-05-31', {
      interval: 'month',
      forecastStartDate: '2026-04-15',
      includeForecast: true,
      includeMovingAverage: true,
      forecastHistoryDays: 90,
      filter: { categoryIds: [fix.rentId] },
    });
    const maRent = ieMa.sections
      .find((sec) => sec.key === 'expense')!
      .rows.find((r) => r.accountId === fix.rentId)!;
    // History [2026-01-15 .. 2026-04-15]: 10000 + 1100 + 1100 = 12200 -> 12200/90 per day
    // Apr forecast days (Apr 16..30 = 15) => 1100 + 15*(12200/90)
    // May forecast days (31) => 31*(12200/90)
    expect(eqRational(maRent.cells[0]!, rational(1100n * 90n + 15n * 12200n, 90n))).toBe(true);
    expect(eqRational(maRent.cells[1]!, rational(31n * 12200n, 90n))).toBe(true);

    // 5. Pivot CSV export for 'forecast', 'income-expense', and 'net-worth' with forecast overlay
    const pivotCsv = exportSummaryReportCsv({
      state: s,
      kind: 'forecast',
      startDate: '2026-04-01',
      endDate: '2026-06-30',
      interval: 'month',
      fiscalStartMonth: 1,
      tableLayout: 'pivot',
      forecastStartDate: '2026-04-15',
      includeForecast: true,
      includeSchedules: true,
    });
    expect(pivotCsv).toContain('Auto Loan');
    expect(pivotCsv).toContain('9550.00');
    expect(pivotCsv).toContain('9097.75');

    const iePivotCsv = exportSummaryReportCsv({
      state: s,
      kind: 'income-expense',
      startDate: '2026-03-01',
      endDate: '2026-06-30',
      interval: 'month',
      fiscalStartMonth: 1,
      tableLayout: 'pivot',
      forecastStartDate: '2026-04-15',
      includeForecast: true,
      includeSchedules: true,
    });
    expect(iePivotCsv).toContain('Loan Interest');
    expect(iePivotCsv).toContain('50.00');
    expect(iePivotCsv).toContain('47.75');

    const nwPivotCsv = exportSummaryReportCsv({
      state: s,
      kind: 'net-worth',
      startDate: '2026-03-01',
      endDate: '2026-06-30',
      interval: 'month',
      fiscalStartMonth: 1,
      tableLayout: 'pivot',
      forecastStartDate: '2026-04-15',
      includeForecast: true,
      includeSchedules: true,
    });
    expect(nwPivotCsv).toContain('Auto Loan');
    expect(nwPivotCsv).toContain('9550.00');
    expect(nwPivotCsv).toContain('9097.75');

    // 6. Future window where forecastCutoff < startDate (e.g. nextquarter starting 2026-06-01 after 2026-04-15 cutoff)
    // Must still simulate May 1 loan payment so Jun 1 & Jul 1 interest splits match computeCashFlowForecast!
    const sWithBudget = applyLedgerCommand(s, {
      type: 'upsert-budget',
      budget: {
        name: 'Loan Budget',
        startDate: '2026-01-01',
        version: 2,
        allocations: {
          [fix.interestId]: {
            accountId: fix.interestId,
            level: 'monthly',
            includeSubaccounts: false,
            periods: { '2026-01-01': rational(60, 1) },
          },
        },
      },
    });
    const fullFc = computeCashFlowForecast(sWithBudget, {
      startDate: '2026-04-15',
      endDate: '2026-07-31',
      cycleDays: 30,
      method: 'scheduled',
    });
    const fcIntRow = fullFc.budgetForecastRows.find((r) => r.accountId === fix.interestId)!;
    const fcJunInt = fcIntRow.months.find((m) => m.label === '2026-06')!.projected;
    const fcJulInt = fcIntRow.months.find((m) => m.label === '2026-07')!.projected;

    const futureWindowIe = computeIncomeExpensePivot(sWithBudget, '2026-06-01', '2026-07-31', {
      interval: 'month',
      forecastStartDate: '2026-04-15',
      includeForecast: true,
      includeSchedules: true,
    });
    const fwIntRow = futureWindowIe.sections
      .find((sec) => sec.key === 'expense')!
      .rows.find((r) => r.accountId === fix.interestId)!;
    expect(fwIntRow.cells.map(fmt)).toEqual(['47.75', '45.49']);
    expect(eqRational(fwIntRow.cells[0]!, fcJunInt)).toBe(true);
    expect(eqRational(fwIntRow.cells[1]!, fcJulInt)).toBe(true);
  });
});
