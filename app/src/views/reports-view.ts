// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Master-Detail Categorized Reports Hub (`<te-reports-view>`) orchestrating
 * `<te-reports-catalog>`, `<te-report-period-bar>`, `<te-report-config-dialog>`,
 * `<te-transaction-report>`, `<te-account-balances-report>`, and the 2D Pivot /
 * Timeline summary & specialized report panels.
 */

import '@twinentry/charts';
import {
  buildPeriodBuckets,
  currencySpecForCommodity,
  exportSummaryReportCsv as buildSummaryReportCsv,
  getAvailableFiscalYearStarts,
  getLedgerDateBounds,
  isEmptyTransactionFilter,
  parseIsoDateParts,
  resolveAutoReportInterval,
  resolveEffectivePivotLayout,
  resolveFiscalOrCalendarYearRange,
  resolveKmyDateLock,
  resolveReportRangePreset,
  type AccountBalanceGroupBy,
  type IsoDate,
  type LedgerState,
  type PivotTableLayoutMode,
  type ReportChartType,
  type ReportDetailLevel,
  type ReportInterval,
  type ReportKind,
  type ReportRangePresetId,
  type ResolvedReportDateRange,
  type SavedReportConfig,
  type TransactionFilterSpec,
  type TransactionReportGroupBy,
} from '@twinentry/core';
import { hydrateSavedReportConfig } from '@twinentry/kmy';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, html, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { downloadTextFile } from 'stagebus/utils';
import { emitLedgerCommand } from '../state/command-event.js';
import type { LedgerFilterSpec } from '../state/workspace-state.js';
import type { ReportPanelContext } from './reports/report-panels.js';
import { renderReportCanvasBody } from './reports/reports-body.js';
import { renderReportsHeader, renderReportsPeriodBar } from './reports/reports-header.js';
import {
  PRESET_TO_DATELOCK,
  buildReportConfigDraft,
  buildUpsertReportCommand,
  canExportReportCsv,
  defaultShowRowTotalsForKind,
  hasMeaningfulNonDateFilter,
  isChartCapableReportKind,
  normalizeSavedReportFilter,
  persistFiscalMonth,
  readInitialFiscalMonth,
} from './reports/reports-view-helpers.js';
import './reports/te-report-config-dialog.js';
import type { ReportConfigDraft } from './reports/te-report-config-dialog.js';
import './reports/te-reports-catalog.js';
import { BUILTIN_REPORT_LABELS } from './reports/te-reports-catalog.js';
import { teReportsViewCss } from './reports/te-reports-view.css.js';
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

/**
 * Master-detail Reports Hub workspace view (`<te-reports-view>`).
 *
 * @fires jump-to-transaction - Bubbled from `<te-transaction-report>` when jumping to a transaction in its account ledger.
 * @fires filter-account-reconciliation - Bubbled from `<te-reconciliation-report>` when filtering an account ledger by reconciliation statement.
 */
@customElement('te-reports-view')
export class TeReportsView extends LitElement {
  static styles = [teTokensCss, teReportsViewCss];

  @property({ attribute: false }) public ledgerState!: LedgerState;
  @property({ type: String }) public referenceDate: IsoDate = '';
  @property({ attribute: false }) public reconciliationTarget?: ReconciliationReportTarget;
  @property({ attribute: false }) public budgetTarget?: BudgetReportTarget;
  @property({ attribute: false }) public pendingFilterTarget?: PendingReportFilterTarget;

  @state() private reportKind: ReportKind = 'income-expense';
  @state() private activeSavedReportId: string | null = null;
  @state() private catalogCollapsed = false;
  @state() private activePreset: ReportRangePresetId = 'ytd';
  @state() private activeDateLock: string | undefined = 'yeartodate';
  @state() private selectedYearStart: number | null = null;
  @state() private fiscalStartMonth = 1;
  @state() private fiscalMonthInitialized = false;
  private rangeInitialized = false;
  @state() private openEndedStart = false;
  @state() private openEndedEnd = false;
  @state() private startDate: IsoDate = '';
  @state() private endDate: IsoDate = '';
  @state() private intervalChoice: 'auto' | ReportInterval = 'auto';
  @state() private tableLayoutChoice: PivotTableLayoutMode = 'auto';
  @state() private activeFilter: TransactionFilterSpec = {};
  @state() private groupBy: TransactionReportGroupBy = 'account';
  @state() private accountBalanceGroupBy: AccountBalanceGroupBy = 'type';
  @state() private hideTransactions = false;
  @state() private detailLevel: ReportDetailLevel = 'all';
  @state() private chartType: ReportChartType = 'bar';
  @state() private showChart = true;
  @state() private convertCurrency = true;
  @state() private showRowTotals = true;
  @state() private showColumnTotals = true;
  @state() private includeUnused = false;
  @state() private skipZero = false;
  @state() private negateExpenses = false;
  @state() private configDialogOpen = false;
  @state() private configDialogTab: 'layout' | 'filters' = 'layout';
  @state() private configDialogDraft?: ReportConfigDraft;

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
      this.openEndedStart = false;
      this.openEndedEnd = false;
      if (incoming.dateFrom || incoming.dateTo) {
        this.activePreset = 'custom';
        this.activeDateLock = 'userdefined';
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
    if (changed.has('ledgerState') && this.activeSavedReportId) {
      const prevState = changed.get('ledgerState') as LedgerState | undefined;
      const nextRep = this.ledgerState?.reports?.[this.activeSavedReportId];
      if (!nextRep) {
        this.activeSavedReportId = null;
      } else if (
        prevState?.reports?.[this.activeSavedReportId] &&
        prevState.reports[this.activeSavedReportId] !== nextRep
      ) {
        this.selectSavedReport(nextRep, true);
      }
    }
    if (!this.fiscalMonthInitialized && this.ledgerState) {
      this.fiscalStartMonth = readInitialFiscalMonth(this.ledgerState);
      this.fiscalMonthInitialized = true;
    }
    if (
      this.referenceDate &&
      (!this.rangeInitialized || (changed.has('referenceDate') && this.activePreset === 'ytd'))
    ) {
      this.rangeInitialized = true;
      this.applyRange(
        resolveReportRangePreset(
          'ytd',
          this.referenceDate,
          this.fiscalStartMonth,
          getLedgerDateBounds(this.ledgerState, this.referenceDate),
        ),
      );
    }
  }

  private applyRange(range: ResolvedReportDateRange, explicitDateLock?: string): void {
    this.startDate = range.startDate;
    this.endDate = range.endDate;
    this.activePreset = range.preset;
    this.activeDateLock =
      explicitDateLock ??
      (range.preset !== 'custom' ? PRESET_TO_DATELOCK[range.preset] : 'userdefined');
    this.selectedYearStart = range.selectedYearStart;
    this.openEndedStart = false;
    this.openEndedEnd = false;
  }

  private getHydratedSavedReports(): SavedReportConfig[] {
    return Object.values(this.ledgerState?.reports ?? {}).map((r) => hydrateSavedReportConfig(r));
  }

  private get activeSavedReport(): SavedReportConfig | undefined {
    if (!this.activeSavedReportId) return undefined;
    const raw = this.ledgerState?.reports?.[this.activeSavedReportId];
    return raw ? hydrateSavedReportConfig(raw) : undefined;
  }

  private safeDateRange(): { startDate: IsoDate; endDate: IsoDate } {
    const bounds = getLedgerDateBounds(this.ledgerState, this.referenceDate);
    const rawStart = parseIsoDateParts(this.startDate) ? this.startDate : bounds.earliestDate;
    const rawEnd = parseIsoDateParts(this.endDate) ? this.endDate : bounds.latestDate;
    return rawStart <= rawEnd
      ? { startDate: rawStart, endDate: rawEnd }
      : { startDate: rawEnd, endDate: rawStart };
  }

  private effectiveInterval(): ReportInterval {
    if (this.intervalChoice !== 'auto') return this.intervalChoice;
    const { startDate, endDate } = this.safeDateRange();
    return resolveAutoReportInterval(
      startDate,
      endDate,
      this.reportKind === 'net-worth' ? 'net-worth' : 'income-expense',
    );
  }

  private effectiveTableLayout(): 'pivot' | 'timeline' {
    const { startDate, endDate } = this.safeDateRange();
    const colCount = buildPeriodBuckets(
      startDate,
      endDate,
      this.effectiveInterval(),
      this.fiscalStartMonth,
    ).length;
    return resolveEffectivePivotLayout({
      mode: this.tableLayoutChoice,
      columnCount: colCount,
      isSavedReport: Boolean(this.activeSavedReportId),
      detailLevel: this.detailLevel,
    });
  }

  private effectiveTransactionFilter(): TransactionFilterSpec {
    return {
      ...this.activeFilter,
      dateFrom: this.openEndedStart ? undefined : this.startDate || this.activeFilter.dateFrom,
      dateTo: this.openEndedEnd ? undefined : this.endDate || this.activeFilter.dateTo,
    };
  }

  private hasActiveNonDateFilter(): boolean {
    const { dateFrom: _df, dateTo: _dt, ...rest } = this.activeFilter;
    return !isEmptyTransactionFilter(rest);
  }

  private selectBuiltinReport(kind: ReportKind): void {
    this.activeSavedReportId = null;
    this.activeDateLock =
      this.activePreset !== 'custom' ? PRESET_TO_DATELOCK[this.activePreset] : 'userdefined';
    this.reportKind = kind;
    this.activeFilter = {};
    this.intervalChoice = 'auto';
    this.tableLayoutChoice = 'auto';
    this.detailLevel = 'all';
    this.hideTransactions = false;
    this.accountBalanceGroupBy = 'type';
    this.chartType = kind === 'transactions' || kind === 'account-balances' ? 'none' : 'bar';
    this.showChart = isChartCapableReportKind(kind);
    this.convertCurrency = true;
    this.showRowTotals = defaultShowRowTotalsForKind(kind);
    this.showColumnTotals = true;
    this.includeUnused = false;
    this.skipZero = false;
    this.negateExpenses = false;
    this.openEndedStart = false;
    this.openEndedEnd = false;
  }

  private selectSavedReport(rep: SavedReportConfig, preserveLayoutChoice = false): void {
    const hydrated = hydrateSavedReportConfig(rep);
    this.activeSavedReportId = hydrated.id;
    this.reportKind = hydrated.kind;
    this.intervalChoice = hydrated.interval ?? 'auto';
    if (!preserveLayoutChoice) this.tableLayoutChoice = 'auto';
    this.groupBy = hydrated.groupBy ?? 'account';
    this.accountBalanceGroupBy = hydrated.accountBalanceGroupBy ?? 'type';
    this.hideTransactions = Boolean(hydrated.hideTransactions);
    this.detailLevel = hydrated.detailLevel ?? (hydrated.hideTransactions ? 'groups' : 'all');
    this.chartType =
      hydrated.chartType ?? (isChartCapableReportKind(hydrated.kind) ? 'bar' : 'none');
    this.showChart = hydrated.showChart ?? isChartCapableReportKind(hydrated.kind);
    this.convertCurrency = hydrated.convertCurrency ?? true;
    this.showRowTotals = hydrated.showRowTotals ?? defaultShowRowTotalsForKind(hydrated.kind);
    this.showColumnTotals = hydrated.showColumnTotals ?? true;
    this.includeUnused = hydrated.includeUnused ?? false;
    this.skipZero = hydrated.skipZero ?? false;
    this.negateExpenses = hydrated.negateExpenses ?? false;
    this.activeFilter = normalizeSavedReportFilter(this.ledgerState, hydrated);

    const bounds = getLedgerDateBounds(this.ledgerState, this.referenceDate);
    const from = hydrated.filter?.dateFrom ?? hydrated.startDate;
    const to = hydrated.filter?.dateTo ?? hydrated.endDate;
    if (from || to) {
      this.applyRange(
        {
          startDate: from ?? bounds.earliestDate,
          endDate: to ?? bounds.latestDate,
          preset: 'custom',
          selectedYearStart: null,
        },
        hydrated.dateLock ?? 'userdefined',
      );
      this.openEndedStart = !from;
      this.openEndedEnd = !to;
    } else {
      const locked = hydrated.dateLock
        ? resolveKmyDateLock(hydrated.dateLock, this.referenceDate, this.fiscalStartMonth, bounds)
        : null;
      this.applyRange(
        locked ??
          resolveReportRangePreset('ytd', this.referenceDate, this.fiscalStartMonth, bounds),
        hydrated.dateLock,
      );
    }
  }

  private openConfigDialog(
    tab: 'layout' | 'filters',
    overrides?: Partial<ReportConfigDraft>,
    forceNew = false,
  ): void {
    this.configDialogTab = tab;
    this.configDialogDraft = buildReportConfigDraft({
      saved: forceNew ? undefined : this.activeSavedReport,
      activeDateLock: this.activeDateLock,
      activePreset: this.activePreset,
      reportKind: this.reportKind,
      effectiveInterval: this.effectiveInterval(),
      groupBy: this.groupBy,
      accountBalanceGroupBy: this.accountBalanceGroupBy,
      hideTransactions: this.hideTransactions,
      detailLevel: this.detailLevel,
      chartType: this.chartType,
      showChart: this.showChart,
      convertCurrency: this.convertCurrency,
      showRowTotals: this.showRowTotals,
      showColumnTotals: this.showColumnTotals,
      includeUnused: this.includeUnused,
      skipZero: this.skipZero,
      negateExpenses: this.negateExpenses,
      activeFilter: this.activeFilter,
      effectiveTransactionFilter: this.effectiveTransactionFilter(),
      overrides,
    });
    this.configDialogOpen = true;
  }

  private handleApplyConfig(draft: ReportConfigDraft): void {
    this.reportKind = draft.kind;
    this.groupBy = draft.groupBy;
    this.accountBalanceGroupBy = draft.accountBalanceGroupBy;
    this.hideTransactions = draft.hideTransactions;
    this.detailLevel = draft.detailLevel;
    this.chartType = draft.chartType;
    this.showChart = draft.showChart;
    this.convertCurrency = draft.convertCurrency;
    this.showRowTotals = draft.showRowTotals;
    this.showColumnTotals = draft.showColumnTotals;
    this.includeUnused = draft.includeUnused;
    this.skipZero = draft.skipZero;
    this.negateExpenses = draft.negateExpenses;
    this.intervalChoice = draft.interval;
    this.activeFilter = { ...draft.filter };
    if (draft.filter.dateFrom || draft.filter.dateTo) {
      const bounds = getLedgerDateBounds(this.ledgerState, this.referenceDate);
      this.activePreset = 'custom';
      this.activeDateLock = 'userdefined';
      this.selectedYearStart = null;
      this.startDate = draft.filter.dateFrom ?? bounds.earliestDate;
      this.endDate = draft.filter.dateTo ?? bounds.latestDate;
      this.openEndedStart = !draft.filter.dateFrom;
      this.openEndedEnd = !draft.filter.dateTo;
    } else {
      this.openEndedStart = false;
      this.openEndedEnd = false;
      this.activeDateLock = draft.dateLock;
    }
  }

  private handleSaveConfig(draft: ReportConfigDraft, saveAsNew: boolean): void {
    this.handleApplyConfig(draft);
    const id = saveAsNew ? undefined : draft.id;
    const outcome = emitLedgerCommand(this, buildUpsertReportCommand(draft, saveAsNew));
    if (outcome?.ok) {
      const createdId = outcome.result?.createdIds.reportId ?? id;
      if (createdId) this.activeSavedReportId = createdId;
    }
  }

  private toggleChartVisible(): void {
    if (this.showChart && this.chartType !== 'none') {
      this.showChart = false;
    } else {
      this.showChart = true;
      if (this.chartType === 'none') this.chartType = 'bar';
    }
  }

  private toggleFavoriteCurrent(): void {
    const saved = this.activeSavedReport;
    if (saved) {
      emitLedgerCommand(this, {
        type: 'upsert-report',
        report: { ...saved, favorite: !saved.favorite },
      });
    } else {
      this.openConfigDialog('layout', { favorite: true }, true);
    }
  }

  private handleFiscalMonthChange(month: number): void {
    this.fiscalStartMonth = month;
    persistFiscalMonth(month);
    const bounds = getLedgerDateBounds(this.ledgerState, this.referenceDate);
    if (this.activePreset === 'year' && this.selectedYearStart !== null) {
      this.applyRange(
        resolveFiscalOrCalendarYearRange(this.selectedYearStart, month, this.referenceDate),
      );
    } else if (this.activePreset === 'ytd' || this.activePreset === 'this-quarter') {
      this.applyRange(
        resolveReportRangePreset(this.activePreset, this.referenceDate, month, bounds),
      );
    }
  }

  private handleExportCsv(): void {
    const slug = (this.activeSavedReport?.name ?? BUILTIN_REPORT_LABELS[this.reportKind])
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
    const filename = `${slug || 'report'}-${this.endDate || 'export'}.csv`;

    if (this.reportKind === 'transactions') {
      const el = this.renderRoot.querySelector<TeTransactionReport>('te-transaction-report');
      if (el) downloadTextFile(el.buildCsv(), filename, 'text/csv;charset=utf-8');
      return;
    }

    const { startDate, endDate } = this.safeDateRange();
    const csv = buildSummaryReportCsv({
      state: this.ledgerState,
      kind: this.reportKind,
      startDate,
      endDate,
      interval: this.effectiveInterval(),
      fiscalStartMonth: this.fiscalStartMonth,
      filter: this.hasActiveNonDateFilter() ? this.activeFilter : undefined,
      tableLayout: this.effectiveTableLayout(),
      detailLevel: this.detailLevel,
      showRowTotals: this.showRowTotals,
      showColumnTotals: this.showColumnTotals,
      includeUnused: this.includeUnused,
      negateExpenses: this.negateExpenses,
      convertCurrency: this.convertCurrency,
      accountBalanceGroupBy: this.accountBalanceGroupBy,
      skipZero: this.skipZero,
    });
    if (csv) downloadTextFile(csv, filename, 'text/csv;charset=utf-8');
  }

  private buildPanelContext(baseCcy: string, activeTitle: string): ReportPanelContext {
    const { startDate, endDate } = this.safeDateRange();
    return {
      ledgerState: this.ledgerState,
      isSavedReport: Boolean(this.activeSavedReportId),
      activeTitle,
      startDate,
      endDate,
      interval: this.effectiveInterval(),
      fiscalStartMonth: this.fiscalStartMonth,
      baseCcy,
      baseSpec: currencySpecForCommodity(this.ledgerState, baseCcy),
      filter: this.hasActiveNonDateFilter() ? this.activeFilter : undefined,
      detailLevel: this.detailLevel,
      convertCurrency: this.convertCurrency,
      showRowTotals: this.showRowTotals,
      showColumnTotals: this.showColumnTotals,
      includeUnused: this.includeUnused,
      skipZero: this.skipZero,
      negateExpenses: this.negateExpenses,
      tableLayoutChoice: this.tableLayoutChoice,
      effectiveTableLayout: this.effectiveTableLayout(),
      chartType: this.chartType,
      showChart: this.showChart,
      onTableLayoutChange: (mode) => {
        this.tableLayoutChoice = mode;
      },
      onOpenAccount: (accountId) => {
        this.dispatchEvent(
          new CustomEvent<{ accountId: string }>('open-account-ledger', {
            detail: { accountId },
            bubbles: true,
            composed: true,
          }),
        );
      },
      onDrilldown: (filter) => {
        this.dispatchEvent(
          new CustomEvent<LedgerFilterSpec>('report-drilldown', {
            detail: { ...filter, globalAllAccounts: true },
            bubbles: true,
            composed: true,
          }),
        );
      },
    };
  }

  protected render() {
    if (!this.ledgerState) return nothing;
    const baseCcy = this.ledgerState.fileMeta.baseCurrencyId;
    const saved = this.activeSavedReport;
    const activeTitle = saved ? saved.name : BUILTIN_REPORT_LABELS[this.reportKind];
    const bounds = getLedgerDateBounds(this.ledgerState, this.referenceDate);
    const availableYears = getAvailableFiscalYearStarts(bounds, this.fiscalStartMonth);

    return html`
      <div class="hub-shell" data-doc-region="reports-workspace">
        <te-reports-catalog
          ?collapsed=${this.catalogCollapsed}
          .savedReports=${this.getHydratedSavedReports()}
          .activeReportKind=${this.reportKind}
          .activeSavedReportId=${this.activeSavedReportId}
          @select-builtin-report=${(e: CustomEvent<{ kind: ReportKind }>) =>
            this.selectBuiltinReport(e.detail.kind)}
          @select-saved-report=${(e: CustomEvent<{ report: SavedReportConfig }>) =>
            this.selectSavedReport(e.detail.report)}
          @delete-saved-report=${(e: CustomEvent<{ report: SavedReportConfig }>) => {
            if (this.activeSavedReportId === e.detail.report.id) this.activeSavedReportId = null;
            emitLedgerCommand(this, { type: 'delete-report', reportId: e.detail.report.id });
          }}
        ></te-reports-catalog>

        <div class="canvas">
          <div class="wrap">
            ${renderReportsHeader({
              activeTitle,
              saved,
              catalogCollapsed: this.catalogCollapsed,
              showFilterBadge: hasMeaningfulNonDateFilter(this.reportKind, this.activeFilter),
              chartCapable: isChartCapableReportKind(this.reportKind),
              isChartShown: this.showChart && this.chartType !== 'none',
              canExportCsv: canExportReportCsv(this.reportKind),
              onToggleCatalog: () => {
                this.catalogCollapsed = !this.catalogCollapsed;
              },
              onClearFilters: () => {
                this.activeFilter = {};
              },
              onToggleChart: () => this.toggleChartVisible(),
              onToggleFavorite: () => this.toggleFavoriteCurrent(),
              onConfigure: () => this.openConfigDialog('filters'),
              onSaveAs: () => this.openConfigDialog('layout', undefined, true),
              onExportCsv: () => this.handleExportCsv(),
              onPrint: () => window.print(),
            })}
            ${renderReportsPeriodBar({
              reportKind: this.reportKind,
              activePreset: this.activePreset,
              selectedYearStart: this.selectedYearStart,
              fiscalStartMonth: this.fiscalStartMonth,
              availableYears,
              bounds,
              startDate: this.startDate,
              endDate: this.endDate,
              referenceDate: this.referenceDate,
              intervalChoice: this.intervalChoice,
              resolvedInterval: this.effectiveInterval(),
              onApplyRange: (r) => this.applyRange(r),
              onFiscalMonthChange: (m) => this.handleFiscalMonthChange(m),
              onIntervalChange: (i) => {
                this.intervalChoice = i;
              },
            })}
            ${renderReportCanvasBody({
              reportKind: this.reportKind,
              ledgerState: this.ledgerState,
              referenceDate: this.referenceDate,
              startDate: this.startDate,
              endDate: this.endDate,
              safeEndDate: this.safeDateRange().endDate,
              effectiveTransactionFilter: this.effectiveTransactionFilter(),
              nonDateFilter: this.hasActiveNonDateFilter() ? this.activeFilter : undefined,
              groupBy: this.groupBy,
              accountBalanceGroupBy: this.accountBalanceGroupBy,
              detailLevel: this.detailLevel,
              hideTransactions: this.hideTransactions,
              convertCurrency: this.convertCurrency,
              includeUnused: this.includeUnused,
              skipZero: this.skipZero,
              showColumnTotals: this.showColumnTotals,
              saved,
              reconciliationAccountId: this.reconciliationTarget?.accountId,
              reconciliationStatementDate: this.reconciliationTarget?.statementDate,
              reconciliationSeq: this.reconciliationTarget?.seq,
              budgetTargetId: this.budgetTarget?.budgetId,
              budgetTargetSeq: this.budgetTarget?.seq,
              buildPanelContext: () => this.buildPanelContext(baseCcy, activeTitle),
              onGroupByChange: (g) => {
                this.groupBy = g;
              },
              onAccountBalanceGroupChange: (g) => {
                this.accountBalanceGroupBy = g;
              },
            })}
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
          e: CustomEvent<{ draft: ReportConfigDraft; saveAsNew: boolean }>,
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
