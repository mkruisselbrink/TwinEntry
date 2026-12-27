// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { applyLedgerCommand } from './commands/normalize.js';
import { createEmptyLedgerState } from './defaults.js';
import { rational } from './rational.js';
import { DEFAULT_REGISTER_SORT, isDefaultRegisterSort, sortRegisterRows } from './register-sort.js';
import { computeAccountRegisterRows } from './register.js';

function buildSortTestLedger() {
  let state = createEmptyLedgerState('USD', '2026-01-01');
  state = applyLedgerCommand(state, {
    type: 'upsert-account',
    account: {
      id: 'A000001',
      name: 'Checking',
      type: 'checking',
      parentId: 'AStd::Asset',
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
      name: 'Expenses',
      type: 'expense',
      parentId: 'AStd::Expense',
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
  });
  state = applyLedgerCommand(state, {
    type: 'upsert-payee',
    payee: { id: 'P000001', name: 'Zeta Supply' },
  });
  state = applyLedgerCommand(state, {
    type: 'upsert-payee',
    payee: { id: 'P000002', name: 'alpha cafe' },
  });

  const txs = [
    {
      id: 'T000000000000000001',
      postDate: '2026-01-05',
      entryDate: '2026-01-06',
      number: '#1000',
      payeeId: 'P000001',
      amount: rational(-50, 1),
      reconcileState: 'reconciled' as const,
      reconcileDate: '2026-01-31',
    },
    {
      id: 'T000000000000000002',
      postDate: '2026-01-05',
      entryDate: '2026-01-04',
      number: '#102',
      payeeId: 'P000002',
      amount: rational(-100, 3), // -33.333...
      reconcileState: 'cleared' as const,
    },
    {
      id: 'T000000000000000003',
      postDate: '2026-01-10',
      entryDate: '2026-01-11',
      number: 'ATM',
      payeeId: 'P000002',
      amount: rational(-100, 1),
      reconcileState: 'not-reconciled' as const,
    },
    {
      id: 'T000000000000000004',
      postDate: '2026-01-12',
      entryDate: '2026-01-09',
      number: '99',
      payeeId: 'P000001',
      amount: rational(200, 1),
      reconcileState: 'frozen' as const,
    },
  ];

  for (const t of txs) {
    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        id: t.id,
        postDate: t.postDate,
        entryDate: t.entryDate,
        commodity: 'USD',
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            payeeId: t.payeeId,
            tagIds: [],
            number: t.number,
            reconcileState: t.reconcileState,
            reconcileDate: t.reconcileDate,
            value: t.amount,
            shares: t.amount,
          },
          {
            id: 'S0002',
            accountId: 'A000002',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(-t.amount.num, t.amount.denom),
            shares: rational(-t.amount.num, t.amount.denom),
          },
        ],
      },
    });
  }
  return state;
}

describe('register-sort', () => {
  it('detects default register sort criteria accurately', () => {
    expect(isDefaultRegisterSort(undefined)).toBe(true);
    expect(isDefaultRegisterSort([])).toBe(true);
    expect(isDefaultRegisterSort(DEFAULT_REGISTER_SORT)).toBe(true);
    expect(isDefaultRegisterSort([{ key: 'postDate', direction: 'desc' }])).toBe(false);
    expect(isDefaultRegisterSort([{ key: 'amount', direction: 'asc' }])).toBe(false);
    expect(
      isDefaultRegisterSort([
        { key: 'postDate', direction: 'asc' },
        { key: 'number', direction: 'asc' },
      ]),
    ).toBe(false);
  });

  it('preserves chronological running balances and populates entryDate when sorting', () => {
    const state = buildSortTestLedger();
    const chrono = computeAccountRegisterRows(state, 'A000001');
    expect(chrono.map((r) => r.entryDate)).toEqual([
      '2026-01-06',
      '2026-01-04',
      '2026-01-11',
      '2026-01-09',
    ]);
    const balanceById = new Map(chrono.map((r) => [r.transactionId, r.runningBalance]));

    const sortedDesc = sortRegisterRows(state, chrono, [{ key: 'postDate', direction: 'desc' }]);
    expect(sortedDesc.map((r) => r.transactionId)).toEqual([
      'T000000000000000004',
      'T000000000000000003',
      'T000000000000000001',
      'T000000000000000002',
    ]);
    for (const row of sortedDesc) {
      expect(row.runningBalance).toEqual(balanceById.get(row.transactionId));
    }
  });

  it('sorts numeric check numbers (#102 < #1000) with case-insensitive fallback and entryDate', () => {
    const state = buildSortTestLedger();
    const chrono = computeAccountRegisterRows(state, 'A000001');

    const byNum = sortRegisterRows(state, chrono, [{ key: 'number', direction: 'asc' }]);
    expect(byNum.map((r) => r.number)).toEqual(['99', '#102', '#1000', 'ATM']);

    const byEntry = sortRegisterRows(state, chrono, [{ key: 'entryDate', direction: 'asc' }]);
    expect(byEntry.map((r) => r.transactionId)).toEqual([
      'T000000000000000002',
      'T000000000000000001',
      'T000000000000000004',
      'T000000000000000003',
    ]);
  });

  it('sorts by payee (case-insensitive via state.payees), exact Rational amount, reconcileState, and multi-key tie-break', () => {
    const state = buildSortTestLedger();
    const chrono = computeAccountRegisterRows(state, 'A000001');

    const byPayeeAmt = sortRegisterRows(state, chrono, [
      { key: 'payee', direction: 'asc' },
      { key: 'amount', direction: 'asc' },
    ]);
    expect(byPayeeAmt.map((r) => r.transactionId)).toEqual([
      'T000000000000000003', // alpha cafe, -100
      'T000000000000000002', // alpha cafe, -33.33
      'T000000000000000001', // Zeta Supply, -50
      'T000000000000000004', // Zeta Supply, +200
    ]);

    const byReconcile = sortRegisterRows(state, chrono, [
      { key: 'reconcileState', direction: 'asc' },
    ]);
    expect(byReconcile.map((r) => r.reconcileState)).toEqual([
      'not-reconciled',
      'cleared',
      'reconciled',
      'frozen',
    ]);
  });
});
