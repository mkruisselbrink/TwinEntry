// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure register row query & filtering helper (`computeFilteredRegisterRows`) backed by
 * `computeAccountRegisterRows` and `computeAccountReconciliationEntries`.
 */

import type { IsoDate } from './calendar.js';
import { isCategoryAccountType, isStandardRootAccountId, type LedgerState } from './entities.js';
import { isTransactionImportPending } from './import-matching.js';
import { getLedgerIndex, type IndexedAccountSplitEntry } from './index-cache.js';
import {
  computeAccountReconciliationEntries,
  type ReconcileStatementFilterTarget,
} from './reconciliation.js';
import { computeAccountRegisterRows, type RegisterRow } from './register.js';

export type RegisterStatusFilter = 'all' | 'unreconciled' | 'cleared';

export interface RegisterQueryOptions {
  readonly accountId: string;
  readonly searchAllAccounts: boolean;
  readonly statusFilter: RegisterStatusFilter;
  readonly query: string;
  readonly categoryId?: string;
  readonly includeSubcategories?: boolean;
  readonly payeeId?: string;
  readonly tagId?: string;
  readonly startDate?: IsoDate | '';
  readonly endDate?: IsoDate | '';
  readonly reconcileStatementFilter?: ReconcileStatementFilterTarget;
  readonly needsReviewOnly?: boolean;
}

export function computeFilteredRegisterRows(
  state: LedgerState,
  options: RegisterQueryOptions,
): RegisterRow[] {
  const statementAllowedKeys = options.reconcileStatementFilter
    ? new Set(
        computeAccountReconciliationEntries(state, options.accountId).find(
          (e) => e.filterToken === options.reconcileStatementFilter,
        )?.splitKeys ?? [],
      )
    : null;

  const entryPrefilter =
    options.statusFilter !== 'all' ||
    Boolean(options.needsReviewOnly) ||
    Boolean(options.startDate) ||
    Boolean(options.endDate) ||
    statementAllowedKeys !== null
      ? (entry: IndexedAccountSplitEntry): boolean => {
          if (options.needsReviewOnly && !isTransactionImportPending(entry.transaction)) {
            return false;
          }
          if (
            statementAllowedKeys &&
            !statementAllowedKeys.has(`${entry.transaction.id}:${entry.split.id}`)
          ) {
            return false;
          }
          if (
            options.statusFilter === 'unreconciled' &&
            (entry.split.reconcileState === 'reconciled' || entry.split.reconcileState === 'frozen')
          ) {
            return false;
          }
          if (options.statusFilter === 'cleared' && entry.split.reconcileState !== 'cleared') {
            return false;
          }
          if (options.startDate && entry.transaction.postDate < options.startDate) return false;
          if (options.endDate && entry.transaction.postDate > options.endDate) return false;
          return true;
        }
      : undefined;

  let rows: RegisterRow[] = [];

  if (options.searchAllAccounts) {
    const registerAccounts = Object.values(state.accounts).filter(
      (a) =>
        !isStandardRootAccountId(a.id) &&
        !isCategoryAccountType(a.type) &&
        a.type !== 'investment' &&
        !a.closed,
    );
    for (const acct of registerAccounts) {
      rows.push(...computeAccountRegisterRows(state, acct.id, entryPrefilter));
    }
    rows.sort((a, b) =>
      a.postDate !== b.postDate
        ? a.postDate.localeCompare(b.postDate)
        : a.transactionId !== b.transactionId
          ? a.transactionId.localeCompare(b.transactionId)
          : a.splitId.localeCompare(b.splitId),
    );
  } else {
    rows = computeAccountRegisterRows(state, options.accountId, entryPrefilter);
  }

  const q = options.query.trim().toLowerCase();

  const hasAnyFilter =
    options.statusFilter !== 'all' ||
    Boolean(options.categoryId) ||
    Boolean(options.payeeId) ||
    Boolean(options.tagId) ||
    Boolean(options.startDate) ||
    Boolean(options.endDate) ||
    Boolean(options.needsReviewOnly) ||
    statementAllowedKeys !== null ||
    q.length > 0;

  if (!hasAnyFilter) {
    return rows;
  }

  let categoryIdSet: Set<string> | null = null;
  if (options.categoryId) {
    categoryIdSet = new Set([options.categoryId]);
    if (options.includeSubcategories) {
      let expanded = true;
      while (expanded) {
        expanded = false;
        for (const acct of Object.values(state.accounts)) {
          if (acct.parentId && categoryIdSet.has(acct.parentId) && !categoryIdSet.has(acct.id)) {
            categoryIdSet.add(acct.id);
            expanded = true;
          }
        }
      }
    }
  }

  return rows.filter((r) => {
    if (options.needsReviewOnly && !r.isImportPending) {
      return false;
    }
    if (statementAllowedKeys && !statementAllowedKeys.has(`${r.transactionId}:${r.splitId}`)) {
      return false;
    }
    if (
      options.statusFilter === 'unreconciled' &&
      (r.reconcileState === 'reconciled' || r.reconcileState === 'frozen')
    ) {
      return false;
    }
    if (options.statusFilter === 'cleared' && r.reconcileState !== 'cleared') {
      return false;
    }
    if (categoryIdSet) {
      const tx = state.transactions[r.transactionId];
      if (!tx?.splits.some((s) => categoryIdSet.has(s.accountId))) {
        return false;
      }
    }
    if (options.payeeId && r.payeeId !== options.payeeId) {
      return false;
    }
    if (options.tagId && !r.tagIds.includes(options.tagId)) {
      return false;
    }
    if (options.startDate && r.postDate < options.startDate) return false;
    if (options.endDate && r.postDate > options.endDate) return false;
    if (!q) return true;
    return (
      r.payeeName.toLowerCase().includes(q) ||
      r.counterAccountLabel.toLowerCase().includes(q) ||
      r.memo.toLowerCase().includes(q) ||
      r.number.toLowerCase().includes(q) ||
      r.postDate.includes(q)
    );
  });
}

/**
 * Counts pending imported register rows awaiting review in `accountId` (or across all open
 * register accounts when `searchAllAccounts` is `true`) directly from `LedgerIndex` without
 * allocating full `RegisterRow` projections.
 */
export function countNeedsReviewRegisterRows(
  state: LedgerState,
  accountId: string,
  searchAllAccounts: boolean,
): number {
  const index = getLedgerIndex(state);
  let count = 0;

  if (searchAllAccounts) {
    for (const acct of Object.values(state.accounts)) {
      if (
        isStandardRootAccountId(acct.id) ||
        isCategoryAccountType(acct.type) ||
        acct.type === 'investment' ||
        acct.closed
      ) {
        continue;
      }
      for (const entry of index.accountEntries.get(acct.id) ?? []) {
        if (isTransactionImportPending(entry.transaction)) count += 1;
      }
    }
    return count;
  }

  for (const entry of index.accountEntries.get(accountId) ?? []) {
    if (isTransactionImportPending(entry.transaction)) count += 1;
  }

  const acct = state.accounts[accountId];
  if (acct?.type === 'investment') {
    for (const child of Object.values(state.accounts)) {
      if (child.parentId !== accountId || child.type !== 'stock') continue;
      for (const entry of index.accountEntries.get(child.id) ?? []) {
        if (isTransactionImportPending(entry.transaction)) count += 1;
      }
    }
  }
  return count;
}
