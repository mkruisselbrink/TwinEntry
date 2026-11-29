// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  STANDARD_ACCOUNT_IDS,
  applyLedgerCommand,
  buildPeriodBuckets,
  computeAccountBalances,
  computeAccountRegisterRows,
  computeCategoryBreakdown,
  computeIncomeExpenseByPeriod,
  computeInvestmentHoldings,
  computeLoanAmortizationBreakdown,
  computeLoanPeriodicPayment,
  createEmptyLedgerState,
  deserializeWithRationals,
  findPayeeAutofillTemplate,
  fiscalYearStartForDate,
  formatDecimal,
  formatRational,
  getUpcomingScheduleOccurrences,
  isInvestmentTransaction,
  parseInvestmentTransaction,
  parseRational,
  rational,
  resolveAutoReportInterval,
  serializeWithRationals,
  summarizeTransactionForEntityView,
  type LedgerCommand,
  type LedgerState,
} from './index.js';

describe('LedgerCommand reducers, balances, stock splits, schedules, loans & reports', () => {
  it('enforces double-entry balance, supports multi-currency & stock splits, and reconciles statements', () => {
    let state: LedgerState = createEmptyLedgerState('USD', '2026-01-01');

    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        id: 'A000001',
        name: 'Primary Checking',
        type: 'checking',
        parentId: STANDARD_ACCOUNT_IDS.asset,
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: true,
      },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        id: 'A000002',
        name: 'Euro Travel Cash',
        type: 'cash',
        parentId: STANDARD_ACCOUNT_IDS.asset,
        institutionId: null,
        currencyId: 'EUR',
        closed: false,
        favorite: false,
      },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        id: 'A000003',
        name: 'Salary',
        type: 'income',
        parentId: STANDARD_ACCOUNT_IDS.income,
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: false,
      },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        id: 'A000004',
        name: 'Groceries',
        type: 'expense',
        parentId: STANDARD_ACCOUNT_IDS.expense,
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: false,
      },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-payee',
      payee: { id: 'P000001', name: 'Fresh Market' },
    });

    // Reject unbalanced splits
    expect(() =>
      applyLedgerCommand(state, {
        type: 'upsert-transaction',
        transaction: {
          postDate: '2026-03-01',
          commodity: 'USD',
          splits: [
            {
              accountId: 'A000001',
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: rational(-50, 1),
              shares: rational(-50, 1),
            },
          ],
        },
      }),
    ).toThrow(/balance to zero/);

    // Deposit $3,000 salary (cleared)
    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000001',
        postDate: '2026-03-01',
        commodity: 'USD',
        splits: [
          {
            accountId: 'A000001',
            tagIds: [],
            reconcileState: 'cleared',
            value: rational(3000, 1),
            shares: rational(3000, 1),
          },
          {
            accountId: 'A000003',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(-3000, 1),
            shares: rational(-3000, 1),
          },
        ],
      },
    });

    // Multi-currency transfer: $110 USD -> €100 EUR
    state = applyLedgerCommand(state, {
      type: 'upsert-price',
      price: {
        fromId: 'EUR',
        toId: 'USD',
        date: '2026-03-05',
        rate: parseRational('110/100'),
        source: 'User',
      },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000002',
        postDate: '2026-03-05',
        commodity: 'USD',
        splits: [
          {
            accountId: 'A000001',
            tagIds: [],
            reconcileState: 'cleared',
            value: rational(-110, 1),
            shares: rational(-110, 1),
          },
          {
            accountId: 'A000002',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(110, 1),
            shares: rational(100, 1),
          },
        ],
      },
    });

    // Grocery spend $85.40 (uncleared)
    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000003',
        postDate: '2026-03-10',
        commodity: 'USD',
        splits: [
          {
            accountId: 'A000001',
            payeeId: 'P000001',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: parseRational('-85.40'),
            shares: parseRational('-85.40'),
            memo: 'Weekly produce',
          },
          {
            accountId: 'A000004',
            payeeId: 'P000001',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: parseRational('85.40'),
            shares: parseRational('85.40'),
          },
        ],
      },
    });

    // Finish statement reconciliation as of 2026-03-06 for $2,890.00
    state = applyLedgerCommand(state, {
      type: 'finish-reconciliation',
      accountId: 'A000001',
      statementDate: '2026-03-06',
      endingBalance: rational(2890, 1),
    });

    const summary = computeAccountBalances(state);
    expect(formatDecimal(summary.byAccount['A000001'].nativeReconciled, 2)).toBe('2,890.00');
    expect(formatDecimal(summary.byAccount['A000001'].nativeTotal, 2)).toBe('2,804.60');
    expect(formatDecimal(summary.byAccount['A000002'].nativeTotal, 2)).toBe('100.00');
    expect(formatDecimal(summary.byAccount['A000002'].baseTotal, 2)).toBe('110.00');
    expect(formatDecimal(summary.netWorth, 2)).toBe('2,914.60');

    const regRows = computeAccountRegisterRows(state, 'A000001');
    expect(regRows).toHaveLength(3);
    expect(regRows[0].reconcileState).toBe('reconciled');
    expect(formatDecimal(regRows[2].runningBalance, 2)).toBe('2,804.60');

    const autofill = findPayeeAutofillTemplate(state, 'P000001', 'A000001');
    expect(autofill?.defaultCategoryOrAccountId).toBe('A000004');
    expect(formatDecimal(autofill!.lastAmountInCurrentAccount!, 2)).toBe('-85.40');

    const incExp = computeIncomeExpenseByPeriod(state, '2026-03-01', '2026-03-31', 'month');
    expect(formatDecimal(incExp[0].income, 2)).toBe('3,000.00');
    expect(formatDecimal(incExp[0].expense, 2)).toBe('85.40');
    expect(formatDecimal(incExp[0].netSavings, 2)).toBe('2,914.60');

    const catBreakdown = computeCategoryBreakdown(state, '2026-03-01', '2026-03-31');
    expect(catBreakdown.rows).toHaveLength(2);
  });

  it('computes stock split factors, investment holdings, schedules, loans & JSON serialization', () => {
    let state = createEmptyLedgerState('USD', '2026-01-01');
    state = applyLedgerCommand(state, {
      type: 'upsert-security',
      security: {
        id: 'E000001',
        name: 'Vanguard Total Stock ETF',
        symbol: 'VTI',
        type: 'stock',
        tradingCurrency: 'USD',
        smallestAccountFraction: 10000,
        pricePrecision: 4,
      },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        id: 'A000010',
        name: 'Brokerage Cash',
        type: 'checking',
        parentId: STANDARD_ACCOUNT_IDS.asset,
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: false,
      },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        id: 'A000011',
        name: 'Brokerage Portfolio',
        type: 'investment',
        parentId: STANDARD_ACCOUNT_IDS.asset,
        institutionId: null,
        currencyId: 'USD',
        brokerageAccountId: 'A000010',
        closed: false,
        favorite: false,
      },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        id: 'A000012',
        name: 'VTI',
        type: 'stock',
        parentId: 'A000011',
        institutionId: null,
        currencyId: 'E000001',
        closed: false,
        favorite: false,
      },
    });

    // Buy 10 shares @ $200 = $2,000, then 2-for-1 stock split, then price rises to $120 (= $2,400)
    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        postDate: '2026-01-15',
        commodity: 'USD',
        splits: [
          {
            accountId: 'A000010',
            tagIds: [],
            reconcileState: 'cleared',
            value: rational(-2000, 1),
            shares: rational(-2000, 1),
          },
          {
            accountId: 'A000012',
            action: 'buy-shares',
            tagIds: [],
            reconcileState: 'cleared',
            value: rational(2000, 1),
            shares: rational(10, 1),
            price: rational(200, 1),
          },
        ],
      },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        postDate: '2026-02-01',
        commodity: 'USD',
        splits: [
          {
            accountId: 'A000012',
            action: 'split-shares',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(0, 1),
            shares: rational(2, 1),
          },
        ],
      },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-price',
      price: {
        fromId: 'E000001',
        toId: 'USD',
        date: '2026-04-01',
        rate: rational(120, 1),
        source: 'User',
      },
    });

    const holdings = computeInvestmentHoldings(state, 'A000011');
    expect(holdings).toHaveLength(1);
    expect(formatRational(holdings[0].shares)).toBe('20/1');
    expect(formatDecimal(holdings[0].marketValueTrading, 2)).toBe('2,400.00');
    expect(formatDecimal(holdings[0].unrealizedGainTrading, 2)).toBe('400.00');

    // Loan amortization check: $300,000 @ 6.0% annual monthly
    const pmt = computeLoanPeriodicPayment(rational(300_000, 1), rational(6, 1), 360, 12);
    expect(formatDecimal(pmt, 2)).toBe('1,798.65');
    const breakdown = computeLoanAmortizationBreakdown(
      rational(300_000, 1),
      rational(6, 1),
      pmt,
      12,
    );
    expect(formatDecimal(breakdown.interestPortion, 2)).toBe('1,500.00');
    expect(formatDecimal(breakdown.principalPortion, 2)).toBe('298.65');

    // Schedule enter & JSON command round-trip
    const scheduleCmd: LedgerCommand = {
      type: 'upsert-schedule',
      schedule: {
        id: 'SCH000001',
        name: 'Internet Bill',
        type: 'bill',
        occurrence: 'monthly',
        occurrenceMultiplier: 1,
        startDate: '2026-04-10',
        nextDueDate: '2026-04-10',
        weekendOption: 'move-after',
        fixed: true,
        autoEnter: false,
        finished: false,
        recordedDates: [],
        templateTransaction: {
          id: '',
          uuid: 'tmpl-1',
          postDate: '2026-04-10',
          commodity: 'USD',
          splits: [
            {
              id: 'S0001',
              accountId: 'A000010',
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: rational(-75, 1),
              shares: rational(-75, 1),
            },
            {
              id: 'S0002',
              accountId: STANDARD_ACCOUNT_IDS.expense,
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: rational(75, 1),
              shares: rational(75, 1),
            },
          ],
        },
      },
    };
    const roundTrippedCmd = deserializeWithRationals<LedgerCommand>(
      serializeWithRationals(scheduleCmd),
    );
    state = applyLedgerCommand(state, roundTrippedCmd);

    const upcoming = getUpcomingScheduleOccurrences(state, '2026-04-15', 30);
    expect(upcoming).toHaveLength(1);
    expect(upcoming[0].isOverdue).toBe(true);
    expect(upcoming[0].overdueCount).toBe(1);
    expect(upcoming[0].daysFromReference).toBe(-5);

    // 15-month overdue check: consolidates into a single row anchored at the oldest overdue date
    const multiOverdue = getUpcomingScheduleOccurrences(state, '2027-06-15', 30);
    expect(multiOverdue).toHaveLength(1);
    expect(multiOverdue[0].adjustedDueDate).toBe('2026-04-10');
    expect(multiOverdue[0].overdueCount).toBe(15);

    state = applyLedgerCommand(state, {
      type: 'enter-schedule-occurrence',
      scheduleId: 'SCH000001',
      rawDueDate: '2026-04-10',
      postDate: '2026-04-10',
    });
    expect(state.schedules['SCH000001'].nextDueDate).toBe('2026-05-10');
  });

  it('never uses future prices or fabricates 1:1 rates, includes weekend move-before at horizon boundary, and preserves counter-split reconcile state on edits', () => {
    let state = createEmptyLedgerState('USD', '2026-01-01');
    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        id: 'A000001',
        name: 'Checking USD',
        type: 'checking',
        parentId: STANDARD_ACCOUNT_IDS.asset,
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: false,
      },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        id: 'A000002',
        name: 'Savings USD',
        type: 'savings',
        parentId: STANDARD_ACCOUNT_IDS.asset,
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: false,
      },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        id: 'A000003',
        name: 'Tokyo Cash JPY',
        type: 'cash',
        parentId: STANDARD_ACCOUNT_IDS.asset,
        institutionId: null,
        currencyId: 'JPY',
        closed: false,
        favorite: false,
      },
    });

    // Deposit ¥10,000 on 2026-03-01 while the only JPY->USD price is in the future (2026-04-01)
    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000001',
        postDate: '2026-03-01',
        commodity: 'USD',
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            tagIds: [],
            reconcileState: 'cleared',
            value: rational(-67, 1),
            shares: rational(-67, 1),
          },
          {
            id: 'S0002',
            accountId: 'A000003',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(67, 1),
            shares: rational(10000, 1),
          },
        ],
      },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-price',
      price: {
        fromId: 'JPY',
        toId: 'USD',
        date: '2026-04-01',
        rate: rational(7, 1000),
        source: 'User',
      },
    });

    // As of 2026-03-15 (before 2026-04-01 price), JPY must be flagged unpriced (0 USD, NOT 10,000 USD @ 1:1 and NOT 70 USD from future!)
    const marchSnap = computeAccountBalances(state, '2026-03-15');
    expect(marchSnap.unpricedAccountIds).toEqual(['A000003']);
    expect(formatDecimal(marchSnap.byAccount['A000003'].baseTotal, 2)).toBe('0.00');

    // As of 2026-04-05 (after 2026-04-01 price), JPY converts cleanly at 0.007 -> $70.00
    const aprilSnap = computeAccountBalances(state, '2026-04-05');
    expect(aprilSnap.unpricedAccountIds).toEqual([]);
    expect(formatDecimal(aprilSnap.byAccount['A000003'].baseTotal, 2)).toBe('70.00');

    // Weekend move-before boundary: cutoff 2026-04-17 (Fri) with raw due 2026-04-18 (Sat, move-before -> Fri 2026-04-17)
    state = applyLedgerCommand(state, {
      type: 'upsert-schedule',
      schedule: {
        id: 'SCH000010',
        name: 'Weekend Boundary Bill',
        type: 'bill',
        occurrence: 'monthly',
        occurrenceMultiplier: 1,
        startDate: '2026-04-18',
        nextDueDate: '2026-04-18',
        weekendOption: 'move-before',
        fixed: true,
        autoEnter: false,
        finished: false,
        recordedDates: [],
        templateTransaction: {
          id: '',
          uuid: 'tmpl-wknd',
          postDate: '2026-04-18',
          commodity: 'USD',
          splits: [
            {
              id: 'S0001',
              accountId: 'A000001',
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: rational(-50, 1),
              shares: rational(-50, 1),
            },
            {
              id: 'S0002',
              accountId: STANDARD_ACCOUNT_IDS.expense,
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: rational(50, 1),
              shares: rational(50, 1),
            },
          ],
        },
      },
    });
    const boundaryUpcoming = getUpcomingScheduleOccurrences(state, '2026-04-15', 2);
    expect(boundaryUpcoming).toHaveLength(1);
    expect(boundaryUpcoming[0].rawDueDate).toBe('2026-04-18');
    expect(boundaryUpcoming[0].adjustedDueDate).toBe('2026-04-17');
  });

  it('summarizes Account vs Category/Transfer links consistently regardless of KMyMoney split ordering', () => {
    let state = createEmptyLedgerState('USD', '2026-01-01');
    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        id: 'A000001',
        name: 'Visa Card',
        type: 'credit-card',
        parentId: STANDARD_ACCOUNT_IDS.liability,
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: false,
      },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        id: 'A000002',
        name: 'Checking',
        type: 'checking',
        parentId: STANDARD_ACCOUNT_IDS.asset,
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: false,
      },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        id: 'A000020',
        name: 'Moving & Storage',
        type: 'expense',
        parentId: STANDARD_ACCOUNT_IDS.expense,
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: false,
      },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-payee',
      payee: { id: 'P000001', name: '1-800-Pack Rat LLC' },
    });

    // Tx A: S0001 = credit card account, S0002 = expense category
    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000001',
        postDate: '2026-03-01',
        commodity: 'USD',
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            payeeId: 'P000001',
            tagIds: [],
            reconcileState: 'reconciled',
            value: rational(-250, 1),
            shares: rational(-250, 1),
            memo: 'Pod delivery',
          },
          {
            id: 'S0002',
            accountId: 'A000020',
            payeeId: 'P000001',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(250, 1),
            shares: rational(250, 1),
          },
        ],
      },
    });

    // Tx B: S0001 = expense category FIRST, S0002 = credit card account SECOND
    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000002',
        postDate: '2026-04-01',
        commodity: 'USD',
        splits: [
          {
            id: 'S0001',
            accountId: 'A000020',
            payeeId: 'P000001',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(250, 1),
            shares: rational(250, 1),
            memo: 'Monthly storage',
          },
          {
            id: 'S0002',
            accountId: 'A000001',
            payeeId: 'P000001',
            tagIds: [],
            reconcileState: 'cleared',
            value: rational(-250, 1),
            shares: rational(-250, 1),
          },
        ],
      },
    });

    const sumA = summarizeTransactionForEntityView(
      state,
      state.transactions['T000000000000000001'],
      { payeeId: 'P000001' },
    );
    const sumB = summarizeTransactionForEntityView(
      state,
      state.transactions['T000000000000000002'],
      { payeeId: 'P000001' },
    );

    expect(sumA.accountLinks.map((l) => l.label)).toEqual(['Visa Card']);
    expect(sumB.accountLinks.map((l) => l.label)).toEqual(['Visa Card']);
    expect(sumA.categoryOrTransferLinks.map((l) => l.label)).toEqual(['Moving & Storage']);
    expect(sumB.categoryOrTransferLinks.map((l) => l.label)).toEqual(['Moving & Storage']);
    expect(sumA.accountLinks[0].splitId).toBe('S0001');
    expect(sumB.accountLinks[0].splitId).toBe('S0002');
    expect(sumA.categoryOrTransferLinks[0].splitId).toBe('S0002');
    expect(sumB.categoryOrTransferLinks[0].splitId).toBe('S0001');
    expect(formatDecimal(sumA.amount, 2)).toBe('-250.00');
    expect(formatDecimal(sumB.amount, 2)).toBe('-250.00');

    // Fiscal year bucketing & multi-decade auto interval scaling
    expect(fiscalYearStartForDate('2026-04-15', 7)).toBe('2025-07-01');
    expect(fiscalYearStartForDate('2026-09-01', 7)).toBe('2026-07-01');

    const fyBuckets = buildPeriodBuckets('2024-07-01', '2026-06-30', 'year', 7);
    expect(fyBuckets.map((b) => b.label)).toEqual(['FY 2024–25', 'FY 2025–26']);
    expect(fyBuckets[0]).toEqual({
      label: 'FY 2024–25',
      startDate: '2024-07-01',
      endDate: '2025-06-30',
    });

    expect(resolveAutoReportInterval('2012-01-01', '2026-04-15', 'income-expense')).toBe('year');
    expect(resolveAutoReportInterval('2012-01-01', '2026-04-15', 'net-worth')).toBe('year');
    expect(resolveAutoReportInterval('2023-05-01', '2026-04-15', 'net-worth')).toBe('month');
  });

  it('projects unified investment portfolio registers and edits investment trades while preserving reconciled splits', () => {
    let state = createEmptyLedgerState('USD', '2026-01-01');
    state = applyLedgerCommand(state, {
      type: 'upsert-security',
      security: {
        id: 'E000001',
        name: 'Vanguard Total Stock ETF',
        symbol: 'VTI',
        type: 'stock',
        tradingCurrency: 'USD',
        smallestAccountFraction: 10000,
        pricePrecision: 4,
      },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        id: 'A000010',
        name: 'Brokerage Cash',
        type: 'checking',
        parentId: STANDARD_ACCOUNT_IDS.asset,
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: false,
      },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        id: 'A000011',
        name: 'Taxable Portfolio',
        type: 'investment',
        parentId: STANDARD_ACCOUNT_IDS.asset,
        institutionId: null,
        currencyId: 'USD',
        brokerageAccountId: 'A000010',
        closed: false,
        favorite: false,
      },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        id: 'A000013',
        name: 'Dividends',
        type: 'income',
        parentId: STANDARD_ACCOUNT_IDS.income,
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: false,
      },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        id: 'A000014',
        name: 'Broker Commissions',
        type: 'expense',
        parentId: STANDARD_ACCOUNT_IDS.expense,
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: false,
      },
    });

    // Record Buy 10 VTI @ $250 + $4.95 commission
    state = applyLedgerCommand(state, {
      type: 'record-investment-trade',
      spec: {
        investmentAccountId: 'A000011',
        securityId: 'E000001',
        postDate: '2026-02-10',
        action: 'buy',
        brokerageAccountId: 'A000010',
        feeCategoryId: 'A000014',
        shares: rational(10, 1),
        pricePerShare: rational(250, 1),
        feeAmount: parseRational('4.95'),
        memo: 'Initial lot',
      },
    });

    const buyTxId = Object.keys(state.transactions)[0];
    const buyTx = state.transactions[buyTxId];
    expect(isInvestmentTransaction(state, buyTx)).toBe(true);

    // Reconcile the brokerage split on A000010 via statement reconciliation
    const brokSplit = buyTx.splits.find((s) => s.accountId === 'A000010')!;
    state = applyLedgerCommand(state, {
      type: 'set-split-reconcile-state',
      transactionId: buyTxId,
      splitId: brokSplit.id,
      reconcileState: 'cleared',
    });
    state = applyLedgerCommand(state, {
      type: 'finish-reconciliation',
      accountId: 'A000010',
      statementDate: '2026-02-28',
      endingBalance: brokSplit.shares,
    });

    // Parse & edit in-place -> brokerage split keeps its split ID and 'reconciled' state
    const parsed = parseInvestmentTransaction(state, state.transactions[buyTxId]);
    expect(parsed?.action).toBe('buy');
    expect(parsed?.investmentAccountId).toBe('A000011');
    expect(formatDecimal(parsed!.shares!, 0)).toBe('10');
    expect(formatDecimal(parsed!.pricePerShare!, 2)).toBe('250.00');
    expect(formatDecimal(parsed!.feeAmount!, 2)).toBe('4.95');

    state = applyLedgerCommand(state, {
      type: 'record-investment-trade',
      spec: {
        editingTransactionId: buyTxId,
        investmentAccountId: parsed!.investmentAccountId,
        securityId: parsed!.securityId,
        postDate: parsed!.postDate,
        action: 'buy',
        brokerageAccountId: parsed!.brokerageAccountId,
        feeCategoryId: parsed!.feeCategoryId,
        shares: parsed!.shares,
        pricePerShare: parsed!.pricePerShare,
        feeAmount: parsed!.feeAmount,
        memo: 'Initial lot (updated note)',
      },
    });

    const updatedTx = state.transactions[buyTxId];
    const updatedBrokSplit = updatedTx.splits.find((s) => s.accountId === 'A000010')!;
    expect(updatedBrokSplit.id).toBe(brokSplit.id);
    expect(updatedBrokSplit.reconcileState).toBe('reconciled');
    expect(updatedTx.memo).toBe('Initial lot (updated note)');

    // Record Cash Dividend of $35.00
    state = applyLedgerCommand(state, {
      type: 'record-investment-trade',
      spec: {
        investmentAccountId: 'A000011',
        securityId: 'E000001',
        postDate: '2026-03-25',
        action: 'dividend',
        brokerageAccountId: 'A000010',
        incomeCategoryId: 'A000013',
        dividendCashAmount: rational(35, 1),
        memo: 'Q1 distribution',
      },
    });

    // Parent 'investment' account register aggregates child 'stock' sub-account rows
    const portfolioRows = computeAccountRegisterRows(state, 'A000011');
    expect(portfolioRows).toHaveLength(2);
    expect(portfolioRows[0].payeeName).toBe('VTI · Buy');
    expect(portfolioRows[0].memo).toContain('10 sh @ $250.00');
    expect(portfolioRows[1].payeeName).toBe('VTI · Dividend');
    expect(portfolioRows[1].memo).toContain('Dividend $35.00');
  });
});
