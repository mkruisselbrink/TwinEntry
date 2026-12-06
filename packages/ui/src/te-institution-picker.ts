// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Searchable Institution Combobox (`<te-institution-picker>`), extending `TeComboboxBase`.
 */

import type { LedgerState } from '@twinentry/core';
import { customElement } from 'lit/decorators.js';
import { TeComboboxBase, type ComboboxOption } from './te-combobox-base.js';

export type InstitutionPickerOption = ComboboxOption;

export function buildInstitutionPickerOptions(
  state: LedgerState,
  options?: {
    readonly allowEmpty?: boolean;
    readonly emptyLabel?: string;
  },
): InstitutionPickerOption[] {
  const list: InstitutionPickerOption[] = Object.values(state.institutions)
    .map((inst) => ({
      id: inst.id,
      label: inst.name,
      searchText: `${inst.name} ${inst.routingCode ?? ''} ${inst.city ?? ''}`.toLowerCase(),
    }))
    .sort((a, b) => a.label.localeCompare(b.label));

  if (options?.allowEmpty ?? true) {
    const emptyLabel = options?.emptyLabel ?? '(No Institution)';
    return [
      { id: '', label: emptyLabel, searchText: `${emptyLabel} none clear`.toLowerCase() },
      ...list,
    ];
  }
  return list;
}

/** Searchable financial institution combobox (`<te-institution-picker>`). */
@customElement('te-institution-picker')
export class TeInstitutionPicker extends TeComboboxBase {
  protected override get emptyMessage(): string {
    return 'No matching institutions';
  }

  protected override get optionTestIdPrefix(): string {
    return 'institution-opt-';
  }

  protected override onCommitOption(option: ComboboxOption): void {
    this.value = option.id;
    this.closeDropdown();
    this.dispatchEvent(
      new CustomEvent<{ institutionId: string; name: string }>('institution-pick', {
        detail: { institutionId: option.id, name: option.id ? option.label : '' },
        bubbles: true,
        composed: true,
      }),
    );
    this.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-institution-picker': TeInstitutionPicker;
  }
}
