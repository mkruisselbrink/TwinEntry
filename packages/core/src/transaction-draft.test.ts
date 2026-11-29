// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  STANDARD_ACCOUNT_IDS,
  applyLedgerCommand,
  buildTransactionFromDraft,
  createEmptyLedgerState,
  formatDecimal,
  rational,
} from './index.js';

describe('buildTransactionFromDraft', () => {
  it('preserves counter-split id, reconcileState, reconcileDate, bankId, and kmyMeta when editing a transfer', () => {
    let state = createEmptyLedgerState('USD', '2026-01-01');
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
        name: 'Savings',
        type: 'savings',
        parentId: STANDARD_ACCOUNT_IDS.asset,
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: false,
      },
    });

    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000001',
        uuid: 'tx-uuid-1',
        postDate: '2026-03-10',
        entryDate: '2026-03-10',
        commodity: 'USD',
        bankId: 'ofx-tx-99',
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            tagIds: [],
            reconcileState: 'cleared',
            value: rational(-500, 1),
            shares: rational(-500, 1),
            bankId: 'ofx-sp-1',
          },
          {
            id: 'S0002',
            accountId: 'A000002',
            tagIds: [],
            reconcileState: 'reconciled',
            reconcileDate: '2026-03-31',
            value: rational(500, 1),
            shares: rational(500, 1),
            action: 'transfer',
            bankId: 'ofx-sp-2',
            kmyMeta: { kvp: { 'kmm-matched-tx': 'true' } },
          },
        ],
      },
    });

    const built = buildTransactionFromDraft(state, {
      editingTransactionId: 'T000000000000000001',
      primaryAccountId: 'A000001',
      postDate: '2026-03-10',
      memo: 'Updated transfer memo',
      primarySignedAmount: rational(-500, 1),
      counterSplits: [{ accountId: 'A000002', value: rational(500, 1) }],
    });

    expect(built.transaction.id).toBe('T000000000000000001');
    expect(built.transaction.uuid).toBe('tx-uuid-1');
    expect(built.transaction.bankId).toBe('ofx-tx-99');
    expect(built.transaction.splits[0].id).toBe('S0001');
    expect(built.transaction.splits[0].reconcileState).toBe('cleared');
    expect(built.transaction.splits[0].bankId).toBe('ofx-sp-1');
    expect(built.transaction.splits[1].id).toBe('S0002');
    expect(built.transaction.splits[1].reconcileState).toBe('reconciled');
    expect(built.transaction.splits[1].reconcileDate).toBe('2026-03-31');
    expect(built.transaction.splits[1].action).toBe('transfer');
    expect(built.transaction.splits[1].bankId).toBe('ofx-sp-2');
    expect(built.transaction.splits[1].kmyMeta?.kvp?.['kmm-matched-tx']).toBe('true');
  });

  it('quantizes 0-decimal JPY transfers accurately and emits implied FX price', () => {
    let state = createEmptyLedgerState('USD', '2026-01-01');
    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        id: 'A000001',
        name: 'Checking USD',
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
        name: 'Wallet JPY',
        type: 'cash',
        parentId: STANDARD_ACCOUNT_IDS.asset,
        institutionId: null,
        currencyId: 'JPY',
        closed: false,
        favorite: false,
      },
    });

    const built = buildTransactionFromDraft(state, {
      primaryAccountId: 'A000001',
      postDate: '2026-04-10',
      primarySignedAmount: rational(-100, 1),
      counterSplits: [
        {
          accountId: 'A000002',
          value: rational(100, 1),
          targetSharesMagnitude: rational(148556, 10), // 14855.6 -> rounds to 14856 JPY (0 decimals)
        },
      ],
      saveImpliedFxPrice: true,
    });

    expect(formatDecimal(built.transaction.splits[1].shares, 0, { groupThousands: false })).toBe(
      '14856',
    );
    expect(built.impliedPrices).toHaveLength(1);
    expect(built.impliedPrices[0].fromId).toBe('USD');
    expect(built.impliedPrices[0].toId).toBe('JPY');
  });
});
