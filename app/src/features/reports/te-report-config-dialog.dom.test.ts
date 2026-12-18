// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * DOM and keyboard-navigation tests for `<te-report-config-dialog>` tablist under `happy-dom`.
 */

import { createEmptyLedgerState } from '@twinentry/core';
import { afterEach, describe, expect, it } from 'vitest';
import './te-report-config-dialog.js';
import type { TeReportConfigDialog } from './te-report-config-dialog.js';

describe('<te-report-config-dialog> tablist keyboard navigation', () => {
  const mounted: HTMLElement[] = [];

  afterEach(() => {
    while (mounted.length > 0) {
      mounted.pop()?.remove();
    }
  });

  it('switches between Layout and Filters tabs via ArrowRight, ArrowLeft, Home, and End', async () => {
    const el = document.createElement('te-report-config-dialog') as TeReportConfigDialog;
    el.ledgerState = createEmptyLedgerState('USD', '2026-01-15');
    el.referenceDate = '2026-01-15';
    el.open = true;
    document.body.appendChild(el);
    mounted.push(el);
    await el.updateComplete;

    const layoutTab = el.renderRoot.querySelector<HTMLButtonElement>(
      '[data-testid="report-cfg-tab-layout"]',
    );
    const filtersTab = el.renderRoot.querySelector<HTMLButtonElement>(
      '[data-testid="report-cfg-tab-filters"]',
    );
    expect(layoutTab).not.toBeNull();
    expect(filtersTab).not.toBeNull();
    if (!layoutTab || !filtersTab) return;

    expect(layoutTab.getAttribute('aria-selected')).toBe('true');
    expect(layoutTab.getAttribute('tabindex')).toBe('0');
    expect(filtersTab.getAttribute('aria-selected')).toBe('false');
    expect(filtersTab.getAttribute('tabindex')).toBe('-1');

    layoutTab.focus();
    layoutTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    await el.updateComplete;

    expect(layoutTab.getAttribute('aria-selected')).toBe('false');
    expect(layoutTab.getAttribute('tabindex')).toBe('-1');
    expect(filtersTab.getAttribute('aria-selected')).toBe('true');
    expect(filtersTab.getAttribute('tabindex')).toBe('0');
    expect(el.shadowRoot?.activeElement).toBe(filtersTab);

    filtersTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    await el.updateComplete;

    expect(layoutTab.getAttribute('aria-selected')).toBe('true');
    expect(layoutTab.getAttribute('tabindex')).toBe('0');
    expect(filtersTab.getAttribute('aria-selected')).toBe('false');
    expect(filtersTab.getAttribute('tabindex')).toBe('-1');
    expect(el.shadowRoot?.activeElement).toBe(layoutTab);

    layoutTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    await el.updateComplete;
    expect(filtersTab.getAttribute('aria-selected')).toBe('true');
    expect(el.shadowRoot?.activeElement).toBe(filtersTab);

    filtersTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    await el.updateComplete;
    expect(layoutTab.getAttribute('aria-selected')).toBe('true');
    expect(el.shadowRoot?.activeElement).toBe(layoutTab);
  });
});
