// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Free-text Payee Name Combobox (`<te-payee-input>`), extending `TeComboboxBase`.
 *
 * Sibling of `<te-payee-picker>` (which selects existing payee IDs): `<te-payee-input>` binds
 * its `value` to a payee display name and allows typing either an existing payee or a brand-new
 * payee name, emitting `payee-input` (`{ name, payeeId }`), `payee-pick`, and `payee-blur`.
 */

import { customElement } from 'lit/decorators.js';
import { TeComboboxBase, type ComboboxOption } from './te-combobox-base.js';

/** Free-text payee combobox (`<te-payee-input>`) supporting existing matches and inline new-payee creation. */
@customElement('te-payee-input')
export class TePayeeInput extends TeComboboxBase {
  protected override get allowFreeText(): boolean {
    return true;
  }

  protected override get emptyMessage(): string {
    return 'No matching payees';
  }

  protected override get optionTestIdPrefix(): string {
    return 'payee-opt-';
  }

  protected override get selectedOption(): ComboboxOption | undefined {
    const norm = this.value.trim().toLowerCase();
    if (!norm) return undefined;
    return (
      this.options.find((o) => o.label.toLowerCase() === norm) ??
      this.options.find((o) => o.id === this.value)
    );
  }

  protected override onCommitOption(
    option: ComboboxOption,
    relatedTarget: EventTarget | null = null,
  ): void {
    this.value = option.label;
    this.closeDropdown();
    this.dispatchEvent(
      new CustomEvent<{
        payeeId: string;
        name: string;
        relatedTarget: EventTarget | null;
      }>('payee-pick', {
        detail: {
          payeeId: option.id,
          name: option.id ? option.label : '',
          relatedTarget,
        },
        bubbles: true,
        composed: true,
      }),
    );
    this.dispatchEvent(
      new CustomEvent<{ name: string; payeeId?: string }>('payee-input', {
        detail: { name: option.label, payeeId: option.id || undefined },
        bubbles: true,
        composed: true,
      }),
    );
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
    'te-payee-input': TePayeeInput;
  }
}
