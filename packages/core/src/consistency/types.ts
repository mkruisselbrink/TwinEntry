// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Domain types and shared pure helpers for ledger consistency auditing and repair.
 */

import type { IsoDate } from '../calendar.js';
import type { LedgerCommandInput } from '../commands/types.js';
import {
  isCategoryAccountType,
  isStandardRootAccountId,
  type Account,
  type LedgerState,
  type Transaction,
} from '../entities.js';
import { hasAccountParentCycle } from '../lookup.js';

export type ConsistencySeverity = 'error' | 'warning';

export type ConsistencyCategory =
  | 'unbalanced-transaction'
  | 'dangling-reference'
  | 'missing-price'
  | 'orphaned-schedule'
  | 'reconciliation-anomaly';

export type ConsistencyNavigationTarget =
  | {
      readonly kind: 'transaction';
      readonly accountId: string;
      readonly transactionId: string;
      readonly splitId?: string;
    }
  | { readonly kind: 'account'; readonly accountId: string }
  | { readonly kind: 'schedule'; readonly scheduleId: string }
  | { readonly kind: 'payee'; readonly payeeId: string }
  | { readonly kind: 'budgets'; readonly budgetId: string }
  | { readonly kind: 'reports'; readonly reportId: string }
  | {
      readonly kind: 'prices';
      readonly fromId: string;
      readonly toId: string;
      readonly date?: IsoDate;
    };

export interface ConsistencyFinding {
  readonly id: string;
  readonly severity: ConsistencySeverity;
  readonly category: ConsistencyCategory;
  readonly title: string;
  readonly detail: string;
  readonly entityId: string;
  readonly date?: IsoDate;
  readonly target?: ConsistencyNavigationTarget;
  readonly repairable: boolean;
  readonly repairLabel?: string;
}

export interface ConsistencyCheckedCounts {
  readonly accounts: number;
  readonly transactions: number;
  readonly splits: number;
  readonly schedules: number;
  readonly prices: number;
}

export interface ConsistencyReport {
  readonly findings: readonly ConsistencyFinding[];
  readonly errorCount: number;
  readonly warningCount: number;
  readonly repairableCount: number;
  readonly checkedCounts: ConsistencyCheckedCounts;
}

export interface CheckLedgerConsistencyOptions {
  readonly asOfDate?: IsoDate;
}

export type RepairResolver = (current: LedgerState) => LedgerCommandInput | null;

export type AddConsistencyFinding = (
  finding: ConsistencyFinding,
  resolver?: RepairResolver,
) => void;

export function isKnownCommodity(state: LedgerState, commodityId: string | undefined): boolean {
  if (!commodityId) return false;
  return Boolean(state.currencies[commodityId] || state.securities[commodityId]);
}

export function primaryRegisterTargetForTx(
  state: LedgerState,
  tx: Transaction,
  preferredSplitId?: string,
): ConsistencyNavigationTarget | undefined {
  const preferred = preferredSplitId ? tx.splits.find((s) => s.id === preferredSplitId) : undefined;
  if (
    preferred &&
    state.accounts[preferred.accountId] &&
    !isStandardRootAccountId(preferred.accountId) &&
    !isCategoryAccountType(state.accounts[preferred.accountId].type)
  ) {
    return {
      kind: 'transaction',
      accountId: preferred.accountId,
      transactionId: tx.id,
      splitId: preferred.id,
    };
  }
  const nonCategorySplit = tx.splits.find((s) => {
    const acct = state.accounts[s.accountId];
    return Boolean(acct && !isStandardRootAccountId(acct.id) && !isCategoryAccountType(acct.type));
  });
  const fallbackSplit =
    nonCategorySplit ??
    tx.splits.find(
      (s) => Boolean(state.accounts[s.accountId]) && !isStandardRootAccountId(s.accountId),
    );
  if (!fallbackSplit) return undefined;
  return {
    kind: 'transaction',
    accountId: fallbackSplit.accountId,
    transactionId: tx.id,
    splitId: preferredSplitId ?? fallbackSplit.id,
  };
}

export function nonEmptyOrUndefined<T>(items: readonly T[] | undefined): readonly T[] | undefined {
  return items && items.length > 0 ? items : undefined;
}

export function withClearedOptionalKeys<T extends object>(orig: T | undefined, next: T): T {
  if (!orig) return next;
  const out: Record<string, unknown> = { ...(next as Record<string, unknown>) };
  for (const key of Object.keys(orig)) {
    if (!(key in out)) {
      out[key] = undefined;
    }
  }
  return out as T;
}

export function canSafelyUpsertAccount(state: LedgerState, acct: Account): boolean {
  return (
    Boolean(acct.currencyId) &&
    Boolean(acct.parentId && state.accounts[acct.parentId]) &&
    !hasAccountParentCycle(state.accounts, acct.id, acct.parentId)
  );
}
