// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { afterEach, describe, expect, it } from 'vitest';
import type { ComboboxOption } from './combobox-base.js';
import './define/te-account-picker.js';
import './define/te-payee-input.js';
import type { TeAccountPicker } from './te-account-picker.js';
import type { TePayeeInput } from './te-payee-input.js';

const mounted: HTMLElement[] = [];

function mountEl<T extends HTMLElement>(tag: string): T {
  const el = document.createElement(tag) as T;
  document.body.appendChild(el);
  mounted.push(el);
  return el;
}

afterEach(() => {
  while (mounted.length > 0) {
    mounted.pop()!.remove();
  }
});

describe('TeComboboxBase DOM filtering, keyboard navigation, IME guard, and free-text creation', () => {
  const OPTIONS: readonly ComboboxOption[] = [
    { id: 'A1', label: 'Expenses:Food:Groceries', searchText: 'expenses food groceries' },
    { id: 'A2', label: 'Expenses:Food:Dining', searchText: 'expenses food dining' },
    { id: 'A3', label: 'Expenses:Utilities:Electric', searchText: 'expenses utilities electric' },
  ];

  it('filters options on input, navigates with ArrowDown/ArrowUp, and commits on Enter', async () => {
    const picker = mountEl<TeAccountPicker>('te-account-picker');
    picker.options = OPTIONS;
    await picker.updateComplete;

    const picked: string[] = [];
    picker.addEventListener('account-pick', (e: Event) => {
      picked.push((e as CustomEvent<{ value: string }>).detail.value);
    });

    const input = picker.renderRoot.querySelector<HTMLInputElement>('.combo-input')!;
    input.dispatchEvent(new FocusEvent('focus'));
    await picker.updateComplete;
    expect(input.getAttribute('aria-expanded')).toBe('true');
    expect(picker.renderRoot.querySelectorAll('[role="option"]').length).toBe(3);

    // Filter down to Food options
    input.value = 'food';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await picker.updateComplete;

    const opts = picker.renderRoot.querySelectorAll('[role="option"]');
    expect(opts.length).toBe(2);
    expect(opts[0].classList.contains('active')).toBe(true);

    // ArrowDown moves active highlight to second option; ArrowUp moves back
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    await picker.updateComplete;
    expect(opts[1].classList.contains('active')).toBe(true);
    expect(input.getAttribute('aria-activedescendant')).toBe(opts[1].id);

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    await picker.updateComplete;
    expect(opts[0].classList.contains('active')).toBe(true);

    // Enter commits the active option and closes the dropdown
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await picker.updateComplete;
    expect(picked).toEqual(['A1']);
    expect(picker.value).toBe('A1');
    expect(input.getAttribute('aria-expanded')).toBe('false');
  });

  it('commits typed match on Tab, ignores untouched Tab, and closes without commit on Escape', async () => {
    const picker = mountEl<TeAccountPicker>('te-account-picker');
    picker.options = OPTIONS;
    await picker.updateComplete;

    const picked: string[] = [];
    picker.addEventListener('account-pick', (e: Event) => {
      picked.push((e as CustomEvent<{ value: string }>).detail.value);
    });

    const input = picker.renderRoot.querySelector<HTMLInputElement>('.combo-input')!;
    // Untouched Tab closes without selecting
    input.dispatchEvent(new FocusEvent('focus'));
    await picker.updateComplete;
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    await picker.updateComplete;
    expect(picked).toEqual([]);
    expect(input.getAttribute('aria-expanded')).toBe('false');

    // Escape after typing closes without committing
    input.dispatchEvent(new FocusEvent('focus'));
    await picker.updateComplete;
    input.value = 'electric';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await picker.updateComplete;
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await picker.updateComplete;
    expect(picked).toEqual([]);
    expect(input.getAttribute('aria-expanded')).toBe('false');

    // Typing then pressing Tab commits top match
    input.dispatchEvent(new FocusEvent('focus'));
    await picker.updateComplete;
    input.value = 'electric';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await picker.updateComplete;
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    await picker.updateComplete;
    expect(picked).toEqual(['A3']);
    expect(picker.value).toBe('A3');
  });

  it('ignores Enter during IME composition (isComposing or keyCode 229)', async () => {
    const picker = mountEl<TeAccountPicker>('te-account-picker');
    picker.options = OPTIONS;
    await picker.updateComplete;

    const picked: string[] = [];
    picker.addEventListener('account-pick', (e: Event) => {
      picked.push((e as CustomEvent<{ value: string }>).detail.value);
    });

    const input = picker.renderRoot.querySelector<HTMLInputElement>('.combo-input')!;
    input.dispatchEvent(new FocusEvent('focus'));
    await picker.updateComplete;
    input.value = 'food';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await picker.updateComplete;

    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }),
    );
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', keyCode: 229, bubbles: true }),
    );
    await picker.updateComplete;

    expect(picked).toEqual([]);
    expect(input.getAttribute('aria-expanded')).toBe('true');
  });

  it('renders "+ Use new payee" option and commits free-text creation on <te-payee-input>', async () => {
    const payeeInput = mountEl<TePayeeInput>('te-payee-input');
    payeeInput.options = [
      { id: 'P1', label: 'Starbucks', searchText: 'starbucks' },
      { id: 'P2', label: 'Whole Foods', searchText: 'whole foods' },
    ];
    await payeeInput.updateComplete;

    const events: Array<{ name: string; payeeId?: string }> = [];
    payeeInput.addEventListener('payee-input', (e: Event) => {
      events.push((e as CustomEvent<{ name: string; payeeId?: string }>).detail);
    });

    const input = payeeInput.renderRoot.querySelector<HTMLInputElement>('.combo-input')!;
    input.dispatchEvent(new FocusEvent('focus'));
    await payeeInput.updateComplete;

    input.value = 'Star';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await payeeInput.updateComplete;

    const createOpt = payeeInput.renderRoot.querySelector<HTMLElement>(
      '[data-testid="payee-opt-__create__"]',
    );
    expect(createOpt).not.toBeNull();
    expect(createOpt?.textContent).toContain('Use new payee');
    expect(createOpt?.textContent).toContain('Star');

    // ArrowDown moves from existing match 'Starbucks' (idx 0) to '+ Use new payee “Star”' (idx 1)
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    await payeeInput.updateComplete;
    expect(createOpt?.classList.contains('active')).toBe(true);

    events.length = 0;
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await payeeInput.updateComplete;

    expect(events).toEqual([{ name: 'Star', payeeId: undefined }]);
    expect(payeeInput.value).toBe('Star');
    expect(input.getAttribute('aria-expanded')).toBe('false');
  });
});
