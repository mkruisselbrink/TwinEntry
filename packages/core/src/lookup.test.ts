// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  STANDARD_ACCOUNT_IDS,
  applyLedgerCommand,
  buildAccountHierarchyRows,
  createEmptyLedgerState,
  currencySpecForCommodity,
  defaultParentForAccountType,
  findPayeeByName,
  formatAccountPath,
  hasAccountParentCycle,
  smallestFractionForCommodity,
} from './index.js';

function makeLookupState() {
  let s = createEmptyLedgerState('USD');
  s = applyLedgerCommand(s, {
    type: 'upsert-security',
    security: {
      id: 'E000001',
      name: 'Vanguard Total Market',
      symbol: 'VTI',
      type: 'stock',
      tradingCurrency: 'USD',
      smallestAccountFraction: 10000,
      pricePrecision: 4,
    },
  });
  s = applyLedgerCommand(s, {
    type: 'upsert-account',
    account: {
      id: 'A000004',
      name: 'Food',
      type: 'expense',
      parentId: STANDARD_ACCOUNT_IDS.expense,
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
      name: 'Groceries',
      type: 'expense',
      parentId: 'A000004',
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
  });
  s = applyLedgerCommand(s, {
    type: 'upsert-account',
    account: {
      id: 'A000007',
      name: 'Closed Savings',
      type: 'savings',
      parentId: STANDARD_ACCOUNT_IDS.asset,
      institutionId: null,
      currencyId: 'USD',
      closed: true,
      favorite: false,
    },
  });
  s = applyLedgerCommand(s, {
    type: 'upsert-payee',
    payee: { id: 'P000001', name: 'Corner Market', defaultAccountId: 'A000005' },
  });
  return s;
}

describe('lookup helpers', () => {
  it('resolves currency and security precision and format specs', () => {
    const state = makeLookupState();
    expect(smallestFractionForCommodity(state, 'USD')).toBe(100);
    expect(smallestFractionForCommodity(state, 'E000001')).toBe(10000);
    expect(smallestFractionForCommodity(state, 'JPY')).toBe(1);
    expect(currencySpecForCommodity(state, 'E000001').symbol).toBe('VTI ');
    expect(currencySpecForCommodity(state, 'JPY').smallestAccountFraction).toBe(1);
  });

  it('formats account paths, looks up payees case-insensitively, and detects parent cycles', () => {
    const state = makeLookupState();
    expect(formatAccountPath(state.accounts, 'A000005')).toBe('Food:Groceries');
    expect(findPayeeByName(state, '  corner market  ')?.id).toBe('P000001');
    expect(findPayeeByName(state, '')).toBeUndefined();

    expect(defaultParentForAccountType('checking')).toBe(STANDARD_ACCOUNT_IDS.asset);
    expect(defaultParentForAccountType('credit-card')).toBe(STANDARD_ACCOUNT_IDS.liability);
    expect(defaultParentForAccountType('income')).toBe(STANDARD_ACCOUNT_IDS.income);
    expect(defaultParentForAccountType('expense')).toBe(STANDARD_ACCOUNT_IDS.expense);
    expect(defaultParentForAccountType('equity')).toBe(STANDARD_ACCOUNT_IDS.equity);

    expect(hasAccountParentCycle(state.accounts, 'A000004', 'A000004')).toBe(true);
    expect(hasAccountParentCycle(state.accounts, 'A000004', 'A000005')).toBe(true);
    expect(hasAccountParentCycle(state.accounts, 'A000005', 'A000004')).toBe(false);
    expect(hasAccountParentCycle(state.accounts, 'A000005', null)).toBe(false);
  });

  it('builds collapsible account hierarchy rows and respects closed-account filtering', () => {
    const state = makeLookupState();
    const expanded = buildAccountHierarchyRows(state, {
      rootIds: [STANDARD_ACCOUNT_IDS.asset, STANDARD_ACCOUNT_IDS.expense],
      includeRootNodes: true,
      includeClosed: false,
    });
    expect(expanded.some((r) => r.account.id === 'A000007')).toBe(false);
    expect(expanded.some((r) => r.account.id === 'A000005')).toBe(true);

    const collapsed = buildAccountHierarchyRows(state, {
      rootIds: [STANDARD_ACCOUNT_IDS.expense],
      includeRootNodes: false,
      collapsedIds: new Set(['A000004']),
    });
    expect(collapsed.map((r) => r.account.id)).toEqual(['A000004']);
  });
});
