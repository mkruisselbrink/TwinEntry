// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  STANDARD_ACCOUNT_IDS,
  createEmptyLedgerState,
  normalizeAndApplyLedgerCommand,
  type TransactionFilterSpec,
} from '@twinentry/core';
import { afterEach, describe, expect, it } from 'vitest';
import './define/te-transaction-filter-panel.js';
import type { TeSearchableChecklist } from './te-searchable-checklist.js';
import type { TeTransactionFilterPanel } from './te-transaction-filter-panel.js';

const mounted: HTMLElement[] = [];

afterEach(() => {
  while (mounted.length > 0) {
    mounted.pop()!.remove();
  }
});

describe('<te-transaction-filter-panel> DOM & tablist keyboard navigation', () => {
  it('supports WAI-ARIA roving tablist keyboard navigation, checklist selection, and Clear All', async () => {
    let state = createEmptyLedgerState('USD', '2026-01-01');
    const chkRes = normalizeAndApplyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        name: 'Checking',
        type: 'checking',
        parentId: STANDARD_ACCOUNT_IDS.asset,
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: false,
      },
    });
    state = chkRes.state;
    const chkId = chkRes.createdIds.accountId!;
    state = normalizeAndApplyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        name: 'Savings',
        type: 'savings',
        parentId: STANDARD_ACCOUNT_IDS.asset,
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: false,
      },
    }).state;

    const panel = document.createElement('te-transaction-filter-panel') as TeTransactionFilterPanel;
    panel.ledgerState = state;
    panel.filter = {};
    document.body.appendChild(panel);
    mounted.push(panel);
    await panel.updateComplete;

    const emitted: TransactionFilterSpec[] = [];
    panel.addEventListener('filter-change', (e: Event) => {
      const next = (e as CustomEvent<{ filter: TransactionFilterSpec }>).detail.filter;
      emitted.push(next);
      panel.filter = next;
    });

    const tablist = panel.renderRoot.querySelector<HTMLElement>('[role="tablist"]')!;
    const tab = (id: string) =>
      panel.renderRoot.querySelector<HTMLButtonElement>(`[data-tab="${id}"]`)!;

    expect(tab('text-date').getAttribute('tabindex')).toBe('0');
    expect(tab('accounts').getAttribute('tabindex')).toBe('-1');
    expect(tab('text-date').getAttribute('aria-selected')).toBe('true');

    // ArrowRight moves focus and active state to 'accounts'
    tab('text-date').focus();
    tablist.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    await panel.updateComplete;
    expect(tab('accounts').getAttribute('aria-selected')).toBe('true');
    expect(tab('accounts').getAttribute('tabindex')).toBe('0');
    expect(tab('text-date').getAttribute('tabindex')).toBe('-1');
    expect(panel.shadowRoot!.activeElement).toBe(tab('accounts'));

    // End jumps to 'state-type', ArrowRight wraps to 'text-date', Home jumps to 'text-date', ArrowLeft wraps to 'state-type'
    tablist.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    await panel.updateComplete;
    expect(tab('state-type').getAttribute('aria-selected')).toBe('true');
    expect(panel.shadowRoot!.activeElement).toBe(tab('state-type'));

    tablist.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    await panel.updateComplete;
    expect(tab('text-date').getAttribute('aria-selected')).toBe('true');

    tablist.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    await panel.updateComplete;
    expect(tab('state-type').getAttribute('aria-selected')).toBe('true');

    tablist.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    await panel.updateComplete;
    expect(tab('text-date').getAttribute('aria-selected')).toBe('true');

    // Switch back to Accounts tab and toggle an account checkbox
    tablist.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    await panel.updateComplete;

    const checklist =
      panel.renderRoot.querySelector<TeSearchableChecklist>('te-searchable-checklist')!;
    await checklist.updateComplete;

    const checkboxes =
      checklist.renderRoot.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
    expect(checkboxes.length).toBe(2);
    checkboxes[0].click();
    await panel.updateComplete;

    expect(panel.filter.accountIds).toEqual([chkId]);

    // Clear All Filters button appears and resets filter to {}
    const clearAllBtn = panel.renderRoot.querySelector<HTMLButtonElement>(
      '[data-testid="filter-clear-all-btn"]',
    )!;
    expect(clearAllBtn).not.toBeNull();
    clearAllBtn.click();
    await panel.updateComplete;

    expect(panel.filter).toEqual({});
    expect(emitted[emitted.length - 1]).toEqual({});
  });
});
