// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { createEmptyLedgerState, normalizeAndApplyLedgerCommand } from '@twinentry/core';
import { describe, expect, it } from 'vitest';
import { filterComboboxOptions } from './te-combobox-base.js';
import { buildPayeePickerOptions } from './te-payee-picker.js';

describe('te-payee-picker option building & filtering', () => {
  it('builds sorted payee options with optional (No Payee) entry and filters by substring', () => {
    let state = createEmptyLedgerState('USD', '2026-01-01');
    for (const name of ['Pacific Fiber Networks', 'Ballard Town Market', 'Northwind Engineering']) {
      state = normalizeAndApplyLedgerCommand(state, {
        type: 'upsert-payee',
        payee: { name },
      }).state;
    }

    const withEmpty = buildPayeePickerOptions(state, { allowEmpty: true });
    expect(withEmpty[0]).toMatchObject({ id: '', label: '(No Payee)' });
    expect(withEmpty.slice(1).map((o) => o.label)).toEqual([
      'Ballard Town Market',
      'Northwind Engineering',
      'Pacific Fiber Networks',
    ]);

    const hits = filterComboboxOptions(withEmpty, 'market');
    expect(hits.map((o) => o.label)).toEqual(['Ballard Town Market']);

    // excludePayeeId + custom emptyLabel (used by Payees merge picker)
    const ballardId = withEmpty.find((o) => o.label === 'Ballard Town Market')!.id;
    const mergeOpts = buildPayeePickerOptions(state, {
      allowEmpty: true,
      emptyLabel: 'Select target payee…',
      excludePayeeId: ballardId,
    });
    expect(mergeOpts[0]).toMatchObject({ id: '', label: 'Select target payee…' });
    expect(mergeOpts.find((o) => o.id === ballardId)).toBeUndefined();
  });
});
