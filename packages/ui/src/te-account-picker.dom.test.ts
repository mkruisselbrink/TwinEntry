// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  STANDARD_ACCOUNT_IDS,
  createEmptyLedgerState,
  normalizeAndApplyLedgerCommand,
} from '@twinentry/core';
import { afterEach, describe, expect, it } from 'vitest';
import './define/te-account-picker.js';
import { buildAccountPickerOptions, type TeAccountPicker } from './te-account-picker.js';

const mounted: HTMLElement[] = [];

afterEach(() => {
  while (mounted.length > 0) {
    mounted.pop()!.remove();
  }
});

describe('<te-account-picker> DOM interaction', () => {
  it('filters hierarchical account paths and emits account-pick on selection', async () => {
    let state = createEmptyLedgerState('USD', '2026-01-01');
    const addAcct = (name: string, type: 'checking' | 'expense', parentId: string) => {
      const res = normalizeAndApplyLedgerCommand(state, {
        type: 'upsert-account',
        account: {
          name,
          type,
          parentId,
          institutionId: null,
          currencyId: 'USD',
          closed: false,
          favorite: false,
        },
      });
      state = res.state;
      return res.createdIds.accountId!;
    };

    const chk = addAcct('Checking', 'checking', STANDARD_ACCOUNT_IDS.asset);
    const food = addAcct('Food', 'expense', STANDARD_ACCOUNT_IDS.expense);
    const groceries = addAcct('Groceries', 'expense', food);
    addAcct('Dining', 'expense', food);

    const picker = document.createElement('te-account-picker') as TeAccountPicker;
    picker.options = buildAccountPickerOptions(state, {
      mode: 'categories-and-transfers',
      excludeAccountId: chk,
      primaryCurrencyId: 'USD',
    });
    document.body.appendChild(picker);
    mounted.push(picker);
    await picker.updateComplete;

    const picks: string[] = [];
    picker.addEventListener('account-pick', (e: Event) => {
      picks.push((e as CustomEvent<{ value: string }>).detail.value);
    });

    const input = picker.renderRoot.querySelector<HTMLInputElement>('.combo-input')!;
    input.dispatchEvent(new FocusEvent('focus'));
    await picker.updateComplete;

    // Group labels appear for categories and accounts
    const groups = Array.from(picker.renderRoot.querySelectorAll('.group-lbl')).map((g) =>
      g.textContent?.trim(),
    );
    expect(groups).toContain('Expense Categories');

    // Type multi-token query 'food groc' and click the matching option
    input.value = 'food groc';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await picker.updateComplete;

    const opt = picker.renderRoot.querySelector<HTMLElement>(
      `[data-testid="picker-opt-${groceries}"]`,
    );
    expect(opt).not.toBeNull();
    expect(opt?.textContent?.trim()).toBe('Food:Groceries');

    opt!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    await picker.updateComplete;

    expect(picks).toEqual([groceries]);
    expect(picker.value).toBe(groceries);
    expect(input.value).toBe('Food:Groceries');
  });
});
