// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  STANDARD_ACCOUNT_IDS,
  applyLedgerCommand,
  createEmptyLedgerState,
  rational,
} from '@twinentry/core';
import { describe, expect, it } from 'vitest';
import { LAST_ENTERED_DATE_IDLE_MS, LastEnteredDateStore } from './last-entered-date.js';
import {
  computeReconcileSetupPreview,
  parseInternalEndingBalanceInput,
  resolveDefaultReconcileAdjustmentPayeeName,
} from '../views/ledger/reconcile-setup-helpers.js';

describe('LastEnteredDateStore & credit-card reconcile setup helpers', () => {
  it('resolves per-account last-entered date within 30m idle window, falling back to statementDate then referenceDate', () => {
    let now = 1_000_000;
    const store = new LastEnteredDateStore({ nowMs: () => now });

    // Fresh account: falls back to statementDate when reconciling, else referenceDate
    expect(store.resolveDefaultDate('A000001', undefined, '2026-06-20')).toBe('2026-06-20');
    expect(store.resolveDefaultDate('A000001', '2026-05-31', '2026-06-20')).toBe('2026-05-31');

    // Recording a created transaction on A000001 sticks for A000001 (even during reconciliation) without polluting A000002
    store.record('A000001', '2026-05-14');
    expect(store.resolveDefaultDate('A000001', '2026-05-31', '2026-06-20')).toBe('2026-05-14');
    expect(store.resolveDefaultDate('A000001', undefined, '2026-06-20')).toBe('2026-05-14');
    expect(store.resolveDefaultDate('A000002', undefined, '2026-06-20')).toBe('2026-06-20');

    // Still active at 29 minutes 59 seconds
    now += LAST_ENTERED_DATE_IDLE_MS - 1000;
    expect(store.resolveDefaultDate('A000001', undefined, '2026-06-20')).toBe('2026-05-14');

    // Expires past 30 minutes -> falls back to activeStatementDate or referenceDate
    now += 2000;
    expect(store.resolveDefaultDate('A000001', '2026-05-31', '2026-06-20')).toBe('2026-05-31');
    expect(store.resolveDefaultDate('A000001', undefined, '2026-06-20')).toBe('2026-06-20');
  });

  it('converts positive credit-card Ending Statement Balance Owed and projects finance charges in setup preview', () => {
    let state = createEmptyLedgerState('USD', '2026-04-01');
    state = applyLedgerCommand(state, {
      type: 'upsert-institution',
      institution: { id: 'I000001', name: 'Chase Card Services' },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        id: 'A000002',
        name: 'Sapphire Visa',
        type: 'credit-card',
        parentId: STANDARD_ACCOUNT_IDS.liability,
        institutionId: 'I000001',
        currencyId: 'USD',
        closed: false,
        favorite: false,
      },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        id: 'A000010',
        name: 'Dining',
        type: 'expense',
        parentId: STANDARD_ACCOUNT_IDS.expense,
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: false,
      },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        postDate: '2026-04-12',
        commodity: 'USD',
        splits: [
          {
            accountId: 'A000002',
            tagIds: [],
            reconcileState: 'cleared',
            value: rational(-1200, 1),
            shares: rational(-1200, 1),
          },
          {
            accountId: 'A000010',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(1200, 1),
            shares: rational(1200, 1),
          },
        ],
      },
    });

    const card = state.accounts['A000002'];
    expect(resolveDefaultReconcileAdjustmentPayeeName(state, card)).toBe('Chase Card Services');

    // User enters positive 1225.00 owed with a 25.00 finance charge -> projected cleared owed = 1225.00, diff = 0!
    const preview = computeReconcileSetupPreview({
      ledgerState: state,
      account: card,
      statementDate: '2026-04-30',
      referenceDate: '2026-04-30',
      endingBalanceInput: '1225.00',
      interestAmountInput: '',
      chargeAmountInput: '25.00',
    });
    expect(preview.isLiability).toBe(true);
    expect(preview.displayProjectedCleared).toEqual(rational(1225, 1));
    expect(preview.displayProjectedDiff).toEqual(rational(0, 1));

    // Internal ending balance converts +1225.00 owed -> -1225/1
    expect(parseInternalEndingBalanceInput(state, card, '1225.00')).toEqual(rational(-1225, 1));
  });
});
