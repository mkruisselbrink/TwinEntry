// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { createEmptyLedgerState, normalizeAndApplyLedgerCommand } from '@twinentry/core';
import { describe, expect, it } from 'vitest';
import {
  filterComboboxOptions,
  resolveComboboxKeyAction,
  type ComboboxOption,
} from './te-combobox-base.js';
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

  it('commits highlighted partial match on Enter and Tab, navigates to "+ Use new payee", guards IME, and leaves untouched Tab alone', () => {
    const options: readonly ComboboxOption[] = [
      { id: '', label: '(No Payee)' },
      { id: 'P1', label: 'Ballard Town Market' },
      { id: 'P2', label: 'Ballard Hardware' },
      { id: 'P3', label: 'Starbucks' },
    ];
    const filteredBall = filterComboboxOptions(options, 'ball');

    // 1. Free-text <te-payee-input>: typing partial match 'Ball' + Enter selects top match (Ballard Hardware / Ballard Town Market)
    const enterFreeText = resolveComboboxKeyAction({
      key: 'Enter',
      disabled: false,
      isOpen: true,
      allowFreeText: true,
      query: 'Ball',
      activeIndex: 0,
      hasTypedInSession: true,
      userNavigatedList: false,
      allOptions: options,
      filteredOptions: filteredBall,
    });
    expect(enterFreeText).toEqual({
      type: 'commit-option',
      option: filteredBall[0],
      preventDefault: true,
    });

    // 2. Typing partial match 'Ball' + Tab commits top match without preventing default focus advance
    const tabStrict = resolveComboboxKeyAction({
      key: 'Tab',
      disabled: false,
      isOpen: true,
      allowFreeText: false,
      query: 'Ball',
      activeIndex: 0,
      hasTypedInSession: true,
      userNavigatedList: false,
      allOptions: options,
      filteredOptions: filteredBall,
    });
    expect(tabStrict).toEqual({
      type: 'commit-option',
      option: filteredBall[0],
      preventDefault: false,
    });

    // 3. Untouched Tab (opened on focus, no typing/arrows) closes cleanly without selecting list[0]
    expect(
      resolveComboboxKeyAction({
        key: 'Tab',
        disabled: false,
        isOpen: true,
        allowFreeText: false,
        query: '',
        activeIndex: 0,
        hasTypedInSession: false,
        userNavigatedList: false,
        allOptions: options.slice(1),
        filteredOptions: options.slice(1),
      }),
    ).toEqual({ type: 'tab-close' });

    // 4. ArrowDown past existing matches lands on virtual "+ Use new payee" option (index = filtered.length)
    const filteredStar = filterComboboxOptions(options, 'Star'); // ['Starbucks']
    const moveToCreate = resolveComboboxKeyAction({
      key: 'ArrowDown',
      disabled: false,
      isOpen: true,
      allowFreeText: true,
      query: 'Star',
      activeIndex: 0,
      hasTypedInSession: true,
      userNavigatedList: false,
      allOptions: options,
      filteredOptions: filteredStar,
    });
    expect(moveToCreate).toEqual({ type: 'move', nextIndex: 1, preventDefault: true });

    const commitNewShorterPayee = resolveComboboxKeyAction({
      key: 'Enter',
      disabled: false,
      isOpen: true,
      allowFreeText: true,
      query: 'Star',
      activeIndex: 1,
      hasTypedInSession: true,
      userNavigatedList: true,
      allOptions: options,
      filteredOptions: filteredStar,
    });
    expect(commitNewShorterPayee).toEqual({
      type: 'commit-free-text',
      text: 'Star',
      preventDefault: true,
    });

    // 5. Escape dismisses suggestions cleanly so user can keep literal shorter name
    expect(
      resolveComboboxKeyAction({
        key: 'Escape',
        disabled: false,
        isOpen: true,
        allowFreeText: true,
        query: 'Star',
        activeIndex: 0,
        hasTypedInSession: true,
        userNavigatedList: false,
        allOptions: options,
        filteredOptions: filteredStar,
      }),
    ).toEqual({ type: 'escape-close' });

    // 6. IME composition (isComposing or Safari keyCode 229) never intercepts Enter
    expect(
      resolveComboboxKeyAction({
        key: 'Enter',
        isComposing: true,
        disabled: false,
        isOpen: true,
        allowFreeText: true,
        query: '東',
        activeIndex: 0,
        hasTypedInSession: true,
        userNavigatedList: false,
        allOptions: options,
        filteredOptions: [],
      }),
    ).toEqual({ type: 'none' });
    expect(
      resolveComboboxKeyAction({
        key: 'Enter',
        keyCode: 229,
        disabled: false,
        isOpen: true,
        allowFreeText: false,
        query: 'ba',
        activeIndex: 0,
        hasTypedInSession: true,
        userNavigatedList: false,
        allOptions: options,
        filteredOptions: filteredBall,
      }),
    ).toEqual({ type: 'none' });

    // 7. Clearing input with Backspace + pressing Enter commits empty string / empty option instead of filteredOptions[0]
    expect(
      resolveComboboxKeyAction({
        key: 'Enter',
        disabled: false,
        isOpen: true,
        allowFreeText: true,
        query: '',
        activeIndex: 0,
        hasTypedInSession: true,
        userNavigatedList: false,
        allOptions: options.slice(1),
        filteredOptions: options.slice(1),
      }),
    ).toEqual({ type: 'commit-free-text', text: '', preventDefault: true });
    expect(
      resolveComboboxKeyAction({
        key: 'Enter',
        disabled: false,
        isOpen: true,
        allowFreeText: false,
        query: '',
        activeIndex: 0,
        hasTypedInSession: true,
        userNavigatedList: false,
        allOptions: options,
        filteredOptions: options,
      }),
    ).toEqual({ type: 'commit-option', option: options[0], preventDefault: true });
  });
});
