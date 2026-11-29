// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Unified searchable Payee Combobox (`<te-payee-picker>`), extending `TeComboboxBase`.
 *
 * Supports both:
 * - Free-text mode (`allowNew = true`, default): users can type any substring to pick an
 *   existing payee OR type a brand-new payee name (emits `payee-input` with `{ name, payeeId }`),
 * - Existing-payee ID mode (`allowNew = false`): users pick an existing payee ID (or optional
 *   `None` entry when `allowEmpty` is passed to `buildPayeePickerOptions`), emitting `payee-pick`.
 */

import type { LedgerState } from '@twinentry/core';
import { customElement, property } from 'lit/decorators.js';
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

@customElement('te-payee-picker')
export class TePayeePicker extends TeComboboxBase {
  /** When true, typing a non-matching string is accepted as a new payee name. */
  @property({ type: Boolean })
  public allowNew = true;

  protected override get allowFreeText(): boolean {
    return this.allowNew;
  }

  protected override get emptyMessage(): string {
    return 'No matching payees';
  }

  protected override get optionTestIdPrefix(): string {
    return 'payee-opt-';
  }

  protected override get selectedOption(): ComboboxOption | undefined {
    if (this.allowNew) {
      const norm = this.value.trim().toLowerCase();
      if (!norm) return undefined;
      return (
        this.options.find((o) => o.label.toLowerCase() === norm) ??
        this.options.find((o) => o.id === this.value)
      );
    }
    return super.selectedOption;
  }

  protected override onCommitOption(option: ComboboxOption): void {
    const nextValue = this.allowNew ? option.label : option.id;
    this.value = nextValue;
    this.closeDropdown();
    this.dispatchEvent(
      new CustomEvent<{ payeeId: string; name: string }>('payee-pick', {
        detail: { payeeId: option.id, name: option.id ? option.label : '' },
        bubbles: true,
        composed: true,
      }),
    );
    if (this.allowNew) {
      this.dispatchEvent(
        new CustomEvent<{ name: string; payeeId?: string }>('payee-input', {
          detail: { name: option.label, payeeId: option.id || undefined },
          bubbles: true,
          composed: true,
        }),
      );
    }
    this.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
  }

  protected override onFreeTextChange(text: string): void {
    this.value = text;
    const matched = this.options.find((o) => o.label.toLowerCase() === text.trim().toLowerCase());
    this.dispatchEvent(
      new CustomEvent<{ name: string; payeeId?: string }>('payee-input', {
        detail: { name: text, payeeId: matched?.id },
        bubbles: true,
        composed: true,
      }),
    );
  }

  protected override onInputBlur(ev: FocusEvent): void {
    if (!this.allowNew) return;
    const matched = this.options.find(
      (o) => o.label.toLowerCase() === this.value.trim().toLowerCase(),
    );
    this.dispatchEvent(
      new CustomEvent<{
        name: string;
        payeeId?: string;
        relatedTarget: EventTarget | null;
      }>('payee-blur', {
        detail: {
          name: this.value,
          payeeId: matched?.id,
          relatedTarget: ev.relatedTarget,
        },
        bubbles: true,
        composed: true,
      }),
    );
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-payee-picker': TePayeePicker;
  }
}
