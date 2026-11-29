// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { createEmptyLedgerState, normalizeAndApplyLedgerCommand } from '@twinentry/core';
import { describe, expect, it } from 'vitest';
import { filterComboboxOptions } from './te-combobox-base.js';
import { buildCommodityPickerOptions } from './te-commodity-picker.js';
import { buildInstitutionPickerOptions } from './te-institution-picker.js';
import { buildTagPickerOptions } from './te-tag-picker.js';

describe('@twinentry/ui shared picker option builders', () => {
  it('builds and filters tag, commodity, and institution picker options', () => {
    let state = createEmptyLedgerState('USD', '2026-01-01');
    state = normalizeAndApplyLedgerCommand(state, {
      type: 'upsert-tag',
      tag: { name: 'Tax Deductible', color: '#16a34a', closed: false },
    }).state;
    state = normalizeAndApplyLedgerCommand(state, {
      type: 'upsert-tag',
      tag: { name: 'Archived Tag', color: '#999999', closed: true },
    }).state;
    state = normalizeAndApplyLedgerCommand(state, {
      type: 'upsert-institution',
      institution: { name: 'Pacific Credit Union', routingCode: '123456789' },
    }).state;

    const openTags = buildTagPickerOptions(state);
    expect(openTags.map((t) => t.label)).toEqual(['Tax Deductible']);

    const allTags = buildTagPickerOptions(state, { includeClosed: true, allowEmpty: true });
    expect(allTags.map((t) => t.label)).toEqual(['(No Tag)', 'Archived Tag', 'Tax Deductible']);

    const instOpts = buildInstitutionPickerOptions(state);
    expect(instOpts[0].id).toBe('');
    expect(filterComboboxOptions(instOpts, 'pacific 1234').map((o) => o.label)).toEqual([
      'Pacific Credit Union',
    ]);

    const ccyOpts = buildCommodityPickerOptions(state, { kind: 'currency' });
    expect(ccyOpts.some((c) => c.id === 'USD')).toBe(true);
  });
});
