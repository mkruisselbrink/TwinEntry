// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';

const UI_ELEMENT_TAGS = [
  'te-account-picker',
  'te-commodity-picker',
  'te-date-input',
  'te-institution-picker',
  'te-memo-input',
  'te-modal',
  'te-payee-input',
  'te-payee-picker',
  'te-schedule-occurrence-actions',
  'te-searchable-checklist',
  'te-split-total-bar',
  'te-splits-editor',
  'te-tag-picker',
  'te-toast',
  'te-transaction-filter-panel',
  'te-virtual-ledger',
] as const;

describe('@twinentry/ui pure barrel', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('exports classes and helpers without registering any custom elements', async () => {
    const defineSpy = vi.spyOn(customElements, 'define');
    const mod = await import('./index.js');

    expect(mod.TeModal).toBeTypeOf('function');
    expect(mod.TeComboboxBase).toBeTypeOf('function');
    expect(mod.TeAccountPicker).toBeTypeOf('function');
    expect(mod.TeMemoInput).toBeTypeOf('function');
    expect(mod.TeSplitsEditor).toBeTypeOf('function');
    expect(mod.TeTransactionFilterPanel).toBeTypeOf('function');
    expect(mod.TeToast).toBeTypeOf('function');
    expect(mod.TeVirtualLedger).toBeTypeOf('function');

    expect(defineSpy).not.toHaveBeenCalled();
    for (const tag of UI_ELEMENT_TAGS) {
      expect(customElements.get(tag)).toBeUndefined();
    }
  });
});
