// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  STANDARD_ACCOUNT_IDS,
  applyLedgerCommand,
  computeInvestmentHoldings,
  computeNetWorthTimeline,
  computePayeeSummary,
  computeTagSummary,
  createEmptyLedgerState,
  formatDecimal,
  getLedgerDateBounds,
  parseRational,
  rational,
} from './index.js';

describe('core reports & entity reducer coverage', () => {
  it('computes ledger date bounds, net worth timeline, payee summary, tag summary, and cash-dividend holdings', () => {
    let state = createEmptyLedgerState('USD', '2026-01-01');
    expect(getLedgerDateBounds(state, '2026-04-15')).toEqual({
      earliestDate: '2026-04-15',
      latestDate: '2026-04-15',
    });

    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        id: 'A000001',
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
        id: 'A000002',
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
      type: 'upsert-account',
      account: {
        id: 'A000003',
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
        id: 'A000004',
        name: 'Brokerage',
        type: 'investment',
        parentId: STANDARD_ACCOUNT_IDS.asset,
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: false,
      },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-security',
      security: {
        id: 'E000001',
        name: 'Index ETF',
        symbol: 'IDX',
        type: 'stock',
        tradingCurrency: 'USD',
        smallestAccountFraction: 10000,
        pricePrecision: 4,
      },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        id: 'A000005',
        name: 'IDX',
        type: 'stock',
        parentId: 'A000004',
        institutionId: null,
        currencyId: 'E000001',
        closed: false,
        favorite: false,
      },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-payee',
      payee: { id: 'P000001', name: 'Corner Market' },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-tag',
      tag: { id: 'G000001', name: 'Household' },
    });

    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000001',
        postDate: '2026-01-15',
        commodity: 'USD',
        splits: [
          {
            accountId: 'A000001',
            payeeId: 'P000001',
            tagIds: ['G000001'],
            reconcileState: 'cleared',
            value: parseRational('-120.50'),
            shares: parseRational('-120.50'),
          },
          {
            accountId: 'A000002',
            payeeId: 'P000001',
            tagIds: ['G000001'],
            reconcileState: 'not-reconciled',
            value: parseRational('120.50'),
            shares: parseRational('120.50'),
          },
        ],
      },
    });

    // Buy 10 shares @ $50 + Cash Dividend of $25
    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000002',
        postDate: '2026-02-01',
        commodity: 'USD',
        splits: [
          {
            accountId: 'A000001',
            tagIds: [],
            reconcileState: 'cleared',
            value: rational(-500, 1),
            shares: rational(-500, 1),
          },
          {
            accountId: 'A000005',
            action: 'buy',
            tagIds: [],
            reconcileState: 'cleared',
            value: rational(500, 1),
            shares: rational(10, 1),
          },
        ],
      },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000003',
        postDate: '2026-03-10',
        commodity: 'USD',
        splits: [
          {
            accountId: 'A000001',
            tagIds: ['G000001'],
            reconcileState: 'cleared',
            value: rational(25, 1),
            shares: rational(25, 1),
          },
          {
            accountId: 'A000003',
            tagIds: ['G000001'],
            reconcileState: 'not-reconciled',
            value: rational(-25, 1),
            shares: rational(-25, 1),
          },
          {
            accountId: 'A000005',
            action: 'dividend',
            tagIds: [],
            reconcileState: 'cleared',
            value: rational(0, 1),
            shares: rational(0, 1),
          },
        ],
      },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-price',
      price: {
        fromId: 'E000001',
        toId: 'USD',
        date: '2026-03-15',
        rate: rational(60, 1),
        source: 'User',
      },
    });

    expect(getLedgerDateBounds(state, '2026-04-15')).toEqual({
      earliestDate: '2026-01-15',
      latestDate: '2026-04-15',
    });

    const timeline = computeNetWorthTimeline(state, '2026-01-01', '2026-03-31', 'month');
    expect(timeline.length).toBe(3);

    const payeeRows = computePayeeSummary(state, '2026-01-01', '2026-03-31');
    expect(payeeRows).toHaveLength(1);
    expect(payeeRows[0].name).toBe('Corner Market');
    expect(formatDecimal(payeeRows[0].netOutflow, 2)).toBe('120.50');

    const tagRows = computeTagSummary(state, '2026-01-01', '2026-03-31');
    expect(tagRows).toHaveLength(1);
    expect(tagRows[0].name).toBe('Household');
    expect(formatDecimal(tagRows[0].netOutflow, 2)).toBe('95.50');

    const holdings = computeInvestmentHoldings(state, 'A000004', '2026-03-31');
    expect(holdings).toHaveLength(1);
    expect(formatDecimal(holdings[0].dividendsTrading, 2)).toBe('25.00');
    expect(formatDecimal(holdings[0].marketValueTrading, 2)).toBe('600.00');
    expect(formatDecimal(holdings[0].totalReturnTrading, 2)).toBe('125.00');
  });

  it('exercises institution delete, unused account delete, import/delete price, and report upsert/delete reducers', () => {
    let state = createEmptyLedgerState('USD', '2026-01-01');
    state = applyLedgerCommand(state, {
      type: 'upsert-institution',
      institution: { id: 'I000001', name: 'Test Bank' },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        id: 'A000001',
        name: 'Temp Checking',
        type: 'checking',
        parentId: STANDARD_ACCOUNT_IDS.asset,
        institutionId: 'I000001',
        currencyId: 'USD',
        closed: false,
        favorite: false,
      },
    });

    // Deleting an institution clears institutionId on linked accounts
    state = applyLedgerCommand(state, {
      type: 'delete-institution',
      institutionId: 'I000001',
    });
    expect(state.institutions['I000001']).toBeUndefined();
    expect(state.accounts['A000001'].institutionId).toBeNull();

    // Deleting an unused account removes it cleanly
    state = applyLedgerCommand(state, {
      type: 'delete-account',
      accountId: 'A000001',
    });
    expect(state.accounts['A000001']).toBeUndefined();

    // Import and delete prices
    state = applyLedgerCommand(state, {
      type: 'import-prices',
      prices: [
        {
          fromId: 'EUR',
          toId: 'USD',
          date: '2026-04-01',
          rate: parseRational('1.09'),
          source: 'User',
        },
      ],
    });
    expect(state.prices).toHaveLength(1);
    state = applyLedgerCommand(state, {
      type: 'delete-price',
      fromId: 'EUR',
      toId: 'USD',
      date: '2026-04-01',
    });
    expect(state.prices).toHaveLength(0);

    // Upsert & delete custom report
    state = applyLedgerCommand(state, {
      type: 'upsert-report',
      report: {
        id: 'R000001',
        name: 'Monthly Review',
        kind: 'income-expense',
        interval: 'month',
      },
    });
    expect(state.reports['R000001']?.name).toBe('Monthly Review');
    state = applyLedgerCommand(state, {
      type: 'delete-report',
      reportId: 'R000001',
    });
    expect(state.reports['R000001']).toBeUndefined();
  });
});
