// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  STANDARD_ACCOUNT_IDS,
  applyLedgerCommand,
  buildVoidStatusLookup,
  computeAccountBalances,
  computeAccountRegisterRows,
  computeFilteredRegisterRows,
  countNeedsReviewRegisterRows,
  createEmptyLedgerState,
  formatAccountPath,
  getLedgerIndex,
  normalizeAndApplyLedgerCommand,
  rational,
  resolveVoidStatusFromLookup,
  ZERO_RATIONAL,
  type LedgerState,
} from './index.js';

function freshCloneForColdIndex(state: LedgerState): LedgerState {
  // New top-level LedgerState reference bypasses WeakMap<LedgerState, ...> caches
  return { ...state };
}

function buildTestState() {
  let state = createEmptyLedgerState('USD', '2026-01-01');
  const addAcct = (
    id: string,
    name: string,
    type: 'checking' | 'savings' | 'expense' | 'income' | 'investment' | 'stock',
    parentId: string,
    currencyId = 'USD',
  ) => {
    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        id,
        name,
        type,
        parentId,
        institutionId: null,
        currencyId,
        closed: false,
        favorite: false,
      },
    });
  };
  addAcct('A000001', 'Checking', 'checking', STANDARD_ACCOUNT_IDS.asset);
  addAcct('A000002', 'Savings', 'savings', STANDARD_ACCOUNT_IDS.asset);
  addAcct('A000010', 'Groceries', 'expense', STANDARD_ACCOUNT_IDS.expense);
  addAcct('A000011', 'Dining', 'expense', STANDARD_ACCOUNT_IDS.expense);
  addAcct('A000020', 'Brokerage', 'investment', STANDARD_ACCOUNT_IDS.asset);
  state = applyLedgerCommand(state, {
    type: 'upsert-security',
    security: {
      id: 'E000001',
      name: 'Acme Corp',
      symbol: 'ACME',
      type: 'stock',
      tradingCurrency: 'USD',
      smallestAccountFraction: 10000,
      pricePrecision: 4,
    },
  });
  addAcct('A000021', 'ACME', 'stock', 'A000020', 'E000001');

  // Reconciled historical tx
  state = applyLedgerCommand(state, {
    type: 'upsert-transaction',
    transaction: {
      id: 'T000001',
      postDate: '2026-01-10',
      commodity: 'USD',
      splits: [
        {
          id: 'S0001',
          accountId: 'A000001',
          tagIds: [],
          reconcileState: 'reconciled',
          value: rational(1000, 1),
          shares: rational(1000, 1),
        },
        {
          id: 'S0002',
          accountId: 'A000002',
          tagIds: [],
          reconcileState: 'reconciled',
          value: rational(-1000, 1),
          shares: rational(-1000, 1),
        },
      ],
    },
  });

  // Unreconciled tx with TWO splits in the same account A000001 + counter split
  state = applyLedgerCommand(state, {
    type: 'upsert-transaction',
    transaction: {
      id: 'T000002',
      postDate: '2026-02-05',
      commodity: 'USD',
      kmyMeta: { kvp: { 'te-import-pending': 'yes' } },
      splits: [
        {
          id: 'S0001',
          accountId: 'A000001',
          tagIds: [],
          reconcileState: 'not-reconciled',
          value: rational(-60, 1),
          shares: rational(-60, 1),
        },
        {
          id: 'S0002',
          accountId: 'A000001',
          tagIds: [],
          reconcileState: 'not-reconciled',
          value: rational(-15, 1),
          shares: rational(-15, 1),
        },
        {
          id: 'S0003',
          accountId: 'A000010',
          tagIds: [],
          reconcileState: 'not-reconciled',
          value: rational(75, 1),
          shares: rational(75, 1),
        },
      ],
    },
  });

  // Cleared later tx on A000001
  state = applyLedgerCommand(state, {
    type: 'upsert-transaction',
    transaction: {
      id: 'T000003',
      postDate: '2026-02-20',
      commodity: 'USD',
      splits: [
        {
          id: 'S0001',
          accountId: 'A000001',
          tagIds: [],
          reconcileState: 'cleared',
          value: rational(-40, 1),
          shares: rational(-40, 1),
        },
        {
          id: 'S0002',
          accountId: 'A000011',
          tagIds: [],
          reconcileState: 'not-reconciled',
          value: rational(40, 1),
          shares: rational(40, 1),
        },
      ],
    },
  });

  // Stock add-shares + 2:1 split-shares to verify incremental runningClearedShares through split-shares
  state = applyLedgerCommand(state, {
    type: 'upsert-transaction',
    transaction: {
      id: 'T000004',
      postDate: '2026-02-01',
      commodity: 'USD',
      kmyMeta: { kvp: { 'te-import-pending': 'yes' } },
      splits: [
        {
          id: 'S0001',
          accountId: 'A000021',
          action: 'add-shares',
          tagIds: [],
          reconcileState: 'not-reconciled',
          value: ZERO_RATIONAL,
          shares: rational(10, 1),
        },
      ],
    },
  });
  state = applyLedgerCommand(state, {
    type: 'upsert-transaction',
    transaction: {
      id: 'T000005',
      postDate: '2026-02-15',
      commodity: 'USD',
      splits: [
        {
          id: 'S0001',
          accountId: 'A000021',
          action: 'split-shares',
          tagIds: [],
          reconcileState: 'not-reconciled',
          value: ZERO_RATIONAL,
          shares: rational(2, 1),
        },
      ],
    },
  });

  return state;
}

describe('incremental LedgerIndex, void lookup & register query caches', () => {
  it('patches LedgerIndex identically to a cold rebuild on set-split-reconcile-state without mutating prevState', () => {
    const s0 = buildTestState();
    const idx0 = getLedgerIndex(s0);
    const snap0Entries = idx0.accountEntries.get('A000001')!.map((e) => ({
      txId: e.transaction.id,
      splitId: e.split.id,
      state: e.split.reconcileState,
      cleared: e.runningClearedShares,
    }));

    // Toggle first split of multi-split same-account tx T000002 -> cleared
    const r1 = normalizeAndApplyLedgerCommand(s0, {
      type: 'set-split-reconcile-state',
      transactionId: 'T000002',
      splitId: 'S0001',
      reconcileState: 'cleared',
    });
    const s1 = r1.state;
    const patched1 = getLedgerIndex(s1);
    const cold1 = getLedgerIndex(freshCloneForColdIndex(s1));

    expect(patched1.sortedTransactions).toEqual(cold1.sortedTransactions);
    expect(patched1.accountEntries).toEqual(cold1.accountEntries);
    expect(patched1.childrenByParent).toBe(idx0.childrenByParent);
    expect(patched1.pricesByPair).toBe(idx0.pricesByPair);

    // Counter account A000010 entry also sees updated nextTx reference
    const counterEntry = patched1.accountEntries.get('A000010')![0];
    expect(counterEntry.transaction).toBe(s1.transactions['T000002']);

    // Previous state's cached index remains completely untouched for Undo
    expect(
      getLedgerIndex(s0)
        .accountEntries.get('A000001')!
        .map((e) => ({
          txId: e.transaction.id,
          splitId: e.split.id,
          state: e.split.reconcileState,
          cleared: e.runningClearedShares,
        })),
    ).toEqual(snap0Entries);

    // Toggle stock split BEFORE a 2:1 split-shares event -> cleared shares multiply by 2
    const r2 = normalizeAndApplyLedgerCommand(s1, {
      type: 'set-split-reconcile-state',
      transactionId: 'T000004',
      splitId: 'S0001',
      reconcileState: 'cleared',
    });
    const s2 = r2.state;
    expect(getLedgerIndex(s2).accountEntries).toEqual(
      getLedgerIndex(freshCloneForColdIndex(s2)).accountEntries,
    );
    const stockEntries = getLedgerIndex(s2).accountEntries.get('A000021')!;
    expect(stockEntries[1].runningClearedShares).toEqual(rational(20, 1));

    // Toggle T000002 back to not-reconciled inside a batch command
    const r3 = normalizeAndApplyLedgerCommand(s2, {
      type: 'batch',
      label: 'Bulk clear/unclear',
      commands: [
        {
          type: 'set-split-reconcile-state',
          transactionId: 'T000002',
          splitId: 'S0001',
          reconcileState: 'not-reconciled',
        },
        {
          type: 'set-split-reconcile-state',
          transactionId: 'T000002',
          splitId: 'S0002',
          reconcileState: 'cleared',
        },
      ],
    });
    const s3 = r3.state;
    expect(getLedgerIndex(s3).accountEntries).toEqual(
      getLedgerIndex(freshCloneForColdIndex(s3)).accountEntries,
    );
  });

  it('keeps VoidStatusLookup cache consistent across normal and Path B void-reversal reconcile toggles', () => {
    let s0 = buildTestState();
    // Add a Path B void reversal pointing to reconciled T000001
    const origUuid = s0.transactions['T000001'].uuid;
    s0 = applyLedgerCommand(s0, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000006',
        postDate: '2026-02-25',
        commodity: 'USD',
        kmyMeta: { kvp: { 'te-void-of': origUuid } },
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(-1000, 1),
            shares: rational(-1000, 1),
          },
          {
            id: 'S0002',
            accountId: 'A000002',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(1000, 1),
            shares: rational(1000, 1),
          },
        ],
      },
    });
    const lookup0 = buildVoidStatusLookup(s0);

    // Toggle unrelated transaction -> lookup is reused directly
    const s1 = applyLedgerCommand(s0, {
      type: 'set-split-reconcile-state',
      transactionId: 'T000002',
      splitId: 'S0001',
      reconcileState: 'cleared',
    });
    expect(buildVoidStatusLookup(s1)).toBe(lookup0);

    // Toggle the Path B void-reversal transaction itself -> lookup points to updated reversal tx
    const s2 = applyLedgerCommand(s1, {
      type: 'set-split-reconcile-state',
      transactionId: 'T000006',
      splitId: 'S0001',
      reconcileState: 'cleared',
    });
    const lookup2 = buildVoidStatusLookup(s2);
    expect(lookup2.reversalByOrigUuid.get(origUuid)).toBe(s2.transactions['T000006']);
    expect(resolveVoidStatusFromLookup(s2.transactions['T000001'], lookup2)).toEqual({
      isVoided: true,
      isVoidReversal: false,
      linkedTransactionId: 'T000006',
    });
    expect(resolveVoidStatusFromLookup(s2.transactions['T000006'], lookup2)).toEqual({
      isVoided: false,
      isVoidReversal: true,
      linkedTransactionId: 'T000001',
    });
    // Original lookup for s0 still points to s0's reversal tx
    expect(lookup0.reversalByOrigUuid.get(origUuid)).toBe(s0.transactions['T000006']);
  });

  it('preserves exact runningBalance under prefiltered status queries and matches countNeedsReviewRegisterRows', () => {
    const s0 = buildTestState();

    // Unreconciled filter skips reconciled T000001 ($1,000) before row allocation,
    // yet runningBalance on T000002 still reflects the $1,000 opening balance!
    const allRows = computeAccountRegisterRows(s0, 'A000001');
    const unreconciled = computeFilteredRegisterRows(s0, {
      accountId: 'A000001',
      searchAllAccounts: false,
      statusFilter: 'unreconciled',
      query: '',
    });
    expect(unreconciled).toEqual(
      allRows.filter((r) => r.reconcileState !== 'reconciled' && r.reconcileState !== 'frozen'),
    );
    expect(unreconciled[0].runningBalance).toEqual(rational(940, 1));

    const clearedOnly = computeFilteredRegisterRows(s0, {
      accountId: 'A000001',
      searchAllAccounts: false,
      statusFilter: 'cleared',
      query: '',
    });
    expect(clearedOnly).toEqual(allRows.filter((r) => r.reconcileState === 'cleared'));

    // countNeedsReviewRegisterRows matches computeFilteredRegisterRows(..., { needsReviewOnly: true }).length
    // across normal, all-accounts, and investment portfolio accounts
    for (const [acctId, allAccts] of [
      ['A000001', false],
      ['A000001', true],
      ['A000020', false],
      ['A000002', false],
    ] as const) {
      const expected = computeFilteredRegisterRows(s0, {
        accountId: acctId,
        searchAllAccounts: allAccts,
        statusFilter: 'all',
        query: '',
        needsReviewOnly: true,
      }).length;
      expect(countNeedsReviewRegisterRows(s0, acctId, allAccts)).toBe(expected);
    }

    // Memoization checks for computeAccountBalances & formatAccountPath
    const balA = computeAccountBalances(s0, '2026-02-28');
    const balB = computeAccountBalances(s0, '2026-02-28');
    const balC = computeAccountBalances(s0, '2026-01-31');
    expect(balA).toBe(balB);
    expect(balA).not.toBe(balC);
    expect(formatAccountPath(s0.accounts, 'A000010')).toBe('Groceries');
    expect(formatAccountPath(s0.accounts, 'A000010')).toBe('Groceries');
  });
});
