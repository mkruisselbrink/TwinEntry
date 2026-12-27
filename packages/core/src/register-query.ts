// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure register row query & filtering helper (`computeFilteredRegisterRows`) backed by
 * `computeAccountRegisterRows` and `computeAccountReconciliationEntries`.
 */

import type { IsoDate } from './calendar.js';
import { isCategoryAccountType, isStandardRootAccountId, type LedgerState } from './entities.js';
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
      rows.push(...computeAccountRegisterRows(state, acct.id));
    }
    rows.sort((a, b) =>
      a.postDate !== b.postDate
        ? a.postDate.localeCompare(b.postDate)
        : a.transactionId !== b.transactionId
          ? a.transactionId.localeCompare(b.transactionId)
          : a.splitId.localeCompare(b.splitId),
    );
  } else {
    rows = computeAccountRegisterRows(state, options.accountId);
  }

  const q = options.query.trim().toLowerCase();
  const statementAllowedKeys = options.reconcileStatementFilter
    ? new Set(
        computeAccountReconciliationEntries(state, options.accountId).find(
          (e) => e.filterToken === options.reconcileStatementFilter,
        )?.splitKeys ?? [],
      )
    : null;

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
