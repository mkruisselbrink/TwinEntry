// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Deterministic multi-currency, loan, schedule, and investment household demo dataset
 * (`Maple Household.kmy`) anchored around reference date `2026-04-15`.
 *
 * Used by:
 * - TwinEntry's built-in interactive demo mode,
 * - Lossless `.kmy` round-trip Vitest suites,
 * - Playwright E2E specs & deterministic Retina documentation screenshot generation.
 */

import {
  STANDARD_ACCOUNT_IDS,
  applyLedgerCommand,
  createEmptyLedgerState,
  parseRational,
  rational,
  type IsoDate,
  type LedgerCommandInput,
  type LedgerState,
} from '@twinentry/core';

export const DEMO_REFERENCE_DATE: IsoDate = '2026-04-15';

export function createHouseholdDemoLedger(): LedgerState {
  let uuidSeq = 0;
  const nextDemoUuid = (): string => `demo-uuid-${String(++uuidSeq).padStart(4, '0')}`;
  const apply = (state: LedgerState, cmd: LedgerCommandInput): LedgerState =>
    applyLedgerCommand(state, cmd, { uuidGenerator: nextDemoUuid });

  let s = createEmptyLedgerState('USD', '2025-11-01');
  s = {
    ...s,
    fileMeta: {
      ...s.fileMeta,
      lastModifiedDate: DEMO_REFERENCE_DATE,
      userName: 'Alex & Jordan Mercer',
      userEmail: 'household@example.invalid',
    },
  };

  // Institutions
  const institutions = [
    {
      id: 'I000001',
      name: 'Pacific Coast Credit Union',
      city: 'Seattle',
      routingCode: '325081403',
    },
    { id: 'I000002', name: 'Summit Rewards Card', city: 'Wilmington' },
    { id: 'I000003', name: 'Vanguard Brokerage Services', city: 'Malvern' },
    { id: 'I000004', name: 'Cascade Home Mortgage', city: 'Portland' },
  ] as const;
  for (const inst of institutions) {
    s = apply(s, { type: 'upsert-institution', institution: inst });
  }

  // Securities
  s = apply(s, {
    type: 'upsert-security',
    security: {
      id: 'E000001',
      name: 'Vanguard Total Stock Market ETF',
      symbol: 'VTI',
      type: 'stock',
      tradingCurrency: 'USD',
      tradingMarket: 'NYSE Arca',
      smallestAccountFraction: 10000,
      pricePrecision: 4,
    },
  });
  s = apply(s, {
    type: 'upsert-security',
    security: {
      id: 'E000002',
      name: 'Vanguard Total International Stock ETF',
      symbol: 'VXUS',
      type: 'stock',
      tradingCurrency: 'USD',
      tradingMarket: 'NASDAQ',
      smallestAccountFraction: 10000,
      pricePrecision: 4,
    },
  });

  // Accounts (Payment, Foreign Currency, Credit Card, Mortgage Loan, Investment + Stock sub-accounts)
  const accountsToCreate = [
    {
      id: 'A000001',
      name: 'Pacific Checking',
      type: 'checking' as const,
      parentId: STANDARD_ACCOUNT_IDS.asset,
      institutionId: 'I000001',
      currencyId: 'USD',
      openingDate: '2025-11-01',
      number: '4490-1821',
      closed: false,
      favorite: true,
    },
    {
      id: 'A000002',
      name: 'High-Yield Emergency Savings',
      type: 'savings' as const,
      parentId: STANDARD_ACCOUNT_IDS.asset,
      institutionId: 'I000001',
      currencyId: 'USD',
      openingDate: '2025-11-01',
      number: '4490-9904',
      closed: false,
      favorite: true,
    },
    {
      id: 'A000003',
      name: 'Euro Travel Account',
      type: 'checking' as const,
      parentId: STANDARD_ACCOUNT_IDS.asset,
      institutionId: 'I000001',
      currencyId: 'EUR',
      openingDate: '2025-11-01',
      closed: false,
      favorite: false,
    },
    {
      id: 'A000004',
      name: 'Vanguard Cash Settlement',
      type: 'checking' as const,
      parentId: STANDARD_ACCOUNT_IDS.asset,
      institutionId: 'I000003',
      currencyId: 'USD',
      openingDate: '2025-11-01',
      closed: false,
      favorite: false,
    },
    {
      id: 'A000005',
      name: 'Vanguard Taxable Portfolio',
      type: 'investment' as const,
      parentId: STANDARD_ACCOUNT_IDS.asset,
      institutionId: 'I000003',
      currencyId: 'USD',
      brokerageAccountId: 'A000004',
      openingDate: '2025-11-01',
      closed: false,
      favorite: true,
    },
    {
      id: 'A000006',
      name: 'VTI',
      type: 'stock' as const,
      parentId: 'A000005',
      institutionId: 'I000003',
      currencyId: 'E000001',
      openingDate: '2025-11-01',
      closed: false,
      favorite: false,
    },
    {
      id: 'A000007',
      name: 'VXUS',
      type: 'stock' as const,
      parentId: 'A000005',
      institutionId: 'I000003',
      currencyId: 'E000002',
      openingDate: '2025-11-01',
      closed: false,
      favorite: false,
    },
    {
      id: 'A000008',
      name: 'Summit Rewards Visa',
      type: 'credit-card' as const,
      parentId: STANDARD_ACCOUNT_IDS.liability,
      institutionId: 'I000002',
      currencyId: 'USD',
      openingDate: '2025-11-01',
      number: '•••• 7842',
      closed: false,
      favorite: true,
    },
    {
      id: 'A000009',
      name: 'Cascade Residence Mortgage',
      type: 'loan' as const,
      parentId: STANDARD_ACCOUNT_IDS.liability,
      institutionId: 'I000004',
      currencyId: 'USD',
      openingDate: '2025-11-01',
      closed: false,
      favorite: false,
      loan: {
        interestRatePercent: parseRational('575/100'),
        interestRateType: 'fixed' as const,
        termMonths: 360,
        periodicPayment: parseRational('218540/100'),
        compoundingFrequency: 12,
        interestCategoryId: 'A000023',
        scheduleId: 'SCH000003',
      },
    },
    {
      id: 'A000010',
      name: 'Cascade Residence Property',
      type: 'asset' as const,
      parentId: STANDARD_ACCOUNT_IDS.asset,
      institutionId: null,
      currencyId: 'USD',
      openingDate: '2025-11-01',
      closed: false,
      favorite: false,
    },
    // Equity Opening Balances
    {
      id: 'A000019',
      name: 'Opening Balances',
      type: 'equity' as const,
      parentId: STANDARD_ACCOUNT_IDS.equity,
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
    // Income Categories
    {
      id: 'A000020',
      name: 'Salary & Wages',
      type: 'income' as const,
      parentId: STANDARD_ACCOUNT_IDS.income,
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
    {
      id: 'A000021',
      name: 'Investment Dividends',
      type: 'income' as const,
      parentId: STANDARD_ACCOUNT_IDS.income,
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
    {
      id: 'A000022',
      name: 'Savings Interest',
      type: 'income' as const,
      parentId: STANDARD_ACCOUNT_IDS.income,
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
    // Expense Categories
    {
      id: 'A000023',
      name: 'Mortgage Interest',
      type: 'expense' as const,
      parentId: STANDARD_ACCOUNT_IDS.expense,
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
    {
      id: 'A000024',
      name: 'Utilities & Fiber',
      type: 'expense' as const,
      parentId: STANDARD_ACCOUNT_IDS.expense,
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
    {
      id: 'A000025',
      name: 'Groceries & Household',
      type: 'expense' as const,
      parentId: STANDARD_ACCOUNT_IDS.expense,
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
    {
      id: 'A000026',
      name: 'Dining & Coffee',
      type: 'expense' as const,
      parentId: STANDARD_ACCOUNT_IDS.expense,
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
    {
      id: 'A000027',
      name: 'Transit & Travel',
      type: 'expense' as const,
      parentId: STANDARD_ACCOUNT_IDS.expense,
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
    {
      id: 'A000028',
      name: 'Home Supplies',
      type: 'expense' as const,
      parentId: STANDARD_ACCOUNT_IDS.expense,
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
  ];
  for (const acct of accountsToCreate) {
    s = apply(s, { type: 'upsert-account', account: acct });
  }

  // Payees (with KMyMoney <PAYEE> matching rules on common merchants)
  const payees = [
    {
      id: 'P000001',
      name: 'Northwind Engineering',
      defaultAccountId: 'A000020',
      matchType: 'name' as const,
      matchIgnoreCase: true,
    },
    {
      id: 'P000002',
      name: 'Ballard Town Market',
      defaultAccountId: 'A000025',
      matchType: 'keys' as const,
      matchIgnoreCase: true,
      matchKeys: ['BALLARD MKT', 'BALLARD TOWN MARKET'],
    },
    { id: 'P000003', name: 'Cascade Home Mortgage', defaultAccountId: 'A000023' },
    { id: 'P000004', name: 'Pacific Fiber Networks', defaultAccountId: 'A000024' },
    { id: 'P000005', name: 'Metro City Light & Gas', defaultAccountId: 'A000024' },
    {
      id: 'P000006',
      name: 'Fremont Roasters Cafe',
      defaultAccountId: 'A000026',
      matchType: 'keys' as const,
      matchIgnoreCase: true,
      matchKeys: ['FREMONT ROASTERS', 'SQ \\*FREMONT ROASTERS'],
    },
    { id: 'P000007', name: 'SNCF Voyageurs', defaultAccountId: 'A000027' },
    { id: 'P000008', name: 'Northwest Co-op Wholesale', defaultAccountId: 'A000025' },
    { id: 'P000009', name: 'Vanguard Distribution', defaultAccountId: 'A000021' },
  ];
  for (const payee of payees) {
    s = apply(s, { type: 'upsert-payee', payee });
  }

  // Tags
  const tags = [
    { id: 'G000001', name: 'Joint Household', color: '#2563eb' },
    { id: 'G000002', name: 'Europe Trip', color: '#059669' },
    { id: 'G000003', name: 'Tax Relevant', color: '#d97706' },
  ];
  for (const tag of tags) {
    s = apply(s, { type: 'upsert-tag', tag });
  }

  // Prices (FX & ETFs across months)
  const prices = [
    {
      fromId: 'EUR',
      toId: 'USD',
      date: '2026-01-01',
      rate: parseRational('108/100'),
      source: 'ECB',
    },
    {
      fromId: 'EUR',
      toId: 'USD',
      date: '2026-03-01',
      rate: parseRational('109/100'),
      source: 'ECB',
    },
    {
      fromId: 'EUR',
      toId: 'USD',
      date: '2026-04-10',
      rate: parseRational('110/100'),
      source: 'ECB',
    },
    {
      fromId: 'E000001',
      toId: 'USD',
      date: '2026-01-15',
      rate: parseRational('265/1'),
      source: 'User',
    },
    {
      fromId: 'E000001',
      toId: 'USD',
      date: '2026-03-15',
      rate: parseRational('276/1'),
      source: 'User',
    },
    {
      fromId: 'E000001',
      toId: 'USD',
      date: '2026-04-14',
      rate: parseRational('28450/100'),
      source: 'User',
    },
    {
      fromId: 'E000002',
      toId: 'USD',
      date: '2026-01-15',
      rate: parseRational('6150/100'),
      source: 'User',
    },
    {
      fromId: 'E000002',
      toId: 'USD',
      date: '2026-04-14',
      rate: parseRational('6480/100'),
      source: 'User',
    },
  ];
  for (const price of prices) {
    s = apply(s, { type: 'upsert-price', price });
  }

  // Opening balances (2026-01-01)
  s = apply(s, {
    type: 'upsert-transaction',
    transaction: {
      postDate: '2026-01-01',
      commodity: 'USD',
      memo: 'Opening household balances',
      splits: [
        {
          accountId: 'A000001',
          tagIds: [],
          reconcileState: 'reconciled',
          reconcileDate: '2026-03-31',
          value: rational(8500, 1),
          shares: rational(8500, 1),
        },
        {
          accountId: 'A000002',
          tagIds: [],
          reconcileState: 'reconciled',
          reconcileDate: '2026-03-31',
          value: rational(24000, 1),
          shares: rational(24000, 1),
        },
        {
          accountId: 'A000004',
          tagIds: [],
          reconcileState: 'reconciled',
          reconcileDate: '2026-03-31',
          value: rational(18000, 1),
          shares: rational(18000, 1),
        },
        {
          accountId: 'A000010',
          tagIds: [],
          reconcileState: 'reconciled',
          reconcileDate: '2026-03-31',
          value: rational(465000, 1),
          shares: rational(465000, 1),
        },
        {
          accountId: 'A000009',
          tagIds: [],
          reconcileState: 'reconciled',
          reconcileDate: '2026-03-31',
          value: rational(-285000, 1),
          shares: rational(-285000, 1),
        },
        {
          accountId: 'A000019',
          tagIds: [],
          reconcileState: 'not-reconciled',
          value: rational(-230500, 1),
          shares: rational(-230500, 1),
        },
      ],
    },
  });

  // Monthly salary & expenses Jan - Mar 2026
  const months = [
    {
      ym: '2026-01',
      groc: '612.40',
      util: '164.20',
      dine: '128.50',
      intAmt: '1365.63',
      prinAmt: '819.77',
    },
    {
      ym: '2026-02',
      groc: '589.10',
      util: '158.90',
      dine: '142.00',
      intAmt: '1361.70',
      prinAmt: '823.70',
    },
    {
      ym: '2026-03',
      groc: '645.80',
      util: '149.30',
      dine: '116.75',
      intAmt: '1357.75',
      prinAmt: '827.65',
    },
  ];

  for (const m of months) {
    // Salary
    s = apply(s, {
      type: 'upsert-transaction',
      transaction: {
        postDate: `${m.ym}-01`,
        commodity: 'USD',
        memo: 'Monthly engineering payroll',
        splits: [
          {
            accountId: 'A000001',
            payeeId: 'P000001',
            tagIds: ['G000001'],
            reconcileState: 'reconciled',
            reconcileDate: '2026-03-31',
            value: rational(6850, 1),
            shares: rational(6850, 1),
          },
          {
            accountId: 'A000020',
            payeeId: 'P000001',
            tagIds: ['G000001'],
            reconcileState: 'not-reconciled',
            value: rational(-6850, 1),
            shares: rational(-6850, 1),
          },
        ],
      },
    });
    // Mortgage payment (Principal + Interest split!)
    s = apply(s, {
      type: 'upsert-transaction',
      transaction: {
        postDate: `${m.ym}-02`,
        commodity: 'USD',
        memo: 'Monthly mortgage payment',
        splits: [
          {
            accountId: 'A000001',
            payeeId: 'P000003',
            tagIds: ['G000001'],
            reconcileState: 'reconciled',
            reconcileDate: '2026-03-31',
            value: parseRational('-2185.40'),
            shares: parseRational('-2185.40'),
          },
          {
            accountId: 'A000009',
            payeeId: 'P000003',
            action: 'amortization',
            tagIds: ['G000001'],
            reconcileState: 'reconciled',
            reconcileDate: '2026-03-31',
            value: parseRational(m.prinAmt),
            shares: parseRational(m.prinAmt),
            memo: 'Principal reduction',
          },
          {
            accountId: 'A000023',
            payeeId: 'P000003',
            action: 'interest',
            tagIds: ['G000003'],
            reconcileState: 'not-reconciled',
            value: parseRational(m.intAmt),
            shares: parseRational(m.intAmt),
            memo: 'Mortgage interest',
          },
        ],
      },
    });
    // Groceries on credit card
    s = apply(s, {
      type: 'upsert-transaction',
      transaction: {
        postDate: `${m.ym}-12`,
        commodity: 'USD',
        splits: [
          {
            accountId: 'A000008',
            payeeId: 'P000002',
            tagIds: ['G000001'],
            reconcileState: 'reconciled',
            reconcileDate: '2026-03-31',
            value: parseRational(`-${m.groc}`),
            shares: parseRational(`-${m.groc}`),
          },
          {
            accountId: 'A000025',
            payeeId: 'P000002',
            tagIds: ['G000001'],
            reconcileState: 'not-reconciled',
            value: parseRational(m.groc),
            shares: parseRational(m.groc),
          },
        ],
      },
    });
    // Utilities from checking
    s = apply(s, {
      type: 'upsert-transaction',
      transaction: {
        postDate: `${m.ym}-18`,
        commodity: 'USD',
        splits: [
          {
            accountId: 'A000001',
            payeeId: 'P000005',
            tagIds: ['G000001'],
            reconcileState: 'reconciled',
            reconcileDate: '2026-03-31',
            value: parseRational(`-${m.util}`),
            shares: parseRational(`-${m.util}`),
          },
          {
            accountId: 'A000024',
            payeeId: 'P000005',
            tagIds: ['G000001'],
            reconcileState: 'not-reconciled',
            value: parseRational(m.util),
            shares: parseRational(m.util),
          },
        ],
      },
    });
    // Dining on credit card
    s = apply(s, {
      type: 'upsert-transaction',
      transaction: {
        postDate: `${m.ym}-22`,
        commodity: 'USD',
        splits: [
          {
            accountId: 'A000008',
            payeeId: 'P000006',
            tagIds: [],
            reconcileState: 'reconciled',
            reconcileDate: '2026-03-31',
            value: parseRational(`-${m.dine}`),
            shares: parseRational(`-${m.dine}`),
          },
          {
            accountId: 'A000026',
            payeeId: 'P000006',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: parseRational(m.dine),
            shares: parseRational(m.dine),
          },
        ],
      },
    });
  }

  // Investment trades in Jan & Mar 2026
  s = apply(s, {
    type: 'upsert-transaction',
    transaction: {
      postDate: '2026-01-15',
      commodity: 'USD',
      memo: 'Buy 40 VTI @ $265.00',
      splits: [
        {
          accountId: 'A000004',
          tagIds: [],
          reconcileState: 'reconciled',
          reconcileDate: '2026-03-31',
          value: rational(-10600, 1),
          shares: rational(-10600, 1),
        },
        {
          accountId: 'A000006',
          action: 'buy-shares',
          tagIds: [],
          reconcileState: 'reconciled',
          reconcileDate: '2026-03-31',
          value: rational(10600, 1),
          shares: rational(40, 1),
          price: rational(265, 1),
        },
      ],
    },
  });
  s = apply(s, {
    type: 'upsert-transaction',
    transaction: {
      postDate: '2026-01-16',
      commodity: 'USD',
      memo: 'Buy 100 VXUS @ $61.50',
      splits: [
        {
          accountId: 'A000004',
          tagIds: [],
          reconcileState: 'reconciled',
          reconcileDate: '2026-03-31',
          value: rational(-6150, 1),
          shares: rational(-6150, 1),
        },
        {
          accountId: 'A000007',
          action: 'buy-shares',
          tagIds: [],
          reconcileState: 'reconciled',
          reconcileDate: '2026-03-31',
          value: rational(6150, 1),
          shares: rational(100, 1),
          price: parseRational('6150/100'),
        },
      ],
    },
  });
  s = apply(s, {
    type: 'upsert-transaction',
    transaction: {
      postDate: '2026-03-25',
      commodity: 'USD',
      memo: 'Q1 VTI Dividend Reinvestment',
      splits: [
        {
          accountId: 'A000006',
          payeeId: 'P000009',
          action: 'reinvest-dividend',
          tagIds: ['G000003'],
          reconcileState: 'reconciled',
          reconcileDate: '2026-03-31',
          value: rational(138, 1),
          shares: parseRational('5000/10000'),
          price: rational(276, 1),
        },
        {
          accountId: 'A000021',
          payeeId: 'P000009',
          tagIds: ['G000003'],
          reconcileState: 'not-reconciled',
          value: rational(-138, 1),
          shares: rational(-138, 1),
        },
      ],
    },
  });
  s = apply(s, {
    type: 'upsert-transaction',
    transaction: {
      postDate: '2026-04-08',
      commodity: 'USD',
      memo: 'Trim 20 VXUS @ $65.00 (rebalance)',
      splits: [
        {
          accountId: 'A000004',
          tagIds: [],
          reconcileState: 'cleared',
          value: rational(1300, 1),
          shares: rational(1300, 1),
        },
        {
          accountId: 'A000007',
          action: 'buy-shares',
          tagIds: [],
          reconcileState: 'cleared',
          value: rational(-1300, 1),
          shares: rational(-20, 1),
          price: rational(65, 1),
        },
      ],
    },
  });

  // Multi-currency funding & EUR rail ticket
  s = apply(s, {
    type: 'upsert-transaction',
    transaction: {
      postDate: '2026-03-28',
      commodity: 'USD',
      memo: 'Fund Euro Travel Account (€1,000 @ 1.09)',
      splits: [
        {
          accountId: 'A000001',
          tagIds: ['G000002'],
          reconcileState: 'reconciled',
          reconcileDate: '2026-03-31',
          value: rational(-1090, 1),
          shares: rational(-1090, 1),
        },
        {
          accountId: 'A000003',
          tagIds: ['G000002'],
          reconcileState: 'reconciled',
          reconcileDate: '2026-03-31',
          value: rational(1090, 1),
          shares: rational(1000, 1),
        },
      ],
    },
  });
  s = apply(s, {
    type: 'upsert-transaction',
    transaction: {
      postDate: '2026-04-06',
      commodity: 'EUR',
      memo: 'TGV Paris-Lyon rail tickets',
      splits: [
        {
          accountId: 'A000003',
          payeeId: 'P000007',
          tagIds: ['G000002'],
          reconcileState: 'cleared',
          value: rational(-185, 1),
          shares: rational(-185, 1),
        },
        {
          accountId: 'A000027',
          payeeId: 'P000007',
          tagIds: ['G000002'],
          reconcileState: 'not-reconciled',
          value: rational(185, 1),
          shares: parseRational('20165/100'),
        },
      ],
    },
  });

  // April 2026 active month transactions (cleared & unreconciled in Pacific Checking)
  s = apply(s, {
    type: 'upsert-transaction',
    transaction: {
      postDate: '2026-04-01',
      commodity: 'USD',
      memo: 'April engineering payroll',
      splits: [
        {
          accountId: 'A000001',
          payeeId: 'P000001',
          tagIds: ['G000001'],
          reconcileState: 'cleared',
          value: rational(6850, 1),
          shares: rational(6850, 1),
        },
        {
          accountId: 'A000020',
          payeeId: 'P000001',
          tagIds: ['G000001'],
          reconcileState: 'not-reconciled',
          value: rational(-6850, 1),
          shares: rational(-6850, 1),
        },
      ],
    },
  });
  s = apply(s, {
    type: 'upsert-transaction',
    transaction: {
      postDate: '2026-04-02',
      commodity: 'USD',
      memo: 'April mortgage payment',
      splits: [
        {
          accountId: 'A000001',
          payeeId: 'P000003',
          tagIds: ['G000001'],
          reconcileState: 'cleared',
          value: parseRational('-2185.40'),
          shares: parseRational('-2185.40'),
        },
        {
          accountId: 'A000009',
          payeeId: 'P000003',
          action: 'amortization',
          tagIds: ['G000001'],
          reconcileState: 'cleared',
          value: parseRational('831.62'),
          shares: parseRational('831.62'),
          memo: 'Principal reduction',
        },
        {
          accountId: 'A000023',
          payeeId: 'P000003',
          action: 'interest',
          tagIds: ['G000003'],
          reconcileState: 'not-reconciled',
          value: parseRational('1353.78'),
          shares: parseRational('1353.78'),
          memo: 'Mortgage interest',
        },
      ],
    },
  });
  s = apply(s, {
    type: 'upsert-transaction',
    transaction: {
      postDate: '2026-04-11',
      commodity: 'USD',
      memo: 'Weekend co-op run (groceries + home supplies)',
      splits: [
        {
          accountId: 'A000001',
          payeeId: 'P000008',
          number: '1042',
          tagIds: ['G000001'],
          reconcileState: 'not-reconciled',
          value: parseRational('-248.60'),
          shares: parseRational('-248.60'),
        },
        {
          accountId: 'A000025',
          payeeId: 'P000008',
          tagIds: ['G000001'],
          reconcileState: 'not-reconciled',
          value: parseRational('184.20'),
          shares: parseRational('184.20'),
          memo: 'Produce & pantry',
        },
        {
          accountId: 'A000028',
          payeeId: 'P000008',
          tagIds: ['G000001'],
          reconcileState: 'not-reconciled',
          value: parseRational('64.40'),
          shares: parseRational('64.40'),
          memo: 'LED bulbs & filters',
        },
      ],
    },
  });

  // Record lastReconciledDate & statement history on Pacific Checking and Summit Rewards Visa
  s = {
    ...s,
    accounts: {
      ...s.accounts,
      A000001: {
        ...s.accounts['A000001'],
        lastReconciledDate: '2026-03-31',
        reconciliationHistory: { '2026-03-31': parseRational('20931.40') },
      },
      A000008: {
        ...s.accounts['A000008'],
        lastReconciledDate: '2026-03-31',
        reconciliationHistory: { '2026-03-31': parseRational('-2234.55') },
      },
    },
  };

  // Scheduled Transactions around DEMO_REFERENCE_DATE (2026-04-15)
  s = apply(s, {
    type: 'upsert-schedule',
    schedule: {
      id: 'SCH000001',
      name: 'Pacific Fiber Gigabit Internet',
      type: 'bill',
      occurrence: 'monthly',
      occurrenceMultiplier: 1,
      startDate: '2026-01-13',
      nextDueDate: '2026-04-13',
      lastPaymentDate: '2026-03-13',
      weekendOption: 'move-after',
      fixed: true,
      autoEnter: false,
      finished: false,
      recordedDates: [],
      templateTransaction: {
        id: '',
        uuid: 'tmpl-sch-1',
        postDate: '2026-04-13',
        commodity: 'USD',
        memo: 'Monthly fiber internet',
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            payeeId: 'P000004',
            tagIds: ['G000001'],
            reconcileState: 'not-reconciled',
            value: parseRational('-79.99'),
            shares: parseRational('-79.99'),
          },
          {
            id: 'S0002',
            accountId: 'A000024',
            payeeId: 'P000004',
            tagIds: ['G000001'],
            reconcileState: 'not-reconciled',
            value: parseRational('79.99'),
            shares: parseRational('79.99'),
          },
        ],
      },
    },
  });

  s = apply(s, {
    type: 'upsert-schedule',
    schedule: {
      id: 'SCH000002',
      name: 'Metro City Light & Gas',
      type: 'bill',
      occurrence: 'monthly',
      occurrenceMultiplier: 1,
      startDate: '2026-01-18',
      nextDueDate: '2026-04-18',
      lastPaymentDate: '2026-03-18',
      weekendOption: 'move-before',
      fixed: false,
      autoEnter: false,
      finished: false,
      recordedDates: [],
      templateTransaction: {
        id: '',
        uuid: 'tmpl-sch-2',
        postDate: '2026-04-18',
        commodity: 'USD',
        memo: 'Estimated monthly electric & gas',
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            payeeId: 'P000005',
            tagIds: ['G000001'],
            reconcileState: 'not-reconciled',
            value: parseRational('-155.00'),
            shares: parseRational('-155.00'),
          },
          {
            id: 'S0002',
            accountId: 'A000024',
            payeeId: 'P000005',
            tagIds: ['G000001'],
            reconcileState: 'not-reconciled',
            value: parseRational('155.00'),
            shares: parseRational('155.00'),
          },
        ],
      },
    },
  });

  s = apply(s, {
    type: 'upsert-schedule',
    schedule: {
      id: 'SCH000003',
      name: 'Cascade Residence Mortgage',
      type: 'loan-payment',
      occurrence: 'monthly',
      occurrenceMultiplier: 1,
      startDate: '2026-01-02',
      nextDueDate: '2026-05-02',
      lastPaymentDate: '2026-04-02',
      weekendOption: 'move-after',
      fixed: true,
      autoEnter: false,
      finished: false,
      recordedDates: [],
      templateTransaction: {
        id: '',
        uuid: 'tmpl-sch-3',
        postDate: '2026-05-02',
        commodity: 'USD',
        memo: 'Scheduled monthly mortgage payment',
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            payeeId: 'P000003',
            tagIds: ['G000001'],
            reconcileState: 'not-reconciled',
            value: parseRational('-2185.40'),
            shares: parseRational('-2185.40'),
          },
          {
            id: 'S0002',
            accountId: 'A000009',
            payeeId: 'P000003',
            action: 'amortization',
            tagIds: ['G000001'],
            reconcileState: 'not-reconciled',
            value: parseRational('835.60'),
            shares: parseRational('835.60'),
          },
          {
            id: 'S0003',
            accountId: 'A000023',
            payeeId: 'P000003',
            action: 'interest',
            tagIds: ['G000003'],
            reconcileState: 'not-reconciled',
            value: parseRational('1349.80'),
            shares: parseRational('1349.80'),
          },
        ],
      },
    },
  });

  s = apply(s, {
    type: 'upsert-schedule',
    schedule: {
      id: 'SCH000004',
      name: 'Northwind Engineering Payroll',
      type: 'deposit',
      occurrence: 'monthly',
      occurrenceMultiplier: 1,
      startDate: '2026-01-01',
      nextDueDate: '2026-05-01',
      lastPaymentDate: '2026-04-01',
      weekendOption: 'move-before',
      fixed: true,
      autoEnter: false,
      finished: false,
      recordedDates: [],
      templateTransaction: {
        id: '',
        uuid: 'tmpl-sch-4',
        postDate: '2026-05-01',
        commodity: 'USD',
        memo: 'Monthly payroll direct deposit',
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            payeeId: 'P000001',
            tagIds: ['G000001'],
            reconcileState: 'not-reconciled',
            value: rational(6850, 1),
            shares: rational(6850, 1),
          },
          {
            id: 'S0002',
            accountId: 'A000020',
            payeeId: 'P000001',
            tagIds: ['G000001'],
            reconcileState: 'not-reconciled',
            value: rational(-6850, 1),
            shares: rational(-6850, 1),
          },
        ],
      },
    },
  });

  // 2026 Household Budget
  s = apply(s, {
    type: 'upsert-budget',
    budget: {
      id: 'B000001',
      name: '2026 Household Budget',
      startDate: '2026-01-01',
      version: 2,
      allocations: {
        A000020: {
          accountId: 'A000020',
          level: 'monthly',
          includeSubaccounts: false,
          periods: { '2026-01-01': rational(6850, 1) },
        },
        A000021: {
          accountId: 'A000021',
          level: 'yearly',
          includeSubaccounts: false,
          periods: { '2026-01-01': rational(1200, 1) },
        },
        A000022: {
          accountId: 'A000022',
          level: 'monthly',
          includeSubaccounts: false,
          periods: { '2026-01-01': rational(140, 1) },
        },
        A000023: {
          accountId: 'A000023',
          level: 'monthly',
          includeSubaccounts: false,
          periods: { '2026-01-01': rational(1360, 1) },
        },
        A000024: {
          accountId: 'A000024',
          level: 'monthly',
          includeSubaccounts: false,
          periods: { '2026-01-01': rational(235, 1) },
        },
        A000025: {
          accountId: 'A000025',
          level: 'monthly',
          includeSubaccounts: false,
          periods: { '2026-01-01': rational(650, 1) },
        },
        A000026: {
          accountId: 'A000026',
          level: 'monthly',
          includeSubaccounts: false,
          periods: { '2026-01-01': rational(220, 1) },
        },
        A000027: {
          accountId: 'A000027',
          level: 'month-by-month',
          includeSubaccounts: false,
          periods: {
            '2026-01-01': rational(120, 1),
            '2026-02-01': rational(120, 1),
            '2026-03-01': rational(250, 1),
            '2026-04-01': rational(150, 1),
            '2026-05-01': rational(150, 1),
            '2026-06-01': rational(450, 1),
            '2026-07-01': rational(600, 1),
            '2026-08-01': rational(450, 1),
            '2026-09-01': rational(150, 1),
            '2026-10-01': rational(150, 1),
            '2026-11-01': rational(300, 1),
            '2026-12-01': rational(400, 1),
          },
        },
      },
    },
  });

  return s;
}
