// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  KVP_IMPORT_REVIEW,
  KVP_IMPORT_REVIEW_PENDING,
  KVP_MATCHED_IMPORT,
  STANDARD_ACCOUNT_IDS,
  applyLedgerCommand,
  applyResolvedLedgerCommand,
  buildBulkDeleteTransactionsCommand,
  buildBulkSetCategoryCommand,
  buildBulkSetPayeeCommand,
  buildBulkSetReconcileStateCommand,
  buildBulkTagCommand,
  buildStatementImportBatchCommand,
  checkLedgerConsistency,
  computeAccountRegisterRows,
  computeFilteredRegisterRows,
  createEmptyLedgerState,
  deserializeWithRationals,
  eqRational,
  evaluateStatementImport,
  normalizeAndApplyLedgerCommand,
  parseBulkRowKey,
  parseMatchedImportRecords,
  rational,
  readMatchedImportRecords,
  serializeMatchedImportRecords,
  serializeWithRationals,
  summarizeBulkSelection,
  type LedgerState,
  type MatchedImportRecord,
  type ResolvedLedgerCommand,
} from './index.js';

function createTestState(): LedgerState {
  let s = createEmptyLedgerState('USD', '2026-01-01');
  const accounts = [
    {
      id: 'A000001',
      name: 'Checking',
      type: 'checking' as const,
      parentId: STANDARD_ACCOUNT_IDS.asset,
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: true,
    },
    {
      id: 'A000002',
      name: 'Savings',
      type: 'savings' as const,
      parentId: STANDARD_ACCOUNT_IDS.asset,
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
    {
      id: 'A000010',
      name: 'Groceries',
      type: 'expense' as const,
      parentId: STANDARD_ACCOUNT_IDS.expense,
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
    {
      id: 'A000011',
      name: 'Dining',
      type: 'expense' as const,
      parentId: STANDARD_ACCOUNT_IDS.expense,
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
    {
      id: 'A000012',
      name: 'Uncategorized Expense',
      type: 'expense' as const,
      parentId: STANDARD_ACCOUNT_IDS.expense,
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
    {
      id: 'A000020',
      name: 'Salary',
      type: 'income' as const,
      parentId: STANDARD_ACCOUNT_IDS.income,
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
  ];
  for (const account of accounts) {
    s = applyLedgerCommand(s, { type: 'upsert-account', account });
  }
  s = applyLedgerCommand(s, {
    type: 'upsert-payee',
    payee: { id: 'P000001', name: 'Corner Market', defaultAccountId: 'A000010' },
  });
  s = applyLedgerCommand(s, {
    type: 'upsert-payee',
    payee: { id: 'P000002', name: 'Bank POS #99' },
  });
  s = applyLedgerCommand(s, { type: 'upsert-tag', tag: { id: 'G000001', name: 'Reimbursable' } });
  s = applyLedgerCommand(s, { type: 'upsert-tag', tag: { id: 'G000002', name: 'Tax' } });
  return s;
}

describe('M3.1 import review, manual match, persistent unmatch & bulk edit helpers', () => {
  it('round-trips MatchedImportRecord JSON with exact Rationals and tolerates corrupt JSON', () => {
    const rec: MatchedImportRecord = {
      version: 1,
      targetAccountId: 'A000001',
      matchedSplitId: 'S0001',
      postDate: '2026-04-05',
      amount: rational(-6425, 100),
      rawPayee: 'Corner Market',
      rawMemo: 'POS #04',
      number: '1042',
      bankId: 'FIT-1',
      action: 'check',
      counterAccountId: 'A000010',
      previousTxMemo: 'Hand memo',
      previousSplitNumber: '1042',
      previousSplitMemo: 'Split memo',
      previousSplitPayeeId: 'P000001',
    };
    const json = serializeMatchedImportRecords([rec]);
    const parsed = parseMatchedImportRecords(json);
    expect(parsed).toHaveLength(1);
    expect(eqRational(parsed[0].amount, rational(-6425, 100))).toBe(true);
    expect(parsed[0]).toMatchObject({
      targetAccountId: 'A000001',
      matchedSplitId: 'S0001',
      bankId: 'FIT-1',
      previousTxMemo: 'Hand memo',
      previousSplitPayeeId: 'P000001',
    });
    expect(parseMatchedImportRecords('not-json')).toEqual([]);
    expect(parseMatchedImportRecords('[{"version":99}]')).toEqual([]);
  });

  it('stamps te-import-review & te-matched-import in statement import, supports accept-imported-transactions, and filters needsReviewOnly', () => {
    let state = createTestState();

    // Hand-entered check #1042
    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000001',
        postDate: '2026-04-01',
        commodity: 'USD',
        memo: 'Weekly market',
        kmyMeta: { kvp: { 'custom-keep': 'yes' } },
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            payeeId: 'P000001',
            number: '1042',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(-50, 1),
            shares: rational(-50, 1),
          },
          {
            id: 'S0002',
            accountId: 'A000010',
            payeeId: 'P000001',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(50, 1),
            shares: rational(50, 1),
          },
        ],
      },
    });

    const plan = evaluateStatementImport(state, {
      targetAccountId: 'A000001',
      defaultExpenseCategoryId: 'A000012',
      candidates: [
        {
          index: 0,
          postDate: '2026-04-03',
          amount: rational(-50, 1),
          rawPayee: 'CHECK 1042',
          rawMemo: 'Cleared check',
          number: '1042',
          bankId: 'FIT-CHK-1042',
          action: 'check',
        },
        {
          index: 1,
          postDate: '2026-04-04',
          amount: rational(-1850, 100),
          rawPayee: 'Corner Market',
          rawMemo: 'Lunch',
          number: '',
          bankId: 'FIT-NEW-1',
        },
      ],
    });
    expect(plan.matchedExistingCount).toBe(1);
    expect(plan.newCount).toBe(1);

    const built = buildStatementImportBatchCommand(state, plan);
    state = applyLedgerCommand(state, built.command!);

    const matchedTx = state.transactions['T000000000000000001'];
    expect(matchedTx.kmyMeta?.kvp?.[KVP_IMPORT_REVIEW]).toBe(KVP_IMPORT_REVIEW_PENDING);
    expect(readMatchedImportRecords(matchedTx)).toHaveLength(1);
    expect(matchedTx.kmyMeta?.kvp?.['custom-keep']).toBe('yes');

    const newTx = Object.values(state.transactions).find((t) => t.id !== 'T000000000000000001')!;
    expect(newTx.kmyMeta?.kvp?.[KVP_IMPORT_REVIEW]).toBe(KVP_IMPORT_REVIEW_PENDING);

    // RegisterRow flags + needsReviewOnly filter
    const rows = computeAccountRegisterRows(state, 'A000001');
    expect(rows.every((r) => r.isImportPending === true)).toBe(true);
    expect(rows.find((r) => r.transactionId === matchedTx.id)?.isMatchedImport).toBe(true);
    expect(rows.find((r) => r.transactionId === newTx.id)?.isMatchedImport).toBe(false);

    const reviewOnly = computeFilteredRegisterRows(state, {
      accountId: 'A000001',
      searchAllAccounts: false,
      statusFilter: 'all',
      query: '',
      needsReviewOnly: true,
    });
    expect(reviewOnly).toHaveLength(2);

    // Accept both -> strips te-import-review while keeping te-matched-import & custom-keep
    const acceptExec = normalizeAndApplyLedgerCommand(state, {
      type: 'accept-imported-transactions',
      transactionIds: [matchedTx.id, newTx.id, 'T_NONEXISTENT'],
    });
    const deserialized = deserializeWithRationals<ResolvedLedgerCommand>(
      serializeWithRationals(acceptExec.command),
    );
    const replayed = applyResolvedLedgerCommand(state, deserialized);
    state = acceptExec.state;
    expect(serializeWithRationals(replayed)).toBe(serializeWithRationals(state));

    expect(state.transactions[matchedTx.id].kmyMeta?.kvp?.[KVP_IMPORT_REVIEW]).toBeUndefined();
    expect(state.transactions[matchedTx.id].kmyMeta?.kvp?.[KVP_MATCHED_IMPORT]).toBeDefined();
    expect(state.transactions[matchedTx.id].kmyMeta?.kvp?.['custom-keep']).toBe('yes');
    expect(state.transactions[newTx.id].kmyMeta?.kvp).toBeUndefined();

    expect(
      computeFilteredRegisterRows(state, {
        accountId: 'A000001',
        searchAllAccounts: false,
        statusFilter: 'all',
        query: '',
        needsReviewOnly: true,
      }),
    ).toHaveLength(0);
  });

  it('manually matches an imported row with a multi-split hand-entered row, deduplicates bankId, and persistently unmatches with category fallback', () => {
    let state = createTestState();

    // Hand-entered multi-split target transaction on A000001
    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000001',
        postDate: '2026-04-01',
        commodity: 'USD',
        memo: 'Hand multi-split',
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            payeeId: 'P000001',
            tagIds: ['G000001'],
            reconcileState: 'not-reconciled',
            value: rational(-100, 1),
            shares: rational(-100, 1),
          },
          {
            id: 'S0002',
            accountId: 'A000010',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(60, 1),
            shares: rational(60, 1),
          },
          {
            id: 'S0003',
            accountId: 'A000011',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(40, 1),
            shares: rational(40, 1),
          },
        ],
      },
    });

    // Imported row outside auto-match window (10 days later) with bankId on both tx and split
    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000002',
        postDate: '2026-04-11',
        commodity: 'USD',
        memo: 'POS MARKET #99',
        bankId: 'FIT-MANUAL-100',
        kmyMeta: { kvp: { [KVP_IMPORT_REVIEW]: KVP_IMPORT_REVIEW_PENDING } },
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            payeeId: 'P000002',
            number: '777',
            bankId: 'FIT-MANUAL-100',
            tagIds: [],
            reconcileState: 'cleared',
            value: rational(-100, 1),
            shares: rational(-100, 1),
            memo: 'Card 8821',
          },
          {
            id: 'S0002',
            accountId: 'A000012',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(100, 1),
            shares: rational(100, 1),
          },
        ],
      },
    });

    const matchExec = normalizeAndApplyLedgerCommand(state, {
      type: 'manual-match-transactions',
      accountId: 'A000001',
      transactionIds: ['T000000000000000001', 'T000000000000000002'],
    });
    state = matchExec.state;

    // Source imported tx deleted; target keeps its 3 splits, gets cleared, bankId & matched record
    expect(state.transactions['T000000000000000002']).toBeUndefined();
    const target = state.transactions['T000000000000000001'];
    expect(target.splits).toHaveLength(3);
    expect(target.splits[0].reconcileState).toBe('cleared');
    expect(target.splits[0].bankId).toBe('FIT-MANUAL-100');
    expect(target.splits[0].number).toBe('777');
    expect(target.splits[0].memo).toBe('Card 8821');
    expect(target.splits[0].payeeId).toBe('P000001'); // preserves existing payee
    expect(target.memo).toBe('Hand multi-split'); // preserves existing non-empty memo
    expect(target.kmyMeta?.kvp?.[KVP_IMPORT_REVIEW]).toBe(KVP_IMPORT_REVIEW_PENDING);
    expect(readMatchedImportRecords(target)).toHaveLength(1);
    expect(checkLedgerConsistency(state).findings).toEqual([]);

    // Re-importing same FITID is deduplicated while matched
    const dupPlan = evaluateStatementImport(state, {
      targetAccountId: 'A000001',
      candidates: [
        {
          index: 0,
          postDate: '2026-04-11',
          amount: rational(-100, 1),
          rawPayee: 'Bank POS #99',
          rawMemo: 'Card 8821',
          number: '777',
          bankId: 'FIT-MANUAL-100',
        },
      ],
    });
    expect(dupPlan.duplicateCount).toBe(1);

    // Close the recorded counterAccountId (A000012) to verify fallback to first open expense category
    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: { ...state.accounts['A000012'], closed: true },
    });

    // Unmatch restores original target split & tx metadata, clears bankIds & KVPs, and recreates imported tx
    const unmatchExec = normalizeAndApplyLedgerCommand(state, {
      type: 'unmatch-transaction',
      transactionId: 'T000000000000000001',
      accountId: 'A000001',
    });
    const unmatchReplay = applyResolvedLedgerCommand(
      state,
      deserializeWithRationals<ResolvedLedgerCommand>(serializeWithRationals(unmatchExec.command)),
    );
    state = unmatchExec.state;
    expect(serializeWithRationals(unmatchReplay)).toBe(serializeWithRationals(state));

    const restored = state.transactions['T000000000000000001'];
    expect(restored.memo).toBe('Hand multi-split');
    expect(restored.bankId).toBeUndefined();
    expect(restored.splits[0].reconcileState).toBe('not-reconciled');
    expect(restored.splits[0].bankId).toBeUndefined();
    expect(restored.splits[0].number).toBeUndefined();
    expect(restored.splits[0].memo).toBeUndefined();
    expect(restored.splits[0].payeeId).toBe('P000001');
    expect(restored.kmyMeta?.kvp).toBeUndefined();

    const splitOutId = unmatchExec.createdIds.transactionId!;
    const splitOut = state.transactions[splitOutId];
    expect(splitOut).toBeDefined();
    expect(splitOut.postDate).toBe('2026-04-11');
    expect(splitOut.kmyMeta?.kvp?.[KVP_IMPORT_REVIEW]).toBe(KVP_IMPORT_REVIEW_PENDING);
    expect(splitOut.splits[0].reconcileState).toBe('cleared');
    expect(splitOut.splits[0].bankId).toBe('FIT-MANUAL-100');
    // Fallback counter category picked first open expense category (`A000011` Dining < `A000010` Groceries)
    expect(splitOut.splits[1].accountId).toBe('A000011');
    expect(checkLedgerConsistency(state).findings).toEqual([]);

    // Delete split-out imported tx -> re-import is no longer blocked by stale bankId on restored target
    const withoutSplitOut = applyLedgerCommand(state, {
      type: 'delete-transaction',
      transactionId: splitOutId,
    });
    const reimportPlan = evaluateStatementImport(withoutSplitOut, {
      targetAccountId: 'A000001',
      candidates: [
        {
          index: 0,
          postDate: '2026-04-11',
          amount: rational(-100, 1),
          rawPayee: 'Bank POS #99',
          rawMemo: 'Card 8821',
          number: '777',
          bankId: 'FIT-MANUAL-100',
        },
      ],
    });
    expect(reimportPlan.duplicateCount).toBe(0);
  });

  it('enforces manual-match & unmatch guards (distinct IDs, amount equality, reconciled/frozen, already matched, non-imported)', () => {
    let state = createTestState();
    const mkTx = (
      id: string,
      amt: number,
      rec: 'not-reconciled' | 'cleared' | 'reconciled' | 'frozen',
      bankId?: string,
    ) => {
      state = applyLedgerCommand(state, {
        type: 'upsert-transaction',
        transaction: {
          id,
          postDate: '2026-04-01',
          commodity: 'USD',
          splits: [
            {
              id: 'S0001',
              accountId: 'A000001',
              tagIds: [],
              reconcileState: rec,
              bankId,
              value: rational(amt, 1),
              shares: rational(amt, 1),
            },
            {
              id: 'S0002',
              accountId: 'A000010',
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: rational(-amt, 1),
              shares: rational(-amt, 1),
            },
          ],
        },
      });
    };

    mkTx('T000000000000000001', -25, 'not-reconciled');
    mkTx('T000000000000000002', -25, 'not-reconciled'); // second manual
    mkTx('T000000000000000003', -30, 'cleared', 'FIT-30'); // diff amount
    mkTx('T000000000000000004', -25, 'reconciled', 'FIT-4'); // reconciled
    mkTx('T000000000000000005', -25, 'frozen'); // frozen
    mkTx('T000000000000000006', -25, 'cleared', 'FIT-6'); // valid imported

    expect(() =>
      applyLedgerCommand(state, {
        type: 'manual-match-transactions',
        accountId: 'A000001',
        transactionIds: ['T000000000000000001', 'T000000000000000001'],
      }),
    ).toThrow(/2 distinct/i);

    expect(() =>
      applyLedgerCommand(state, {
        type: 'manual-match-transactions',
        accountId: 'A000001',
        transactionIds: ['T000000000000000001', 'T000000000000000002'],
      }),
    ).toThrow(/imported/i);

    expect(() =>
      applyLedgerCommand(state, {
        type: 'manual-match-transactions',
        accountId: 'A000001',
        transactionIds: ['T000000000000000001', 'T000000000000000003'],
      }),
    ).toThrow(/different amounts/i);

    expect(() =>
      applyLedgerCommand(state, {
        type: 'manual-match-transactions',
        accountId: 'A000001',
        transactionIds: ['T000000000000000001', 'T000000000000000004'],
      }),
    ).toThrow(/reconciled or frozen/i);

    expect(() =>
      applyLedgerCommand(state, {
        type: 'manual-match-transactions',
        accountId: 'A000001',
        transactionIds: ['T000000000000000005', 'T000000000000000006'],
      }),
    ).toThrow(/reconciled or frozen/i);

    // Match T1 and T6, then lock split to reconciled -> unmatch must reject
    state = applyLedgerCommand(state, {
      type: 'manual-match-transactions',
      accountId: 'A000001',
      transactionIds: ['T000000000000000001', 'T000000000000000006'],
    });
    state = applyLedgerCommand(state, {
      type: 'finish-reconciliation',
      accountId: 'A000001',
      statementDate: '2026-04-30',
      endingBalance: rational(-105, 1),
    });
    expect(() =>
      applyLedgerCommand(state, {
        type: 'unmatch-transaction',
        transactionId: 'T000000000000000001',
      }),
    ).toThrow(/reconciled or frozen/i);

    // Reject matching an already-matched transaction with another imported tx
    mkTx('T000000000000000007', -25, 'cleared', 'FIT-7');
    expect(() =>
      applyLedgerCommand(state, {
        type: 'manual-match-transactions',
        accountId: 'A000001',
        transactionIds: ['T000000000000000001', 'T000000000000000007'],
      }),
    ).toThrow(/reconciled or frozen|already matched/i);
  });

  it('unmatches auto-matched statement-import rows and isolates multi-account matched transfers', () => {
    let state = createTestState();
    // Transfer between Checking (A000001) and Savings (A000002)
    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000010',
        postDate: '2026-04-05',
        commodity: 'USD',
        memo: 'Monthly savings',
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(-200, 1),
            shares: rational(-200, 1),
          },
          {
            id: 'S0002',
            accountId: 'A000002',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(200, 1),
            shares: rational(200, 1),
          },
        ],
      },
    });

    // Auto-match A000001 via statement import
    const planChk = evaluateStatementImport(state, {
      targetAccountId: 'A000001',
      candidates: [
        {
          index: 0,
          postDate: '2026-04-06',
          amount: rational(-200, 1),
          rawPayee: 'TRANSFER TO SAVINGS',
          rawMemo: 'ACH Out',
          number: '',
          bankId: 'CHK-XFER-200',
        },
      ],
    });
    expect(planChk.matchedExistingCount).toBe(1);
    state = applyLedgerCommand(state, buildStatementImportBatchCommand(state, planChk).command!);

    // Manual-match rejects matching an already-matched transaction
    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000011',
        postDate: '2026-04-07',
        commodity: 'USD',
        splits: [
          {
            id: 'S0001',
            accountId: 'A000002',
            bankId: 'SAV-XFER-200',
            tagIds: [],
            reconcileState: 'cleared',
            value: rational(200, 1),
            shares: rational(200, 1),
          },
          {
            id: 'S0002',
            accountId: 'A000020',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(-200, 1),
            shares: rational(-200, 1),
          },
        ],
      },
    });
    expect(() =>
      applyLedgerCommand(state, {
        type: 'manual-match-transactions',
        accountId: 'A000002',
        transactionIds: ['T000000000000000010', 'T000000000000000011'],
      }),
    ).toThrow(/already matched/i);

    // Auto-match A000002 leg via statement import -> 2 MatchedImportRecords on T10
    const planSav = evaluateStatementImport(state, {
      targetAccountId: 'A000002',
      candidates: [
        {
          index: 0,
          postDate: '2026-04-06',
          amount: rational(200, 1),
          rawPayee: 'TRANSFER FROM CHECKING',
          rawMemo: 'ACH In',
          number: '',
          bankId: 'SAV-IMP-200',
        },
      ],
    });
    expect(planSav.matchedExistingCount).toBe(1);
    state = applyLedgerCommand(state, buildStatementImportBatchCommand(state, planSav).command!);
    expect(readMatchedImportRecords(state.transactions['T000000000000000010'])).toHaveLength(2);

    // Omitting accountId when >1 MatchedImportRecord exists rejects cleanly
    expect(() =>
      applyLedgerCommand(state, {
        type: 'unmatch-transaction',
        transactionId: 'T000000000000000010',
      }),
    ).toThrow(/specify accountId/i);

    // Unmatching A000001 pops only A000001's record, leaving A000002 matched
    const unmatchChk = normalizeAndApplyLedgerCommand(state, {
      type: 'unmatch-transaction',
      transactionId: 'T000000000000000010',
      accountId: 'A000001',
    });
    state = unmatchChk.state;
    const afterChkUnmatch = state.transactions['T000000000000000010'];
    expect(afterChkUnmatch.splits[0].reconcileState).toBe('not-reconciled');
    expect(afterChkUnmatch.splits[0].bankId).toBeUndefined();
    expect(afterChkUnmatch.splits[1].reconcileState).toBe('cleared');
    expect(afterChkUnmatch.splits[1].bankId).toBe('SAV-IMP-200');
    expect(readMatchedImportRecords(afterChkUnmatch)).toHaveLength(1);

    const splitOutChk = state.transactions[unmatchChk.createdIds.transactionId!]!;
    expect(splitOutChk.splits[0].bankId).toBe('CHK-XFER-200');
    expect(splitOutChk.kmyMeta?.kvp?.[KVP_IMPORT_REVIEW]).toBe(KVP_IMPORT_REVIEW_PENDING);

    // Unmatching A000002 clears remaining te-matched-import and te-import-review
    const unmatchSav = normalizeAndApplyLedgerCommand(state, {
      type: 'unmatch-transaction',
      transactionId: 'T000000000000000010',
    });
    state = unmatchSav.state;
    const restored = state.transactions['T000000000000000010'];
    expect(restored.splits[1].reconcileState).toBe('not-reconciled');
    expect(restored.splits[1].bankId).toBeUndefined();
    expect(restored.kmyMeta?.kvp).toBeUndefined();
    const splitOutSav = state.transactions[unmatchSav.createdIds.transactionId!]!;
    expect(splitOutSav.splits[0].bankId).toBe('SAV-IMP-200');
    expect(splitOutSav.kmyMeta?.kvp?.[KVP_IMPORT_REVIEW]).toBe(KVP_IMPORT_REVIEW_PENDING);
  });

  it('builds atomic bulk edit commands with multi-split skipping, R confirmation flags, and F hard-blocks', () => {
    let state = createTestState();

    // T1: 2-split unreconciled
    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000001',
        postDate: '2026-04-01',
        commodity: 'USD',
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(-15, 1),
            shares: rational(-15, 1),
          },
          {
            id: 'S0002',
            accountId: 'A000012',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(15, 1),
            shares: rational(15, 1),
          },
        ],
      },
    });
    // T2: 3-split (multi-split) cleared
    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000002',
        postDate: '2026-04-02',
        commodity: 'USD',
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            tagIds: ['G000001'],
            reconcileState: 'cleared',
            value: rational(-40, 1),
            shares: rational(-40, 1),
          },
          {
            id: 'S0002',
            accountId: 'A000010',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(25, 1),
            shares: rational(25, 1),
          },
          {
            id: 'S0003',
            accountId: 'A000011',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(15, 1),
            shares: rational(15, 1),
          },
        ],
      },
    });
    // T3: reconciled split
    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000003',
        postDate: '2026-04-03',
        commodity: 'USD',
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            tagIds: ['G000001'],
            reconcileState: 'reconciled',
            value: rational(-20, 1),
            shares: rational(-20, 1),
          },
          {
            id: 'S0002',
            accountId: 'A000010',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(20, 1),
            shares: rational(20, 1),
          },
        ],
      },
    });
    // T4: frozen split
    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000004',
        postDate: '2026-04-04',
        commodity: 'USD',
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            tagIds: [],
            reconcileState: 'frozen',
            value: rational(-10, 1),
            shares: rational(-10, 1),
          },
          {
            id: 'S0002',
            accountId: 'A000010',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(10, 1),
            shares: rational(10, 1),
          },
        ],
      },
    });

    const t1 = parseBulkRowKey('T000000000000000001:S0001')!;
    const t2 = parseBulkRowKey('T000000000000000002:S0001')!;
    const t3 = parseBulkRowKey('T000000000000000003:S0001')!;
    const t4 = parseBulkRowKey('T000000000000000004:S0001')!;
    expect(parseBulkRowKey('badkey')).toBeNull();

    const summary = summarizeBulkSelection(state, 'A000001', [t1, t2, t3, t4]);
    expect(summary.hasFrozen).toBe(true);
    expect(summary.hasReconciled).toBe(true);
    expect(summary.canMatch).toBe(false);

    // Set Category skips multi-split T2, flags hasReconciled on T3, blocks if T4 frozen included
    const catBlocked = buildBulkSetCategoryCommand(state, [t1, t2, t4], 'A000011');
    expect(catBlocked.command).toBeNull();
    expect(catBlocked.hasFrozen).toBe(true);

    const catOk = buildBulkSetCategoryCommand(state, [t1, t2, t3], 'A000011');
    expect(catOk.hasReconciled).toBe(true);
    expect(catOk.skippedMultiSplitCount).toBe(1);
    expect(catOk.affectedCount).toBe(2); // T1 and T3
    const afterCat = applyLedgerCommand(state, catOk.command!);
    expect(afterCat.transactions['T000000000000000001'].splits[1].accountId).toBe('A000011');
    expect(afterCat.transactions['T000000000000000002'].splits).toHaveLength(3); // untouched

    // Set Payee & Add/Remove Tag on exact splits (reconciled flagged, frozen blocked)
    expect(buildBulkSetPayeeCommand(state, [t1, t4], 'P000001').command).toBeNull();
    const payeeRes = buildBulkSetPayeeCommand(state, [t1, t3], 'P000001');
    expect(payeeRes.hasReconciled).toBe(true);
    expect(payeeRes.affectedCount).toBe(2);
    state = applyLedgerCommand(state, payeeRes.command!);
    expect(state.transactions['T000000000000000001'].splits[0].payeeId).toBe('P000001');
    expect(state.transactions['T000000000000000001'].splits[1].payeeId).toBeUndefined();

    const addTag = buildBulkTagCommand(state, [t1, t2], { mode: 'add', tagId: 'G000002' });
    state = applyLedgerCommand(state, addTag.command!);
    expect(state.transactions['T000000000000000002'].splits[0].tagIds).toEqual([
      'G000001',
      'G000002',
    ]);
    const remTag = buildBulkTagCommand(state, [t2], { mode: 'remove', tagId: 'G000001' });
    state = applyLedgerCommand(state, remTag.command!);
    expect(state.transactions['T000000000000000002'].splits[0].tagIds).toEqual(['G000002']);

    // Set Status skips R/F and refuses if only R/F selected
    const statusOnlyLocked = buildBulkSetReconcileStateCommand(state, [t3, t4], 'cleared');
    expect(statusOnlyLocked.command).toBeNull();
    expect(statusOnlyLocked.skippedLockedCount).toBe(2);
    expect(statusOnlyLocked.blockedReason).toBeDefined();

    const statusMixed = buildBulkSetReconcileStateCommand(state, [t1, t3, t4], 'cleared');
    expect(statusMixed.affectedCount).toBe(1);
    expect(statusMixed.skippedLockedCount).toBe(2);
    const afterStatus = applyLedgerCommand(state, statusMixed.command!);
    expect(afterStatus.transactions['T000000000000000001'].splits[0].reconcileState).toBe(
      'cleared',
    );

    // Delete blocks F, flags R
    expect(buildBulkDeleteTransactionsCommand(state, [t1, t4]).command).toBeNull();
    const delWithRec = buildBulkDeleteTransactionsCommand(state, [t1, t3]);
    expect(delWithRec.hasReconciled).toBe(true);
    expect(delWithRec.affectedCount).toBe(2);
    const afterDel = applyLedgerCommand(state, delWithRec.command!);
    expect(afterDel.transactions['T000000000000000001']).toBeUndefined();
    expect(afterDel.transactions['T000000000000000003']).toBeUndefined();
  });

  it('scopes RegisterRow.isMatchedImport & canUnmatch to the matched split, guards deleted previousSplitPayeeId, skips investment txs, and handles cross-currency FX', () => {
    let state = createTestState();

    state = applyLedgerCommand(state, {
      type: 'upsert-currency',
      currency: {
        id: 'EUR',
        name: 'Euro',
        symbol: '€',
        smallestAccountFraction: 100,
        smallestCashFraction: 100,
        pricePrecision: 4,
      },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-price',
      price: {
        fromId: 'USD',
        toId: 'EUR',
        date: '2026-04-01',
        rate: rational(90, 100), // 1 USD = 0.90 EUR
        source: 'ECB',
      },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        id: 'A000013',
        name: 'Euro Travel',
        type: 'expense',
        parentId: STANDARD_ACCOUNT_IDS.expense,
        institutionId: null,
        currencyId: 'EUR',
        closed: false,
        favorite: false,
      },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        id: 'A000014',
        name: 'GBP Expense',
        type: 'expense',
        parentId: STANDARD_ACCOUNT_IDS.expense,
        institutionId: null,
        currencyId: 'GBP',
        closed: false,
        favorite: false,
      },
    });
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
    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        id: 'A000030',
        name: 'Brokerage',
        type: 'investment',
        parentId: STANDARD_ACCOUNT_IDS.asset,
        institutionId: null,
        currencyId: 'USD',
        brokerageAccountId: 'A000001',
        closed: false,
        favorite: false,
      },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        id: 'A000031',
        name: 'ACME',
        type: 'stock',
        parentId: 'A000030',
        institutionId: null,
        currencyId: 'E000001',
        closed: false,
        favorite: false,
      },
    });

    // (a) Transfer between Checking (A000001) and Savings (A000002), matched ONLY on Checking
    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000020',
        postDate: '2026-04-05',
        commodity: 'USD',
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            payeeId: 'P000001',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(-100, 1),
            shares: rational(-100, 1),
          },
          {
            id: 'S0002',
            accountId: 'A000002',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(100, 1),
            shares: rational(100, 1),
          },
        ],
      },
    });
    // Imported EUR-categorized entry on A000001 matching -$100
    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000021',
        postDate: '2026-04-06',
        commodity: 'USD',
        kmyMeta: { kvp: { [KVP_IMPORT_REVIEW]: KVP_IMPORT_REVIEW_PENDING } },
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            bankId: 'CHK-MATCH-20',
            tagIds: [],
            reconcileState: 'cleared',
            value: rational(-100, 1),
            shares: rational(-100, 1),
          },
          {
            id: 'S0002',
            accountId: 'A000013',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(100, 1),
            shares: rational(90, 1),
            price: rational(100, 90),
          },
        ],
      },
    });
    state = applyLedgerCommand(state, {
      type: 'manual-match-transactions',
      accountId: 'A000001',
      transactionIds: ['T000000000000000020', 'T000000000000000021'],
    });

    const chkRows = computeAccountRegisterRows(state, 'A000001');
    const savRows = computeAccountRegisterRows(state, 'A000002');
    expect(chkRows.find((r) => r.transactionId === 'T000000000000000020')?.isMatchedImport).toBe(
      true,
    );
    expect(savRows.find((r) => r.transactionId === 'T000000000000000020')?.isMatchedImport).toBe(
      false,
    );
    expect(
      summarizeBulkSelection(state, 'A000001', [
        { transactionId: 'T000000000000000020', splitId: 'S0001' },
      ]).canUnmatch,
    ).toBe(true);
    expect(
      summarizeBulkSelection(state, 'A000002', [
        { transactionId: 'T000000000000000020', splitId: 'S0002' },
      ]).canUnmatch,
    ).toBe(false);

    // (b) Delete previousSplitPayeeId (P000001) before unmatch -> restored split must not carry dangling payeeId
    // (d) Unmatching splits out into EUR counterAccountId (A000013) with FX shares=90 and price=10/9
    const stateBeforeDeletePayee = state;
    state = applyLedgerCommand(state, { type: 'delete-payee', payeeId: 'P000001' });
    // Restore stale previousSplitPayeeId via direct record test (simulating pre-delete snapshot)
    const staleTx = stateBeforeDeletePayee.transactions['T000000000000000020'];
    state = {
      ...state,
      transactions: {
        ...state.transactions,
        ['T000000000000000020']: {
          ...state.transactions['T000000000000000020'],
          kmyMeta: staleTx.kmyMeta,
        },
      },
    };
    const unmatchFx = normalizeAndApplyLedgerCommand(state, {
      type: 'unmatch-transaction',
      transactionId: 'T000000000000000020',
      accountId: 'A000001',
    });
    state = unmatchFx.state;
    const restoredTransfer = state.transactions['T000000000000000020'];
    expect(restoredTransfer.splits[0].payeeId).toBeUndefined();
    const splitOutFx = state.transactions[unmatchFx.createdIds.transactionId!]!;
    expect(splitOutFx.splits[1].accountId).toBe('A000013');
    expect(eqRational(splitOutFx.splits[1].shares, rational(90, 1))).toBe(true);
    expect(eqRational(splitOutFx.splits[1].price!, rational(10, 9))).toBe(true);
    expect(checkLedgerConsistency(state).findings).toEqual([]);

    // (c) 2-split investment trade touching A000001 is skipped by buildBulkSetCategoryCommand
    state = applyLedgerCommand(state, {
      type: 'upsert-price',
      price: {
        fromId: 'E000001',
        toId: 'USD',
        date: '2026-04-08',
        rate: rational(50, 1),
        source: 'Test',
      },
    });
    const invExec = normalizeAndApplyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        postDate: '2026-04-08',
        commodity: 'USD',
        splits: [
          {
            accountId: 'A000001',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(-500, 1),
            shares: rational(-500, 1),
          },
          {
            accountId: 'A000031',
            tagIds: [],
            reconcileState: 'not-reconciled',
            action: 'buy-shares',
            value: rational(500, 1),
            shares: rational(10, 1),
            price: rational(50, 1),
          },
        ],
      },
    });
    state = invExec.state;
    const invTxId = invExec.createdIds.transactionId!;
    const invBankSplitId = state.transactions[invTxId].splits[0].id;
    const invBulkOnly = buildBulkSetCategoryCommand(
      state,
      [{ transactionId: invTxId, splitId: invBankSplitId }],
      'A000011',
    );
    expect(invBulkOnly.command).toBeNull();
    expect(invBulkOnly.skippedInvestmentCount).toBe(1);
    expect(invBulkOnly.blockedReason).toMatch(/investment/i);

    // (d) Cross-currency FX in buildBulkSetCategoryCommand (USD -> EUR succeeds, USD -> GBP missing FX blocks)
    const usdExp = normalizeAndApplyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        postDate: '2026-04-08',
        commodity: 'USD',
        splits: [
          {
            accountId: 'A000001',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(-50, 1),
            shares: rational(-50, 1),
          },
          {
            accountId: 'A000010',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(50, 1),
            shares: rational(50, 1),
          },
        ],
      },
    });
    state = usdExp.state;
    const usdExpId = usdExp.createdIds.transactionId!;
    const usdExpSplitId = state.transactions[usdExpId].splits[0].id;

    const eurBulk = buildBulkSetCategoryCommand(
      state,
      [
        { transactionId: invTxId, splitId: invBankSplitId },
        { transactionId: usdExpId, splitId: usdExpSplitId },
      ],
      'A000013',
    );
    expect(eurBulk.skippedInvestmentCount).toBe(1);
    expect(eurBulk.affectedCount).toBe(1);
    const afterEurBulk = applyLedgerCommand(state, eurBulk.command!);
    const convertedCounter = afterEurBulk.transactions[usdExpId].splits[1];
    expect(convertedCounter.accountId).toBe('A000013');
    expect(eqRational(convertedCounter.shares, rational(45, 1))).toBe(true); // 50 * 0.90 = 45 EUR
    expect(eqRational(convertedCounter.price!, rational(10, 9))).toBe(true);
    expect(checkLedgerConsistency(afterEurBulk).findings).toEqual([]);

    const missingFxBulk = buildBulkSetCategoryCommand(
      state,
      [{ transactionId: usdExpId, splitId: usdExpSplitId }],
      'A000014',
    );
    expect(missingFxBulk.command).toBeNull();
    expect(missingFxBulk.blockedReason).toMatch(/missing exchange rate/i);
  });
});
