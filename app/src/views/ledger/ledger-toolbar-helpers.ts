// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Toolbar and display-slice helpers for `<te-ledger-pane>`: account/category register switcher
 * options, filtered register/divider/upcoming row assembly, and client-side Account Register CSV
 * download over the active filtered `RegisterRow[]` slice.
 */

import {
  STANDARD_ACCOUNT_IDS,
  appendDueScheduledRowsToRegister,
  buildAccountHierarchyRows,
  computeFilteredRegisterRows,
  exportAccountRegisterCsv,
  interleaveReconciliationDividers,
  isCategoryAccountType,
  type Account,
  type IsoDate,
  type LedgerState,
  type RegisterDisplayItem,
  type RegisterRow,
  type RegisterStatusFilter,
} from '@twinentry/core';
import type { AccountPickerOption } from '@twinentry/ui';
import type { LedgerFilterSpec } from '../../state/workspace-state.js';
import { downloadTextFile } from '../reports/report-csv.js';

export interface LedgerDisplaySliceParams {
  readonly state: LedgerState;
  readonly accountId: string;
  readonly referenceDate: IsoDate;
  readonly searchAllAccounts: boolean;
  readonly statusFilter: RegisterStatusFilter;
  readonly searchQuery: string;
  readonly externalFilter: LedgerFilterSpec;
  readonly isReconciling: boolean;
  readonly hideReconciledDuringReconcile: boolean;
  readonly showReconciliationDividers: boolean;
}

export function computeLedgerDisplaySlice(p: LedgerDisplaySliceParams): {
  readonly rows: RegisterRow[];
  readonly displayItems: readonly RegisterDisplayItem[];
} {
  const effectiveStatusFilter: RegisterStatusFilter =
    p.isReconciling && p.hideReconciledDuringReconcile && p.statusFilter === 'all'
      ? 'unreconciled'
      : p.statusFilter;

  const rows = computeFilteredRegisterRows(p.state, {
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
  });

  const acct = p.state.accounts[p.accountId];
  const hasQueryOrScopeFilter =
    p.searchAllAccounts ||
    Boolean(p.searchQuery.trim()) ||
    Boolean(p.externalFilter.categoryId) ||
    Boolean(p.externalFilter.payeeId) ||
    Boolean(p.externalFilter.tagId) ||
    Boolean(p.externalFilter.startDate) ||
    Boolean(p.externalFilter.endDate) ||
    Boolean(p.externalFilter.reconcileStatementFilter);

  const canShowDividers =
    Boolean(acct) &&
    p.showReconciliationDividers &&
    !p.isReconciling &&
    !hasQueryOrScopeFilter &&
    effectiveStatusFilter === 'all';

  const withDividers =
    canShowDividers && acct ? interleaveReconciliationDividers(p.state, acct, rows) : rows;

  const canShowDueSchedules =
    Boolean(acct) &&
    !isCategoryAccountType(acct!.type) &&
    acct!.type !== 'investment' &&
    acct!.type !== 'stock' &&
    !hasQueryOrScopeFilter &&
    (p.isReconciling ? effectiveStatusFilter !== 'cleared' : effectiveStatusFilter === 'all');

  const displayItems =
    canShowDueSchedules && acct
      ? appendDueScheduledRowsToRegister(p.state, acct, withDividers, p.referenceDate)
      : withDividers;

  return { rows, displayItems };
}

export function buildLedgerRegisterPickerOptions(
  state: LedgerState,
  activeAccount: Account,
): AccountPickerOption[] {
  const accountTreeNodes = buildAccountHierarchyRows(state, {
    rootIds: [
      STANDARD_ACCOUNT_IDS.asset,
      STANDARD_ACCOUNT_IDS.liability,
      STANDARD_ACCOUNT_IDS.equity,
    ],
    includeRootNodes: false,
    includeClosed: activeAccount.closed,
  });

  const categoryTreeNodes = buildAccountHierarchyRows(state, {
    rootIds: [STANDARD_ACCOUNT_IDS.expense, STANDARD_ACCOUNT_IDS.income],
    includeRootNodes: false,
    includeClosed: activeAccount.closed,
  });

  return [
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
  downloadTextFile(`${slug}-register.csv`, csv);
}
