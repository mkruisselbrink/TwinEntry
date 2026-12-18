// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { addRational, parseRational, ZERO_RATIONAL, type Rational } from '@twinentry/core';
import { afterEach, describe, expect, it } from 'vitest';
import './define/te-split-total-bar.js';
import './define/te-splits-editor.js';
import type { TeSplitTotalBar } from './te-split-total-bar.js';
import type { EditableSplitRow, TeSplitsEditor } from './te-splits-editor.js';

const mounted: HTMLElement[] = [];

afterEach(() => {
  while (mounted.length > 0) {
    mounted.pop()!.remove();
  }
});

function sumRowsRational(rows: readonly EditableSplitRow[]): Rational {
  return rows.reduce<Rational>((acc, r) => {
    const trimmed = r.amountInput.trim();
    if (!trimmed) return acc;
    const mag = parseRational(trimmed);
    const signed = r.direction === 'out' ? mag : { num: -mag.num, denom: mag.denom };
    return addRational(acc, signed);
  }, ZERO_RATIONAL);
}

describe('<te-splits-editor> & <te-split-total-bar> DOM interactions', () => {
  it('supports adding rows, removing rows, remainder button, and exact Rational sum updates', async () => {
    const editor = document.createElement('te-splits-editor') as TeSplitsEditor;
    editor.options = [
      { id: 'C1', label: 'Food:Groceries', searchText: 'food groceries' },
      { id: 'C2', label: 'Household:Supplies', searchText: 'household supplies' },
    ];
    editor.showRemainderButton = true;
    editor.showColumnHeaders = true;
    editor.amountTestIdPrefix = 'split-amt-';
    editor.rows = [
      { key: 'r1', accountId: 'C1', amountInput: '10.05', direction: 'out', memo: '' },
      { key: 'r2', accountId: 'C2', amountInput: '2.35', direction: 'out', memo: '' },
    ];
    document.body.appendChild(editor);
    mounted.push(editor);
    await editor.updateComplete;

    const rowChanges: Array<readonly EditableSplitRow[]> = [];
    const remainderClicks: number[] = [];
    editor.addEventListener('rows-change', (e: Event) => {
      const next = (e as CustomEvent<{ rows: readonly EditableSplitRow[] }>).detail.rows;
      rowChanges.push(next);
      editor.rows = next;
    });
    editor.addEventListener('fill-split-remainder', (e: Event) => {
      remainderClicks.push((e as CustomEvent<{ index: number }>).detail.index);
    });

    // Exact Rational sum of initial rows: 10.05 + 2.35 = 12.40 = 62/5
    expect(sumRowsRational(editor.rows)).toEqual({ num: 62n, denom: 5n });

    // Edit second row amount and verify exact Rational sum (10.05 + 4.95 = 15.00)
    const amtInput1 = editor.renderRoot.querySelector<HTMLInputElement>(
      '[data-testid="split-amt-1"]',
    )!;
    amtInput1.value = '4.95';
    amtInput1.dispatchEvent(new Event('input', { bubbles: true }));
    await editor.updateComplete;
    expect(sumRowsRational(editor.rows)).toEqual({ num: 15n, denom: 1n });

    // Click Remainder on second row
    const remBtn = editor.renderRoot.querySelector<HTMLButtonElement>(
      '[data-testid="split-remainder-1"]',
    )!;
    remBtn.click();
    expect(remainderClicks).toEqual([1]);

    // Add a row
    const addBtn = editor.renderRoot.querySelector<HTMLButtonElement>(
      '[data-testid="add-split-btn"]',
    )!;
    addBtn.click();
    await editor.updateComplete;
    expect(editor.rows.length).toBe(3);

    // Remove the 3rd row, then 2nd row; last remaining row's remove button becomes disabled
    editor.renderRoot
      .querySelector<HTMLButtonElement>('button[aria-label="Remove split 3"]')!
      .click();
    await editor.updateComplete;
    expect(editor.rows.length).toBe(2);

    editor.renderRoot
      .querySelector<HTMLButtonElement>('button[aria-label="Remove split 2"]')!
      .click();
    await editor.updateComplete;
    expect(editor.rows.length).toBe(1);

    const lastRmBtn = editor.renderRoot.querySelector<HTMLButtonElement>(
      'button[aria-label="Remove split 1"]',
    )!;
    expect(lastRmBtn.disabled).toBe(true);
    expect(rowChanges.length).toBe(4);
  });

  it('renders status badges and emits events from <te-split-total-bar>', async () => {
    const bar = document.createElement('te-split-total-bar') as TeSplitTotalBar;
    bar.currencyId = 'USD';
    bar.direction = 'decrease';
    bar.expectedAmountInput = '15.00';
    bar.formattedSplitsNet = '$15.00';
    bar.formattedUnassigned = '$0.00';
    bar.isBalanced = true;
    document.body.appendChild(bar);
    mounted.push(bar);
    await bar.updateComplete;

    expect(
      bar.renderRoot.querySelector('[data-testid="split-total-status-badge"]')?.textContent,
    ).toContain('Matched');

    let usedSum = 0;
    bar.addEventListener('use-splits-sum', () => {
      usedSum++;
    });
    bar.renderRoot
      .querySelector<HTMLButtonElement>('[data-testid="split-total-use-sum-btn"]')!
      .click();
    expect(usedSum).toBe(1);
  });
});
