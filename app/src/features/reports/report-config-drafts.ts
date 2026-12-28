// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure filter-normalization, config-draft, option-hydration, and command-builder helpers
 * for `<te-reports-view>` and `ReportViewController`.
 */

import {
  exportSummaryReportCsv,
  isCategoryAccountType,
  isEmptyTransactionFilter,
  type AccountBalanceGroupBy,
  type AccountType,
  type InvestmentPerformanceGroupBy,
  type IsoDate,
  type LedgerCommandInput,
  type LedgerState,
  type PivotTableLayoutMode,
  type ReportChartType,
  type ReportDetailLevel,
  type ReportInterval,
  type ReportKind,
  type ReportRangePresetId,
  type SavedReportConfig,
  type TransactionFilterSpec,
  type TransactionReportGroupBy,
} from '@twinentry/core';
import { PRESET_TO_DATELOCK } from './report-date-range.js';
import type { ReportConfigDraft } from './te-report-config-dialog.js';
import { BUILTIN_REPORT_LABELS } from './te-reports-catalog.js';

export {
  PRESET_TO_DATELOCK,
  computeSteppedFiscalYear,
  persistFiscalMonth,
  readInitialFiscalMonth,
  resolveSavedReportDateRange,
} from './report-date-range.js';

/** Active report grouping, interval, and detail-level options. */
export interface ReportGroupingOptions {
  readonly intervalChoice: 'auto' | ReportInterval;
  readonly tableLayoutChoice: PivotTableLayoutMode;
  readonly groupBy: TransactionReportGroupBy;
  readonly accountBalanceGroupBy: AccountBalanceGroupBy;
  readonly investmentGroupBy: InvestmentPerformanceGroupBy;
  readonly hideTransactions: boolean;
  readonly detailLevel: ReportDetailLevel;
}

/** Active report chart, currency, totals, and zero-suppression presentation options. */
export interface ReportPresentationOptions {
  readonly chartType: ReportChartType;
  readonly showChart: boolean;
  readonly convertCurrency: boolean;
  readonly showRowTotals: boolean;
  readonly showColumnTotals: boolean;
  readonly includeUnused: boolean;
  readonly skipZero: boolean;
  readonly negateExpenses: boolean;
  readonly includeForecast: boolean;
  readonly includeSchedules: boolean;
  readonly includeActuals: boolean;
  readonly includeMovingAverage: boolean;
  readonly forecastHistoryDays: number;
}

export function defaultShowRowTotalsForKind(kind: ReportKind): boolean {
  return kind === 'income-expense';
}

export function isChartCapableReportKind(kind: ReportKind): boolean {
  return (
    kind === 'income-expense' ||
    kind === 'net-worth' ||
    kind === 'category-breakdown' ||
    kind === 'investment-worth' ||
    kind === 'forecast'
  );
}

export function canExportReportCsv(kind: ReportKind): boolean {
  return (
    kind === 'transactions' ||
    kind === 'tax-transactions' ||
    kind === 'cash-flow' ||
    kind === 'income-expense' ||
    kind === 'net-worth' ||
    kind === 'account-balances' ||
    kind === 'category-breakdown' ||
    kind === 'payee-summary' ||
    kind === 'tag-summary' ||
    kind === 'investment-performance' ||
    kind === 'forecast'
  );
}

export function defaultGroupingForKind(
  currentGroupBy: TransactionReportGroupBy = 'account',
  kind?: ReportKind,
): ReportGroupingOptions {
  return {
    intervalChoice: 'auto',
    tableLayoutChoice: 'auto',
    groupBy:
      kind === 'tax-transactions'
        ? currentGroupBy === 'payee'
          ? 'payee'
          : 'category'
        : currentGroupBy,
    accountBalanceGroupBy: 'type',
    investmentGroupBy: 'account',
    hideTransactions: false,
    detailLevel: 'all',
  };
}

export function defaultPresentationForKind(kind: ReportKind): ReportPresentationOptions {
  const isForecast = kind === 'forecast';
  return {
    chartType:
      kind === 'transactions' || kind === 'account-balances' ? 'none' : isForecast ? 'line' : 'bar',
    showChart: isChartCapableReportKind(kind),
    convertCurrency: true,
    showRowTotals: defaultShowRowTotalsForKind(kind),
    showColumnTotals: true,
    includeUnused: false,
    skipZero: false,
    negateExpenses: false,
    includeForecast: isForecast,
    includeSchedules: isForecast,
    includeActuals: true,
    includeMovingAverage: false,
    forecastHistoryDays: 90,
  };
}

export function groupingFromSavedReport(
  rep: SavedReportConfig,
  preserveLayoutChoice: boolean,
  prevTableLayout: PivotTableLayoutMode,
): ReportGroupingOptions {
  return {
    intervalChoice: rep.interval ?? 'auto',
    tableLayoutChoice: preserveLayoutChoice ? prevTableLayout : 'auto',
    groupBy: rep.groupBy ?? (rep.kind === 'tax-transactions' ? 'category' : 'account'),
    accountBalanceGroupBy: rep.accountBalanceGroupBy ?? 'type',
    investmentGroupBy: rep.investmentGroupBy ?? 'account',
    hideTransactions: Boolean(rep.hideTransactions),
    detailLevel: rep.detailLevel ?? (rep.hideTransactions ? 'groups' : 'all'),
  };
}

export function presentationFromSavedReport(rep: SavedReportConfig): ReportPresentationOptions {
  const isForecast = rep.kind === 'forecast';
  return {
    chartType:
      rep.chartType ??
      (isChartCapableReportKind(rep.kind) ? (isForecast ? 'line' : 'bar') : 'none'),
    showChart: rep.showChart ?? isChartCapableReportKind(rep.kind),
    convertCurrency: rep.convertCurrency ?? true,
    showRowTotals: rep.showRowTotals ?? defaultShowRowTotalsForKind(rep.kind),
    showColumnTotals: rep.showColumnTotals ?? true,
    includeUnused: rep.includeUnused ?? false,
    skipZero: rep.skipZero ?? false,
    negateExpenses: rep.negateExpenses ?? false,
    includeForecast: rep.includeForecast ?? isForecast,
    includeSchedules: rep.includeSchedules ?? (isForecast && !rep.includeMovingAverage),
    includeActuals: rep.includeActuals ?? true,
    includeMovingAverage: rep.includeMovingAverage ?? false,
    forecastHistoryDays: rep.forecastHistoryDays ?? 90,
  };
}

export function groupingFromDraft(
  draft: ReportConfigDraft,
  tableLayoutChoice: PivotTableLayoutMode,
): ReportGroupingOptions {
  return {
    intervalChoice: draft.interval,
    tableLayoutChoice,
    groupBy: draft.groupBy,
    accountBalanceGroupBy: draft.accountBalanceGroupBy,
    investmentGroupBy: draft.investmentGroupBy ?? 'account',
    hideTransactions: draft.hideTransactions,
    detailLevel: draft.detailLevel,
  };
}

export function presentationFromDraft(draft: ReportConfigDraft): ReportPresentationOptions {
  return {
    chartType: draft.chartType,
    showChart: draft.showChart,
    convertCurrency: draft.convertCurrency,
    showRowTotals: draft.showRowTotals,
    showColumnTotals: draft.showColumnTotals,
    includeUnused: draft.includeUnused,
    skipZero: draft.skipZero,
    negateExpenses: draft.negateExpenses,
    includeForecast: Boolean(draft.includeForecast),
    includeSchedules: Boolean(draft.includeSchedules),
    includeActuals: draft.includeActuals !== false,
    includeMovingAverage: Boolean(draft.includeMovingAverage),
    forecastHistoryDays: draft.forecastHistoryDays ?? 90,
  };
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
    (kind === 'transactions' ||
      kind === 'tax-transactions' ||
      kind === 'payee-summary' ||
      kind === 'tag-summary')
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
  readonly grouping: ReportGroupingOptions;
  readonly presentation: ReportPresentationOptions;
  readonly activeFilter: TransactionFilterSpec;
  readonly effectiveTransactionFilter: TransactionFilterSpec;
  readonly overrides?: Partial<ReportConfigDraft>;
}

export function buildReportConfigDraft(input: BuildReportConfigDraftInput): ReportConfigDraft {
  const { saved, overrides, grouping, presentation } = input;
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
    groupBy: overrides?.groupBy ?? grouping.groupBy,
    accountBalanceGroupBy: overrides?.accountBalanceGroupBy ?? grouping.accountBalanceGroupBy,
    investmentGroupBy: overrides?.investmentGroupBy ?? grouping.investmentGroupBy,
    hideTransactions: overrides?.hideTransactions ?? grouping.hideTransactions,
    detailLevel: overrides?.detailLevel ?? grouping.detailLevel,
    chartType: overrides?.chartType ?? presentation.chartType,
    showChart: overrides?.showChart ?? presentation.showChart,
    convertCurrency: overrides?.convertCurrency ?? presentation.convertCurrency,
    showRowTotals: overrides?.showRowTotals ?? presentation.showRowTotals,
    showColumnTotals: overrides?.showColumnTotals ?? presentation.showColumnTotals,
    includeUnused: overrides?.includeUnused ?? presentation.includeUnused,
    skipZero: overrides?.skipZero ?? presentation.skipZero,
    negateExpenses: overrides?.negateExpenses ?? presentation.negateExpenses,
    includeForecast: overrides?.includeForecast ?? presentation.includeForecast,
    includeSchedules: overrides?.includeSchedules ?? presentation.includeSchedules,
    includeActuals: overrides?.includeActuals ?? presentation.includeActuals,
    includeMovingAverage: overrides?.includeMovingAverage ?? presentation.includeMovingAverage,
    forecastHistoryDays: overrides?.forecastHistoryDays ?? presentation.forecastHistoryDays,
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
  const isPivotKind =
    draft.kind === 'income-expense' || draft.kind === 'net-worth' || draft.kind === 'forecast';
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
      groupBy:
        draft.kind === 'transactions'
          ? draft.groupBy
          : draft.kind === 'tax-transactions'
            ? draft.groupBy === 'payee'
              ? 'payee'
              : 'category'
            : undefined,
      accountBalanceGroupBy:
        draft.kind === 'account-balances' ? draft.accountBalanceGroupBy : undefined,
      investmentGroupBy:
        draft.kind === 'investment-performance'
          ? (draft.investmentGroupBy ?? 'account')
          : undefined,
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
      includeForecast: isPivotKind ? Boolean(draft.includeForecast) : undefined,
      includeSchedules: isPivotKind ? Boolean(draft.includeSchedules) : undefined,
      includeActuals: isPivotKind ? draft.includeActuals !== false : undefined,
      includeMovingAverage: isPivotKind ? Boolean(draft.includeMovingAverage) : undefined,
      forecastHistoryDays:
        isPivotKind && (draft.includeMovingAverage || (draft.forecastHistoryDays ?? 90) !== 90)
          ? (draft.forecastHistoryDays ?? 90)
          : undefined,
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

export function buildReportExportFilename(
  savedName: string | undefined,
  kind: ReportKind,
  endDate: IsoDate,
): string {
  const slug = (savedName ?? BUILTIN_REPORT_LABELS[kind])
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
  return `${slug || 'report'}-${endDate || 'export'}.csv`;
}

export function buildReportSummaryCsvText(params: {
  readonly state: LedgerState;
  readonly kind: ReportKind;
  readonly startDate: IsoDate;
  readonly endDate: IsoDate;
  readonly referenceDate: IsoDate;
  readonly interval: ReportInterval;
  readonly fiscalStartMonth: number;
  readonly filter?: TransactionFilterSpec;
  readonly tableLayout: 'pivot' | 'timeline';
  readonly grouping: ReportGroupingOptions;
  readonly presentation: ReportPresentationOptions;
}): string | null {
  return exportSummaryReportCsv({
    state: params.state,
    kind: params.kind,
    startDate: params.startDate,
    endDate: params.endDate,
    interval: params.interval,
    fiscalStartMonth: params.fiscalStartMonth,
    filter: params.filter,
    tableLayout: params.tableLayout,
    detailLevel: params.grouping.detailLevel,
    showRowTotals: params.presentation.showRowTotals,
    showColumnTotals: params.presentation.showColumnTotals,
    includeUnused: params.presentation.includeUnused,
    negateExpenses: params.presentation.negateExpenses,
    convertCurrency: params.presentation.convertCurrency,
    groupBy: params.grouping.groupBy,
    accountBalanceGroupBy: params.grouping.accountBalanceGroupBy,
    investmentGroupBy: params.grouping.investmentGroupBy,
    skipZero: params.presentation.skipZero,
    forecastStartDate: params.referenceDate || undefined,
    includeForecast: params.presentation.includeForecast,
    includeSchedules: params.presentation.includeSchedules,
    includeActuals: params.presentation.includeActuals,
    includeMovingAverage: params.presentation.includeMovingAverage,
    forecastHistoryDays: params.presentation.forecastHistoryDays,
  });
}
