// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  STANDARD_ACCOUNT_IDS,
  ZERO_RATIONAL,
  applyLedgerCommand,
  applyResolvedLedgerCommand,
  checkLedgerConsistency,
  computeAccountBalances,
  computeAccountRegisterRows,
  createEmptyLedgerState,
  deserializeWithRationals,
  eqRational,
  findVoidOriginalTransaction,
  findVoidReversalTransaction,
  hasReconciledOrFrozenSplit,
  isTransactionVoided,
  isVoidReversalTransaction,
  normalizeAndApplyLedgerCommand,
  parseRational,
  rational,
  serializeWithRationals,
  type LedgerState,
  type ResolvedLedgerCommand,
} from './index.js';

function createVoidingTestState(): LedgerState {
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
      name: 'Euro Cash',
      type: 'cash' as const,
      parentId: STANDARD_ACCOUNT_IDS.asset,
      institutionId: null,
      currencyId: 'EUR',
      closed: false,
      favorite: false,
    },
    {
      id: 'A000010',
      name: 'Utilities',
      type: 'expense' as const,
      parentId: STANDARD_ACCOUNT_IDS.expense,
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
    {
      id: 'A000011',
      name: 'Euro Dining',
      type: 'expense' as const,
      parentId: STANDARD_ACCOUNT_IDS.expense,
      institutionId: null,
      currencyId: 'EUR',
      closed: false,
      favorite: false,
    },
    {
      id: 'A000020',
      name: 'Brokerage',
      type: 'investment' as const,
      parentId: STANDARD_ACCOUNT_IDS.asset,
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
    type: 'upsert-security',
    security: {
      id: 'E000001',
      name: 'Acme ETF',
      symbol: 'ACME',
      type: 'stock',
      tradingCurrency: 'USD',
      smallestAccountFraction: 10000,
      pricePrecision: 4,
    },
  });
  s = applyLedgerCommand(s, {
    type: 'upsert-account',
    account: {
      id: 'A000021',
      name: 'Acme ETF',
      type: 'stock',
      parentId: 'A000020',
      institutionId: null,
      currencyId: 'E000001',
      closed: false,
      favorite: false,
    },
  });
  s = applyLedgerCommand(s, {
    type: 'upsert-payee',
    payee: { id: 'P000001', name: 'City Water' },
  });
  s = applyLedgerCommand(s, {
    type: 'upsert-tag',
    tag: { id: 'G000001', name: 'Household' },
  });
  return s;
}

describe('M3.2 audit-safe transaction voiding & unvoiding', () => {
  it('Path A: converts unreconciled/cleared tx in-place to $0.00 VOID audit row and restores exact rationals & clean kmyMeta on unvoid', () => {
    let s = createVoidingTestState();
    s = applyLedgerCommand(s, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000001',
        postDate: '2026-04-05',
        commodity: 'USD',
        memo: 'April water bill',
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            payeeId: 'P000001',
            tagIds: ['G000001'],
            reconcileState: 'cleared',
            number: '1042',
            action: 'check',
            value: parseRational('-120.50'),
            shares: parseRational('-120.50'),
          },
          {
            id: 'S0002',
            accountId: 'A000011',
            payeeId: 'P000001',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: parseRational('120.50'),
            shares: parseRational('110.00'),
            price: rational(241, 220),
          },
        ],
      },
    });

    const voidedExec = normalizeAndApplyLedgerCommand(s, {
      type: 'void-transaction',
      transactionId: 'T000000000000000001',
      voidDate: '2026-04-12',
    });
    const afterVoid = voidedExec.state;
    const voidedTx = afterVoid.transactions['T000000000000000001'];

    expect(voidedTx).toBeDefined();
    expect(isTransactionVoided(afterVoid, voidedTx)).toBe(true);
    expect(isVoidReversalTransaction(voidedTx)).toBe(false);
    expect(hasReconciledOrFrozenSplit(voidedTx)).toBe(false);
    expect(voidedTx.postDate).toBe('2026-04-05');
    expect(voidedTx.memo).toBe('VOID — April water bill');
    expect(voidedTx.kmyMeta?.kvp?.['te-voided']).toBe('yes');
    expect(voidedTx.kmyMeta?.kvp?.['te-void-date']).toBe('2026-04-12');
    expect(voidedTx.kmyMeta?.kvp?.['te-void-orig-memo']).toBe('April water bill');
    expect(typeof voidedTx.kmyMeta?.kvp?.['te-void-orig-splits']).toBe('string');

    // Splits zeroed out while preserving metadata
    expect(voidedTx.splits[0].value).toEqual(ZERO_RATIONAL);
    expect(voidedTx.splits[0].shares).toEqual(ZERO_RATIONAL);
    expect(voidedTx.splits[0].price).toBeUndefined();
    expect(voidedTx.splits[0].number).toBe('1042');
    expect(voidedTx.splits[0].payeeId).toBe('P000001');
    expect(voidedTx.splits[0].accountId).toBe('A000001');
    expect(voidedTx.splits[0].action).toBe('check');
    expect(voidedTx.splits[0].reconcileState).toBe('cleared');
    expect(voidedTx.splits[1].value).toEqual(ZERO_RATIONAL);
    expect(voidedTx.splits[1].shares).toEqual(ZERO_RATIONAL);
    expect(voidedTx.splits[1].price).toBeUndefined();

    // Balance & register row projection
    const balVoided = computeAccountBalances(afterVoid, '2026-04-30');
    expect(balVoided.byAccount['A000001'].nativeTotal).toEqual(ZERO_RATIONAL);
    const rowsVoided = computeAccountRegisterRows(afterVoid, 'A000001');
    expect(rowsVoided).toHaveLength(1);
    expect(rowsVoided[0].isVoided).toBe(true);
    expect(rowsVoided[0].isVoidReversal).toBe(false);
    expect(rowsVoided[0].amount).toEqual(ZERO_RATIONAL);

    // Undo / Redo determinism through resolved command serialization
    const resolvedVoidCmd = deserializeWithRationals<ResolvedLedgerCommand>(
      serializeWithRationals(voidedExec.command),
    );
    const redoneVoid = applyResolvedLedgerCommand(s, resolvedVoidCmd);
    expect(redoneVoid.transactions['T000000000000000001']).toEqual(voidedTx);

    // Unvoid restores exact Rational values, price, memo, and cleans kmyMeta.kvp
    const unvoidExec = normalizeAndApplyLedgerCommand(afterVoid, {
      type: 'unvoid-transaction',
      transactionId: 'T000000000000000001',
    });
    const afterUnvoid = unvoidExec.state;
    const restoredTx = afterUnvoid.transactions['T000000000000000001'];

    expect(isTransactionVoided(afterUnvoid, restoredTx)).toBe(false);
    expect(restoredTx.memo).toBe('April water bill');
    expect(eqRational(restoredTx.splits[0].value, parseRational('-120.50'))).toBe(true);
    expect(eqRational(restoredTx.splits[0].shares, parseRational('-120.50'))).toBe(true);
    expect(eqRational(restoredTx.splits[1].value, parseRational('120.50'))).toBe(true);
    expect(eqRational(restoredTx.splits[1].shares, parseRational('110.00'))).toBe(true);
    expect(eqRational(restoredTx.splits[1].price!, rational(241, 220))).toBe(true);
    expect(restoredTx.kmyMeta?.kvp).toBeUndefined();

    // Unvoid Undo / Redo determinism
    const resolvedUnvoidCmd = deserializeWithRationals<ResolvedLedgerCommand>(
      serializeWithRationals(unvoidExec.command),
    );
    const redoneUnvoid = applyResolvedLedgerCommand(afterVoid, resolvedUnvoidCmd);
    expect(redoneUnvoid.transactions['T000000000000000001'].kmyMeta?.kvp).toBeUndefined();
    expect(
      eqRational(
        redoneUnvoid.transactions['T000000000000000001'].splits[1].price!,
        rational(241, 220),
      ),
    ).toBe(true);
    expect(checkLedgerConsistency(afterUnvoid, { asOfDate: '2026-04-30' }).errorCount).toBe(0);
  });

  it('Path A: preserves unrelated transaction KVPs when unvoiding and handles empty original memo', () => {
    let s = createVoidingTestState();
    s = applyLedgerCommand(s, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000002',
        postDate: '2026-04-06',
        commodity: 'USD',
        kmyMeta: { kvp: { 'custom-key': 'keep-me' } },
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: parseRational('-25.00'),
            shares: parseRational('-25.00'),
          },
          {
            id: 'S0002',
            accountId: 'A000010',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: parseRational('25.00'),
            shares: parseRational('25.00'),
          },
        ],
      },
    });

    s = applyLedgerCommand(s, {
      type: 'void-transaction',
      transactionId: 'T000000000000000002',
    });
    expect(s.transactions['T000000000000000002'].memo).toBe('VOID');
    expect(s.transactions['T000000000000000002'].kmyMeta?.kvp?.['custom-key']).toBe('keep-me');

    s = applyLedgerCommand(s, {
      type: 'unvoid-transaction',
      transactionId: 'T000000000000000002',
    });
    expect(s.transactions['T000000000000000002'].memo).toBeUndefined();
    expect(s.transactions['T000000000000000002'].kmyMeta?.kvp).toEqual({
      'custom-key': 'keep-me',
    });
  });

  it('Path B: leaves reconciled/frozen tx untouched, creates reversal keeping positive FX price, and unvoids via either ID', () => {
    let s = createVoidingTestState();
    s = applyLedgerCommand(s, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000010',
        postDate: '2026-03-15',
        commodity: 'USD',
        memo: 'Reconciled vendor check',
        bankId: 'FIT-ORIG-10',
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            payeeId: 'P000001',
            tagIds: ['G000001'],
            reconcileState: 'reconciled',
            reconcileDate: '2026-03-31',
            number: '501',
            action: 'check',
            bankId: 'FIT-ORIG-10',
            value: parseRational('-110.00'),
            shares: parseRational('-110.00'),
          },
          {
            id: 'S0002',
            accountId: 'A000011',
            payeeId: 'P000001',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: parseRational('110.00'),
            shares: parseRational('100.00'),
            price: rational(11, 10),
          },
        ],
      },
    });
    const origSnapshot = s.transactions['T000000000000000010'];

    const voidExec = normalizeAndApplyLedgerCommand(s, {
      type: 'void-transaction',
      transactionId: 'T000000000000000010',
      voidDate: '2026-04-10',
    });
    const afterVoid = voidExec.state;
    const reversalId = voidExec.createdIds.transactionId!;
    expect(reversalId).toBeDefined();

    // Original transaction stays 100% untouched
    expect(afterVoid.transactions['T000000000000000010']).toEqual(origSnapshot);

    const reversal = afterVoid.transactions[reversalId];
    expect(reversal).toBeDefined();
    expect(reversal.postDate).toBe('2026-04-10');
    expect(reversal.memo).toBe('Void of Check #501');
    expect(reversal.bankId).toBeUndefined();
    expect(reversal.kmyMeta?.kvp?.['te-void-of']).toBe(origSnapshot.uuid);
    expect(reversal.kmyMeta?.kvp?.['te-void-date']).toBe('2026-04-10');

    // Reversal splits negate value & shares while keeping FX price positive and stripping bankId/reconcileDate
    expect(eqRational(reversal.splits[0].value, parseRational('110.00'))).toBe(true);
    expect(eqRational(reversal.splits[0].shares, parseRational('110.00'))).toBe(true);
    expect(reversal.splits[0].reconcileState).toBe('not-reconciled');
    expect(reversal.splits[0].reconcileDate).toBeUndefined();
    expect(reversal.splits[0].bankId).toBeUndefined();

    expect(eqRational(reversal.splits[1].value, parseRational('-110.00'))).toBe(true);
    expect(eqRational(reversal.splits[1].shares, parseRational('-100.00'))).toBe(true);
    expect(eqRational(reversal.splits[1].price!, rational(11, 10))).toBe(true);

    // Lookup helpers and register row flags
    expect(isTransactionVoided(afterVoid, origSnapshot)).toBe(true);
    expect(isTransactionVoided(afterVoid, reversal)).toBe(false);
    expect(isVoidReversalTransaction(reversal)).toBe(true);
    expect(findVoidReversalTransaction(afterVoid, origSnapshot)?.id).toBe(reversalId);
    expect(findVoidOriginalTransaction(afterVoid, reversal)?.id).toBe('T000000000000000010');

    const rows = computeAccountRegisterRows(afterVoid, 'A000001');
    expect(rows).toHaveLength(2);
    expect(rows[0].isVoided).toBe(true);
    expect(rows[0].isVoidReversal).toBe(false);
    expect(rows[0].voidLinkedTransactionId).toBe(reversalId);
    expect(rows[1].isVoided).toBe(false);
    expect(rows[1].isVoidReversal).toBe(true);
    expect(rows[1].voidLinkedTransactionId).toBe('T000000000000000010');
    expect(rows[1].runningBalance).toEqual(ZERO_RATIONAL);

    // Unvoid works via original transaction ID
    const unvoidByOrig = applyLedgerCommand(afterVoid, {
      type: 'unvoid-transaction',
      transactionId: 'T000000000000000010',
    });
    expect(unvoidByOrig.transactions[reversalId]).toBeUndefined();
    expect(isTransactionVoided(unvoidByOrig, origSnapshot)).toBe(false);

    // Unvoid also works via reversal transaction ID
    const unvoidByRev = applyLedgerCommand(afterVoid, {
      type: 'unvoid-transaction',
      transactionId: reversalId,
    });
    expect(unvoidByRev.transactions[reversalId]).toBeUndefined();
    expect(isTransactionVoided(unvoidByRev, origSnapshot)).toBe(false);

    // Guard: cannot unvoid if the reversal itself has a reconciled/frozen split
    const withReconciledReversal: LedgerState = {
      ...afterVoid,
      transactions: {
        ...afterVoid.transactions,
        [reversalId]: {
          ...reversal,
          splits: reversal.splits.map((sp, idx) =>
            idx === 0 ? { ...sp, reconcileState: 'reconciled', reconcileDate: '2026-04-30' } : sp,
          ),
        },
      },
    };
    expect(() =>
      applyLedgerCommand(withReconciledReversal, {
        type: 'unvoid-transaction',
        transactionId: 'T000000000000000010',
      }),
    ).toThrow(/reconciled or frozen/i);
    expect(() =>
      applyLedgerCommand(withReconciledReversal, {
        type: 'unvoid-transaction',
        transactionId: reversalId,
      }),
    ).toThrow(/reconciled or frozen/i);
  });

  it('Path B: supports frozen splits and builds default memo from tx.memo/postDate when no check number exists', () => {
    let s = createVoidingTestState();
    s = applyLedgerCommand(s, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000011',
        postDate: '2026-03-20',
        commodity: 'USD',
        memo: 'Auto-debit freeze',
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            tagIds: [],
            reconcileState: 'frozen',
            value: parseRational('-45.00'),
            shares: parseRational('-45.00'),
          },
          {
            id: 'S0002',
            accountId: 'A000010',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: parseRational('45.00'),
            shares: parseRational('45.00'),
          },
        ],
      },
    });

    const exec = normalizeAndApplyLedgerCommand(s, {
      type: 'void-transaction',
      transactionId: 'T000000000000000011',
    });
    const rev = exec.state.transactions[exec.createdIds.transactionId!]!;
    expect(rev.postDate).toBe('2026-03-20');
    expect(rev.memo).toBe('Void of Auto-debit freeze');
  });

  it('rejects double-void, voiding a void-reversal, non-existent tx, invalid voidDate, and investment transactions', () => {
    let s = createVoidingTestState();
    s = applyLedgerCommand(s, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000020',
        postDate: '2026-04-01',
        commodity: 'USD',
        memo: 'Path A tx',
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: parseRational('-10.00'),
            shares: parseRational('-10.00'),
          },
          {
            id: 'S0002',
            accountId: 'A000010',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: parseRational('10.00'),
            shares: parseRational('10.00'),
          },
        ],
      },
    });
    s = applyLedgerCommand(s, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000021',
        postDate: '2026-04-02',
        commodity: 'USD',
        memo: 'Path B tx',
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            tagIds: [],
            reconcileState: 'reconciled',
            reconcileDate: '2026-04-05',
            value: parseRational('-20.00'),
            shares: parseRational('-20.00'),
          },
          {
            id: 'S0002',
            accountId: 'A000010',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: parseRational('20.00'),
            shares: parseRational('20.00'),
          },
        ],
      },
    });
    s = applyLedgerCommand(s, {
      type: 'record-investment-trade',
      spec: {
        investmentAccountId: 'A000020',
        securityId: 'E000001',
        brokerageAccountId: 'A000001',
        postDate: '2026-04-03',
        action: 'buy',
        shares: rational(5, 1),
        pricePerShare: rational(100, 1),
      },
    });
    const invTxId = Object.keys(s.transactions).find(
      (id) => id !== 'T000000000000000020' && id !== 'T000000000000000021',
    )!;

    // Missing transaction
    expect(() =>
      applyLedgerCommand(s, { type: 'void-transaction', transactionId: 'T999' }),
    ).toThrow(/does not exist/i);
    expect(() =>
      applyLedgerCommand(s, { type: 'unvoid-transaction', transactionId: 'T999' }),
    ).toThrow(/does not exist/i);

    // Unvoid on non-voided transaction
    expect(() =>
      applyLedgerCommand(s, { type: 'unvoid-transaction', transactionId: 'T000000000000000020' }),
    ).toThrow(/not voided/i);

    // Invalid void date
    expect(() =>
      applyLedgerCommand(s, {
        type: 'void-transaction',
        transactionId: 'T000000000000000020',
        voidDate: '2026-02-30',
      }),
    ).toThrow(/invalid void date/i);

    // Investment guard
    expect(() =>
      applyLedgerCommand(s, { type: 'void-transaction', transactionId: invTxId }),
    ).toThrow(/investment/i);

    // Double-void on Path A
    const voidA = applyLedgerCommand(s, {
      type: 'void-transaction',
      transactionId: 'T000000000000000020',
    });
    expect(() =>
      applyLedgerCommand(voidA, {
        type: 'void-transaction',
        transactionId: 'T000000000000000020',
      }),
    ).toThrow(/already voided/i);

    // Double-void on Path B and voiding the reversal itself
    const voidBExec = normalizeAndApplyLedgerCommand(s, {
      type: 'void-transaction',
      transactionId: 'T000000000000000021',
    });
    const revId = voidBExec.createdIds.transactionId!;
    expect(() =>
      applyLedgerCommand(voidBExec.state, {
        type: 'void-transaction',
        transactionId: 'T000000000000000021',
      }),
    ).toThrow(/already voided/i);
    expect(() =>
      applyLedgerCommand(voidBExec.state, {
        type: 'void-transaction',
        transactionId: revId,
      }),
    ).toThrow(/void-reversal/i);
  });

  it('prevents split-level memo from shadowing void memo in register rows for both Path A and Path B, and restores split memo on unvoid', () => {
    let s = createVoidingTestState();

    // Path A transaction created like `+ New` (memo on both tx and splits)
    s = applyLedgerCommand(s, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000030',
        postDate: '2026-04-04',
        commodity: 'USD',
        memo: 'April utilities',
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            payeeId: 'P000001',
            tagIds: [],
            reconcileState: 'not-reconciled',
            number: '701',
            action: 'check',
            memo: 'April utilities',
            value: parseRational('-65.00'),
            shares: parseRational('-65.00'),
          },
          {
            id: 'S0002',
            accountId: 'A000010',
            payeeId: 'P000001',
            tagIds: [],
            reconcileState: 'not-reconciled',
            memo: 'Water & sewer split',
            value: parseRational('65.00'),
            shares: parseRational('65.00'),
          },
        ],
      },
    });

    // Path B reconciled transaction with memo on both tx and splits
    s = applyLedgerCommand(s, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000031',
        postDate: '2026-03-12',
        commodity: 'USD',
        memo: 'March contractor check',
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            payeeId: 'P000001',
            tagIds: [],
            reconcileState: 'reconciled',
            reconcileDate: '2026-03-31',
            number: '702',
            action: 'check',
            memo: 'March contractor check',
            value: parseRational('-200.00'),
            shares: parseRational('-200.00'),
          },
          {
            id: 'S0002',
            accountId: 'A000010',
            payeeId: 'P000001',
            tagIds: [],
            reconcileState: 'not-reconciled',
            memo: 'Contractor split',
            value: parseRational('200.00'),
            shares: parseRational('200.00'),
          },
        ],
      },
    });

    // Void Path A
    const voidA = applyLedgerCommand(s, {
      type: 'void-transaction',
      transactionId: 'T000000000000000030',
    });
    const rowsA = computeAccountRegisterRows(voidA, 'A000001');
    const rowA = rowsA.find((r) => r.transactionId === 'T000000000000000030')!;
    expect(rowA.memo).toBe('VOID — April utilities');
    expect(voidA.transactions['T000000000000000030'].splits[0].memo).toBeUndefined();
    expect(voidA.transactions['T000000000000000030'].splits[1].memo).toBeUndefined();

    // Unvoid Path A restores exact split-level memos
    const unvoidA = applyLedgerCommand(voidA, {
      type: 'unvoid-transaction',
      transactionId: 'T000000000000000030',
    });
    expect(unvoidA.transactions['T000000000000000030'].memo).toBe('April utilities');
    expect(unvoidA.transactions['T000000000000000030'].splits[0].memo).toBe('April utilities');
    expect(unvoidA.transactions['T000000000000000030'].splits[1].memo).toBe('Water & sewer split');

    // Void Path B
    const voidBExec = normalizeAndApplyLedgerCommand(s, {
      type: 'void-transaction',
      transactionId: 'T000000000000000031',
      voidDate: '2026-04-15',
    });
    const revId = voidBExec.createdIds.transactionId!;
    const rowsB = computeAccountRegisterRows(voidBExec.state, 'A000001');
    const revRow = rowsB.find((r) => r.transactionId === revId)!;
    expect(revRow.memo).toBe('Void of Check #702');
    expect(voidBExec.state.transactions[revId].splits[0].memo).toBeUndefined();
    expect(voidBExec.state.transactions[revId].splits[1].memo).toBeUndefined();

    // Original Path B transaction's split memos remain untouched
    expect(voidBExec.state.transactions['T000000000000000031'].splits[0].memo).toBe(
      'March contractor check',
    );
  });

  it('rejects unvoid-transaction on a Path A voided tx if any split was subsequently reconciled or frozen', () => {
    let s = createVoidingTestState();
    s = applyLedgerCommand(s, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000040',
        postDate: '2026-04-04',
        commodity: 'USD',
        memo: 'Cleared check later reconciled',
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            payeeId: 'P000001',
            tagIds: [],
            reconcileState: 'cleared',
            number: '801',
            action: 'check',
            value: parseRational('-50.00'),
            shares: parseRational('-50.00'),
          },
          {
            id: 'S0002',
            accountId: 'A000010',
            payeeId: 'P000001',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: parseRational('50.00'),
            shares: parseRational('50.00'),
          },
        ],
      },
    });

    const voided = applyLedgerCommand(s, {
      type: 'void-transaction',
      transactionId: 'T000000000000000040',
    });

    // Reconcile the $0.00 voided check on statement 2026-04-30
    const reconciledVoid = applyLedgerCommand(voided, {
      type: 'finish-reconciliation',
      accountId: 'A000001',
      statementDate: '2026-04-30',
      endingBalance: ZERO_RATIONAL,
    });
    expect(reconciledVoid.transactions['T000000000000000040'].splits[0].reconcileState).toBe(
      'reconciled',
    );

    expect(() =>
      applyLedgerCommand(reconciledVoid, {
        type: 'unvoid-transaction',
        transactionId: 'T000000000000000040',
      }),
    ).toThrow(/reconciled or frozen/i);

    // Also guard when a counter-split is frozen
    const voidedTx = voided.transactions['T000000000000000040'];
    const frozenVoid: LedgerState = {
      ...voided,
      transactions: {
        ...voided.transactions,
        T000000000000000040: {
          ...voidedTx,
          splits: voidedTx.splits.map((sp, idx) =>
            idx === 1 ? { ...sp, reconcileState: 'frozen' } : sp,
          ),
        },
      },
    };
    expect(() =>
      applyLedgerCommand(frozenVoid, {
        type: 'unvoid-transaction',
        transactionId: 'T000000000000000040',
      }),
    ).toThrow(/reconciled or frozen/i);
  });
});
