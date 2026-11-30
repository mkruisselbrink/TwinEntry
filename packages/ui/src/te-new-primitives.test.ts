// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { createEmptyLedgerState, normalizeAndApplyLedgerCommand } from '@twinentry/core';
import { describe, expect, it } from 'vitest';
import { filterComboboxOptions } from './te-combobox-base.js';
import { buildCommodityPickerOptions } from './te-commodity-picker.js';
import { buildInstitutionPickerOptions } from './te-institution-picker.js';
import { TeSplitTotalBar } from './te-split-total-bar.js';
import { TeTagPicker, buildTagPickerOptions } from './te-tag-picker.js';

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

  it('dispatches both tags-change and tag-pick when removing a tag chip', () => {
    const dispatched: Array<{ type: string; detail: unknown }> = [];
    const fakeHost = {
      options: [
        { id: 'G000001', label: 'Joint Household', searchText: 'joint household' },
        { id: 'G000002', label: 'Tax Deductible', searchText: 'tax deductible' },
      ],
      selectedIds: ['G000001', 'G000002'],
      dispatchEvent(ev: CustomEvent) {
        dispatched.push({ type: ev.type, detail: ev.detail });
        return true;
      },
      emitSelection: (
        TeTagPicker.prototype as unknown as {
          emitSelection: (nextIds: readonly string[]) => void;
        }
      ).emitSelection,
    };
    const removeTag = (TeTagPicker.prototype as unknown as { removeTag: (id: string) => void })
      .removeTag;

    // Removing the first tag leaves G000002 and notifies both listeners
    removeTag.call(fakeHost, 'G000001');
    expect(dispatched).toEqual([
      { type: 'tags-change', detail: { tagIds: ['G000002'] } },
      { type: 'tag-pick', detail: { tagId: 'G000002', name: 'Tax Deductible' } },
    ]);

    // Removing the last remaining tag clears both listeners to [] / ''
    dispatched.length = 0;
    fakeHost.selectedIds = ['G000002'];
    removeTag.call(fakeHost, 'G000002');
    expect(dispatched).toEqual([
      { type: 'tags-change', detail: { tagIds: [] } },
      { type: 'tag-pick', detail: { tagId: '', name: '' } },
    ]);
  });

  it('emits direction-change, expected-amount-input, and use-splits-sum events from TeSplitTotalBar', () => {
    const dispatched: Array<{ type: string; detail: unknown }> = [];
    const fakeBar = {
      dispatchEvent(ev: CustomEvent) {
        dispatched.push({ type: ev.type, detail: ev.detail });
        return true;
      },
    };
    const proto = TeSplitTotalBar.prototype as unknown as {
      emitDirection: (dir: 'decrease' | 'increase') => void;
      emitExpectedAmount: (val: string) => void;
      emitUseSplitsSum: () => void;
    };
    proto.emitDirection.call(fakeBar, 'increase');
    proto.emitExpectedAmount.call(fakeBar, '4215.80');
    proto.emitUseSplitsSum.call(fakeBar);

    expect(dispatched).toEqual([
      { type: 'direction-change', detail: { direction: 'increase' } },
      { type: 'expected-amount-input', detail: { value: '4215.80' } },
      { type: 'use-splits-sum', detail: null },
    ]);
  });
});
