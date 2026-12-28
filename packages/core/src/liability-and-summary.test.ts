// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  STANDARD_ACCOUNT_IDS,
  applyLedgerCommand,
  buildHomeAccountSummaryRows,
  computeAccountBalances,
  computeAccountBalancesReport,
  createEmptyLedgerState,
  fromDisplayAccountBalance,
  isLiabilityAccountType,
  rational,
  registerColumnLabelsForAccount,
  toDisplayAccountBalance,
  ZERO_RATIONAL,
} from './index.js';

describe('liability display & entry sign helpers', () => {
  it('converts liability balances between signed internal splits and positive Balance Owed', () => {
    expect(isLiabilityAccountType('credit-card')).toBe(true);
    expect(isLiabilityAccountType('loan')).toBe(true);
    expect(isLiabilityAccountType('liability')).toBe(true);
    expect(isLiabilityAccountType('checking')).toBe(false);
    expect(isLiabilityAccountType('asset-loan')).toBe(false);
    expect(isLiabilityAccountType(undefined)).toBe(false);

    // Normal debt (-$1,200 internal) -> +$1,200 Balance Owed
    expect(toDisplayAccountBalance('credit-card', rational(-1200, 1))).toEqual(rational(1200, 1));
    expect(fromDisplayAccountBalance('credit-card', rational(1200, 1))).toEqual(rational(-1200, 1));

    // Overpayment / credit (+$50 internal) -> -$50 Balance Owed
    expect(toDisplayAccountBalance('credit-card', rational(50, 1))).toEqual(rational(-50, 1));
    expect(fromDisplayAccountBalance('credit-card', rational(-50, 1))).toEqual(rational(50, 1));

    // Zero and asset accounts remain unchanged
    expect(toDisplayAccountBalance('credit-card', ZERO_RATIONAL)).toEqual(ZERO_RATIONAL);
    expect(toDisplayAccountBalance('checking', rational(-75, 1))).toEqual(rational(-75, 1));
    expect(fromDisplayAccountBalance('checking', rational(500, 1))).toEqual(rational(500, 1));

    for (const type of ['credit-card', 'loan', 'liability'] as const) {
      expect(registerColumnLabelsForAccount(type)).toEqual({
        decreaseLabel: 'Charge',
        increaseLabel: 'Payment',
        balanceLabel: 'Balance Owed',
      });
    }
    for (const type of [
      'checking',
      'savings',
      'cash',
      'certificate-dep',
      'money-market',
    ] as const) {
      expect(registerColumnLabelsForAccount(type)).toEqual({
        decreaseLabel: 'Payment',
        increaseLabel: 'Deposit',
        balanceLabel: 'Balance',
      });
    }
    for (const type of [
      'asset',
      'asset-loan',
      'equity',
      'investment',
      'stock',
      'currency',
      undefined,
    ] as const) {
      expect(registerColumnLabelsForAccount(type)).toEqual({
        decreaseLabel: 'Decrease',
        increaseLabel: 'Increase',
        balanceLabel: 'Balance',
      });
    }
    for (const type of ['income', 'expense'] as const) {
      expect(registerColumnLabelsForAccount(type)).toEqual({
        decreaseLabel: 'Credit',
        increaseLabel: 'Debit',
        balanceLabel: 'Balance',
      });
    }
  });
});

describe('buildHomeAccountSummaryRows & Account Balances liability display', () => {
  it('emits parent direct balance (or null for $0 container), child rows, and Total <Parent> subtotals across Assets & Liabilities', () => {
    let state = createEmptyLedgerState('USD', '2026-06-01');
    // Parent Checking with $10,000 own balance + $2,000 child Emergency Bucket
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
        favorite: true,
      },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        id: 'A000002',
        name: 'Emergency Bucket',
        type: 'savings',
        parentId: 'A000001',
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: false,
      },
    });
    // Pure $0 container parent under Liabilities + two credit cards (-$800 and -$400)
    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        id: 'A000010',
        name: 'Household Cards',
        type: 'liability',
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
        id: 'A000011',
        name: 'Travel Visa',
        type: 'credit-card',
        parentId: 'A000010',
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: true,
      },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        id: 'A000012',
        name: 'Groceries Card',
        type: 'credit-card',
        parentId: 'A000010',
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
        name: 'Opening Balances',
        type: 'equity',
        parentId: STANDARD_ACCOUNT_IDS.equity,
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: false,
      },
    });
    // Investment portfolio with an unpriced stock child
    state = applyLedgerCommand(state, {
      type: 'upsert-security',
      security: {
        id: 'E000001',
        name: 'Vanguard Total Stock',
        symbol: 'VTI',
        type: 'mutual-fund',
        tradingCurrency: 'USD',
        smallestAccountFraction: 10000,
        pricePrecision: 4,
      },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        id: 'A000030',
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
      type: 'upsert-account',
      account: {
        id: 'A000031',
        name: 'VTI',
        type: 'stock',
        parentId: 'A000030',
        institutionId: null,
        currencyId: 'E000001',
        closed: false,
        favorite: false,
      },
    });

    const entries: Array<[string, number]> = [
      ['A000001', 10000],
      ['A000002', 2000],
      ['A000011', -800],
      ['A000012', -400],
    ];
    for (const [acctId, amt] of entries) {
      state = applyLedgerCommand(state, {
        type: 'upsert-transaction',
        transaction: {
          postDate: '2026-06-01',
          commodity: 'USD',
          splits: [
            {
              accountId: acctId,
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: rational(amt, 1),
              shares: rational(amt, 1),
            },
            {
              accountId: 'A000020',
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: rational(-amt, 1),
              shares: rational(-amt, 1),
            },
          ],
        },
      });
    }
    // Unpriced stock holding (10 shares VTI with no price entry)
    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        postDate: '2026-06-01',
        commodity: 'USD',
        splits: [
          {
            accountId: 'A000031',
            action: 'add-shares',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: ZERO_RATIONAL,
            shares: rational(10, 1),
          },
        ],
      },
    });

    const summary = computeAccountBalances(state, '2026-06-15');
    const assetRows = buildHomeAccountSummaryRows(state, summary, {
      rootId: STANDARD_ACCOUNT_IDS.asset,
      filterAccount: (a) => a.type !== 'stock',
    });

    expect(
      assetRows.map((r) => ({
        kind: r.kind,
        label: r.label,
        depth: r.depth,
        amt: r.displayAmount,
        unpriced: r.unpriced,
      })),
    ).toEqual([
      {
        kind: 'item',
        label: 'Brokerage',
        depth: 0,
        amt: ZERO_RATIONAL,
        unpriced: true,
      },
      {
        kind: 'group-header',
        label: 'Checking',
        depth: 0,
        amt: rational(10000, 1),
        unpriced: false,
      },
      {
        kind: 'item',
        label: 'Emergency Bucket',
        depth: 1,
        amt: rational(2000, 1),
        unpriced: false,
      },
      {
        kind: 'subtotal',
        label: 'Total Checking',
        depth: 0,
        amt: rational(12000, 1),
        unpriced: false,
      },
    ]);

    const liabilityRows = buildHomeAccountSummaryRows(state, summary, {
      rootId: STANDARD_ACCOUNT_IDS.liability,
    });
    expect(
      liabilityRows.map((r) => ({
        kind: r.kind,
        label: r.label,
        depth: r.depth,
        amt: r.displayAmount,
      })),
    ).toEqual([
      { kind: 'group-header', label: 'Household Cards', depth: 0, amt: null },
      { kind: 'item', label: 'Groceries Card', depth: 1, amt: rational(400, 1) },
      { kind: 'item', label: 'Travel Visa', depth: 1, amt: rational(800, 1) },
      { kind: 'subtotal', label: 'Total Household Cards', depth: 0, amt: rational(1200, 1) },
    ]);

    // Account Balances report exposes positive displayBaseBalance & displaySubtotalBase while grandTotalBase = Net Worth ($10,800)
    const acctReport = computeAccountBalancesReport(state, '2026-06-15', { groupBy: 'type' });
    const ccGroup = acctReport.groups.find((g) => g.groupKey === 'credit-card')!;
    expect(ccGroup.isLiabilityGroup).toBe(true);
    expect(ccGroup.hasMixedAssetAndLiability).toBe(false);
    expect(ccGroup.displaySubtotalBase).toEqual(rational(1200, 1));
    expect(ccGroup.rows.map((r) => r.displayBaseBalance)).toEqual([
      rational(400, 1),
      rational(800, 1),
    ]);
    expect(acctReport.grandTotalBase).toEqual(rational(10800, 1));

    // Institution grouping also marks pure-liability institutions as isLiabilityGroup and mixed institutions as hasMixedAssetAndLiability
    let instState = applyLedgerCommand(state, {
      type: 'upsert-institution',
      institution: { id: 'I000001', name: 'Card Issuer Only' },
    });
    instState = applyLedgerCommand(instState, {
      type: 'upsert-institution',
      institution: { id: 'I000002', name: 'Full Service Bank' },
    });
    instState = applyLedgerCommand(instState, {
      type: 'upsert-account',
      account: { ...instState.accounts['A000011'], institutionId: 'I000001' },
    });
    instState = applyLedgerCommand(instState, {
      type: 'upsert-account',
      account: { ...instState.accounts['A000001'], institutionId: 'I000002' },
    });
    instState = applyLedgerCommand(instState, {
      type: 'upsert-account',
      account: { ...instState.accounts['A000012'], institutionId: 'I000002' },
    });
    const instReport = computeAccountBalancesReport(instState, '2026-06-15', {
      groupBy: 'institution',
    });
    const cardOnlyGroup = instReport.groups.find((g) => g.groupKey === 'I000001')!;
    expect(cardOnlyGroup.isLiabilityGroup).toBe(true);
    expect(cardOnlyGroup.displaySubtotalBase).toEqual(rational(800, 1));
    const mixedGroup = instReport.groups.find((g) => g.groupKey === 'I000002')!;
    expect(mixedGroup.isLiabilityGroup).toBe(false);
    expect(mixedGroup.hasMixedAssetAndLiability).toBe(true);
    expect(mixedGroup.displaySubtotalBase).toEqual(rational(9600, 1));
  });
});
