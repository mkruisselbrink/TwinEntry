// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Searchable Existing-Payee ID Combobox (`<te-payee-picker>`), extending `TeComboboxBase`.
 *
 * Binds `value` strictly to an existing payee ID (or `''` when `allowEmpty` is passed to
 * `buildPayeePickerOptions`), emitting `payee-pick` (`{ payeeId, name }`) and `change`.
 * For free-text payee name entry (creating new payees inline), use sibling `<te-payee-input>`.
 */

import type { LedgerState } from '@twinentry/core';
import { customElement } from 'lit/decorators.js';
import { TeComboboxBase, type ComboboxOption } from './te-combobox-base.js';

export type PayeePickerOption = ComboboxOption;

export function buildPayeePickerOptions(
  state: LedgerState,
  options?: {
    readonly allowEmpty?: boolean;
    readonly emptyLabel?: string;
    readonly excludePayeeId?: string;
  },
): PayeePickerOption[] {
  const list: PayeePickerOption[] = Object.values(state.payees)
    .filter((p) => !options?.excludePayeeId || p.id !== options.excludePayeeId)
    .map((p) => ({
      id: p.id,
      label: p.name,
      searchText: `${p.name} ${p.email ?? ''}`.toLowerCase(),
    }))
    .sort((a, b) => a.label.localeCompare(b.label));

  if (options?.allowEmpty) {
    const emptyLabel = options.emptyLabel ?? '(No Payee)';
    return [
      { id: '', label: emptyLabel, searchText: `${emptyLabel} none no payee clear`.toLowerCase() },
      ...list,
    ];
  }
  return list;
}

/** Searchable existing-payee combobox (`<te-payee-picker>`). */
@customElement('te-payee-picker')
export class TePayeePicker extends TeComboboxBase {
  protected override get allowFreeText(): boolean {
    return false;
  }

  protected override get emptyMessage(): string {
    return 'No matching payees';
  }

  protected override get optionTestIdPrefix(): string {
    return 'payee-opt-';
  }

  protected override onCommitOption(option: ComboboxOption): void {
    this.value = option.id;
    this.closeDropdown();
    this.dispatchEvent(
      new CustomEvent<{ payeeId: string; name: string }>('payee-pick', {
        detail: { payeeId: option.id, name: option.id ? option.label : '' },
        bubbles: true,
        composed: true,
      }),
    );
    this.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-payee-picker': TePayeePicker;
  }
}
