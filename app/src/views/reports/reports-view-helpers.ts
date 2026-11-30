// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure filter-normalization, config-draft, and command-builder helpers for `<te-reports-view>`.
 */

import {
  isCategoryAccountType,
  isEmptyTransactionFilter,
  type AccountBalanceGroupBy,
  type AccountType,
  type LedgerCommandInput,
  type LedgerState,
  type ReportChartType,
  type ReportDetailLevel,
  type ReportInterval,
  type ReportKind,
  type ReportRangePresetId,
  type SavedReportConfig,
  type TransactionFilterSpec,
  type TransactionReportGroupBy,
} from '@twinentry/core';
import type { ReportConfigDraft } from './te-report-config-dialog.js';
import { BUILTIN_REPORT_LABELS } from './te-reports-catalog.js';

const FISCAL_MONTH_STORAGE_KEY = 'te:fiscal-start-month';

export function readInitialFiscalMonth(state?: LedgerState): number {
  const kvpMonth = Number(state?.fileMeta?.kmyMeta?.kvp?.['kmm-fiscal-year-month'] ?? '');
  if (Number.isInteger(kvpMonth) && kvpMonth >= 1 && kvpMonth <= 12) return kvpMonth;
  try {
    const saved = Number(localStorage.getItem(FISCAL_MONTH_STORAGE_KEY) ?? '');
    if (Number.isInteger(saved) && saved >= 1 && saved <= 12) return saved;
  } catch {
    // Ignore storage access errors
  }
  return 1;
}

export function persistFiscalMonth(month: number): void {
  try {
    localStorage.setItem(FISCAL_MONTH_STORAGE_KEY, String(month));
  } catch {
    // Ignore storage errors
  }
}

export function defaultShowRowTotalsForKind(kind: ReportKind): boolean {
  return kind === 'income-expense';
}

export function isChartCapableReportKind(kind: ReportKind): boolean {
  return (
    kind === 'income-expense' ||
    kind === 'net-worth' ||
    kind === 'category-breakdown' ||
    kind === 'investment-worth'
  );
}

export function canExportReportCsv(kind: ReportKind): boolean {
  return (
    kind === 'transactions' ||
    kind === 'income-expense' ||
    kind === 'net-worth' ||
    kind === 'account-balances' ||
    kind === 'category-breakdown' ||
    kind === 'payee-summary' ||
    kind === 'tag-summary'
  );
}

export function normalizeSavedReportFilter(
  state: LedgerState | undefined,
  rep: SavedReportConfig,
): TransactionFilterSpec {
  const base: TransactionFilterSpec = { ...(rep.filter ?? {}) };
  const rawIds = [
    ...(base.accountIds ?? []),
    ...(rep.accountIds ?? []),
    ...(base.categoryIds ?? []),
    ...(rep.categoryIds ?? []),
  ];
  if (rawIds.length === 0) return base;

  const accounts = state?.accounts ?? {};
  const acctIds = new Set<string>();
  const catIds = new Set<string>();
  for (const id of rawIds) {
    const acct = accounts[id];
    if (!acct) {
      acctIds.add(id);
      continue;
    }
    if (isCategoryAccountType(acct.type)) catIds.add(id);
    else acctIds.add(id);
  }
  return {
    ...base,
    accountIds: acctIds.size > 0 ? Array.from(acctIds) : undefined,
    categoryIds: catIds.size > 0 ? Array.from(catIds) : undefined,
  };
}

function isDefaultAccountGroupSetForKind(
  kind: ReportKind,
  groups: readonly AccountType[] | undefined,
): boolean {
  if (!groups || groups.length === 0) return true;
  const set = new Set(groups);
  if (kind === 'income-expense' || kind === 'category-breakdown') {
    return set.size === 2 && set.has('income') && set.has('expense');
  }
  if (kind === 'net-worth' || kind === 'account-balances') {
    return set.size === 2 && set.has('asset') && set.has('liability');
  }
  return false;
}

/**
 * Returns `true` when `filter` narrows transactions beyond date bounds and KMyMoney's
 * default structural `<ACCOUNTGROUP>` / `includestransfers="0"` boilerplate.
 */
export function hasMeaningfulNonDateFilter(
  kind: ReportKind,
  filter: TransactionFilterSpec,
): boolean {
  const { dateFrom: _df, dateTo: _dt, accountGroups, includeTransfers, ...rest } = filter;
  if (!isEmptyTransactionFilter(rest)) return true;
  if (!isDefaultAccountGroupSetForKind(kind, accountGroups)) return true;
  if (
    includeTransfers === false &&
    (kind === 'transactions' || kind === 'payee-summary' || kind === 'tag-summary')
  ) {
    return true;
  }
  if (includeTransfers === true && kind === 'income-expense') {
    return true;
  }
  return false;
}

export interface BuildReportConfigDraftInput {
  readonly saved: SavedReportConfig | undefined;
  readonly activeDateLock: string | undefined;
  readonly activePreset: ReportRangePresetId;
  readonly reportKind: ReportKind;
  readonly effectiveInterval: ReportInterval;
  readonly groupBy: TransactionReportGroupBy;
  readonly accountBalanceGroupBy: AccountBalanceGroupBy;
  readonly hideTransactions: boolean;
  readonly detailLevel: ReportDetailLevel;
  readonly chartType: ReportChartType;
  readonly showChart: boolean;
  readonly convertCurrency: boolean;
  readonly showRowTotals: boolean;
  readonly showColumnTotals: boolean;
  readonly includeUnused: boolean;
  readonly skipZero: boolean;
  readonly negateExpenses: boolean;
  readonly activeFilter: TransactionFilterSpec;
  readonly effectiveTransactionFilter: TransactionFilterSpec;
  readonly overrides?: Partial<ReportConfigDraft>;
}

export const PRESET_TO_DATELOCK: Partial<Record<ReportRangePresetId, string>> = {
  ytd: 'yeartodate',
  'this-month': 'monthtodate',
  'this-quarter': 'currentquarter',
  'last-12m': 'last12months',
  'all-time': 'alldates',
};

export function buildReportConfigDraft(input: BuildReportConfigDraftInput): ReportConfigDraft {
  const { saved, overrides } = input;
  const resolvedDateLock =
    overrides?.dateLock ??
    input.activeDateLock ??
    (input.activePreset !== 'custom' ? PRESET_TO_DATELOCK[input.activePreset] : 'userdefined');
  const hasDynamicDateLock = Boolean(resolvedDateLock && resolvedDateLock !== 'userdefined');
  const initialFilter: TransactionFilterSpec =
    overrides?.filter ??
    (hasDynamicDateLock
      ? { ...input.activeFilter, dateFrom: undefined, dateTo: undefined }
      : input.effectiveTransactionFilter);
  return {
    id: saved?.id,
    name: overrides?.name ?? (saved ? saved.name : BUILTIN_REPORT_LABELS[input.reportKind]),
    comment: overrides?.comment ?? saved?.comment ?? '',
    kind: overrides?.kind ?? input.reportKind,
    group: overrides?.group ?? saved?.group,
    favorite: overrides?.favorite ?? saved?.favorite ?? false,
    dateLock: resolvedDateLock,
    budgetId: overrides?.budgetId ?? saved?.budgetId,
    interval: overrides?.interval ?? input.effectiveInterval,
    groupBy: overrides?.groupBy ?? input.groupBy,
    accountBalanceGroupBy: overrides?.accountBalanceGroupBy ?? input.accountBalanceGroupBy,
    hideTransactions: overrides?.hideTransactions ?? input.hideTransactions,
    detailLevel: overrides?.detailLevel ?? input.detailLevel,
    chartType: overrides?.chartType ?? input.chartType,
    showChart: overrides?.showChart ?? input.showChart,
    convertCurrency: overrides?.convertCurrency ?? input.convertCurrency,
    showRowTotals: overrides?.showRowTotals ?? input.showRowTotals,
    showColumnTotals: overrides?.showColumnTotals ?? input.showColumnTotals,
    includeUnused: overrides?.includeUnused ?? input.includeUnused,
    skipZero: overrides?.skipZero ?? input.skipZero,
    negateExpenses: overrides?.negateExpenses ?? input.negateExpenses,
    filter: initialFilter,
    kmyMeta: saved?.kmyMeta,
  };
}

export function buildUpsertReportCommand(
  draft: ReportConfigDraft,
  saveAsNew: boolean,
): LedgerCommandInput {
  const id = saveAsNew ? undefined : draft.id;
  const hasExplicitDates = Boolean(draft.filter.dateFrom || draft.filter.dateTo);
  const isPivotKind = draft.kind === 'income-expense' || draft.kind === 'net-worth';
  return {
    type: 'upsert-report',
    report: {
      ...(id ? { id } : {}),
      name: draft.name,
      kind: draft.kind,
      group: draft.group,
      favorite: draft.favorite,
      dateLock: hasExplicitDates ? 'userdefined' : draft.dateLock,
      budgetId: draft.kind === 'budget-vs-actual' ? draft.budgetId : undefined,
      interval: draft.interval,
      startDate: draft.filter.dateFrom,
      endDate: draft.filter.dateTo,
      comment: draft.comment,
      groupBy: draft.kind === 'transactions' ? draft.groupBy : undefined,
      accountBalanceGroupBy:
        draft.kind === 'account-balances' ? draft.accountBalanceGroupBy : undefined,
      hideTransactions: draft.kind === 'transactions' ? draft.hideTransactions : undefined,
      detailLevel: draft.detailLevel,
      chartType: draft.chartType,
      showChart: draft.showChart,
      convertCurrency: draft.convertCurrency,
      showRowTotals: isPivotKind ? draft.showRowTotals : undefined,
      showColumnTotals:
        isPivotKind || draft.kind === 'account-balances' ? draft.showColumnTotals : undefined,
      includeUnused:
        isPivotKind || draft.kind === 'account-balances' ? draft.includeUnused : undefined,
      skipZero: draft.skipZero,
      negateExpenses: draft.kind === 'income-expense' ? draft.negateExpenses : undefined,
      filter: isEmptyTransactionFilter(draft.filter) ? undefined : draft.filter,
      ...(id && draft.kmyMeta
        ? {
            kmyMeta: {
              ...draft.kmyMeta,
              kvp: { ...(draft.kmyMeta.kvp ?? {}), __te_report_schema: '2' },
            },
          }
        : {}),
    },
  };
}
