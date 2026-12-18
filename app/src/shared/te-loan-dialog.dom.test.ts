// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * DOM and keyboard-navigation tests for `<te-loan-dialog>` tablist under `happy-dom`.
 */

import { createEmptyLedgerState } from '@twinentry/core';
import { afterEach, describe, expect, it } from 'vitest';
import './te-loan-dialog.js';
import type { TeLoanDialog } from './te-loan-dialog.js';

describe('<te-loan-dialog> tablist keyboard navigation', () => {
  const mounted: HTMLElement[] = [];

  afterEach(() => {
    while (mounted.length > 0) {
      mounted.pop()?.remove();
    }
  });

  it('switches between Details and Amortization tabs via ArrowRight, ArrowLeft, Home, and End', async () => {
    const el = document.createElement('te-loan-dialog') as TeLoanDialog;
    el.ledgerState = createEmptyLedgerState('USD', '2026-01-15');
    el.referenceDate = '2026-01-15';
    document.body.appendChild(el);
    mounted.push(el);

    el.openCreate('loan');
    await el.updateComplete;

    const detailsTab = el.renderRoot.querySelector<HTMLButtonElement>(
      '[data-testid="loan-tab-details"]',
    );
    const amortTab = el.renderRoot.querySelector<HTMLButtonElement>(
      '[data-testid="loan-tab-amortization"]',
    );
    expect(detailsTab).not.toBeNull();
    expect(amortTab).not.toBeNull();
    if (!detailsTab || !amortTab) return;

    expect(detailsTab.getAttribute('aria-selected')).toBe('true');
    expect(detailsTab.getAttribute('tabindex')).toBe('0');
    expect(amortTab.getAttribute('aria-selected')).toBe('false');
    expect(amortTab.getAttribute('tabindex')).toBe('-1');

    detailsTab.focus();
    detailsTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    await el.updateComplete;

    expect(detailsTab.getAttribute('aria-selected')).toBe('false');
    expect(detailsTab.getAttribute('tabindex')).toBe('-1');
    expect(amortTab.getAttribute('aria-selected')).toBe('true');
    expect(amortTab.getAttribute('tabindex')).toBe('0');
    expect(el.shadowRoot?.activeElement).toBe(amortTab);

    amortTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    await el.updateComplete;

    expect(detailsTab.getAttribute('aria-selected')).toBe('true');
    expect(detailsTab.getAttribute('tabindex')).toBe('0');
    expect(amortTab.getAttribute('aria-selected')).toBe('false');
    expect(amortTab.getAttribute('tabindex')).toBe('-1');
    expect(el.shadowRoot?.activeElement).toBe(detailsTab);

    detailsTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    await el.updateComplete;
    expect(amortTab.getAttribute('aria-selected')).toBe('true');
    expect(el.shadowRoot?.activeElement).toBe(amortTab);

    amortTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    await el.updateComplete;
    expect(detailsTab.getAttribute('aria-selected')).toBe('true');
    expect(el.shadowRoot?.activeElement).toBe(detailsTab);
  });
});
