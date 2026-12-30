// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Toolbar and display-slice helpers for `<te-ledger-pane>`: account/category register switcher
 * options, filtered register/divider/upcoming row assembly, and client-side Account Register CSV
 * download over the active filtered `RegisterRow[]` slice.
 */

import {
  DEFAULT_REGISTER_SORT,
  STANDARD_ACCOUNT_IDS,
  ZERO_RATIONAL,
  appendDueScheduledRowsToRegister,
  buildAccountHierarchyRows,
  computeAccountBalances,
  computeFilteredRegisterRows,
  countNeedsReviewRegisterRows,
  exportAccountRegisterCsv,
  interleaveInProgressReconciliationDivider,
  interleaveReconciliationDividers,
  isCategoryAccountType,
  isDefaultRegisterSort,
  sortRegisterRows,
  type Account,
  type HolidayCalendarRegion,
  type IsoDate,
  type LedgerState,
  type Rational,
  type RegisterDisplayItem,
  type RegisterRow,
  type RegisterSortCriterion,
  type RegisterStatusFilter,
} from '@twinentry/core';
import type { AccountPickerOption } from '@twinentry/ui';
import { downloadTextFile } from 'stagebus/utils';
import type { LedgerFilterSpec } from '../../state/workspace-state.js';

export interface LedgerDisplaySliceParams {
  readonly state: LedgerState;
  readonly accountId: string;
  readonly referenceDate: IsoDate;
  readonly searchAllAccounts: boolean;
  readonly statusFilter: RegisterStatusFilter;
  readonly searchQuery: string;
  readonly externalFilter: LedgerFilterSpec;
  readonly isReconciling: boolean;
  readonly activeReconciliation?: {
    readonly statementDate: IsoDate;
    readonly endingBalance: Rational;
  } | null;
  readonly hideReconciledDuringReconcile: boolean;
  readonly showReconciliationDividers: boolean;
  readonly needsReviewOnly?: boolean;
  readonly sortCriteria?: readonly RegisterSortCriterion[];
  readonly holidayRegion?: HolidayCalendarRegion;
}

export function computeLedgerDisplaySlice(p: LedgerDisplaySliceParams): {
  readonly rows: RegisterRow[];
  readonly displayItems: readonly RegisterDisplayItem[];
} {
  const effectiveStatusFilter: RegisterStatusFilter =
    p.isReconciling && p.hideReconciledDuringReconcile && p.statusFilter === 'all'
      ? 'unreconciled'
      : p.statusFilter;

  const rawRows = computeFilteredRegisterRows(p.state, {
    accountId: p.accountId,
    searchAllAccounts: p.searchAllAccounts,
    statusFilter: effectiveStatusFilter,
    query: p.searchQuery,
    categoryId: p.externalFilter.categoryId,
    includeSubcategories: p.externalFilter.includeSubcategories,
    payeeId: p.externalFilter.payeeId,
    tagId: p.externalFilter.tagId,
    startDate: p.externalFilter.startDate,
    endDate: p.externalFilter.endDate,
    reconcileStatementFilter: p.externalFilter.reconcileStatementFilter,
    needsReviewOnly: Boolean(p.needsReviewOnly),
  });

  const criteria =
    p.sortCriteria && p.sortCriteria.length > 0 ? p.sortCriteria : DEFAULT_REGISTER_SORT;
  const isDefaultSort = isDefaultRegisterSort(criteria);
  const rows = isDefaultSort ? rawRows : sortRegisterRows(p.state, rawRows, criteria);

  const acct = p.state.accounts[p.accountId];
  const hasQueryOrScopeFilter =
    p.searchAllAccounts ||
    Boolean(p.searchQuery.trim()) ||
    Boolean(p.needsReviewOnly) ||
    Boolean(p.externalFilter.categoryId) ||
    Boolean(p.externalFilter.payeeId) ||
    Boolean(p.externalFilter.tagId) ||
    Boolean(p.externalFilter.startDate) ||
    Boolean(p.externalFilter.endDate) ||
    Boolean(p.externalFilter.reconcileStatementFilter);

  const canShowCompletedDividers =
    Boolean(acct) &&
    p.showReconciliationDividers &&
    !hasQueryOrScopeFilter &&
    effectiveStatusFilter === 'all' &&
    isDefaultSort;

  let withDividers: readonly RegisterDisplayItem[] =
    canShowCompletedDividers && acct ? interleaveReconciliationDividers(p.state, acct, rows) : rows;

  if (p.activeReconciliation && acct && !hasQueryOrScopeFilter && isDefaultSort) {
    const snap = computeAccountBalances(p.state, p.activeReconciliation.statementDate);
    const clearedBalance = snap.byAccount[acct.id]?.nativeCleared ?? ZERO_RATIONAL;
    withDividers = interleaveInProgressReconciliationDivider(withDividers, {
      statementDate: p.activeReconciliation.statementDate,
      endingBalance: p.activeReconciliation.endingBalance,
      clearedBalance,
    });
  }

  const canShowDueSchedules =
    Boolean(acct) &&
    !isCategoryAccountType(acct!.type) &&
    acct!.type !== 'investment' &&
    acct!.type !== 'stock' &&
    !hasQueryOrScopeFilter &&
    isDefaultSort &&
    (p.isReconciling ? effectiveStatusFilter !== 'cleared' : effectiveStatusFilter === 'all');

  const displayItems =
    canShowDueSchedules && acct
      ? appendDueScheduledRowsToRegister(
          p.state,
          acct,
          withDividers,
          p.referenceDate,
          p.holidayRegion ?? 'none',
        )
      : withDividers;

  return { rows, displayItems };
}

/** Counts pending imported rows awaiting review in the active account (or across all accounts). */
export function countNeedsReviewRows(
  state: LedgerState,
  accountId: string,
  searchAllAccounts: boolean,
): number {
  return countNeedsReviewRegisterRows(state, accountId, searchAllAccounts);
}

const REGISTER_PICKER_OPTIONS_CACHE = new WeakMap<
  LedgerState['accounts'],
  Map<boolean, readonly AccountPickerOption[]>
>();

/**
 * Builds (and memoizes per `state.accounts` + `includeClosed`) the Account & Category
 * switcher options for `<te-ledger-toolbar>`.
 */
export function buildLedgerRegisterPickerOptions(
  state: LedgerState,
  activeAccount: Account,
): readonly AccountPickerOption[] {
  const includeClosed = Boolean(activeAccount.closed);
  let byClosed = REGISTER_PICKER_OPTIONS_CACHE.get(state.accounts);
  if (byClosed) {
    const cached = byClosed.get(includeClosed);
    if (cached) return cached;
  } else {
    byClosed = new Map<boolean, readonly AccountPickerOption[]>();
    REGISTER_PICKER_OPTIONS_CACHE.set(state.accounts, byClosed);
  }

  const accountTreeNodes = buildAccountHierarchyRows(state, {
    rootIds: [
      STANDARD_ACCOUNT_IDS.asset,
      STANDARD_ACCOUNT_IDS.liability,
      STANDARD_ACCOUNT_IDS.equity,
    ],
    includeRootNodes: false,
    includeClosed,
  });

  const categoryTreeNodes = buildAccountHierarchyRows(state, {
    rootIds: [STANDARD_ACCOUNT_IDS.expense, STANDARD_ACCOUNT_IDS.income],
    includeRootNodes: false,
    includeClosed,
  });

  const options: AccountPickerOption[] = [
    ...accountTreeNodes.map((node) => ({
      id: node.account.id,
      label: `${'\u00A0\u00A0'.repeat(node.depth)}${node.account.name} (${node.account.currencyId})`,
      group: 'Accounts',
      searchText:
        `${node.account.name} ${node.account.currencyId} ${node.account.id}`.toLowerCase(),
    })),
    ...categoryTreeNodes.map((node) => ({
      id: node.account.id,
      label: `${'\u00A0\u00A0'.repeat(node.depth)}${node.account.name} (${node.account.currencyId})`,
      group: 'Categories',
      searchText:
        `${node.account.name} ${node.account.currencyId} ${node.account.id}`.toLowerCase(),
    })),
  ];
  byClosed.set(includeClosed, options);
  return options;
}

export function downloadFilteredRegisterCsv(
  state: LedgerState,
  activeAccount: Account,
  rows: readonly RegisterRow[],
  searchAllAccounts: boolean,
): void {
  const csv = exportAccountRegisterCsv(state, rows, {
    includeAccountColumn: searchAllAccounts ? true : undefined,
  });
  const slug = searchAllAccounts
    ? 'all-accounts'
    : activeAccount.name
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || activeAccount.id;
  downloadTextFile(csv, `${slug}-register.csv`, 'text/csv;charset=utf-8');
}
