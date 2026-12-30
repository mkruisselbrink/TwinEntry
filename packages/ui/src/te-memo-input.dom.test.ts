// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { afterEach, describe, expect, it } from 'vitest';
import './define/te-memo-input.js';
import {
  buildMemoSuggestionOptions,
  filterMemoSuggestions,
  resolveMemoInputKeyAction,
  type MemoSuggestionOption,
  type TeMemoInput,
} from './te-memo-input.js';

const SAMPLE_OPTIONS: readonly MemoSuggestionOption[] = [
  { memo: 'Weekly groceries', hint: 'Payee & Category' },
  { memo: 'Monthly HOA dues', hint: 'Payee' },
  { memo: 'Coffee with Alex', hint: 'Category' },
];

describe('memo-input pure helpers', () => {
  it('maps core MemoSuggestion[] and filters multi-token matches while hiding exact matches', () => {
    const built = buildMemoSuggestionOptions([
      {
        memo: 'Weekly groceries',
        matchKind: 'payee-category',
        count: 3,
        lastUsedDate: '2026-04-01',
      },
      { memo: 'Monthly HOA dues', matchKind: 'payee', count: 1, lastUsedDate: '2026-03-01' },
      { memo: 'Coffee', matchKind: 'category', count: 2, lastUsedDate: '2026-02-01' },
    ]);
    expect(built).toEqual([
      { memo: 'Weekly groceries', hint: 'Payee & Category' },
      { memo: 'Monthly HOA dues', hint: 'Payee' },
      { memo: 'Coffee', hint: 'Category' },
    ]);

    expect(filterMemoSuggestions(SAMPLE_OPTIONS, '')).toEqual(SAMPLE_OPTIONS);
    expect(filterMemoSuggestions(SAMPLE_OPTIONS, 'alex cof')).toEqual([
      { memo: 'Coffee with Alex', hint: 'Category' },
    ]);
    // Exact match is omitted so dropdown hides once text matches verbatim
    expect(filterMemoSuggestions(SAMPLE_OPTIONS, 'weekly groceries')).toEqual([]);
  });

  it('never hijacks Enter or Tab when no option is explicitly highlighted', () => {
    expect(
      resolveMemoInputKeyAction({
        key: 'Enter',
        disabled: false,
        isOpen: true,
        activeIndex: -1,
        filtered: SAMPLE_OPTIONS,
      }),
    ).toEqual({ type: 'submit', closeIfOpen: true });

    expect(
      resolveMemoInputKeyAction({
        key: 'Tab',
        disabled: false,
        isOpen: true,
        activeIndex: -1,
        filtered: SAMPLE_OPTIONS,
      }),
    ).toEqual({ type: 'close' });

    // Explicit highlight via ArrowDown then Enter accepts the suggestion
    expect(
      resolveMemoInputKeyAction({
        key: 'ArrowDown',
        disabled: false,
        isOpen: true,
        activeIndex: -1,
        filtered: SAMPLE_OPTIONS,
      }),
    ).toEqual({ type: 'move', nextIndex: 0 });

    expect(
      resolveMemoInputKeyAction({
        key: 'Enter',
        disabled: false,
        isOpen: true,
        activeIndex: 0,
        filtered: SAMPLE_OPTIONS,
      }),
    ).toEqual({ type: 'accept', option: SAMPLE_OPTIONS[0], preventDefault: true });

    // ArrowUp from index 0 returns to -1 (raw user text)
    expect(
      resolveMemoInputKeyAction({
        key: 'ArrowUp',
        disabled: false,
        isOpen: true,
        activeIndex: 0,
        filtered: SAMPLE_OPTIONS,
      }),
    ).toEqual({ type: 'move', nextIndex: -1 });

    // IME composing ignores Enter
    expect(
      resolveMemoInputKeyAction({
        key: 'Enter',
        isComposing: true,
        disabled: false,
        isOpen: true,
        activeIndex: 0,
        filtered: SAMPLE_OPTIONS,
      }),
    ).toEqual({ type: 'none' });
  });
});

describe('<te-memo-input> DOM interaction', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('filters while typing, submits raw text on Enter, and accepts suggestions via ArrowDown+Enter or click', async () => {
    const el = document.createElement('te-memo-input') as TeMemoInput;
    el.suggestions = SAMPLE_OPTIONS;
    el.inputTestId = 'memo-test';
    document.body.appendChild(el);
    await el.updateComplete;

    const input = el.shadowRoot!.querySelector<HTMLInputElement>('input[data-testid="memo-test"]')!;
    expect(input.getAttribute('role')).toBe('combobox');
    expect(input.getAttribute('aria-expanded')).toBe('false');

    const inputs: string[] = [];
    const picks: string[] = [];
    const submits: string[] = [];
    el.addEventListener('memo-input', (e) =>
      inputs.push((e as CustomEvent<{ value: string }>).detail.value),
    );
    el.addEventListener('memo-pick', (e) =>
      picks.push((e as CustomEvent<{ value: string }>).detail.value),
    );
    el.addEventListener('memo-submit', (e) =>
      submits.push((e as CustomEvent<{ value: string }>).detail.value),
    );

    // Type "Coffee" -> matches "Coffee with Alex", opens dropdown with nothing highlighted
    input.value = 'Coffee';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await el.updateComplete;
    expect(input.getAttribute('aria-expanded')).toBe('true');
    expect(input.getAttribute('aria-activedescendant')).toBeNull();

    // Pressing Enter without ArrowDown submits literal "Coffee" without replacing it!
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
    );
    await el.updateComplete;
    expect(el.value).toBe('Coffee');
    expect(submits).toEqual(['Coffee']);
    expect(picks).toEqual([]);
    expect(input.getAttribute('aria-expanded')).toBe('false');

    // Pressing ArrowDown + Enter explicitly selects "Coffee with Alex" without submitting
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }),
    );
    await el.updateComplete;
    expect(input.getAttribute('aria-expanded')).toBe('true');
    expect(input.getAttribute('aria-activedescendant')).toBeTruthy();

    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
    );
    await el.updateComplete;
    expect(el.value).toBe('Coffee with Alex');
    expect(picks).toEqual(['Coffee with Alex']);
    expect(submits).toEqual(['Coffee']); // still 1 submit, not 2!
    expect(input.getAttribute('aria-expanded')).toBe('false');

    // Escape closes an open popup and stops propagation so parent dialogs stay open
    input.value = 'week';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await el.updateComplete;
    expect(input.getAttribute('aria-expanded')).toBe('true');
    let escapedToParent = false;
    el.addEventListener('keydown', () => {
      escapedToParent = true;
    });
    input.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        composed: true,
        cancelable: true,
      }),
    );
    await el.updateComplete;
    expect(input.getAttribute('aria-expanded')).toBe('false');
    expect(escapedToParent).toBe(false);
    expect(inputs.at(-1)).toBe('week');
  });

  it('closes listbox and lets Escape bubble when suggestions clear or input becomes disabled', async () => {
    const el = document.createElement('te-memo-input') as TeMemoInput;
    el.suggestions = SAMPLE_OPTIONS;
    el.inputTestId = 'memo-sync-test';
    document.body.appendChild(el);
    await el.updateComplete;

    const input = el.shadowRoot!.querySelector<HTMLInputElement>(
      'input[data-testid="memo-sync-test"]',
    )!;
    input.dispatchEvent(new FocusEvent('focus'));
    await el.updateComplete;
    expect(input.getAttribute('aria-expanded')).toBe('true');

    // Highlight last option, then shrink suggestions to 1 -> activeIndex resets safely
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }),
    );
    await el.updateComplete;
    expect(input.getAttribute('aria-activedescendant')).toContain('-opt-2');

    el.suggestions = [SAMPLE_OPTIONS[0]];
    await el.updateComplete;
    expect(input.getAttribute('aria-expanded')).toBe('true');
    expect(input.getAttribute('aria-activedescendant')).toBeNull();

    // Clearing suggestions closes the dropdown so Escape bubbles to parent dialogs
    el.suggestions = [];
    await el.updateComplete;
    expect(input.getAttribute('aria-expanded')).toBe('false');

    let escapedCount = 0;
    el.addEventListener('keydown', (e) => {
      if ((e as KeyboardEvent).key === 'Escape') escapedCount += 1;
    });
    input.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        composed: true,
        cancelable: true,
      }),
    );
    expect(escapedCount).toBe(1);

    // Re-open, then disable externally -> closes dropdown
    el.suggestions = SAMPLE_OPTIONS;
    await el.updateComplete;
    input.dispatchEvent(new FocusEvent('focus'));
    await el.updateComplete;
    expect(input.getAttribute('aria-expanded')).toBe('true');

    el.disabled = true;
    await el.updateComplete;
    expect(input.getAttribute('aria-expanded')).toBe('false');
  });
});
