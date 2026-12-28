// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  ZERO_RATIONAL,
  applyLedgerCommand,
  computeInvestmentPerformanceReport,
  computeLiquidityCashFlowReport,
  computeTaxTransactionsReport,
  computeXirrPercent,
  createEmptyLedgerState,
  daysBetweenIso,
  exportSummaryReportCsv,
  extractInvestmentCashFlows,
  formatDecimal,
  isLiquidAccountType,
  parseRational,
  rational,
  rationalToApproxNumber,
  type LedgerState,
} from './index.js';

function createBaseTestLedger(): LedgerState {
  let s = createEmptyLedgerState('USD', '2026-01-01');

  s = applyLedgerCommand(s, {
    type: 'upsert-currency',
    currency: {
      id: 'EUR',
      name: 'Euro',
      symbol: '€',
      smallestCashFraction: 100,
      smallestAccountFraction: 100,
      pricePrecision: 4,
    },
  });
  s = applyLedgerCommand(s, {
    type: 'upsert-price',
    price: {
      fromId: 'EUR',
      toId: 'USD',
      date: '2026-01-01',
      rate: rational(11, 10),
      source: 'ECB',
    },
  });

  // Accounts
  s = applyLedgerCommand(s, {
    type: 'upsert-account',
    account: {
      id: 'A000001',
      name: 'Main Checking',
      type: 'checking',
      parentId: 'AStd::Asset',
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: true,
    },
  });
  s = applyLedgerCommand(s, {
    type: 'upsert-account',
    account: {
      id: 'A000002',
      name: 'High Yield Savings',
      type: 'savings',
      parentId: 'AStd::Asset',
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
  });
  s = applyLedgerCommand(s, {
    type: 'upsert-account',
    account: {
      id: 'A000003',
      name: 'Cash Wallet',
      type: 'cash',
      parentId: 'AStd::Asset',
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
  });
  s = applyLedgerCommand(s, {
    type: 'upsert-account',
    account: {
      id: 'A000004',
      name: 'Rewards Card',
      type: 'credit-card',
      parentId: 'AStd::Liability',
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
  });
  s = applyLedgerCommand(s, {
    type: 'upsert-account',
    account: {
      id: 'A000005',
      name: 'Home Mortgage',
      type: 'loan',
      parentId: 'AStd::Liability',
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
  });

  // Categories
  s = applyLedgerCommand(s, {
    type: 'upsert-account',
    account: {
      id: 'A000010',
      name: 'Salary',
      type: 'income',
      parentId: 'AStd::Income',
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
      taxRelated: true,
    },
  });
  s = applyLedgerCommand(s, {
    type: 'upsert-account',
    account: {
      id: 'A000011',
      name: 'Groceries',
      type: 'expense',
      parentId: 'AStd::Expense',
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
  });
  s = applyLedgerCommand(s, {
    type: 'upsert-account',
    account: {
      id: 'A000012',
      name: 'Charitable Donations',
      type: 'expense',
      parentId: 'AStd::Expense',
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
      taxRelated: true,
    },
  });
  s = applyLedgerCommand(s, {
    type: 'upsert-account',
    account: {
      id: 'A000013',
      name: 'Mortgage Interest',
      type: 'expense',
      parentId: 'AStd::Expense',
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
      taxRelated: true,
    },
  });
  s = applyLedgerCommand(s, {
    type: 'upsert-account',
    account: {
      id: 'A000014',
      name: 'Income Taxes',
      type: 'expense',
      parentId: 'AStd::Expense',
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
      taxRelated: true,
    },
  });
  s = applyLedgerCommand(s, {
    type: 'upsert-account',
    account: {
      id: 'A000015',
      name: 'Euro Consulting',
      type: 'income',
      parentId: 'AStd::Income',
      institutionId: null,
      currencyId: 'EUR',
      closed: false,
      favorite: false,
      taxRelated: true,
    },
  });

  // Payees
  s = applyLedgerCommand(s, {
    type: 'upsert-payee',
    payee: { id: 'P000001', name: 'Acme Employer' },
  });
  s = applyLedgerCommand(s, {
    type: 'upsert-payee',
    payee: { id: 'P000002', name: 'Red Cross' },
  });
  s = applyLedgerCommand(s, {
    type: 'upsert-payee',
    payee: { id: 'P000003', name: 'Co-op Market' },
  });

  return s;
}

describe('M4.2 Core Reports: Tax Transactions, Liquidity Cash Flow, Investment Performance & XIRR', () => {
  describe('computeTaxTransactionsReport', () => {
    it('filters tax-related splits in date range, converts FX, supports category vs payee grouping, and exports CSV', () => {
      let s = createBaseTestLedger();

      // 1. Out-of-range tax transaction (excluded)
      s = applyLedgerCommand(s, {
        type: 'upsert-transaction',
        transaction: {
          postDate: '2025-12-31',
          commodity: 'USD',
          splits: [
            {
              accountId: 'A000001',
              payeeId: 'P000002',
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: parseRational('-100'),
              shares: parseRational('-100'),
            },
            {
              accountId: 'A000012',
              payeeId: 'P000002',
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: parseRational('100'),
              shares: parseRational('100'),
            },
          ],
        },
      });

      // 2. Multi-split: Groceries $80 (non-tax) + Charity $45 (tax-related)
      s = applyLedgerCommand(s, {
        type: 'upsert-transaction',
        transaction: {
          postDate: '2026-02-10',
          commodity: 'USD',
          memo: 'Market + Charity drive',
          splits: [
            {
              accountId: 'A000001',
              payeeId: 'P000003',
              tagIds: [],
              reconcileState: 'cleared',
              value: parseRational('-125'),
              shares: parseRational('-125'),
            },
            {
              accountId: 'A000011',
              payeeId: 'P000003',
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: parseRational('80'),
              shares: parseRational('80'),
            },
            {
              accountId: 'A000012',
              payeeId: 'P000002',
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: parseRational('45'),
              shares: parseRational('45'),
            },
          ],
        },
      });

      // 3. EUR income: 1000 EUR @ 1.10 = $1,100 USD
      s = applyLedgerCommand(s, {
        type: 'upsert-transaction',
        transaction: {
          postDate: '2026-03-01',
          commodity: 'EUR',
          memo: 'EU Advisory',
          splits: [
            {
              accountId: 'A000001',
              payeeId: 'P000001',
              tagIds: [],
              reconcileState: 'reconciled',
              value: parseRational('1000'),
              shares: parseRational('1100'),
            },
            {
              accountId: 'A000015',
              payeeId: 'P000001',
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: parseRational('-1000'),
              shares: parseRational('-1000'),
            },
          ],
        },
      });

      const byCat = computeTaxTransactionsReport(s, '2026-01-01', '2026-03-31', {
        groupBy: 'category',
      });
      expect(byCat.taxAccountIds).toEqual(['A000010', 'A000012', 'A000013', 'A000014', 'A000015']);
      expect(byCat.groups).toHaveLength(2);
      expect(byCat.totalIncomeBase).toEqual(rational(1100, 1));
      expect(byCat.totalExpenseBase).toEqual(rational(45, 1));
      expect(byCat.grandTotalBase).toEqual(rational(1055, 1));
      expect(byCat.totalRowCount).toBe(2);

      const charityGroup = byCat.groups.find((g) => g.groupKey === 'A000012');
      expect(charityGroup?.subtotalBase).toEqual(rational(-45, 1));
      const eurGroup = byCat.groups.find((g) => g.groupKey === 'A000015');
      expect(eurGroup?.subtotalBase).toEqual(rational(1100, 1));

      // Group by payee + filter to Red Cross
      const byPayeeFiltered = computeTaxTransactionsReport(s, '2026-01-01', '2026-03-31', {
        groupBy: 'payee',
        filter: { payeeIds: ['P000002'] },
      });
      expect(byPayeeFiltered.groups).toHaveLength(1);
      expect(byPayeeFiltered.groups[0].groupLabel).toBe('Red Cross');
      expect(byPayeeFiltered.grandTotalBase).toEqual(rational(-45, 1));

      const csv = exportSummaryReportCsv({
        state: s,
        kind: 'tax-transactions',
        startDate: '2026-01-01',
        endDate: '2026-03-31',
        interval: 'month',
        fiscalStartMonth: 1,
        groupBy: 'category',
      });
      expect(csv).toContain('Charitable Donations');
      expect(csv).toContain('Euro Consulting');
      expect(csv).toContain('1055.00');
    });
  });

  describe('computeLiquidityCashFlowReport', () => {
    it('classifies liquid account types and excludes strictly-liquid transfers while preserving external & mixed multi-split flows', () => {
      expect(isLiquidAccountType('checking')).toBe(true);
      expect(isLiquidAccountType('savings')).toBe(true);
      expect(isLiquidAccountType('cash')).toBe(true);
      expect(isLiquidAccountType('money-market')).toBe(true);
      expect(isLiquidAccountType('credit-card')).toBe(true);
      expect(isLiquidAccountType('loan')).toBe(false);
      expect(isLiquidAccountType('investment')).toBe(false);
      expect(isLiquidAccountType('stock')).toBe(false);
      expect(isLiquidAccountType('expense')).toBe(false);

      let s = createBaseTestLedger();

      // 1. Internal transfer Checking -> Savings ($500) -> MUST BE EXCLUDED
      s = applyLedgerCommand(s, {
        type: 'upsert-transaction',
        transaction: {
          postDate: '2026-02-01',
          commodity: 'USD',
          memo: 'Monthly savings transfer',
          splits: [
            {
              accountId: 'A000001',
              tagIds: [],
              reconcileState: 'cleared',
              value: parseRational('-500'),
              shares: parseRational('-500'),
            },
            {
              accountId: 'A000002',
              tagIds: [],
              reconcileState: 'cleared',
              value: parseRational('500'),
              shares: parseRational('500'),
            },
          ],
        },
      });

      // 2. Credit card payment Checking -> Credit Card ($300) -> MUST BE EXCLUDED
      s = applyLedgerCommand(s, {
        type: 'upsert-transaction',
        transaction: {
          postDate: '2026-02-05',
          commodity: 'USD',
          memo: 'Pay off card',
          splits: [
            {
              accountId: 'A000001',
              tagIds: [],
              reconcileState: 'cleared',
              value: parseRational('-300'),
              shares: parseRational('-300'),
            },
            {
              accountId: 'A000004',
              tagIds: [],
              reconcileState: 'cleared',
              value: parseRational('300'),
              shares: parseRational('300'),
            },
          ],
        },
      });

      // 3. Paycheck split across liquid accounts & withholding:
      //    Checking +1500, Savings +500, Income Taxes +400, Salary -2400 -> Inflow 2400, Outflow 400
      s = applyLedgerCommand(s, {
        type: 'upsert-transaction',
        transaction: {
          postDate: '2026-02-10',
          commodity: 'USD',
          memo: 'Paycheck',
          splits: [
            {
              accountId: 'A000001',
              payeeId: 'P000001',
              tagIds: [],
              reconcileState: 'cleared',
              value: parseRational('1500'),
              shares: parseRational('1500'),
            },
            {
              accountId: 'A000002',
              payeeId: 'P000001',
              tagIds: [],
              reconcileState: 'cleared',
              value: parseRational('500'),
              shares: parseRational('500'),
            },
            {
              accountId: 'A000014',
              payeeId: 'P000001',
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: parseRational('400'),
              shares: parseRational('400'),
            },
            {
              accountId: 'A000010',
              payeeId: 'P000001',
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: parseRational('-2400'),
              shares: parseRational('-2400'),
            },
          ],
        },
      });

      // 4. Mixed ATM + Groceries: Checking -250 -> Cash Wallet +200 (liquid transfer!), Groceries +50
      //    Only $50 Groceries outflow should appear!
      s = applyLedgerCommand(s, {
        type: 'upsert-transaction',
        transaction: {
          postDate: '2026-02-12',
          commodity: 'USD',
          memo: 'ATM + Groceries',
          splits: [
            {
              accountId: 'A000001',
              payeeId: 'P000003',
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: parseRational('-250'),
              shares: parseRational('-250'),
            },
            {
              accountId: 'A000003',
              payeeId: 'P000003',
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: parseRational('200'),
              shares: parseRational('200'),
            },
            {
              accountId: 'A000011',
              payeeId: 'P000003',
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: parseRational('50'),
              shares: parseRational('50'),
            },
          ],
        },
      });

      // 5. Mortgage payment: Checking -1200 -> Mortgage Loan +800 + Mortgage Interest +400
      s = applyLedgerCommand(s, {
        type: 'upsert-transaction',
        transaction: {
          postDate: '2026-02-15',
          commodity: 'USD',
          memo: 'Mortgage',
          splits: [
            {
              accountId: 'A000001',
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: parseRational('-1200'),
              shares: parseRational('-1200'),
            },
            {
              accountId: 'A000005',
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: parseRational('800'),
              shares: parseRational('800'),
            },
            {
              accountId: 'A000013',
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: parseRational('400'),
              shares: parseRational('400'),
            },
          ],
        },
      });

      const rep = computeLiquidityCashFlowReport(s, '2026-02-01', '2026-02-28');
      expect(rep.excludedInternalTransferCount).toBe(2);
      expect(rep.inflows).toEqual(rational(2400, 1));
      // Outflows = Taxes 400 + Groceries 50 + Mortgage Principal 800 + Mortgage Interest 400 = 1650
      expect(rep.outflows).toEqual(rational(1650, 1));
      expect(rep.netCashFlow).toEqual(rational(750, 1));
      expect(rep.rows.some((r) => r.counterAccountId === 'A000002')).toBe(false);
      expect(rep.rows.some((r) => r.counterAccountId === 'A000003')).toBe(false);
      expect(rep.rows.some((r) => r.counterAccountId === 'A000004')).toBe(false);

      const csv = exportSummaryReportCsv({
        state: s,
        kind: 'cash-flow',
        startDate: '2026-02-01',
        endDate: '2026-02-28',
        interval: 'month',
        fiscalStartMonth: 1,
      });
      expect(csv).toContain('Total Inflows');
      expect(csv).toContain('2400.00');
      expect(csv).toContain('-1650.00');
      expect(csv).toContain('750.00');
    });
  });

  describe('computeXirrPercent & computeInvestmentPerformanceReport', () => {
    it('solves exact analytical XIRR percentages and returns null on indeterminate cash flows', () => {
      // Exact 1-year 10.00% gain
      const xirr10 = computeXirrPercent([
        { date: '2025-01-01', amount: rational(-1000, 1) },
        { date: '2026-01-01', amount: rational(1100, 1) },
      ]);
      expect(xirr10).toEqual(rational(10, 1));

      // Exact 1-year -20.00% loss
      const xirrNeg20 = computeXirrPercent([
        { date: '2025-01-01', amount: rational(-1000, 1) },
        { date: '2026-01-01', amount: rational(800, 1) },
      ]);
      expect(xirrNeg20).toEqual(rational(-20, 1));

      // Exact 0% return
      expect(
        computeXirrPercent([
          { date: '2025-01-01', amount: rational(-500, 1) },
          { date: '2026-01-01', amount: rational(500, 1) },
        ]),
      ).toEqual(ZERO_RATIONAL);

      // Multi-cash-flow IRR accuracy verified via NPV = 0 residual
      const multiFlows = [
        { date: '2025-01-01', amount: rational(-1000, 1) },
        { date: '2025-04-01', amount: rational(-500, 1) },
        { date: '2025-07-01', amount: rational(80, 1) },
        { date: '2026-01-01', amount: rational(1600, 1) },
      ];
      const solved = computeXirrPercent(multiFlows);
      expect(solved).not.toBeNull();
      const rate = rationalToApproxNumber(solved!) / 100;
      const npv = multiFlows.reduce((acc, f) => {
        const tau = daysBetweenIso('2025-01-01', f.date) / 365;
        return acc + rationalToApproxNumber(f.amount) * Math.pow(1 + rate, -tau);
      }, 0);
      expect(Math.abs(npv)).toBeLessThan(0.05);

      // Indeterminate edge cases
      expect(computeXirrPercent([])).toBeNull();
      expect(computeXirrPercent([{ date: '2025-01-01', amount: rational(-1000, 1) }])).toBeNull();
      expect(
        computeXirrPercent([
          { date: '2025-01-01', amount: rational(-1000, 1) },
          { date: '2026-01-01', amount: rational(-500, 1) },
        ]),
      ).toBeNull();
      expect(
        computeXirrPercent([
          { date: '2025-01-01', amount: rational(100, 1) },
          { date: '2026-01-01', amount: rational(200, 1) },
        ]),
      ).toBeNull();
      expect(
        computeXirrPercent([
          { date: '2025-01-01', amount: rational(-100, 1) },
          { date: '2025-01-01', amount: rational(150, 1) },
        ]),
      ).toBeNull();
    });

    it('computes Investment Performance grouped by Account and Security Type with dividends, ROC, and XIRR', () => {
      let s = createBaseTestLedger();

      // Investment Accounts
      s = applyLedgerCommand(s, {
        type: 'upsert-account',
        account: {
          id: 'A000020',
          name: 'Taxable Brokerage',
          type: 'investment',
          parentId: 'AStd::Asset',
          institutionId: null,
          currencyId: 'USD',
          closed: false,
          favorite: false,
          brokerageAccountId: 'A000001',
        },
      });
      s = applyLedgerCommand(s, {
        type: 'upsert-account',
        account: {
          id: 'A000021',
          name: 'Retirement IRA',
          type: 'investment',
          parentId: 'AStd::Asset',
          institutionId: null,
          currencyId: 'USD',
          closed: false,
          favorite: false,
          brokerageAccountId: 'A000002',
        },
      });
      s = applyLedgerCommand(s, {
        type: 'upsert-account',
        account: {
          id: 'A000022',
          name: 'Dividend Income',
          type: 'income',
          parentId: 'AStd::Income',
          institutionId: null,
          currencyId: 'USD',
          closed: false,
          favorite: false,
        },
      });

      // Securities: Stock, ETF, Bond
      s = applyLedgerCommand(s, {
        type: 'upsert-security',
        security: {
          id: 'E000001',
          name: 'Apple Inc.',
          symbol: 'AAPL',
          type: 'stock',
          tradingCurrency: 'USD',
          smallestAccountFraction: 10000,
          pricePrecision: 4,
        },
      });
      s = applyLedgerCommand(s, {
        type: 'upsert-security',
        security: {
          id: 'E000002',
          name: 'Vanguard Total Stock ETF',
          symbol: 'VTI',
          type: 'mutual-fund',
          tradingCurrency: 'USD',
          smallestAccountFraction: 10000,
          pricePrecision: 4,
        },
      });
      s = applyLedgerCommand(s, {
        type: 'upsert-security',
        security: {
          id: 'E000003',
          name: 'US Treasury Note',
          symbol: 'USTN',
          type: 'bond',
          tradingCurrency: 'USD',
          smallestAccountFraction: 10000,
          pricePrecision: 4,
        },
      });

      // AAPL: Buy 10 shares @ $100 on 2025-01-01, ending price $110 on 2026-01-01 -> exact 10.00% XIRR
      s = applyLedgerCommand(s, {
        type: 'record-investment-trade',
        spec: {
          investmentAccountId: 'A000020',
          securityId: 'E000001',
          postDate: '2025-01-01',
          action: 'buy',
          brokerageAccountId: 'A000001',
          shares: rational(10, 1),
          pricePerShare: rational(100, 1),
        },
      });
      s = applyLedgerCommand(s, {
        type: 'upsert-price',
        price: {
          fromId: 'E000001',
          toId: 'USD',
          date: '2026-01-01',
          rate: rational(110, 1),
          source: 'Market',
        },
      });

      // VTI: Buy 10 shares @ $200 prior to startDate (2024-12-01), price $200 on 2025-01-01,
      // $40 cash dividend on 2025-07-02, ending price $216 on 2026-01-01
      s = applyLedgerCommand(s, {
        type: 'record-investment-trade',
        spec: {
          investmentAccountId: 'A000021',
          securityId: 'E000002',
          postDate: '2024-12-01',
          action: 'buy',
          brokerageAccountId: 'A000002',
          shares: rational(10, 1),
          pricePerShare: rational(200, 1),
        },
      });
      s = applyLedgerCommand(s, {
        type: 'upsert-price',
        price: {
          fromId: 'E000002',
          toId: 'USD',
          date: '2025-01-01',
          rate: rational(200, 1),
          source: 'Market',
        },
      });
      s = applyLedgerCommand(s, {
        type: 'record-investment-trade',
        spec: {
          investmentAccountId: 'A000021',
          securityId: 'E000002',
          postDate: '2025-07-02',
          action: 'dividend',
          brokerageAccountId: 'A000002',
          incomeCategoryId: 'A000022',
          dividendCashAmount: rational(40, 1),
        },
      });
      s = applyLedgerCommand(s, {
        type: 'upsert-price',
        price: {
          fromId: 'E000002',
          toId: 'USD',
          date: '2026-01-01',
          rate: rational(216, 1),
          source: 'Market',
        },
      });

      // USTN: Buy 5 bonds @ $100 on 2025-01-01, ROC $50 on 2025-07-02, price $95 on 2026-01-01 -> total return = 475 - (-50) - 500? wait:
      // Starting 0, Buy 500 (netInvested +500), ROC 50 (netInvested 450), Ending 475 -> Return = 475 - 0 - 450 + 0 = +25
      s = applyLedgerCommand(s, {
        type: 'record-investment-trade',
        spec: {
          investmentAccountId: 'A000020',
          securityId: 'E000003',
          postDate: '2025-01-01',
          action: 'buy',
          brokerageAccountId: 'A000001',
          shares: rational(5, 1),
          pricePerShare: rational(100, 1),
        },
      });
      s = applyLedgerCommand(s, {
        type: 'record-investment-trade',
        spec: {
          investmentAccountId: 'A000020',
          securityId: 'E000003',
          postDate: '2025-07-02',
          action: 'return-of-capital',
          brokerageAccountId: 'A000001',
          dividendCashAmount: rational(50, 1),
        },
      });
      s = applyLedgerCommand(s, {
        type: 'upsert-price',
        price: {
          fromId: 'E000003',
          toId: 'USD',
          date: '2026-01-01',
          rate: rational(95, 1),
          source: 'Market',
        },
      });

      // Check AAPL extracted cash flows directly
      const aaplStockId = Object.values(s.accounts).find(
        (a) => a.type === 'stock' && a.currencyId === 'E000001',
      )!.id;
      const aaplFlows = extractInvestmentCashFlows(s, aaplStockId, '2025-01-01', '2026-01-01');
      expect(aaplFlows.cashFlows).toHaveLength(2);
      expect(aaplFlows.cashFlows[0].amount).toEqual(rational(-1000, 1));
      expect(aaplFlows.cashFlows[1].amount).toEqual(rational(1100, 1));

      // Group by account
      const byAcct = computeInvestmentPerformanceReport(s, '2025-01-01', '2026-01-01', {
        groupBy: 'account',
      });
      expect(byAcct.groups).toHaveLength(2);
      const ira = byAcct.groups.find((g) => g.groupKey === 'A000021')!;
      expect(ira.startingValueBase).toEqual(rational(2000, 1));
      expect(ira.netInvestedBase).toEqual(ZERO_RATIONAL);
      expect(ira.dividendsBase).toEqual(rational(40, 1));
      expect(ira.endingValueBase).toEqual(rational(2160, 1));
      expect(ira.totalReturnBase).toEqual(rational(200, 1));
      expect(formatDecimal(ira.returnPercent!, 2)).toBe('10.00');
      expect(Number(formatDecimal(ira.xirrPercent!, 2))).toBeGreaterThan(10.0);

      const brokerage = byAcct.groups.find((g) => g.groupKey === 'A000020')!;
      const aaplRow = brokerage.rows.find((r) => r.symbol === 'AAPL')!;
      expect(aaplRow.xirrPercent).toEqual(rational(10, 1));
      const ustnRow = brokerage.rows.find((r) => r.symbol === 'USTN')!;
      expect(ustnRow.totalReturnBase).toEqual(rational(25, 1));

      // Group by security-type
      const byType = computeInvestmentPerformanceReport(s, '2025-01-01', '2026-01-01', {
        groupBy: 'security-type',
      });
      expect(byType.groups.map((g) => g.groupKey)).toEqual(['stock', 'etf', 'bond']);

      // Filter to Retirement IRA only
      const filteredIra = computeInvestmentPerformanceReport(s, '2025-01-01', '2026-01-01', {
        groupBy: 'account',
        filter: { accountIds: ['A000021'] },
      });
      expect(filteredIra.groups).toHaveLength(1);
      expect(filteredIra.totalEndingValueBase).toEqual(rational(2160, 1));

      const csv = exportSummaryReportCsv({
        state: s,
        kind: 'investment-performance',
        startDate: '2025-01-01',
        endDate: '2026-01-01',
        interval: 'month',
        fiscalStartMonth: 1,
        investmentGroupBy: 'security-type',
      });
      expect(csv).toContain('Annualized IRR (XIRR) %');
      expect(csv).toContain('AAPL');
      expect(csv).toContain('10.00%');
    });
  });
});
