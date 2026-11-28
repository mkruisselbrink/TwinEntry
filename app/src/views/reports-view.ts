// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Master-Detail Categorized Reports Hub (`<te-reports-view>`) with:
 * - Collapsible left catalog sidebar (instant search + Favorites & Saved + working groups),
 * - Uniform report header chrome (`Title`, `★ Favorite`, `Configure…`, `Save As…`, `CSV`, `Print / PDF`),
 * - Shared 8-dimension `TransactionFilterSpec` wired into summary & itemized reports,
 * - Full KMyMoney `<REPORTS>` persistence (`upsert-report` / `delete-report`),
 * - Quick time-range presets, Fiscal/Calendar Year stepper, and 1-click ledger drilldown.
 */

import '@twinentry/charts';
import {
  addDaysIso,
  addMonthsIso,
  compareIsoDates,
  computeCategoryBreakdown,
  computeIncomeExpenseByPeriod,
  computeNetWorthTimeline,
  computePayeeSummary,
  computeTagSummary,
  currencySpecForCommodity,
  endOfMonthIso,
  fiscalYearStartForDate,
  formatDecimal,
  getLedgerDateBounds,
  isCategoryAccountType,
  isEmptyTransactionFilter,
  parseIsoDateParts,
  resolveAutoReportInterval,
  startOfMonthIso,
  type IsoDate,
  type LedgerState,
  type ReportChartType,
  type ReportDetailLevel,
  type ReportInterval,
  type ReportKind,
  type SavedReportConfig,
  type TransactionFilterSpec,
  type TransactionReportGroupBy,
} from '@twinentry/core';
import { hydrateSavedReportConfig } from '@twinentry/kmy';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, html, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { emitLedgerCommand } from '../state/command-event.js';
import type { LedgerFilterSpec } from '../state/workspace-state.js';
import {
  renderCategoriesPanel,
  renderIncomeExpensePanel,
  renderInvestmentReportPanel,
  renderNetWorthPanel,
  renderPayeeSummaryPanel,
  renderTagSummaryPanel,
  type ReportPanelContext,
} from './reports/report-panels.js';
import './reports/te-budget-vs-actual-report.js';
import './reports/te-capital-gains-report.js';
import './reports/te-reconciliation-report.js';
import './reports/te-report-config-dialog.js';
import type { ReportConfigDraft } from './reports/te-report-config-dialog.js';
import { teReportsViewCss } from './reports/te-reports-view.css.js';
import './reports/te-transaction-report.js';
import type { TeTransactionReport } from './reports/te-transaction-report.js';

export interface ReconciliationReportTarget {
  readonly accountId: string;
  readonly statementDate: IsoDate;
  readonly seq: number;
}

export interface BudgetReportTarget {
  readonly budgetId: string;
  readonly seq: number;
}

export interface PendingReportFilterTarget {
  readonly filter: TransactionFilterSpec;
  readonly seq: number;
}

type RangePresetId =
  | 'this-month'
  | 'this-quarter'
  | 'ytd'
  | 'last-12m'
  | '3y'
  | '5y'
  | 'all-time'
  | 'year'
  | 'custom';

interface BuiltinReportItem {
  readonly id: ReportKind;
  readonly label: string;
  readonly group: string;
}

type CatalogGroupId =
  | 'income-expense'
  | 'net-worth'
  | 'transactions'
  | 'budgets'
  | 'investments';

const CATALOG_GROUPS: ReadonlyArray<{
  readonly id: CatalogGroupId;
  readonly title: string;
  readonly items: ReadonlyArray<BuiltinReportItem>;
}> = [
  {
    id: 'income-expense',
    title: 'Income & Expenses',
    items: [
      { id: 'income-expense', label: 'Income & Expenses', group: 'Income and Expenses' },
      { id: 'category-breakdown', label: 'Category Breakdown', group: 'Income and Expenses' },
    ],
  },
  {
    id: 'net-worth',
    title: 'Net Worth & Balances',
    items: [{ id: 'net-worth', label: 'Net Worth Over Time', group: 'Net Worth' }],
  },
  {
    id: 'transactions',
    title: 'Transactions & Audits',
    items: [
      { id: 'transactions', label: 'Itemized Transactions', group: 'Transactions' },
      { id: 'payee-summary', label: 'Transactions by Payee', group: 'Transactions' },
      { id: 'tag-summary', label: 'Transactions by Tag', group: 'Transactions' },
      { id: 'reconciliation', label: 'Reconciliations', group: 'Transactions' },
    ],
  },
  {
    id: 'budgets',
    title: 'Budgets',
    items: [{ id: 'budget-vs-actual', label: 'Budget vs. Actual', group: 'Budgeting' }],
  },
  {
    id: 'investments',
    title: 'Investments',
    items: [
      { id: 'investment-worth', label: 'Investment Performance', group: 'Investments' },
      { id: 'capital-gains', label: 'Capital Gains', group: 'Investments' },
    ],
  },
];

function catalogGroupForSavedReport(rep: SavedReportConfig): CatalogGroupId {
  const g = (rep.group ?? '').toLowerCase();
  if (g) {
    if (g.includes('budget')) return 'budgets';
    if (g.includes('investment') || g.includes('capital')) return 'investments';
    if (g.includes('net worth') || g.includes('balance') || g.includes('account')) {
      return 'net-worth';
    }
    if (
      g.includes('transaction') ||
      g.includes('tax') ||
      g.includes('audit') ||
      g.includes('payee') ||
      g.includes('tag') ||
      g.includes('reconcil')
    ) {
      return 'transactions';
    }
    if (g.includes('income') || g.includes('expense') || g.includes('cash flow')) {
      return 'income-expense';
    }
  }
  switch (rep.kind) {
    case 'net-worth':
      return 'net-worth';
    case 'budget-vs-actual':
      return 'budgets';
    case 'investment-worth':
    case 'capital-gains':
      return 'investments';
    case 'transactions':
    case 'payee-summary':
    case 'tag-summary':
    case 'reconciliation':
      return 'transactions';
    default:
      return 'income-expense';
  }
}

const BUILTIN_LABELS: Readonly<Record<ReportKind, string>> = {
  'income-expense': 'Income & Expenses',
  'net-worth': 'Net Worth Over Time',
  'category-breakdown': 'Category Breakdown',
  'payee-summary': 'Transactions by Payee',
  'tag-summary': 'Transactions by Tag',
  transactions: 'Itemized Transactions',
  'investment-worth': 'Investment Performance',
  'capital-gains': 'Capital Gains',
  'budget-vs-actual': 'Budget vs. Actual',
  reconciliation: 'Reconciliations',
};

const MONTH_SHORT_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const FISCAL_MONTH_STORAGE_KEY = 'te:fiscal-start-month';

function readInitialFiscalMonth(state?: LedgerState): number {
  const kvpMonth = Number(state?.fileMeta?.kmyMeta?.kvp?.['kmm-fiscal-year-month'] ?? '');
  if (Number.isInteger(kvpMonth) && kvpMonth >= 1 && kvpMonth <= 12) {
    return kvpMonth;
  }
  try {
    const saved = Number(localStorage.getItem(FISCAL_MONTH_STORAGE_KEY) ?? '');
    if (Number.isInteger(saved) && saved >= 1 && saved <= 12) {
      return saved;
    }
  } catch {
    // Ignore storage access errors
  }
  return 1;
}

function escapeCsvCell(raw: string): string {
  if (/[",\n\r]/.test(raw)) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

function downloadTextFile(filename: string, content: string, mime = 'text/csv;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

@customElement('te-reports-view')
export class TeReportsView extends LitElement {
  static styles = [teTokensCss, teReportsViewCss];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ type: String })
  public referenceDate: IsoDate = '';

  @property({ attribute: false })
  public reconciliationTarget?: ReconciliationReportTarget;

  @property({ attribute: false })
  public budgetTarget?: BudgetReportTarget;

  @property({ attribute: false })
  public pendingFilterTarget?: PendingReportFilterTarget;

  @state()
  private reportKind: ReportKind = 'income-expense';

  @state()
  private activeSavedReportId: string | null = null;

  @state()
  private catalogCollapsed = false;

  @state()
  private catalogQuery = '';

  @state()
  private activePreset: RangePresetId = 'ytd';

  @state()
  private selectedYearStart: number | null = null;

  @state()
  private fiscalStartMonth = 1;

  @state()
  private fiscalMonthInitialized = false;

  @state()
  private startDate: IsoDate = '';

  @state()
  private endDate: IsoDate = '';

  @state()
  private intervalChoice: 'auto' | ReportInterval = 'auto';

  @state()
  private activeFilter: TransactionFilterSpec = {};

  @state()
  private groupBy: TransactionReportGroupBy = 'account';

  @state()
  private detailLevel: ReportDetailLevel = 'all';

  @state()
  private chartType: ReportChartType = 'bar';

  @state()
  private showChart = true;

  @state()
  private convertCurrency = true;

  @state()
  private configDialogOpen = false;

  @state()
  private configDialogTab: 'layout' | 'filters' = 'layout';

  @state()
  private configDialogDraft?: ReportConfigDraft;

  private lastPendingFilterSeq = 0;

  protected willUpdate(changed: PropertyValues): void {
    if (changed.has('reconciliationTarget') && this.reconciliationTarget) {
      this.activeSavedReportId = null;
      this.reportKind = 'reconciliation';
    }
    if (changed.has('budgetTarget') && this.budgetTarget) {
      this.activeSavedReportId = null;
      this.reportKind = 'budget-vs-actual';
    }
    if (
      changed.has('pendingFilterTarget') &&
      this.pendingFilterTarget &&
      this.pendingFilterTarget.seq !== this.lastPendingFilterSeq
    ) {
      this.lastPendingFilterSeq = this.pendingFilterTarget.seq;
      const incoming = this.pendingFilterTarget.filter;
      this.activeSavedReportId = null;
      this.reportKind = 'transactions';
      this.activeFilter = { ...incoming };
      if (incoming.dateFrom || incoming.dateTo) {
        this.activePreset = 'custom';
        this.selectedYearStart = null;
        if (incoming.dateFrom) this.startDate = incoming.dateFrom;
        if (incoming.dateTo) this.endDate = incoming.dateTo;
      }
      this.openConfigDialog('layout', {
        name: 'Custom Transaction Report',
        kind: 'transactions',
        filter: this.effectiveTransactionFilter(),
      });
    }
    if (!this.fiscalMonthInitialized && this.ledgerState) {
      this.fiscalStartMonth = readInitialFiscalMonth(this.ledgerState);
      this.fiscalMonthInitialized = true;
    }
    if (
      this.referenceDate &&
      (!this.endDate || (changed.has('referenceDate') && this.activePreset === 'ytd'))
    ) {
      this.applyRangePreset('ytd');
    }
  }

  private getHydratedSavedReports(): SavedReportConfig[] {
    return Object.values(this.ledgerState?.reports ?? {}).map((r) =>
      hydrateSavedReportConfig(r)
    );
  }

  private get activeSavedReport(): SavedReportConfig | undefined {
    if (!this.activeSavedReportId) return undefined;
    const raw = this.ledgerState?.reports?.[this.activeSavedReportId];
    return raw ? hydrateSavedReportConfig(raw) : undefined;
  }

  private effectiveInterval(): ReportInterval {
    if (this.intervalChoice !== 'auto') {
      return this.intervalChoice;
    }
    return resolveAutoReportInterval(
      this.startDate,
      this.endDate,
      this.reportKind === 'net-worth' ? 'net-worth' : 'income-expense'
    );
  }

  private effectiveTransactionFilter(): TransactionFilterSpec {
    return {
      ...this.activeFilter,
      dateFrom: this.startDate || this.activeFilter.dateFrom,
      dateTo: this.endDate || this.activeFilter.dateTo,
    };
  }

  private hasNonDateFilters(): boolean {
    const { dateFrom: _df, dateTo: _dt, ...rest } = this.activeFilter;
    return !isEmptyTransactionFilter(rest);
  }

  private selectBuiltinReport(kind: ReportKind): void {
    this.activeSavedReportId = null;
    this.reportKind = kind;
    this.activeFilter = {};
    this.chartType = kind === 'transactions' ? 'none' : 'bar';
  }

  private normalizeSavedFilter(rep: SavedReportConfig): TransactionFilterSpec {
    const base: TransactionFilterSpec = { ...(rep.filter ?? {}) };
    const rawIds = [
      ...(base.accountIds ?? []),
      ...(rep.accountIds ?? []),
      ...(base.categoryIds ?? []),
      ...(rep.categoryIds ?? []),
    ];
    if (rawIds.length === 0) return base;

    const accounts = this.ledgerState?.accounts ?? {};
    const acctIds = new Set<string>();
    const catIds = new Set<string>();
    for (const id of rawIds) {
      const acct = accounts[id];
      if (!acct) continue;
      if (isCategoryAccountType(acct.type)) catIds.add(id);
      else acctIds.add(id);
    }
    return {
      ...base,
      accountIds: acctIds.size > 0 ? Array.from(acctIds) : undefined,
      categoryIds: catIds.size > 0 ? Array.from(catIds) : undefined,
    };
  }

  private applyDateLock(dateLock: string): boolean {
    const lock = dateLock.trim().toLowerCase();
    const ref = this.referenceDate;
    if (!ref || !lock || lock === 'userdefined') return false;

    switch (lock) {
      case 'alldates':
        this.applyRangePreset('all-time');
        return true;
      case 'untiltoday': {
        const bounds = getLedgerDateBounds(this.ledgerState, ref);
        this.activePreset = 'custom';
        this.selectedYearStart = null;
        this.startDate = bounds.earliestDate;
        this.endDate = ref;
        return true;
      }
      case 'yeartodate':
      case 'fiscalyeartodate':
        this.applyRangePreset('ytd');
        return true;
      case 'monthtodate':
      case 'fiscalmonthtodate':
        this.applyRangePreset('this-month');
        return true;
      case 'currentmonth': {
        const start = startOfMonthIso(ref);
        this.activePreset = 'custom';
        this.selectedYearStart = null;
        this.startDate = start;
        this.endDate = endOfMonthIso(start);
        return true;
      }
      case 'yeartomonth': {
        const prevMonthEnd = endOfMonthIso(addMonthsIso(startOfMonthIso(ref), -1, 1));
        this.activePreset = 'custom';
        this.selectedYearStart = null;
        this.startDate = fiscalYearStartForDate(ref, this.fiscalStartMonth);
        this.endDate = prevMonthEnd;
        return true;
      }
      case 'currentquarter':
        this.applyRangePreset('this-quarter');
        return true;
      case 'lastquarter': {
        const p = parseIsoDateParts(ref)!;
        const offsetFromFy = (p.month - this.fiscalStartMonth + 12) % 12;
        const qMod = offsetFromFy % 3;
        const thisQStart = addMonthsIso(startOfMonthIso(ref), -qMod, 1);
        const prevQStart = addMonthsIso(thisQStart, -3, 1);
        this.activePreset = 'custom';
        this.selectedYearStart = null;
        this.startDate = prevQStart;
        this.endDate = endOfMonthIso(addMonthsIso(prevQStart, 2, 1));
        return true;
      }
      case 'nextquarter': {
        const p = parseIsoDateParts(ref)!;
        const offsetFromFy = (p.month - this.fiscalStartMonth + 12) % 12;
        const qMod = offsetFromFy % 3;
        const thisQStart = addMonthsIso(startOfMonthIso(ref), -qMod, 1);
        const nextQStart = addMonthsIso(thisQStart, 3, 1);
        this.activePreset = 'custom';
        this.selectedYearStart = null;
        this.startDate = nextQStart;
        this.endDate = endOfMonthIso(addMonthsIso(nextQStart, 2, 1));
        return true;
      }
      case 'last12months':
        this.applyRangePreset('last-12m');
        return true;
      case 'last11months': {
        this.activePreset = 'custom';
        this.selectedYearStart = null;
        this.startDate = addMonthsIso(startOfMonthIso(ref), -10, 1);
        this.endDate = ref;
        return true;
      }
      case 'last7days': {
        this.activePreset = 'custom';
        this.selectedYearStart = null;
        this.startDate = addDaysIso(ref, -7);
        this.endDate = ref;
        return true;
      }
      case 'next7days': {
        this.activePreset = 'custom';
        this.selectedYearStart = null;
        this.startDate = ref;
        this.endDate = addDaysIso(ref, 7);
        return true;
      }
      case 'next30days': {
        this.activePreset = 'custom';
        this.selectedYearStart = null;
        this.startDate = ref;
        this.endDate = addDaysIso(ref, 30);
        return true;
      }
      case 'next3months': {
        this.activePreset = 'custom';
        this.selectedYearStart = null;
        this.startDate = ref;
        this.endDate = addMonthsIso(ref, 3);
        return true;
      }
      case 'next6months': {
        this.activePreset = 'custom';
        this.selectedYearStart = null;
        this.startDate = ref;
        this.endDate = addMonthsIso(ref, 6);
        return true;
      }
      case 'next12months': {
        this.activePreset = 'custom';
        this.selectedYearStart = null;
        this.startDate = ref;
        this.endDate = addMonthsIso(ref, 12);
        return true;
      }
      case 'next18months': {
        this.activePreset = 'custom';
        this.selectedYearStart = null;
        this.startDate = ref;
        this.endDate = addMonthsIso(ref, 18);
        return true;
      }
      case 'last3tonext3months': {
        this.activePreset = 'custom';
        this.selectedYearStart = null;
        this.startDate = addMonthsIso(ref, -3);
        this.endDate = addMonthsIso(ref, 3);
        return true;
      }
      case 'currentyear': {
        const y = parseIsoDateParts(ref)?.year;
        if (y) {
          this.activePreset = 'custom';
          this.selectedYearStart = null;
          this.startDate = `${String(y).padStart(4, '0')}-01-01`;
          this.endDate = `${String(y).padStart(4, '0')}-12-31`;
          return true;
        }
        return false;
      }
      case 'lastyear': {
        const y = parseIsoDateParts(ref)?.year;
        if (y) {
          this.activePreset = 'custom';
          this.selectedYearStart = null;
          this.startDate = `${String(y - 1).padStart(4, '0')}-01-01`;
          this.endDate = `${String(y - 1).padStart(4, '0')}-12-31`;
          return true;
        }
        return false;
      }
      case 'currentfiscalyear': {
        const fyStart = parseIsoDateParts(
          fiscalYearStartForDate(ref, this.fiscalStartMonth)
        )?.year;
        if (fyStart) {
          this.applyFiscalOrCalendarYear(fyStart);
          return true;
        }
        return false;
      }
      case 'lastfiscalyear': {
        const fyStart = parseIsoDateParts(
          fiscalYearStartForDate(ref, this.fiscalStartMonth)
        )?.year;
        if (fyStart) {
          this.applyFiscalOrCalendarYear(fyStart - 1);
          return true;
        }
        return false;
      }
      case 'lastmonth': {
        const prevStart = addMonthsIso(startOfMonthIso(ref), -1, 1);
        this.activePreset = 'custom';
        this.selectedYearStart = null;
        this.startDate = prevStart;
        this.endDate = endOfMonthIso(prevStart);
        return true;
      }
      case 'last3months': {
        this.activePreset = 'custom';
        this.selectedYearStart = null;
        this.startDate = addMonthsIso(ref, -3);
        this.endDate = ref;
        return true;
      }
      case 'last6months': {
        this.activePreset = 'custom';
        this.selectedYearStart = null;
        this.startDate = addMonthsIso(ref, -6);
        this.endDate = ref;
        return true;
      }
      case 'last30days': {
        this.activePreset = 'custom';
        this.selectedYearStart = null;
        this.startDate = addDaysIso(ref, -30);
        this.endDate = ref;
        return true;
      }
      case 'today': {
        this.activePreset = 'custom';
        this.selectedYearStart = null;
        this.startDate = ref;
        this.endDate = ref;
        return true;
      }
      default:
        return false;
    }
  }

  private selectSavedReport(rep: SavedReportConfig): void {
    const hydrated = hydrateSavedReportConfig(rep);
    this.activeSavedReportId = hydrated.id;
    this.reportKind = hydrated.kind;
    this.intervalChoice = hydrated.interval ?? 'auto';
    this.groupBy = hydrated.groupBy ?? 'account';
    this.detailLevel = hydrated.detailLevel ?? 'all';
    this.chartType = hydrated.chartType ?? (hydrated.kind === 'transactions' ? 'none' : 'bar');
    this.showChart = hydrated.showChart ?? hydrated.kind !== 'transactions';
    this.convertCurrency = hydrated.convertCurrency ?? true;
    this.activeFilter = this.normalizeSavedFilter(hydrated);

    const from = hydrated.filter?.dateFrom ?? hydrated.startDate;
    const to = hydrated.filter?.dateTo ?? hydrated.endDate;
    if (from || to) {
      this.activePreset = 'custom';
      this.selectedYearStart = null;
      const bounds = getLedgerDateBounds(this.ledgerState, this.referenceDate);
      this.startDate = from ?? bounds.earliestDate;
      this.endDate = to ?? bounds.latestDate;
    } else if (hydrated.dateLock && this.applyDateLock(hydrated.dateLock)) {
      // Resolved via KMyMoney datelock preset
    } else {
      this.applyRangePreset('ytd');
    }
  }

  private openConfigDialog(
    tab: 'layout' | 'filters',
    overrides?: Partial<ReportConfigDraft>,
    forceNew = false
  ): void {
    const saved = forceNew ? undefined : this.activeSavedReport;
    this.configDialogTab = tab;
    this.configDialogDraft = {
      id: saved?.id,
      name:
        overrides?.name ??
        (saved
          ? saved.name
          : `${BUILTIN_LABELS[this.reportKind]}`),
      comment: overrides?.comment ?? saved?.comment ?? '',
      kind: overrides?.kind ?? saved?.kind ?? this.reportKind,
      group: saved?.group,
      favorite: overrides?.favorite ?? saved?.favorite ?? false,
      interval: saved?.interval ?? this.effectiveInterval(),
      groupBy: overrides?.groupBy ?? saved?.groupBy ?? this.groupBy,
      detailLevel: saved?.detailLevel ?? this.detailLevel,
      chartType: saved?.chartType ?? this.chartType,
      showChart: saved?.showChart ?? this.showChart,
      convertCurrency: saved?.convertCurrency ?? this.convertCurrency,
      filter: overrides?.filter ?? this.effectiveTransactionFilter(),
      kmyMeta: saved?.kmyMeta,
    };
    this.configDialogOpen = true;
  }

  private handleApplyConfig(draft: ReportConfigDraft): void {
    this.reportKind = draft.kind;
    this.groupBy = draft.groupBy;
    this.detailLevel = draft.detailLevel;
    this.chartType = draft.chartType;
    this.showChart = draft.showChart;
    this.convertCurrency = draft.convertCurrency;
    this.intervalChoice = draft.interval;
    this.activeFilter = { ...draft.filter };
    if (draft.filter.dateFrom || draft.filter.dateTo) {
      this.activePreset = 'custom';
      this.selectedYearStart = null;
      if (draft.filter.dateFrom) this.startDate = draft.filter.dateFrom;
      if (draft.filter.dateTo) this.endDate = draft.filter.dateTo;
    }
  }

  private handleSaveConfig(draft: ReportConfigDraft, saveAsNew: boolean): void {
    this.handleApplyConfig(draft);
    const id = saveAsNew ? undefined : draft.id;
    const hasExplicitDates = Boolean(draft.filter.dateFrom || draft.filter.dateTo);
    const outcome = emitLedgerCommand(this, {
      type: 'upsert-report',
      report: {
        ...(id ? { id } : {}),
        name: draft.name,
        kind: draft.kind,
        group: draft.group,
        favorite: draft.favorite,
        dateLock: hasExplicitDates ? 'userdefined' : undefined,
        interval: draft.interval,
        startDate: draft.filter.dateFrom,
        endDate: draft.filter.dateTo,
        comment: draft.comment,
        groupBy: draft.kind === 'transactions' ? draft.groupBy : undefined,
        detailLevel: draft.detailLevel,
        chartType: draft.chartType,
        showChart: draft.showChart,
        convertCurrency: draft.convertCurrency,
        filter: isEmptyTransactionFilter(draft.filter) ? undefined : draft.filter,
        ...(id && draft.kmyMeta ? { kmyMeta: draft.kmyMeta } : {}),
      },
    });
    if (outcome?.ok) {
      const createdId = outcome.result?.createdIds.reportId ?? id;
      if (createdId) {
        this.activeSavedReportId = createdId;
      }
    }
  }

  private toggleFavoriteCurrent(): void {
    const saved = this.activeSavedReport;
    if (saved) {
      emitLedgerCommand(this, {
        type: 'upsert-report',
        report: {
          ...saved,
          favorite: !saved.favorite,
        },
      });
    } else {
      this.openConfigDialog('layout', { favorite: true }, true);
    }
  }

  private deleteSavedReport(rep: SavedReportConfig): void {
    if (this.activeSavedReportId === rep.id) {
      this.activeSavedReportId = null;
    }
    emitLedgerCommand(this, {
      type: 'delete-report',
      reportId: rep.id,
    });
  }

  private handleExportCsv(): void {
    const slug = (this.activeSavedReport?.name ?? BUILTIN_LABELS[this.reportKind])
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
    const filename = `${slug || 'report'}-${this.endDate || 'export'}.csv`;

    if (this.reportKind === 'transactions') {
      const el = this.renderRoot.querySelector<TeTransactionReport>('te-transaction-report');
      if (el) {
        downloadTextFile(filename, el.buildCsv());
        return;
      }
    }

    const lines: string[] = [];
    const f = this.hasNonDateFilters() ? this.activeFilter : undefined;
    if (this.reportKind === 'income-expense') {
      lines.push('Period,Start,End,Income,Expenses,Net Savings');
      for (const r of computeIncomeExpenseByPeriod(
        this.ledgerState,
        this.startDate,
        this.endDate,
        this.effectiveInterval(),
        this.fiscalStartMonth,
        f
      )) {
        lines.push(
          [
            escapeCsvCell(r.label),
            r.startDate,
            r.endDate,
            formatDecimal(r.income, 2),
            formatDecimal(r.expense, 2),
            formatDecimal(r.netSavings, 2),
          ].join(',')
        );
      }
    } else if (this.reportKind === 'net-worth') {
      lines.push('Period,As Of,Assets,Liabilities,Net Worth');
      for (const p of computeNetWorthTimeline(
        this.ledgerState,
        this.startDate,
        this.endDate,
        this.effectiveInterval(),
        this.fiscalStartMonth,
        f
      )) {
        lines.push(
          [
            escapeCsvCell(p.label),
            p.asOfDate,
            formatDecimal(p.assets, 2),
            formatDecimal(p.liabilities, 2),
            formatDecimal(p.netWorth, 2),
          ].join(',')
        );
      }
    } else if (this.reportKind === 'category-breakdown') {
      lines.push('Category,Type,Transactions,Total');
      for (const r of computeCategoryBreakdown(
        this.ledgerState,
        this.startDate,
        this.endDate,
        f
      ).rows) {
        lines.push(
          [
            escapeCsvCell(r.categoryPath),
            r.group,
            String(r.transactionCount),
            formatDecimal(r.total, 2),
          ].join(',')
        );
      }
    } else if (this.reportKind === 'payee-summary') {
      lines.push('Payee,Transactions,Net');
      for (const r of computePayeeSummary(this.ledgerState, this.startDate, this.endDate, f)) {
        lines.push(
          [escapeCsvCell(r.name), String(r.transactionCount), formatDecimal(r.netOutflow, 2)].join(
            ','
          )
        );
      }
    } else if (this.reportKind === 'tag-summary') {
      lines.push('Tag,Transactions,Net');
      for (const r of computeTagSummary(this.ledgerState, this.startDate, this.endDate, f)) {
        lines.push(
          [escapeCsvCell(r.name), String(r.transactionCount), formatDecimal(r.netOutflow, 2)].join(
            ','
          )
        );
      }
    }

    if (lines.length > 0) {
      downloadTextFile(filename, `${lines.join('\n')}\n`);
    }
  }

  private getAvailableYearStarts(): number[] {
    const bounds = getLedgerDateBounds(this.ledgerState, this.referenceDate);
    const earliestFy = parseIsoDateParts(
      fiscalYearStartForDate(bounds.earliestDate, this.fiscalStartMonth)
    );
    const latestFy = parseIsoDateParts(
      fiscalYearStartForDate(bounds.latestDate, this.fiscalStartMonth)
    );
    const minY = earliestFy?.year ?? 2026;
    const maxY = latestFy?.year ?? minY;
    const years: number[] = [];
    for (let y = maxY; y >= minY; y--) {
      years.push(y);
    }
    return years;
  }

  private applyFiscalOrCalendarYear(startYear: number): void {
    const mStr = String(this.fiscalStartMonth).padStart(2, '0');
    const fyStart = `${String(startYear).padStart(4, '0')}-${mStr}-01`;
    const fyFullEnd = endOfMonthIso(addMonthsIso(fyStart, 11, 1));
    const clippedEnd =
      compareIsoDates(fyStart, this.referenceDate) <= 0 &&
      compareIsoDates(this.referenceDate, fyFullEnd) < 0
        ? this.referenceDate
        : fyFullEnd;

    this.activePreset = 'year';
    this.selectedYearStart = startYear;
    this.startDate = fyStart;
    this.endDate = clippedEnd;
  }

  private stepYear(delta: -1 | 1): void {
    const years = this.getAvailableYearStarts();
    if (years.length === 0) return;

    const currentRefStart =
      this.selectedYearStart ??
      parseIsoDateParts(
        fiscalYearStartForDate(this.endDate || this.referenceDate, this.fiscalStartMonth)
      )?.year ??
      years[0];

    const targetYear = currentRefStart + delta;
    const minY = years[years.length - 1];
    const maxY = years[0];
    const clamped = Math.min(maxY, Math.max(minY, targetYear));
    this.applyFiscalOrCalendarYear(clamped);
  }

  private applyRangePreset(preset: Exclude<RangePresetId, 'year' | 'custom'>): void {
    const ref = this.referenceDate;
    if (!ref) return;
    this.activePreset = preset;
    this.selectedYearStart = null;

    switch (preset) {
      case 'this-month': {
        this.startDate = startOfMonthIso(ref);
        this.endDate = ref;
        break;
      }
      case 'this-quarter': {
        const p = parseIsoDateParts(ref)!;
        const offsetFromFy = (p.month - this.fiscalStartMonth + 12) % 12;
        const qMod = offsetFromFy % 3;
        this.startDate = addMonthsIso(startOfMonthIso(ref), -qMod, 1);
        this.endDate = ref;
        break;
      }
      case 'ytd': {
        this.startDate = fiscalYearStartForDate(ref, this.fiscalStartMonth);
        this.endDate = ref;
        break;
      }
      case 'last-12m': {
        this.startDate = addMonthsIso(startOfMonthIso(ref), -11, 1);
        this.endDate = ref;
        break;
      }
      case '3y': {
        this.startDate = addMonthsIso(startOfMonthIso(ref), -35, 1);
        this.endDate = ref;
        break;
      }
      case '5y': {
        this.startDate = addMonthsIso(startOfMonthIso(ref), -59, 1);
        this.endDate = ref;
        break;
      }
      case 'all-time': {
        const bounds = getLedgerDateBounds(this.ledgerState, ref);
        this.startDate = bounds.earliestDate;
        this.endDate = bounds.latestDate;
        break;
      }
    }
  }

  private formatYearOptionLabel(startYear: number): string {
    if (this.fiscalStartMonth === 1) {
      return `${startYear}`;
    }
    const endYear = startYear + 1;
    const startM = MONTH_SHORT_NAMES[this.fiscalStartMonth - 1];
    const endM = MONTH_SHORT_NAMES[(this.fiscalStartMonth + 10) % 12];
    return `FY ${startYear}–${String(endYear % 100).padStart(2, '0')} (${startM} ${startYear} – ${endM} ${endYear})`;
  }

  private emitDrilldown(filter: LedgerFilterSpec): void {
    this.dispatchEvent(
      new CustomEvent<LedgerFilterSpec>('report-drilldown', {
        detail: { ...filter, globalAllAccounts: true },
        bubbles: true,
        composed: true,
      })
    );
  }

  private buildPanelContext(baseCcy: string): ReportPanelContext {
    return {
      ledgerState: this.ledgerState,
      startDate: this.startDate,
      endDate: this.endDate,
      interval: this.effectiveInterval(),
      fiscalStartMonth: this.fiscalStartMonth,
      baseCcy,
      baseSpec: currencySpecForCommodity(this.ledgerState, baseCcy),
      filter: this.hasNonDateFilters() ? this.activeFilter : undefined,
      chartType: this.chartType,
      onDrilldown: (filter) => this.emitDrilldown(filter),
    };
  }

  private renderSavedReportItem(rep: SavedReportConfig, testIdPrefix: string) {
    return html`
      <div class="cat-item-row">
        <button
          type="button"
          class="cat-item ${this.activeSavedReportId === rep.id ? 'active' : ''}"
          data-testid="${testIdPrefix}-${rep.id}"
          title=${rep.comment || rep.name}
          @click=${() => this.selectSavedReport(rep)}
        >
          <span class="cat-item-label">
            ${rep.favorite ? '★ ' : ''}${rep.name}
          </span>
          <span class="cat-saved-pill">Saved</span>
        </button>
        <button
          type="button"
          class="cat-del-btn"
          title="Delete saved report"
          aria-label="Delete ${rep.name}"
          @click=${() => this.deleteSavedReport(rep)}
        >
          ×
        </button>
      </div>
    `;
  }

  private renderCatalogSidebar() {
    const q = this.catalogQuery.trim().toLowerCase();
    const allSaved = this.getHydratedSavedReports()
      .filter(
        (r) =>
          !q ||
          r.name.toLowerCase().includes(q) ||
          (r.comment ?? '').toLowerCase().includes(q) ||
          (r.group ?? '').toLowerCase().includes(q)
      )
      .sort((a, b) => a.name.localeCompare(b.name));

    const favoriteReports = allSaved.filter((r) => Boolean(r.favorite));
    const savedByGroup = new Map<CatalogGroupId, SavedReportConfig[]>();
    for (const rep of allSaved) {
      const grpId = catalogGroupForSavedReport(rep);
      const list = savedByGroup.get(grpId) ?? [];
      list.push(rep);
      savedByGroup.set(grpId, list);
    }

    return html`
      <aside
        class="catalog ${this.catalogCollapsed ? 'collapsed' : ''}"
        aria-label="Reports catalog"
        data-testid="reports-catalog"
      >
        <div class="catalog-head">
          <input
            type="search"
            class="te-input"
            data-testid="reports-catalog-search"
            aria-label="Search reports"
            placeholder="Search reports…"
            .value=${this.catalogQuery}
            @input=${(e: Event) => {
              this.catalogQuery = (e.currentTarget as HTMLInputElement).value;
            }}
          />
        </div>
        <div class="catalog-scroll">
          <div data-testid="catalog-group-favorites">
            <div class="cat-group-title">★ Favorites</div>
            <div class="cat-list">
              ${favoriteReports.length === 0
                ? html`<div class="cat-empty">
                    Star a report to pin it here.
                  </div>`
                : favoriteReports.map((rep) => this.renderSavedReportItem(rep, 'fav-report'))}
            </div>
          </div>

          ${CATALOG_GROUPS.map((grp) => {
            const visibleBuiltins = grp.items.filter(
              (item) =>
                !q ||
                item.label.toLowerCase().includes(q) ||
                grp.title.toLowerCase().includes(q)
            );
            const groupSaved = savedByGroup.get(grp.id) ?? [];
            if (visibleBuiltins.length === 0 && groupSaved.length === 0) return nothing;
            return html`
              <div data-testid="catalog-group-${grp.id}">
                <div class="cat-group-title">${grp.title}</div>
                <div class="cat-list">
                  ${visibleBuiltins.map(
                    (item) => html`
                      <button
                        type="button"
                        class="cat-item ${!this.activeSavedReportId && this.reportKind === item.id
                          ? 'active'
                          : ''}"
                        data-testid="report-tab-${item.id}"
                        @click=${() => this.selectBuiltinReport(item.id)}
                      >
                        <span class="cat-item-label">${item.label}</span>
                      </button>
                    `
                  )}
                  ${groupSaved.map((rep) => this.renderSavedReportItem(rep, 'saved-report'))}
                </div>
              </div>
            `;
          })}
        </div>
      </aside>
    `;
  }

  protected render() {
    if (!this.ledgerState) return nothing;
    const baseCcy = this.ledgerState.fileMeta.baseCurrencyId;
    const saved = this.activeSavedReport;
    const headerTitle = saved ? saved.name : BUILTIN_LABELS[this.reportKind];
    const headerSubtitle = saved?.comment ?? '';
    const isFav = Boolean(saved?.favorite);
    const hasFilters = this.hasNonDateFilters();
    const canExportCsv =
      this.reportKind === 'transactions' ||
      this.reportKind === 'income-expense' ||
      this.reportKind === 'net-worth' ||
      this.reportKind === 'category-breakdown' ||
      this.reportKind === 'payee-summary' ||
      this.reportKind === 'tag-summary';

    const rangePresets: ReadonlyArray<{
      id: Exclude<RangePresetId, 'year' | 'custom'>;
      label: string;
    }> = [
      { id: 'this-month', label: 'This Month' },
      { id: 'this-quarter', label: 'This Quarter' },
      { id: 'ytd', label: this.fiscalStartMonth === 1 ? 'YTD' : 'FYTD' },
      { id: 'last-12m', label: 'Last 12M' },
      { id: '3y', label: '3Y' },
      { id: '5y', label: '5Y' },
      { id: 'all-time', label: 'All Time' },
    ];

    const availableYears = this.getAvailableYearStarts();
    const minYear = availableYears[availableYears.length - 1] ?? 2026;
    const maxYear = availableYears[0] ?? 2026;
    const currentEffectiveYear =
      this.selectedYearStart ??
      parseIsoDateParts(
        fiscalYearStartForDate(this.endDate || this.referenceDate, this.fiscalStartMonth)
      )?.year ??
      maxYear;
    const resolvedInterval = this.effectiveInterval();
    const resolvedIntervalName =
      resolvedInterval === 'year'
        ? 'Yearly'
        : resolvedInterval === 'quarter'
          ? 'Quarterly'
          : 'Monthly';
    const showsPeriodInterval =
      this.reportKind === 'income-expense' || this.reportKind === 'net-worth';

    return html`
      <div class="hub-shell" data-doc-region="reports-workspace">
        ${this.renderCatalogSidebar()}

        <div class="canvas">
          <div class="wrap">
            <header class="report-header" data-testid="report-header">
              <div class="report-title-group">
                <button
                  type="button"
                  class="te-btn te-btn-sm catalog-toggle-btn"
                  title=${this.catalogCollapsed ? 'Show reports catalog' : 'Hide reports catalog'}
                  aria-label="Toggle reports catalog"
                  @click=${() => {
                    this.catalogCollapsed = !this.catalogCollapsed;
                  }}
                >
                  ☰
                </button>
                <div class="report-title-text">
                  <h2 data-testid="report-active-title">${headerTitle}</h2>
                  ${headerSubtitle
                    ? html`<span class="report-subtitle">${headerSubtitle}</span>`
                    : nothing}
                </div>
                ${hasFilters
                  ? html`
                      <span class="filter-pill" data-testid="report-active-filter-pill">
                        Filtered
                        <button
                          type="button"
                          title="Clear report filters"
                          aria-label="Clear report filters"
                          @click=${() => {
                            this.activeFilter = {};
                          }}
                        >
                          ×
                        </button>
                      </span>
                    `
                  : nothing}
              </div>

              <div class="report-actions">
                <button
                  type="button"
                  class="te-btn te-btn-sm"
                  data-testid="report-favorite-btn"
                  title=${isFav ? 'Unpin favorite' : 'Pin to Favorites & Saved'}
                  @click=${() => this.toggleFavoriteCurrent()}
                >
                  ${isFav ? '★ Favorited' : '☆ Favorite'}
                </button>
                <button
                  type="button"
                  class="te-btn te-btn-sm"
                  data-testid="report-configure-btn"
                  @click=${() => this.openConfigDialog('filters')}
                >
                  Configure…
                </button>
                <button
                  type="button"
                  class="te-btn te-btn-sm"
                  data-testid="report-save-as-btn"
                  @click=${() => this.openConfigDialog('layout', undefined, true)}
                >
                  Save As…
                </button>
                ${canExportCsv
                  ? html`<button
                      type="button"
                      class="te-btn te-btn-sm"
                      data-testid="report-export-csv-btn"
                      @click=${() => this.handleExportCsv()}
                    >
                      CSV
                    </button>`
                  : nothing}
                <button
                  type="button"
                  class="te-btn te-btn-sm"
                  data-testid="report-print-btn"
                  @click=${() => window.print()}
                >
                  Print / PDF
                </button>
              </div>
            </header>

            ${this.reportKind !== 'reconciliation' && this.reportKind !== 'budget-vs-actual'
              ? html`
                  <div class="period-panel">
                    <div class="period-row">
                      <div class="quick-pills" role="group" aria-label="Quick date range presets">
                        ${rangePresets.map(
                          (rp) => html`
                            <button
                              type="button"
                              class="te-btn te-btn-sm ${this.activePreset === rp.id
                                ? 'te-btn-primary'
                                : ''}"
                              data-testid="report-range-${rp.id}"
                              @click=${() => this.applyRangePreset(rp.id)}
                            >
                              ${rp.label}
                            </button>
                          `
                        )}
                      </div>

                      <div class="year-stepper">
                        <button
                          type="button"
                          class="te-btn te-btn-sm"
                          data-testid="report-prev-year-btn"
                          aria-label="Previous year"
                          title="Previous year"
                          ?disabled=${currentEffectiveYear <= minYear &&
                          this.activePreset === 'year'}
                          @click=${() => this.stepYear(-1)}
                        >
                          ‹
                        </button>
                        <select
                          class="te-select"
                          aria-label="Select specific year or fiscal year"
                          data-testid="report-year-select"
                          .value=${this.activePreset === 'year' && this.selectedYearStart !== null
                            ? String(this.selectedYearStart)
                            : ''}
                          @change=${(e: Event) => {
                            const val = Number((e.currentTarget as HTMLSelectElement).value);
                            if (Number.isInteger(val) && val > 0) {
                              this.applyFiscalOrCalendarYear(val);
                            }
                          }}
                        >
                          <option
                            value=""
                            ?selected=${this.activePreset !== 'year' ||
                            this.selectedYearStart === null}
                          >
                            ${this.fiscalStartMonth === 1 ? 'Pick Year…' : 'Pick Fiscal Year…'}
                          </option>
                          ${availableYears.map(
                            (y) =>
                              html`<option
                                value=${String(y)}
                                ?selected=${this.activePreset === 'year' &&
                                this.selectedYearStart === y}
                              >
                                ${this.formatYearOptionLabel(y)}
                              </option>`
                          )}
                        </select>
                        <button
                          type="button"
                          class="te-btn te-btn-sm"
                          data-testid="report-next-year-btn"
                          aria-label="Next year"
                          title="Next year"
                          ?disabled=${currentEffectiveYear >= maxYear &&
                          this.activePreset === 'year'}
                          @click=${() => this.stepYear(1)}
                        >
                          ›
                        </button>

                        <span class="divider" aria-hidden="true"></span>

                        <label
                          style="display:inline-flex;align-items:center;gap:4px;color:var(--_te-text-muted)"
                        >
                          Year Starts:
                          <select
                            class="te-select"
                            aria-label="Fiscal year start month"
                            data-testid="report-fy-month-select"
                            .value=${String(this.fiscalStartMonth)}
                            @change=${(e: Event) => {
                              const nextMonth =
                                Number((e.currentTarget as HTMLSelectElement).value) || 1;
                              this.fiscalStartMonth = nextMonth;
                              try {
                                localStorage.setItem(FISCAL_MONTH_STORAGE_KEY, String(nextMonth));
                              } catch {
                                // Ignore storage write errors
                              }
                              if (
                                this.activePreset === 'year' &&
                                this.selectedYearStart !== null
                              ) {
                                this.applyFiscalOrCalendarYear(this.selectedYearStart);
                              } else if (
                                this.activePreset === 'ytd' ||
                                this.activePreset === 'this-quarter'
                              ) {
                                this.applyRangePreset(this.activePreset);
                              }
                            }}
                          >
                            ${MONTH_SHORT_NAMES.map(
                              (name, idx) =>
                                html`<option
                                  value=${String(idx + 1)}
                                  ?selected=${this.fiscalStartMonth === idx + 1}
                                >
                                  ${idx === 0 ? 'Jan (Calendar)' : `${name} (Fiscal)`}
                                </option>`
                            )}
                          </select>
                        </label>
                      </div>
                    </div>

                    <div class="period-row">
                      <div class="custom-dates">
                        <label>
                          From:
                          <input
                            type="date"
                            class="te-input"
                            .value=${this.startDate}
                            @input=${(e: Event) => {
                              this.activePreset = 'custom';
                              this.selectedYearStart = null;
                              this.startDate = (e.currentTarget as HTMLInputElement).value;
                            }}
                          />
                        </label>
                        <label>
                          To:
                          <input
                            type="date"
                            class="te-input"
                            .value=${this.endDate}
                            @input=${(e: Event) => {
                              this.activePreset = 'custom';
                              this.selectedYearStart = null;
                              this.endDate = (e.currentTarget as HTMLInputElement).value;
                            }}
                          />
                        </label>
                      </div>

                      ${showsPeriodInterval
                        ? html`<label
                            style="display:inline-flex;align-items:center;gap:5px;color:var(--_te-text-muted)"
                          >
                            Interval:
                            <select
                              class="te-select"
                              aria-label="Report bucketing interval"
                              data-testid="report-interval-select"
                              .value=${this.intervalChoice}
                              @change=${(e: Event) => {
                                this.intervalChoice = (e.currentTarget as HTMLSelectElement)
                                  .value as 'auto' | ReportInterval;
                              }}
                            >
                              <option value="auto" ?selected=${this.intervalChoice === 'auto'}>
                                Auto (${resolvedIntervalName})
                              </option>
                              <option value="month" ?selected=${this.intervalChoice === 'month'}>
                                Monthly
                              </option>
                              <option
                                value="quarter"
                                ?selected=${this.intervalChoice === 'quarter'}
                              >
                                Quarterly
                              </option>
                              <option value="year" ?selected=${this.intervalChoice === 'year'}>
                                Yearly
                              </option>
                            </select>
                          </label>`
                        : nothing}
                    </div>
                  </div>
                `
              : nothing}

            ${this.reportKind === 'transactions'
              ? html`
                  <te-transaction-report
                    .ledgerState=${this.ledgerState}
                    .filter=${this.effectiveTransactionFilter()}
                    .groupBy=${this.groupBy}
                    .detailLevel=${this.detailLevel}
                    @group-by-change=${(
                      e: CustomEvent<{ groupBy: TransactionReportGroupBy }>
                    ) => {
                      this.groupBy = e.detail.groupBy;
                    }}
                  ></te-transaction-report>
                `
              : this.reportKind === 'reconciliation'
                ? html`
                    <te-reconciliation-report
                      .ledgerState=${this.ledgerState}
                      .initialAccountId=${this.reconciliationTarget?.accountId ?? ''}
                      .initialStatementDate=${this.reconciliationTarget?.statementDate ?? ''}
                      .targetSeq=${this.reconciliationTarget?.seq ?? 0}
                    ></te-reconciliation-report>
                  `
                : this.reportKind === 'budget-vs-actual'
                  ? html`
                      <te-budget-vs-actual-report
                        .ledgerState=${this.ledgerState}
                        .referenceDate=${this.referenceDate}
                        .initialBudgetId=${saved?.budgetId ?? this.budgetTarget?.budgetId ?? ''}
                        .targetSeq=${this.budgetTarget?.seq ?? 0}
                      ></te-budget-vs-actual-report>
                    `
                  : this.reportKind === 'capital-gains'
                    ? html`
                        <te-capital-gains-report
                          .ledgerState=${this.ledgerState}
                          startDate=${this.startDate}
                          endDate=${this.endDate}
                        ></te-capital-gains-report>
                      `
                    : (() => {
                        const ctx = this.buildPanelContext(baseCcy);
                        switch (this.reportKind) {
                          case 'income-expense':
                            return renderIncomeExpensePanel(ctx);
                          case 'net-worth':
                            return renderNetWorthPanel(ctx);
                          case 'category-breakdown':
                            return renderCategoriesPanel(ctx);
                          case 'payee-summary':
                            return renderPayeeSummaryPanel(ctx);
                          case 'tag-summary':
                            return renderTagSummaryPanel(ctx);
                          default:
                            return renderInvestmentReportPanel(ctx);
                        }
                      })()}
          </div>
        </div>
      </div>

      <te-report-config-dialog
        .open=${this.configDialogOpen}
        .ledgerState=${this.ledgerState}
        .referenceDate=${this.referenceDate}
        .initialDraft=${this.configDialogDraft}
        .initialTab=${this.configDialogTab}
        @close-report-config=${() => {
          this.configDialogOpen = false;
        }}
        @apply-report-config=${(e: CustomEvent<{ draft: ReportConfigDraft }>) => {
          this.handleApplyConfig(e.detail.draft);
        }}
        @save-report-config=${(
          e: CustomEvent<{ draft: ReportConfigDraft; saveAsNew: boolean }>
        ) => {
          this.handleSaveConfig(e.detail.draft, e.detail.saveAsNew);
        }}
      ></te-report-config-dialog>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-reports-view': TeReportsView;
  }
}
