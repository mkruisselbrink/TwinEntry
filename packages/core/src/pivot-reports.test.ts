// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  PIVOT_AUTO_MAX_COLUMNS,
  STANDARD_ACCOUNT_IDS,
  applyLedgerCommand,
  buildPeriodBuckets,
  computeAccountBalancesReport,
  computeIncomeExpenseByPeriod,
  computeIncomeExpensePivot,
  computeNetWorthPivot,
  computeNetWorthTimeline,
  createEmptyLedgerState,
  exportAccountBalancesReportCsv,
  exportPivotReportCsv,
  extractPivotChartSeries,
  formatDecimal,
  parseRational,
  rational,
  resolveEffectivePivotLayout,
  type LedgerState,
} from './index.js';

function buildMultiYearTestLedger(): LedgerState {
  let s = createEmptyLedgerState('USD', '2024-01-01');
  const accounts = [
    {
      id: 'A000001',
      name: 'Main Checking',
      type: 'checking' as const,
      parentId: STANDARD_ACCOUNT_IDS.asset,
      institutionId: 'I000001',
      currencyId: 'USD',
      number: '1001',
      closed: false,
      favorite: true,
    },
    {
      id: 'A000002',
      name: 'Euro Vault',
      type: 'savings' as const,
      parentId: STANDARD_ACCOUNT_IDS.asset,
      institutionId: 'I000001',
      currencyId: 'EUR',
      closed: false,
      favorite: false,
    },
    {
      id: 'A000003',
      name: 'Brokerage Portfolio',
      type: 'investment' as const,
      parentId: STANDARD_ACCOUNT_IDS.asset,
      institutionId: 'I000002',
      currencyId: 'USD',
      closed: false,
      favorite: true,
    },
    {
      id: 'A000004',
      name: 'VTI',
      type: 'stock' as const,
      parentId: 'A000003',
      institutionId: 'I000002',
      currencyId: 'E000001',
      closed: false,
      favorite: false,
    },
    {
      id: 'A000005',
      name: 'Rewards Visa',
      type: 'credit-card' as const,
      parentId: STANDARD_ACCOUNT_IDS.liability,
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
    {
      id: 'A000006',
      name: 'Paid-Off Auto Loan',
      type: 'loan' as const,
      parentId: STANDARD_ACCOUNT_IDS.liability,
      institutionId: 'I000001',
      currencyId: 'USD',
      closed: true,
      favorite: false,
    },
    {
      id: 'A000007',
      name: 'Unused Cash Envelope',
      type: 'cash' as const,
      parentId: STANDARD_ACCOUNT_IDS.asset,
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
    {
      id: 'A000010',
      name: 'Salary',
      type: 'income' as const,
      parentId: STANDARD_ACCOUNT_IDS.income,
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
    {
      id: 'A000020',
      name: 'Housing',
      type: 'expense' as const,
      parentId: STANDARD_ACCOUNT_IDS.expense,
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
    {
      id: 'A000021',
      name: 'Utilities',
      type: 'expense' as const,
      parentId: 'A000020',
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
    {
      id: 'A000022',
      name: 'Repairs',
      type: 'expense' as const,
      parentId: 'A000020',
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
    {
      id: 'A000023',
      name: 'Unused Hobby',
      type: 'expense' as const,
      parentId: STANDARD_ACCOUNT_IDS.expense,
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
  ];

  s = applyLedgerCommand(s, {
    type: 'upsert-institution',
    institution: { id: 'I000001', name: 'First Credit Union' },
  });
  s = applyLedgerCommand(s, {
    type: 'upsert-institution',
    institution: { id: 'I000002', name: 'Vanguard' },
  });
  s = applyLedgerCommand(s, {
    type: 'upsert-security',
    security: {
      id: 'E000001',
      name: 'Total Stock ETF',
      symbol: 'VTI',
      type: 'stock',
      tradingCurrency: 'USD',
      smallestAccountFraction: 10000,
      pricePrecision: 4,
    },
  });
  for (const account of accounts) {
    s = applyLedgerCommand(s, { type: 'upsert-account', account });
  }

  s = applyLedgerCommand(s, {
    type: 'import-prices',
    prices: [
      { fromId: 'EUR', toId: 'USD', date: '2024-01-01', rate: parseRational('1.10'), source: 'FX' },
      { fromId: 'EUR', toId: 'USD', date: '2025-01-01', rate: parseRational('1.20'), source: 'FX' },
      { fromId: 'E000001', toId: 'USD', date: '2024-06-01', rate: rational(200, 1), source: 'Mkt' },
      { fromId: 'E000001', toId: 'USD', date: '2025-06-01', rate: rational(250, 1), source: 'Mkt' },
    ],
  });

  // 2024: Salary +5000, Housing direct +300, Housing:Utilities +200, Auto Loan -1000 then paid off in 2025
  s = applyLedgerCommand(s, {
    type: 'upsert-transaction',
    transaction: {
      id: 'T000000000000000001',
      postDate: '2024-03-15',
      commodity: 'USD',
      splits: [
        {
          accountId: 'A000001',
          tagIds: [],
          reconcileState: 'reconciled',
          value: rational(5000, 1),
          shares: rational(5000, 1),
        },
        {
          accountId: 'A000010',
          tagIds: [],
          reconcileState: 'not-reconciled',
          value: rational(-5000, 1),
          shares: rational(-5000, 1),
        },
      ],
    },
  });
  s = applyLedgerCommand(s, {
    type: 'upsert-transaction',
    transaction: {
      id: 'T000000000000000002',
      postDate: '2024-05-10',
      commodity: 'USD',
      splits: [
        {
          accountId: 'A000005',
          tagIds: [],
          reconcileState: 'cleared',
          value: rational(-500, 1),
          shares: rational(-500, 1),
        },
        {
          accountId: 'A000020',
          tagIds: [],
          reconcileState: 'not-reconciled',
          value: rational(300, 1),
          shares: rational(300, 1),
        },
        {
          accountId: 'A000021',
          tagIds: [],
          reconcileState: 'not-reconciled',
          value: rational(200, 1),
          shares: rational(200, 1),
        },
      ],
    },
  });
  // Buy 10 shares of VTI @ $200 = $2000 from Checking
  s = applyLedgerCommand(s, {
    type: 'upsert-transaction',
    transaction: {
      id: 'T000000000000000003',
      postDate: '2024-06-15',
      commodity: 'USD',
      splits: [
        {
          accountId: 'A000001',
          tagIds: [],
          reconcileState: 'cleared',
          value: rational(-2000, 1),
          shares: rational(-2000, 1),
        },
        {
          accountId: 'A000004',
          action: 'buy-shares',
          tagIds: [],
          reconcileState: 'cleared',
          value: rational(2000, 1),
          shares: rational(10, 1),
        },
      ],
    },
  });
  // Transfer €1000 ($1100 in 2024) into Euro Vault from Checking
  s = applyLedgerCommand(s, {
    type: 'upsert-transaction',
    transaction: {
      id: 'T000000000000000004',
      postDate: '2024-07-01',
      commodity: 'USD',
      splits: [
        {
          accountId: 'A000001',
          tagIds: [],
          reconcileState: 'cleared',
          value: rational(-1100, 1),
          shares: rational(-1100, 1),
        },
        {
          accountId: 'A000002',
          tagIds: [],
          reconcileState: 'cleared',
          value: rational(1100, 1),
          shares: rational(1000, 1),
        },
      ],
    },
  });
  // Auto loan balance in 2024 (-$1000 owed against Checking +$1000), paid off in 2025
  s = applyLedgerCommand(s, {
    type: 'upsert-transaction',
    transaction: {
      id: 'T000000000000000005',
      postDate: '2024-02-01',
      commodity: 'USD',
      splits: [
        {
          accountId: 'A000001',
          tagIds: [],
          reconcileState: 'reconciled',
          value: rational(1000, 1),
          shares: rational(1000, 1),
        },
        {
          accountId: 'A000006',
          tagIds: [],
          reconcileState: 'reconciled',
          value: rational(-1000, 1),
          shares: rational(-1000, 1),
        },
      ],
    },
  });
  s = applyLedgerCommand(s, {
    type: 'upsert-transaction',
    transaction: {
      id: 'T000000000000000006',
      postDate: '2025-02-01',
      commodity: 'USD',
      splits: [
        {
          accountId: 'A000001',
          tagIds: [],
          reconcileState: 'reconciled',
          value: rational(-1000, 1),
          shares: rational(-1000, 1),
        },
        {
          accountId: 'A000006',
          tagIds: [],
          reconcileState: 'reconciled',
          value: rational(1000, 1),
          shares: rational(1000, 1),
        },
      ],
    },
  });
  // 2025: Salary +6000, Housing:Repairs +750
  s = applyLedgerCommand(s, {
    type: 'upsert-transaction',
    transaction: {
      id: 'T000000000000000007',
      postDate: '2025-04-10',
      commodity: 'USD',
      splits: [
        {
          accountId: 'A000001',
          tagIds: [],
          reconcileState: 'cleared',
          value: rational(6000, 1),
          shares: rational(6000, 1),
        },
        {
          accountId: 'A000010',
          tagIds: [],
          reconcileState: 'not-reconciled',
          value: rational(-6000, 1),
          shares: rational(-6000, 1),
        },
      ],
    },
  });
  s = applyLedgerCommand(s, {
    type: 'upsert-transaction',
    transaction: {
      id: 'T000000000000000008',
      postDate: '2025-08-20',
      commodity: 'USD',
      splits: [
        {
          accountId: 'A000001',
          tagIds: [],
          reconcileState: 'cleared',
          value: rational(-750, 1),
          shares: rational(-750, 1),
        },
        {
          accountId: 'A000022',
          tagIds: [],
          reconcileState: 'not-reconciled',
          value: rational(750, 1),
          shares: rational(750, 1),
        },
      ],
    },
  });

  return s;
}

describe('KMyMoney 2D Pivot Reports & Account Balances Engine', () => {
  it('supports expanded period bucket granularities (none, day, week, bimonth)', () => {
    expect(buildPeriodBuckets('', '', 'none')).toEqual([]);
    expect(buildPeriodBuckets('2026-01-01', 'invalid', 'month')).toEqual([]);
    expect(buildPeriodBuckets('2026-01-01', '2026-12-31', 'none')).toEqual([
      { label: '2026-01-01 – 2026-12-31', startDate: '2026-01-01', endDate: '2026-12-31' },
    ]);
    expect(buildPeriodBuckets('2026-01-01', '2026-01-04', 'day')).toHaveLength(4);
    expect(buildPeriodBuckets('2026-01-01', '2026-01-16', 'week')).toHaveLength(3);
    const bi = buildPeriodBuckets('2026-01-01', '2026-06-30', 'bimonth');
    expect(bi.map((b) => b.label)).toEqual(['2026-01–02', '2026-03–04', '2026-05–06']);
  });

  it('computes hierarchical Income & Expenses pivot (R000019) with subtotals, row totals, negateExpenses, and exact timeline parity', () => {
    const state = buildMultiYearTestLedger();
    const grid = computeIncomeExpensePivot(state, '2024-01-01', '2025-12-31', {
      interval: 'year',
      detailLevel: 'all',
      showRowTotals: true,
      showColumnTotals: true,
      includeUnused: false,
      negateExpenses: false,
      filter: { accountGroups: ['expense', 'income'], includeTransfers: false },
    });

    expect(grid.columns.map((c) => c.label)).toEqual(['2024', '2025']);
    expect(grid.sections.map((s) => s.key)).toEqual(['income', 'expense']);

    const incSec = grid.sections[0];
    expect(incSec.rows.map((r) => r.label)).toEqual(['Salary']);
    expect(incSec.rows[0].cells.map((c) => formatDecimal(c!, 2))).toEqual(['5,000.00', '6,000.00']);
    expect(formatDecimal(incSec.rows[0].rowTotal!, 2)).toBe('11,000.00');

    const expSec = grid.sections[1];
    // Housing has direct +300 in 2024, Repairs +750 in 2025, Utilities +200 in 2024, plus Total Housing subtotal; Unused Hobby omitted
    expect(expSec.rows.map((r) => `${r.kind}:${r.label}`)).toEqual([
      'group-header:Housing',
      'item:Repairs',
      'item:Utilities',
      'subtotal:Total Housing',
    ]);
    const subtotalRow = expSec.rows[3];
    expect(subtotalRow.cells.map((c) => formatDecimal(c!, 2))).toEqual(['500.00', '750.00']);
    expect(formatDecimal(subtotalRow.rowTotal!, 2)).toBe('1,250.00');

    expect(grid.grandTotals.map((c) => formatDecimal(c!, 2))).toEqual(['4,500.00', '5,250.00']);
    expect(formatDecimal(grid.grandRowTotal!, 2)).toBe('9,750.00');

    // Exact Rational parity with computeIncomeExpenseByPeriod
    const timeline = computeIncomeExpenseByPeriod(state, '2024-01-01', '2025-12-31', 'year');
    expect(grid.grandTotals).toEqual(timeline.map((t) => t.netSavings));

    // negateExpenses = true flips expense sign while preserving identical Grand Total
    const negGrid = computeIncomeExpensePivot(state, '2024-01-01', '2025-12-31', {
      interval: 'year',
      detailLevel: 'top-level',
      negateExpenses: true,
    });
    expect(negGrid.sections[1].rows[0].cells.map((c) => formatDecimal(c!, 2))).toEqual([
      '-500.00',
      '-750.00',
    ]);
    expect(negGrid.grandTotals).toEqual(grid.grandTotals);

    // includeUnused = true exposes Unused Hobby
    const withUnused = computeIncomeExpensePivot(state, '2024-01-01', '2025-12-31', {
      interval: 'year',
      includeUnused: true,
    });
    expect(withUnused.sections[1].rows.some((r) => r.label === 'Unused Hobby')).toBe(true);
  });

  it('computes Net Worth pivot (R000018) with detail="top-level" stock rollups, liability inversion, historical closed loan, and convertCurrency=false', () => {
    const state = buildMultiYearTestLedger();
    const topGrid = computeNetWorthPivot(state, '2024-01-01', '2025-12-31', {
      interval: 'year',
      detailLevel: 'top-level',
      showRowTotals: false,
      showColumnTotals: true,
      filter: { accountGroups: ['asset', 'liability'], includeTransfers: false },
    });

    expect(topGrid.showRowTotals).toBe(false);
    const assetSec = topGrid.sections.find((s) => s.key === 'asset')!;
    const liabSec = topGrid.sections.find((s) => s.key === 'liability')!;

    // VTI (10 shares @ $200 = $2000 in 2024; @ $250 = $2500 in 2025) rolled into Brokerage Portfolio!
    const brokerageRow = assetSec.rows.find((r) => r.label === 'Brokerage Portfolio')!;
    expect(brokerageRow.cells.map((c) => formatDecimal(c!, 2))).toEqual(['2,000.00', '2,500.00']);
    expect(brokerageRow.rowTotal).toBeNull();

    // Paid-Off Auto Loan is closed, but had $1,000 owed in 2024 -> appears as +1,000.00 in 2024 and 0.00 in 2025 under Liabilities
    const loanRow = liabSec.rows.find((r) => r.label === 'Paid-Off Auto Loan')!;
    expect(loanRow.cells.map((c) => formatDecimal(c!, 2))).toEqual(['1,000.00', '0.00']);

    // Exact Rational parity with computeNetWorthTimeline
    const nwTimeline = computeNetWorthTimeline(state, '2024-01-01', '2025-12-31', 'year');
    expect(topGrid.grandTotals).toEqual(nwTimeline.map((p) => p.netWorth));

    // convertCurrency = false keeps EUR in native EUR and suppresses mixed-currency section/grand totals
    const nativeGrid = computeNetWorthPivot(state, '2024-01-01', '2025-12-31', {
      interval: 'year',
      detailLevel: 'top-level',
      convertCurrency: false,
    });
    const euroRow = nativeGrid.sections[0].rows.find((r) => r.label === 'Euro Vault')!;
    expect(euroRow.commodityId).toBe('EUR');
    expect(euroRow.cells.map((c) => formatDecimal(c!, 2))).toEqual(['1,000.00', '1,000.00']);
    // Brokerage Portfolio values VTI in USD ($2,000 / $2,500) even when convertCurrency = false
    const nativeBrokerage = nativeGrid.sections[0].rows.find(
      (r) => r.label === 'Brokerage Portfolio',
    )!;
    expect(nativeBrokerage.commodityId).toBe('USD');
    expect(nativeBrokerage.cells.map((c) => formatDecimal(c!, 2))).toEqual([
      '2,000.00',
      '2,500.00',
    ]);
    expect(nativeGrid.sections[0].sectionTotals).toEqual([null, null]);
    expect(nativeGrid.grandTotals).toEqual([null, null]);
  });

  it('extracts per-account chart series for daily multi-account reports (R000008) and resolves adaptive layout threshold', () => {
    const state = buildMultiYearTestLedger();
    const dailyGrid = computeNetWorthPivot(state, '2025-01-01', '2025-02-15', {
      interval: 'day',
      detailLevel: 'all',
      filter: { accountIds: ['A000001', 'A000002', 'A000006'] },
    });
    expect(dailyGrid.columns).toHaveLength(46);
    const series = extractPivotChartSeries(state, dailyGrid);
    expect(series.map((s) => s.key)).toEqual(['A000002', 'A000001', 'A000006']);
    expect(series[0].values).toHaveLength(46);

    // Built-in Auto switches above PIVOT_AUTO_MAX_COLUMNS (24); saved detail=all/top stays 'pivot'
    expect(
      resolveEffectivePivotLayout({
        mode: 'auto',
        columnCount: PIVOT_AUTO_MAX_COLUMNS,
        isSavedReport: false,
        detailLevel: 'all',
      }),
    ).toBe('pivot');
    expect(
      resolveEffectivePivotLayout({
        mode: 'auto',
        columnCount: PIVOT_AUTO_MAX_COLUMNS + 1,
        isSavedReport: false,
        detailLevel: 'all',
      }),
    ).toBe('timeline');
    expect(
      resolveEffectivePivotLayout({
        mode: 'auto',
        columnCount: 46,
        isSavedReport: true,
        detailLevel: 'all',
      }),
    ).toBe('pivot');

    const csv = exportPivotReportCsv(
      state,
      computeIncomeExpensePivot(state, '2024-01-01', '2025-12-31', { interval: 'year' }),
    );
    expect(csv).toContain('Category,2024,2025,Total');
    expect(csv).toContain('Total Housing,500.00,750.00,1250.00');
  });

  it('computes Account Balances report grouped by Type (R000001) and by Institution without double-counting stock sub-accounts', () => {
    const state = buildMultiYearTestLedger();
    const byType = computeAccountBalancesReport(state, '2025-12-31', { groupBy: 'type' });
    expect(byType.groups.map((g) => g.groupLabel)).toEqual([
      'Checking',
      'Savings',
      'Investment',
      'Credit Card',
    ]);
    // Paid-Off Auto Loan is closed with $0 balance in 2025 -> omitted; VTI rolled into Brokerage Portfolio ($2,500)
    const invGroup = byType.groups.find((g) => g.groupKey === 'investment')!;
    expect(invGroup.rows).toHaveLength(1);
    expect(invGroup.rows[0].accountName).toBe('Brokerage Portfolio');
    expect(formatDecimal(invGroup.subtotalBase!, 2)).toBe('2,500.00');

    // Grand Total equals exact Net Worth as of 2025-12-31
    const nw2025 = computeNetWorthTimeline(state, '2025-12-31', '2025-12-31', 'none')[0].netWorth;
    expect(byType.grandTotalBase).toEqual(nw2025);

    const byInst = computeAccountBalancesReport(state, '2025-12-31', { groupBy: 'institution' });
    expect(byInst.groups.map((g) => g.groupLabel)).toEqual([
      'First Credit Union',
      'Vanguard',
      'No Institution',
    ]);
    expect(byInst.grandTotalBase).toEqual(nw2025);

    const csv = exportAccountBalancesReportCsv(state, byType);
    expect(csv).toContain(
      'Account Type,Account,Account Number,Type,Currency,Native Balance,Balance (USD)',
    );
    expect(csv).toContain('Grand Total (Net Worth)');
  });
});
