// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  STANDARD_ACCOUNT_IDS,
  applyLedgerCommand,
  computeAccountReconciliationEntries,
  computeAccountRegisterRows,
  createEmptyLedgerState,
  detectReconciledSplitImpact,
  interleaveReconciliationDividers,
  isRegisterReconciliationDivider,
  rational,
} from './index.js';

describe('reconciliation history, dividers, and reconciled-split impact checks', () => {
  it('computes statement entries, detects reconciled-split edits, and interleaves statement dividers', () => {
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
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000001',
        postDate: '2026-03-10',
        commodity: 'USD',
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            tagIds: [],
            reconcileState: 'cleared',
            value: rational(-100, 1),
            shares: rational(-100, 1),
          },
          {
            id: 'S0002',
            accountId: 'A000005',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(100, 1),
            shares: rational(100, 1),
          },
        ],
      },
    });
    state = applyLedgerCommand(state, {
      type: 'finish-reconciliation',
      accountId: 'A000001',
      statementDate: '2026-03-31',
      endingBalance: rational(-100, 1),
    });

    const entries = computeAccountReconciliationEntries(state, 'A000001');
    expect(entries.length).toBe(1);
    expect(entries[0].statementDate).toBe('2026-03-31');

    const tx = state.transactions['T000000000000000001'];
    const impact = detectReconciledSplitImpact(state, tx.id, {
      postDate: '2026-04-01',
      splits: tx.splits,
    });
    expect(impact).not.toBeNull();
    expect(impact).toContain('Checking');

    const rows = computeAccountRegisterRows(state, 'A000001');
    const display = interleaveReconciliationDividers(state, state.accounts['A000001'], rows);
    expect(display.length).toBe(2);
    expect(isRegisterReconciliationDivider(display[1])).toBe(true);
  });
});
