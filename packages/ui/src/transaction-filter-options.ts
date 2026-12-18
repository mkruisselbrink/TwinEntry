// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure option builders, tab metadata, and filter-patching helpers for
 * `<te-transaction-filter-panel>`.
 */

import {
  formatAccountPath,
  isCategoryAccountType,
  isStandardRootAccountId,
  type LedgerState,
  type ReconcileState,
  type TransactionFilterSpec,
  type TransactionTypeFilter,
} from '@twinentry/core';
import type { ComboboxOption } from './combobox-base.js';

export const FILTER_TABS = [
  'text-date',
  'accounts',
  'categories',
  'payees-tags',
  'state-type',
] as const;

export type FilterTab = (typeof FILTER_TABS)[number];

export const RECONCILE_OPTIONS: ReadonlyArray<{ value: ReconcileState; label: string }> = [
  { value: 'not-reconciled', label: 'Not reconciled' },
  { value: 'cleared', label: 'Cleared (C)' },
  { value: 'reconciled', label: 'Reconciled (R)' },
  { value: 'frozen', label: 'Frozen (F)' },
];

export const TYPE_OPTIONS: ReadonlyArray<{ value: TransactionTypeFilter; label: string }> = [
  { value: 'payment', label: 'Payments' },
  { value: 'deposit', label: 'Deposits' },
  { value: 'transfer', label: 'Transfers' },
];

export interface FilterTabCounts {
  readonly textDate: number;
  readonly accounts: number;
  readonly categories: number;
  readonly payeesTags: number;
  readonly stateType: number;
}

/** Merges a partial filter patch and strips empty/default values. */
export function mergeTransactionFilterPatch(
  current: TransactionFilterSpec,
  patch: Partial<TransactionFilterSpec>,
): TransactionFilterSpec {
  const merged: TransactionFilterSpec = { ...current, ...patch };
  const cleaned: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(merged)) {
    if (v === undefined || v === '' || v === false) continue;
    if (Array.isArray(v) && v.length === 0) continue;
    if (k === 'validity' && v === 'any') continue;
    cleaned[k] = v;
  }
  return cleaned as TransactionFilterSpec;
}

/** Computes active-criteria badge counts for each tab of `<te-transaction-filter-panel>`. */
export function computeFilterTabCounts(f: TransactionFilterSpec): FilterTabCounts {
  return {
    textDate:
      (f.text?.trim() ? 1 : 0) +
      (f.dateFrom || f.dateTo ? 1 : 0) +
      (f.minAmount || f.maxAmount ? 1 : 0),
    accounts: f.accountIds?.length ?? 0,
    categories: f.categoryIds?.length ?? 0,
    payeesTags: (f.payeeIds?.length ?? 0) + (f.includeNoPayee ? 1 : 0) + (f.tagIds?.length ?? 0),
    stateType:
      (f.reconcileStates?.length ?? 0) +
      (f.transactionTypes?.length ?? 0) +
      (f.validity && f.validity !== 'any' ? 1 : 0),
  };
}

/** Builds sorted account or category checklist options from `LedgerState`. */
export function buildFilterAccountChecklistOptions(
  ledgerState: LedgerState | undefined,
  kind: 'accounts' | 'categories',
): ComboboxOption[] {
  const accounts = ledgerState?.accounts ?? {};
  return Object.values(accounts)
    .filter((a) => !isStandardRootAccountId(a.id))
    .filter((a) =>
      kind === 'accounts' ? !isCategoryAccountType(a.type) : isCategoryAccountType(a.type),
    )
    .map((a) => {
      const label = `${formatAccountPath(accounts, a.id)}${a.closed ? ' (Closed)' : ''}`;
      return { id: a.id, label, searchText: label.toLowerCase() };
    })
    .sort((a, b) => a.label.localeCompare(b.label));
}

/** Builds sorted payee and tag checklist options from `LedgerState`. */
export function buildFilterPayeeAndTagOptions(ledgerState: LedgerState | undefined): {
  readonly payees: ComboboxOption[];
  readonly tags: ComboboxOption[];
} {
  const payees = Object.values(ledgerState?.payees ?? {})
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((p) => ({ id: p.id, label: p.name, searchText: p.name.toLowerCase() }));
  const tags = Object.values(ledgerState?.tags ?? {})
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((t) => ({ id: t.id, label: t.name, searchText: t.name.toLowerCase() }));
  return { payees, tags };
}
