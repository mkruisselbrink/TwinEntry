// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * DOM and keyboard-navigation tests for `<te-topbar>` account tablist under `happy-dom`.
 */

import {
  STANDARD_ACCOUNT_IDS,
  createEmptyLedgerState,
  normalizeAndApplyLedgerCommand,
} from '@twinentry/core';
import { afterEach, describe, expect, it } from 'vitest';
import './te-topbar.js';
import type { TeTopbar } from './te-topbar.js';

function createTestAccounts() {
  let state = createEmptyLedgerState('USD', '2026-01-01');
  for (const name of ['Checking', 'Savings', 'Credit Card']) {
    state = normalizeAndApplyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        name,
        type: name === 'Credit Card' ? 'credit-card' : 'checking',
        currencyId: 'USD',
        parentId:
          name === 'Credit Card' ? STANDARD_ACCOUNT_IDS.liability : STANDARD_ACCOUNT_IDS.asset,
        institutionId: '',
        closed: false,
        favorite: false,
      },
    }).state;
  }
  return state.accounts;
}

describe('<te-topbar> tablist keyboard navigation', () => {
  const mounted: HTMLElement[] = [];

  afterEach(() => {
    while (mounted.length > 0) {
      mounted.pop()?.remove();
    }
  });

  async function mountTopbar(opts?: {
    activeAccountId?: string;
    isLedgerViewActive?: boolean;
    openAccountTabs?: string[];
  }): Promise<TeTopbar> {
    const accounts = createTestAccounts();
    const accountIds = Object.keys(accounts);
    const el = document.createElement('te-topbar') as TeTopbar;
    el.accounts = accounts;
    el.openAccountTabs = opts?.openAccountTabs ?? accountIds;
    el.activeAccountId = opts?.activeAccountId ?? accountIds[0] ?? '';
    el.isLedgerViewActive = opts?.isLedgerViewActive ?? true;
    document.body.appendChild(el);
    mounted.push(el);
    await el.updateComplete;
    return el;
  }

  it('navigates visible tabs with ArrowRight, ArrowLeft, Home, and End with roving tabindex', async () => {
    const accounts = createTestAccounts();
    const [id1, id2, id3] = Object.keys(accounts);
    const el = await mountTopbar({
      openAccountTabs: [id1, 'MISSING_ACCT', id2, id3],
      activeAccountId: id1,
      isLedgerViewActive: true,
    });

    const selectedEvents: string[] = [];
    el.addEventListener('select-account-tab', (ev: Event) => {
      const accountId = (ev as CustomEvent<{ accountId: string }>).detail.accountId;
      selectedEvents.push(accountId);
      el.activeAccountId = accountId;
    });

    const tabs = () =>
      Array.from(el.renderRoot.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    expect(tabs()).toHaveLength(3);
    expect(tabs().map((t) => t.getAttribute('tabindex'))).toEqual(['0', '-1', '-1']);
    expect(tabs().map((t) => t.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false']);

    tabs()[0].focus();
    tabs()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    await el.updateComplete;

    expect(selectedEvents).toEqual([id2]);
    expect(tabs().map((t) => t.getAttribute('tabindex'))).toEqual(['-1', '0', '-1']);
    expect(tabs().map((t) => t.getAttribute('aria-selected'))).toEqual(['false', 'true', 'false']);
    expect(el.shadowRoot?.activeElement).toBe(tabs()[1]);

    tabs()[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    await el.updateComplete;
    expect(selectedEvents).toEqual([id2, id3]);
    expect(tabs().map((t) => t.getAttribute('tabindex'))).toEqual(['-1', '-1', '0']);
    expect(el.shadowRoot?.activeElement).toBe(tabs()[2]);

    // ArrowRight wraps around from last tab to first tab
    tabs()[2].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    await el.updateComplete;
    expect(selectedEvents).toEqual([id2, id3, id1]);
    expect(tabs().map((t) => t.getAttribute('tabindex'))).toEqual(['0', '-1', '-1']);
    expect(el.shadowRoot?.activeElement).toBe(tabs()[0]);

    // ArrowLeft wraps around from first tab to last tab
    tabs()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    await el.updateComplete;
    expect(selectedEvents).toEqual([id2, id3, id1, id3]);
    expect(tabs().map((t) => t.getAttribute('tabindex'))).toEqual(['-1', '-1', '0']);
    expect(el.shadowRoot?.activeElement).toBe(tabs()[2]);

    tabs()[2].dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    await el.updateComplete;
    expect(selectedEvents).toEqual([id2, id3, id1, id3, id1]);
    expect(tabs().map((t) => t.getAttribute('tabindex'))).toEqual(['0', '-1', '-1']);
    expect(el.shadowRoot?.activeElement).toBe(tabs()[0]);
  });

  it('keeps the tablist keyboard-reachable when isLedgerViewActive is false', async () => {
    const accounts = createTestAccounts();
    const [id1, id2] = Object.keys(accounts);
    const el = await mountTopbar({
      openAccountTabs: [id1, id2],
      activeAccountId: 'UNKNOWN',
      isLedgerViewActive: false,
    });

    const tabs = Array.from(el.renderRoot.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    expect(tabs.map((t) => t.getAttribute('aria-selected'))).toEqual(['false', 'false']);
    expect(tabs.map((t) => t.getAttribute('tabindex'))).toEqual(['0', '-1']);

    const selectedEvents: string[] = [];
    el.addEventListener('select-account-tab', (ev: Event) => {
      selectedEvents.push((ev as CustomEvent<{ accountId: string }>).detail.accountId);
    });

    tabs[0].focus();
    tabs[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    await el.updateComplete;
    expect(selectedEvents).toEqual([id2]);
    expect(el.shadowRoot?.activeElement).toBe(tabs[1]);
  });
});
