// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Searchable Commodity (Currency / Security) Combobox (`<te-commodity-picker>`),
 * extending `TeComboboxBase`.
 */

import type { LedgerState } from '@twinentry/core';
import { customElement } from 'lit/decorators.js';
import { TeComboboxBase, type ComboboxOption } from './te-combobox-base.js';

export type CommodityPickerOption = ComboboxOption;

export function buildCommodityPickerOptions(
  state: LedgerState,
  options?: {
    readonly kind?: 'currency' | 'security' | 'all';
  },
): CommodityPickerOption[] {
  const kind = options?.kind ?? 'currency';
  const out: CommodityPickerOption[] = [];

  if (kind === 'currency' || kind === 'all') {
    const currencies = Object.values(state.currencies)
      .map((c) => ({
        id: c.id,
        label: `${c.id} — ${c.name} (${c.symbol})`,
        group: kind === 'all' ? 'Currencies' : undefined,
        searchText: `${c.id} ${c.name} ${c.symbol}`.toLowerCase(),
      }))
      .sort((a, b) => a.id.localeCompare(b.id));
    out.push(...currencies);
  }

  if (kind === 'security' || kind === 'all') {
    const securities = Object.values(state.securities)
      .map((s) => ({
        id: s.id,
        label: `${s.symbol} — ${s.name}`,
        group: kind === 'all' ? 'Securities' : undefined,
        searchText: `${s.id} ${s.symbol} ${s.name} ${s.tradingCurrency}`.toLowerCase(),
      }))
      .sort((a, b) => a.label.localeCompare(b.label));
    out.push(...securities);
  }

  return out;
}

/** Searchable currency and security combobox (`<te-commodity-picker>`). */
@customElement('te-commodity-picker')
export class TeCommodityPicker extends TeComboboxBase {
  protected override get emptyMessage(): string {
    return 'No matching currencies or securities';
  }

  protected override get optionTestIdPrefix(): string {
    return 'commodity-opt-';
  }

  protected override onCommitOption(option: ComboboxOption): void {
    this.value = option.id;
    this.closeDropdown();
    this.dispatchEvent(
      new CustomEvent<{ commodityId: string; label: string }>('commodity-pick', {
        detail: { commodityId: option.id, label: option.label },
        bubbles: true,
        composed: true,
      }),
    );
    this.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-commodity-picker': TeCommodityPicker;
  }
}
