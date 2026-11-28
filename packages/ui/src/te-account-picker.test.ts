// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  STANDARD_ACCOUNT_IDS,
  createEmptyLedgerState,
  normalizeAndApplyLedgerCommand,
} from '@twinentry/core';
import { describe, expect, it } from 'vitest';
import {
  buildAccountPickerOptions,
  filterAccountPickerOptions,
} from './te-account-picker.js';

describe('te-account-picker option building & substring filtering', () => {
  it('builds grouped hierarchical paths and filters by multi-token substring with leaf matches first', () => {
    let state = createEmptyLedgerState('USD', '2026-01-01');
    const addAcct = (
      name: string,
      type: 'checking' | 'expense' | 'income',
      parentId: string,
      currencyId = 'USD'
    ) => {
      const res = normalizeAndApplyLedgerCommand(state, {
        type: 'upsert-account',
        account: {
          name,
          type,
          parentId,
          institutionId: null,
          currencyId,
          closed: false,
          favorite: false,
        },
      });
      state = res.state;
      return res.createdIds.accountId!;
    };

    const chk = addAcct('Checking', 'checking', STANDARD_ACCOUNT_IDS.asset);
    const euro = addAcct('Euro Travel', 'checking', STANDARD_ACCOUNT_IDS.asset, 'EUR');
    const rec = addAcct('Recreation', 'expense', STANDARD_ACCOUNT_IDS.expense);
    const hobbies = addAcct('Hobbies', 'expense', rec);
    const music = addAcct('Music', 'expense', hobbies);
    const musicSub = addAcct('Sheet Music', 'expense', music);
    addAcct('Salary', 'income', STANDARD_ACCOUNT_IDS.income);

    const options = buildAccountPickerOptions(state, {
      mode: 'categories-and-transfers',
      excludeAccountId: chk,
      primaryCurrencyId: 'USD',
    });

    // Excluded account is omitted; foreign currency transfer gets (EUR) suffix
    expect(options.find((o) => o.id === chk)).toBeUndefined();
    expect(options.find((o) => o.id === euro)?.label).toBe('Euro Travel (EUR)');

    // Typing "music" matches both, with leaf prefix match "Music" ranked ahead of "Sheet Music"
    const musicHits = filterAccountPickerOptions(options, 'music');
    expect(musicHits.map((o) => o.id)).toEqual([music, musicSub]);

    // Multi-token substring ("rec sheet") matches nested path
    const multiHits = filterAccountPickerOptions(options, 'rec sheet');
    expect(multiHits.map((o) => o.id)).toEqual([musicSub]);

    // Mode filters: income-categories, expense-categories, categories-only + allowEmpty
    const incomeOnly = buildAccountPickerOptions(state, { mode: 'income-categories' });
    expect(incomeOnly.map((o) => o.label)).toEqual(['Salary']);

    const expenseOnly = buildAccountPickerOptions(state, { mode: 'expense-categories' });
    expect(expenseOnly.every((o) => o.label !== 'Salary' && !o.label.includes('Euro'))).toBe(true);

    const catsWithEmpty = buildAccountPickerOptions(state, {
      mode: 'categories-only',
      allowEmpty: true,
      emptyLabel: 'Use last transaction',
    });
    expect(catsWithEmpty[0]).toMatchObject({ id: '', label: 'Use last transaction' });
    expect(catsWithEmpty.find((o) => o.id === euro)).toBeUndefined();
  });
});
