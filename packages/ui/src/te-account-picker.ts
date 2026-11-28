// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Unified searchable Account & Category Combobox (`<te-account-picker>`),
 * extending `TeComboboxBase`.
 */

import {
  formatAccountPath,
  isCategoryAccountType,
  isStandardRootAccountId,
  type Account,
  type LedgerState,
} from '@twinentry/core';
import { customElement } from 'lit/decorators.js';
import {
  TeComboboxBase,
  filterComboboxOptions,
  type ComboboxOption,
} from './te-combobox-base.js';

export type AccountPickerOption = ComboboxOption;

export interface BuildAccountPickerOptionsParams {
  /** Which accounts to include. */
  readonly mode: 'categories-and-transfers' | 'payment-accounts' | 'all-non-root';
  /** Account ID to exclude (e.g. the primary register account in transfer lists). */
  readonly excludeAccountId?: string;
  /** Currently selected account ID (kept visible even if closed). */
  readonly selectedAccountId?: string;
  /** Primary currency ID; accounts in a different currency get a ` (CCY)` suffix. */
  readonly primaryCurrencyId?: string;
  /** Optional explicit subset of accounts instead of scanning `state.accounts`. */
  readonly accounts?: readonly Account[];
}

/**
 * Builds consistently formatted, grouped `AccountPickerOption` lists from `LedgerState`.
 */
export function buildAccountPickerOptions(
  state: LedgerState,
  params: BuildAccountPickerOptionsParams
): AccountPickerOption[] {
  const source = params.accounts ?? Object.values(state.accounts);
  const categories: AccountPickerOption[] = [];
  const transfers: AccountPickerOption[] = [];

  for (const a of source) {
    if (isStandardRootAccountId(a.id)) continue;
    if (params.excludeAccountId && a.id === params.excludeAccountId) continue;
    if (a.closed && a.id !== params.selectedAccountId) continue;
    if (a.type === 'stock') continue;

    const isCat = isCategoryAccountType(a.type);
    if (params.mode === 'payment-accounts' && isCat) continue;

    const path = formatAccountPath(state.accounts, a.id);
    const ccySuffix =
      params.primaryCurrencyId && a.currencyId !== params.primaryCurrencyId
        ? ` (${a.currencyId})`
        : '';
    const label = `${path}${ccySuffix}`;

    const opt: AccountPickerOption = {
      id: a.id,
      label,
      group:
        params.mode === 'payment-accounts'
          ? undefined
          : isCat
            ? a.type === 'income'
              ? 'Income Categories'
              : 'Expense Categories'
            : 'Accounts & Transfers',
      searchText: `${path} ${a.name} ${a.currencyId}`.toLowerCase(),
    };

    if (isCat) {
      categories.push(opt);
    } else {
      transfers.push(opt);
    }
  }

  categories.sort((a, b) => a.label.localeCompare(b.label));
  transfers.sort((a, b) => a.label.localeCompare(b.label));

  if (params.mode === 'payment-accounts') {
    return transfers;
  }
  return [...categories, ...transfers];
}

export const filterAccountPickerOptions = filterComboboxOptions;

@customElement('te-account-picker')
export class TeAccountPicker extends TeComboboxBase {
  protected override get emptyMessage(): string {
    return 'No matching categories or accounts';
  }

  protected override onCommitOption(option: ComboboxOption): void {
    const changed = option.id !== this.value;
    this.value = option.id;
    this.closeDropdown();
    if (changed) {
      this.dispatchEvent(
        new CustomEvent<{ value: string }>('account-pick', {
          detail: { value: option.id },
          bubbles: true,
          composed: true,
        })
      );
      this.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
    }
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-account-picker': TeAccountPicker;
  }
}
