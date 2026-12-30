// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  STANDARD_ACCOUNT_IDS,
  applyLedgerCommand,
  createEmptyLedgerState,
  eqRational,
  findPayeeAutofillTemplate,
  rational,
  suggestTransactionMemos,
} from './index.js';

describe('payee autofill and payee merge', () => {
  it('falls back to payee.defaultAccountId before history exists, then autofills after merge', () => {
    let state = createEmptyLedgerState('USD');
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
        id: 'A000005',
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
      payee: { id: 'P000001', name: 'Corner Market', defaultAccountId: 'A000005' },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-payee',
      payee: { id: 'P000002', name: 'Corner Market LLC' },
    });

    const fallback = findPayeeAutofillTemplate(state, 'P000001', 'A000001');
    expect(fallback?.defaultCategoryOrAccountId).toBe('A000005');
    expect(fallback?.lastAmountInCurrentAccount).toBeNull();

    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        postDate: '2026-03-01',
        commodity: 'USD',
        memo: 'Weekly produce',
        splits: [
          {
            accountId: 'A000001',
            payeeId: 'P000002',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(-45, 1),
            shares: rational(-45, 1),
          },
          {
            accountId: 'A000005',
            payeeId: 'P000002',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(45, 1),
            shares: rational(45, 1),
          },
        ],
      },
    });

    state = applyLedgerCommand(state, {
      type: 'merge-payees',
      targetPayeeId: 'P000001',
      sourcePayeeIds: ['P000002'],
    });
    expect(state.payees['P000002']).toBeUndefined();

    const tmpl = findPayeeAutofillTemplate(state, 'P000001', 'A000001');
    expect(tmpl?.lastMemo).toBe('Weekly produce');
    expect(eqRational(tmpl!.lastAmountInCurrentAccount!, rational(-45, 1))).toBe(true);
  });
});

function buildMemoFixture() {
  let state = createEmptyLedgerState('USD', '2026-01-01');
  const addAccount = (id: string, name: string, type: 'checking' | 'expense', parentId: string) => {
    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        id,
        name,
        type,
        parentId,
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: false,
      },
    });
  };
  addAccount('A000001', 'Checking', 'checking', STANDARD_ACCOUNT_IDS.asset);
  addAccount('A000010', 'Groceries', 'expense', STANDARD_ACCOUNT_IDS.expense);
  addAccount('A000011', 'Household', 'expense', STANDARD_ACCOUNT_IDS.expense);

  const addPayee = (id: string, name: string) => {
    state = applyLedgerCommand(state, {
      type: 'upsert-payee',
      payee: { id, name },
    });
  };
  addPayee('P000001', 'Corner Market');
  addPayee('P000002', 'Fresh Foods');

  const addTx = (params: {
    id: string;
    postDate: string;
    payeeId: string;
    categoryId: string;
    txMemo?: string;
    splitMemo?: string;
    kvp?: Record<string, string>;
  }) => {
    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        id: params.id,
        postDate: params.postDate,
        commodity: 'USD',
        memo: params.txMemo,
        kmyMeta: params.kvp ? { kvp: params.kvp } : undefined,
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            payeeId: params.payeeId,
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(-25, 1),
            shares: rational(-25, 1),
          },
          {
            id: 'S0002',
            accountId: params.categoryId,
            payeeId: params.payeeId,
            memo: params.splitMemo,
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(25, 1),
            shares: rational(25, 1),
          },
        ],
      },
    });
  };

  // Older payee+category match (lowercase casing)
  addTx({
    id: 'T000001',
    postDate: '2026-01-10',
    payeeId: 'P000001',
    categoryId: 'A000010',
    txMemo: 'weekly groceries',
  });
  // Newer payee+category match with updated capitalization (deduped case-insensitively)
  addTx({
    id: 'T000002',
    postDate: '2026-02-15',
    payeeId: 'P000001',
    categoryId: 'A000010',
    txMemo: 'Weekly Groceries',
  });
  // Same payee, DIFFERENT category
  addTx({
    id: 'T000003',
    postDate: '2026-03-01',
    payeeId: 'P000001',
    categoryId: 'A000011',
    splitMemo: 'Paper towels & soap',
  });
  // DIFFERENT payee, SAME category (more recent date, should still rank below payee matches)
  addTx({
    id: 'T000004',
    postDate: '2026-04-01',
    payeeId: 'P000002',
    categoryId: 'A000010',
    txMemo: 'Organic produce run',
  });
  // Path A voided tx -> must be excluded
  addTx({
    id: 'T000005',
    postDate: '2026-04-05',
    payeeId: 'P000001',
    categoryId: 'A000010',
    txMemo: 'VOID: duplicate charge',
    kvp: { 'te-voided': 'yes' },
  });
  // Path B void reversal -> must be excluded
  addTx({
    id: 'T000006',
    postDate: '2026-04-06',
    payeeId: 'P000001',
    categoryId: 'A000010',
    txMemo: 'Void reversal note',
    kvp: { 'te-void-of': 'some-orig-uuid' },
  });

  // Multi-split tx: only the split matching the requested category should be suggested for category-only
  state = applyLedgerCommand(state, {
    type: 'upsert-transaction',
    transaction: {
      id: 'T000007',
      postDate: '2026-03-20',
      commodity: 'USD',
      splits: [
        {
          id: 'S0001',
          accountId: 'A000001',
          payeeId: 'P000002',
          tagIds: [],
          reconcileState: 'not-reconciled',
          value: rational(-50, 1),
          shares: rational(-50, 1),
        },
        {
          id: 'S0002',
          accountId: 'A000010',
          memo: 'Split grocery items',
          tagIds: [],
          reconcileState: 'not-reconciled',
          value: rational(30, 1),
          shares: rational(30, 1),
        },
        {
          id: 'S0003',
          accountId: 'A000011',
          memo: 'Split laundry detergent',
          tagIds: [],
          reconcileState: 'not-reconciled',
          value: rational(20, 1),
          shares: rational(20, 1),
        },
      ],
    },
  });

  return state;
}

describe('suggestTransactionMemos', () => {
  it('returns empty array when neither payee nor category is provided', () => {
    const state = buildMemoFixture();
    expect(suggestTransactionMemos(state, {})).toEqual([]);
  });

  it('ranks payee+category > payee > category, preserves latest casing, and excludes void rows', () => {
    const state = buildMemoFixture();
    const res = suggestTransactionMemos(state, {
      payeeId: 'P000001',
      categoryOrAccountId: 'A000010',
    });

    expect(res).toEqual([
      {
        memo: 'Weekly Groceries',
        matchKind: 'payee-category',
        count: 2,
        lastUsedDate: '2026-02-15',
      },
      {
        memo: 'Paper towels & soap',
        matchKind: 'payee',
        count: 1,
        lastUsedDate: '2026-03-01',
      },
      {
        memo: 'Organic produce run',
        matchKind: 'category',
        count: 1,
        lastUsedDate: '2026-04-01',
      },
      {
        memo: 'Split grocery items',
        matchKind: 'category',
        count: 1,
        lastUsedDate: '2026-03-20',
      },
    ]);
  });

  it('uses category-only fast path without leaking sibling split memos from other categories', () => {
    const state = buildMemoFixture();
    const res = suggestTransactionMemos(state, { categoryOrAccountId: 'A000011' });
    expect(res.map((r) => r.memo)).toEqual(['Split laundry detergent', 'Paper towels & soap']);
    expect(res.every((r) => r.matchKind === 'category')).toBe(true);
  });

  it('respects limit, handles non-finite limit safely, and supports payee-only context', () => {
    const state = buildMemoFixture();
    const res = suggestTransactionMemos(state, { payeeId: 'P000001', limit: 1 });
    expect(res).toEqual([
      {
        memo: 'Paper towels & soap',
        matchKind: 'payee',
        count: 1,
        lastUsedDate: '2026-03-01',
      },
    ]);

    const nanRes = suggestTransactionMemos(state, { payeeId: 'P000001', limit: Number.NaN });
    expect(nanRes.length).toBe(2);
  });

  it('scopes multi-payee deposit slip splits so sibling payer memos do not leak across payees', () => {
    let state = buildMemoFixture();
    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        id: 'A000020',
        name: 'Rental Income',
        type: 'income',
        parentId: STANDARD_ACCOUNT_IDS.income,
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: false,
      },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000020',
        postDate: '2026-05-01',
        commodity: 'USD',
        memo: 'Friday deposit slip',
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(2000, 1),
            shares: rational(2000, 1),
          },
          {
            id: 'S0002',
            accountId: 'A000020',
            payeeId: 'P000001',
            memo: 'Unit 1A May rent',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(-1000, 1),
            shares: rational(-1000, 1),
          },
          {
            id: 'S0003',
            accountId: 'A000020',
            payeeId: 'P000002',
            memo: 'Unit 2B May rent',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(-1000, 1),
            shares: rational(-1000, 1),
          },
        ],
      },
    });

    const payeeAndCat = suggestTransactionMemos(state, {
      payeeId: 'P000001',
      categoryOrAccountId: 'A000020',
    });
    expect(payeeAndCat.find((s) => s.memo === 'Unit 1A May rent')?.matchKind).toBe(
      'payee-category',
    );
    expect(payeeAndCat.find((s) => s.memo === 'Friday deposit slip')?.matchKind).toBe(
      'payee-category',
    );
    // P000002's split on the same category is ranked only as 'category', never 'payee-category'
    expect(payeeAndCat.find((s) => s.memo === 'Unit 2B May rent')?.matchKind).toBe('category');

    // Payee-only query for P000001 must NOT include P000002's split memo at all
    const payeeOnly = suggestTransactionMemos(state, { payeeId: 'P000001' });
    expect(payeeOnly.some((s) => s.memo === 'Unit 1A May rent')).toBe(true);
    expect(payeeOnly.some((s) => s.memo === 'Unit 2B May rent')).toBe(false);
  });

  it('retains category-tier memos stored on the primary payment split of another payee 2-split transaction', () => {
    let state = buildMemoFixture();
    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000021',
        postDate: '2026-05-05',
        commodity: 'USD',
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            payeeId: 'P000002',
            memo: 'Primary split grocery note',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(-42, 1),
            shares: rational(-42, 1),
          },
          {
            id: 'S0002',
            accountId: 'A000010',
            payeeId: 'P000002',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(42, 1),
            shares: rational(42, 1),
          },
        ],
      },
    });

    const res = suggestTransactionMemos(state, {
      payeeId: 'P000001',
      categoryOrAccountId: 'A000010',
    });
    expect(res.find((s) => s.memo === 'Primary split grocery note')).toEqual({
      memo: 'Primary split grocery note',
      matchKind: 'category',
      count: 1,
      lastUsedDate: '2026-05-05',
    });
  });
});
