// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure per-account multi-key register row sorting (`sortRegisterRows`) preserving
 * chronologically computed running balances and deterministic tie-breaking.
 */

import { compareIsoDates } from './calendar.js';
import type { LedgerState, ReconcileState } from './entities.js';
import { cmpRational } from './rational.js';
import type { RegisterRow } from './register.js';

export type RegisterSortKey =
  'postDate' | 'entryDate' | 'number' | 'payee' | 'amount' | 'reconcileState';

export interface RegisterSortCriterion {
  readonly key: RegisterSortKey;
  readonly direction: 'asc' | 'desc';
}

export const DEFAULT_REGISTER_SORT: readonly RegisterSortCriterion[] = Object.freeze([
  { key: 'postDate', direction: 'asc' },
]);

const RECONCILE_RANK: Readonly<Record<ReconcileState, number>> = {
  'not-reconciled': 0,
  cleared: 1,
  reconciled: 2,
  frozen: 3,
};

/** Returns `true` when `criteria` matches the default chronological (`postDate asc`) order. */
export function isDefaultRegisterSort(
  criteria: readonly RegisterSortCriterion[] | undefined,
): boolean {
  if (!criteria || criteria.length === 0) return true;
  return criteria.length === 1 && criteria[0].key === 'postDate' && criteria[0].direction === 'asc';
}

function compareStringsCaseInsensitive(a: string, b: string): number {
  const al = a.toLowerCase();
  const bl = b.toLowerCase();
  if (al !== bl) return al < bl ? -1 : 1;
  if (a !== b) return a < b ? -1 : 1;
  return 0;
}

function parseNumericCheckToken(raw: string): bigint | null {
  const trimmed = raw.trim();
  const m = /^#?(\d+)$/.exec(trimmed);
  return m ? BigInt(m[1]) : null;
}

function compareCheckNumbers(aRaw: string, bRaw: string): number {
  const aNum = parseNumericCheckToken(aRaw);
  const bNum = parseNumericCheckToken(bRaw);
  if (aNum !== null && bNum !== null && aNum !== bNum) {
    return aNum < bNum ? -1 : 1;
  }
  return compareStringsCaseInsensitive(aRaw.trim(), bRaw.trim());
}

function compareByCriterion(
  state: LedgerState,
  a: RegisterRow,
  b: RegisterRow,
  key: RegisterSortKey,
): number {
  switch (key) {
    case 'postDate':
      return compareIsoDates(a.postDate, b.postDate);
    case 'entryDate':
      return compareIsoDates(a.entryDate ?? a.postDate, b.entryDate ?? b.postDate);
    case 'number':
      return compareCheckNumbers(a.number, b.number);
    case 'payee': {
      const aPayee = (a.payeeId ? state.payees[a.payeeId]?.name : undefined) ?? a.payeeName;
      const bPayee = (b.payeeId ? state.payees[b.payeeId]?.name : undefined) ?? b.payeeName;
      return compareStringsCaseInsensitive(aPayee, bPayee);
    }
    case 'amount':
      return cmpRational(a.amount, b.amount);
    case 'reconcileState':
      return RECONCILE_RANK[a.reconcileState] - RECONCILE_RANK[b.reconcileState];
  }
}

/**
 * Sorts `rows` (whose `runningBalance` values were computed chronologically beforehand)
 * using multi-key `criteria` and a deterministic `(transactionId, splitId)` tie-breaker.
 */
export function sortRegisterRows(
  state: LedgerState,
  rows: readonly RegisterRow[],
  criteria: readonly RegisterSortCriterion[],
): RegisterRow[] {
  const active = criteria.length > 0 ? criteria : DEFAULT_REGISTER_SORT;
  return [...rows].sort((a, b) => {
    for (const c of active) {
      const cmp = compareByCriterion(state, a, b, c.key);
      if (cmp !== 0) {
        return c.direction === 'desc' ? -cmp : cmp;
      }
    }
    if (a.transactionId !== b.transactionId) {
      return a.transactionId < b.transactionId ? -1 : 1;
    }
    if (a.splitId !== b.splitId) {
      return a.splitId < b.splitId ? -1 : 1;
    }
    return 0;
  });
}
