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
