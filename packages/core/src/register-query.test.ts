// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { normalizeAndApplyLedgerCommand } from './commands/normalize.js';
import { createEmptyLedgerState } from './defaults.js';
import { STANDARD_ACCOUNT_IDS } from './entities.js';
import { rational } from './rational.js';
import { computeFilteredRegisterRows } from './register-query.js';

describe('@twinentry/core computeFilteredRegisterRows', () => {
  it('filters register rows by search query and reconcile status', () => {
    let state = createEmptyLedgerState('USD', '2026-01-01');
    const chk = normalizeAndApplyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        name: 'Checking',
        type: 'checking',
        parentId: STANDARD_ACCOUNT_IDS.asset,
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: true,
      },
    });
    state = chk.state;
    const chkId = chk.createdIds.accountId!;

    const groc = normalizeAndApplyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        name: 'Groceries',
        type: 'expense',
        parentId: STANDARD_ACCOUNT_IDS.expense,
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: false,
      },
    });
    state = groc.state;
    const grocId = groc.createdIds.accountId!;

    state = normalizeAndApplyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        postDate: '2026-03-10',
        commodity: 'USD',
        memo: 'Weekly market run',
        splits: [
          {
            accountId: chkId,
            tagIds: [],
            reconcileState: 'cleared',
            value: rational(-85, 1),
            shares: rational(-85, 1),
          },
          {
            accountId: grocId,
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(85, 1),
            shares: rational(85, 1),
          },
        ],
      },
    }).state;

    state = normalizeAndApplyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        postDate: '2026-04-05',
        commodity: 'USD',
        memo: 'Coffee beans',
        splits: [
          {
            accountId: chkId,
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(-22, 1),
            shares: rational(-22, 1),
          },
          {
            accountId: grocId,
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(22, 1),
            shares: rational(22, 1),
          },
        ],
      },
    }).state;

    const allRows = computeFilteredRegisterRows(state, {
      accountId: chkId,
      searchAllAccounts: false,
      query: '',
      statusFilter: 'all',
    });
    expect(allRows).toHaveLength(2);

    const searchRows = computeFilteredRegisterRows(state, {
      accountId: chkId,
      searchAllAccounts: false,
      query: 'coffee',
      statusFilter: 'all',
    });
    expect(searchRows).toHaveLength(1);
    expect(searchRows[0].memo).toBe('Coffee beans');

    const clearedRows = computeFilteredRegisterRows(state, {
      accountId: chkId,
      searchAllAccounts: false,
      query: '',
      statusFilter: 'cleared',
    });
    expect(clearedRows).toHaveLength(1);
    expect(clearedRows[0].memo).toBe('Weekly market run');
  });
});
