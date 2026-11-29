// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Master-Detail Categorized Reports Hub (`<te-reports-view>`) orchestrating
 * `<te-reports-catalog>`, `<te-report-period-bar>`, `<te-report-config-dialog>`,
 * `<te-transaction-report>`, and the summary/specialized report panels.
 */

import '@twinentry/charts';
import {
  currencySpecForCommodity,
  fiscalYearStartForDate,
  getAvailableFiscalYearStarts,
  getLedgerDateBounds,
  isCategoryAccountType,
  isEmptyTransactionFilter,
  parseIsoDateParts,
  resolveAutoReportInterval,
  resolveFiscalOrCalendarYearRange,
  resolveKmyDateLock,
  resolveReportRangePreset,
  type IsoDate,
  type LedgerState,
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
import { emitLedgerCommand } from '../state/command-event.js';
import type { LedgerFilterSpec } from '../state/workspace-state.js';
import { buildSummaryReportCsv, downloadTextFile } from './reports/report-csv.js';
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
import './reports/te-report-period-bar.js';
import './reports/te-reports-catalog.js';
import { BUILTIN_REPORT_LABELS } from './reports/te-reports-catalog.js';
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

const FISCAL_MONTH_STORAGE_KEY = 'te:fiscal-start-month';

function readInitialFiscalMonth(state?: LedgerState): number {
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
  @state() private selectedYearStart: number | null = null;
  @state() private fiscalStartMonth = 1;
  @state() private fiscalMonthInitialized = false;
  private rangeInitialized = false;
  @state() private startDate: IsoDate = '';
  @state() private endDate: IsoDate = '';
  @state() private intervalChoice: 'auto' | ReportInterval = 'auto';
  @state() private activeFilter: TransactionFilterSpec = {};
  @state() private groupBy: TransactionReportGroupBy = 'account';
  @state() private detailLevel: ReportDetailLevel = 'all';
  @state() private chartType: ReportChartType = 'bar';
  @state() private showChart = true;
  @state() private convertCurrency = true;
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
    if (
      changed.has('ledgerState') &&
      this.activeSavedReportId &&
      !this.ledgerState?.reports?.[this.activeSavedReportId]
    ) {
      this.activeSavedReportId = null;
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

  private applyRange(range: ResolvedReportDateRange): void {
    this.startDate = range.startDate;
    this.endDate = range.endDate;
    this.activePreset = range.preset;
    this.selectedYearStart = range.selectedYearStart;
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

    const bounds = getLedgerDateBounds(this.ledgerState, this.referenceDate);
    const from = hydrated.filter?.dateFrom ?? hydrated.startDate;
    const to = hydrated.filter?.dateTo ?? hydrated.endDate;
    if (from || to) {
      this.applyRange({
        startDate: from ?? bounds.earliestDate,
        endDate: to ?? bounds.latestDate,
        preset: 'custom',
        selectedYearStart: null,
      });
    } else {
      const locked = hydrated.dateLock
        ? resolveKmyDateLock(hydrated.dateLock, this.referenceDate, this.fiscalStartMonth, bounds)
        : null;
      this.applyRange(
        locked ??
          resolveReportRangePreset('ytd', this.referenceDate, this.fiscalStartMonth, bounds),
      );
    }
  }

  private openConfigDialog(
    tab: 'layout' | 'filters',
    overrides?: Partial<ReportConfigDraft>,
    forceNew = false,
  ): void {
    const saved = forceNew ? undefined : this.activeSavedReport;
    const presetToDateLock: Partial<Record<ReportRangePresetId, string>> = {
      ytd: 'yeartodate',
      'this-month': 'monthtodate',
      'this-quarter': 'currentquarter',
      'last-12m': 'last12months',
      'all-time': 'alldates',
    };
    const resolvedDateLock =
      saved?.dateLock ??
      (this.activePreset !== 'custom'
        ? presetToDateLock[this.activePreset]
        : this.activeSavedReport?.dateLock);
    const hasDynamicDateLock = Boolean(resolvedDateLock && resolvedDateLock !== 'userdefined');
    const initialFilter: TransactionFilterSpec =
      overrides?.filter ??
      (hasDynamicDateLock
        ? { ...this.activeFilter, dateFrom: undefined, dateTo: undefined }
        : this.effectiveTransactionFilter());
    this.configDialogTab = tab;
    this.configDialogDraft = {
      id: saved?.id,
      name: overrides?.name ?? (saved ? saved.name : BUILTIN_REPORT_LABELS[this.reportKind]),
      comment: overrides?.comment ?? saved?.comment ?? '',
      kind: overrides?.kind ?? saved?.kind ?? this.reportKind,
      group: saved?.group,
      favorite: overrides?.favorite ?? saved?.favorite ?? false,
      dateLock: resolvedDateLock,
      budgetId: saved?.budgetId,
      interval: saved?.interval ?? this.effectiveInterval(),
      groupBy: overrides?.groupBy ?? saved?.groupBy ?? this.groupBy,
      detailLevel: saved?.detailLevel ?? this.detailLevel,
      chartType: saved?.chartType ?? this.chartType,
      showChart: saved?.showChart ?? this.showChart,
      convertCurrency: saved?.convertCurrency ?? this.convertCurrency,
      filter: initialFilter,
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
        dateLock: hasExplicitDates ? 'userdefined' : draft.dateLock,
        budgetId: draft.kind === 'budget-vs-actual' ? draft.budgetId : undefined,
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
      if (createdId) this.activeSavedReportId = createdId;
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

  private deleteSavedReport(rep: SavedReportConfig): void {
    if (this.activeSavedReportId === rep.id) this.activeSavedReportId = null;
    emitLedgerCommand(this, { type: 'delete-report', reportId: rep.id });
  }

  private handleExportCsv(): void {
    const slug = (this.activeSavedReport?.name ?? BUILTIN_REPORT_LABELS[this.reportKind])
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
    const filename = `${slug || 'report'}-${this.endDate || 'export'}.csv`;

    if (this.reportKind === 'transactions') {
      const el = this.renderRoot.querySelector<TeTransactionReport>('te-transaction-report');
      if (el) downloadTextFile(filename, el.buildCsv());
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
      filter: this.hasNonDateFilters() ? this.activeFilter : undefined,
    });
    if (csv) downloadTextFile(filename, csv);
  }

  private buildPanelContext(baseCcy: string): ReportPanelContext {
    const { startDate, endDate } = this.safeDateRange();
    return {
      ledgerState: this.ledgerState,
      startDate,
      endDate,
      interval: this.effectiveInterval(),
      fiscalStartMonth: this.fiscalStartMonth,
      baseCcy,
      baseSpec: currencySpecForCommodity(this.ledgerState, baseCcy),
      filter: this.hasNonDateFilters() ? this.activeFilter : undefined,
      chartType: this.chartType,
      showChart: this.showChart,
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

  private renderReportBody(baseCcy: string, saved?: SavedReportConfig) {
    if (this.reportKind === 'transactions') {
      return html`
        <te-transaction-report
          .ledgerState=${this.ledgerState}
          .filter=${this.effectiveTransactionFilter()}
          .groupBy=${this.groupBy}
          .detailLevel=${this.detailLevel}
          @group-by-change=${(e: CustomEvent<{ groupBy: TransactionReportGroupBy }>) => {
            this.groupBy = e.detail.groupBy;
          }}
        ></te-transaction-report>
      `;
    }
    if (this.reportKind === 'reconciliation') {
      return html`
        <te-reconciliation-report
          .ledgerState=${this.ledgerState}
          .initialAccountId=${this.reconciliationTarget?.accountId ?? ''}
          .initialStatementDate=${this.reconciliationTarget?.statementDate ?? ''}
          .targetSeq=${this.reconciliationTarget?.seq ?? 0}
        ></te-reconciliation-report>
      `;
    }
    if (this.reportKind === 'budget-vs-actual') {
      return html`
        <te-budget-vs-actual-report
          .ledgerState=${this.ledgerState}
          .referenceDate=${this.referenceDate}
          .initialBudgetId=${saved?.budgetId ?? this.budgetTarget?.budgetId ?? ''}
          .targetSeq=${this.budgetTarget?.seq ?? 0}
        ></te-budget-vs-actual-report>
      `;
    }
    if (this.reportKind === 'capital-gains') {
      return html`
        <te-capital-gains-report
          .ledgerState=${this.ledgerState}
          startDate=${this.startDate}
          endDate=${this.endDate}
        ></te-capital-gains-report>
      `;
    }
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
  }

  protected render() {
    if (!this.ledgerState) return nothing;
    const baseCcy = this.ledgerState.fileMeta.baseCurrencyId;
    const saved = this.activeSavedReport;
    const bounds = getLedgerDateBounds(this.ledgerState, this.referenceDate);
    const availableYears = getAvailableFiscalYearStarts(bounds, this.fiscalStartMonth);
    const canExportCsv =
      this.reportKind === 'transactions' ||
      this.reportKind === 'income-expense' ||
      this.reportKind === 'net-worth' ||
      this.reportKind === 'category-breakdown' ||
      this.reportKind === 'payee-summary' ||
      this.reportKind === 'tag-summary';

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
          @delete-saved-report=${(e: CustomEvent<{ report: SavedReportConfig }>) =>
            this.deleteSavedReport(e.detail.report)}
        ></te-reports-catalog>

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
                  <h2 data-testid="report-active-title">
                    ${saved ? saved.name : BUILTIN_REPORT_LABELS[this.reportKind]}
                  </h2>
                  ${
                    saved?.comment
                      ? html`<span class="report-subtitle">${saved.comment}</span>`
                      : nothing
                  }
                </div>
                ${
                  this.hasNonDateFilters()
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
                    : nothing
                }
              </div>

              <div class="report-actions">
                <button
                  type="button"
                  class="te-btn te-btn-sm"
                  data-testid="report-favorite-btn"
                  title=${saved?.favorite ? 'Unpin favorite' : 'Pin to Favorites'}
                  @click=${() => this.toggleFavoriteCurrent()}
                >
                  ${saved?.favorite ? '★ Favorited' : '☆ Favorite'}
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
                ${
                  canExportCsv
                    ? html`<button
                        type="button"
                        class="te-btn te-btn-sm"
                        data-testid="report-export-csv-btn"
                        @click=${() => this.handleExportCsv()}
                      >
                        CSV
                      </button>`
                    : nothing
                }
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

            ${
              this.reportKind !== 'reconciliation' && this.reportKind !== 'budget-vs-actual'
                ? html`
                    <te-report-period-bar
                      .activePreset=${this.activePreset}
                      .selectedYearStart=${this.selectedYearStart}
                      .fiscalStartMonth=${this.fiscalStartMonth}
                      .availableYears=${availableYears}
                      .startDate=${this.startDate}
                      .endDate=${this.endDate}
                      .referenceDate=${this.referenceDate}
                      .showsInterval=${
                        this.reportKind === 'income-expense' || this.reportKind === 'net-worth'
                      }
                      .intervalChoice=${this.intervalChoice}
                      .resolvedInterval=${this.effectiveInterval()}
                      @select-preset=${(
                        e: CustomEvent<{ preset: Exclude<ReportRangePresetId, 'year' | 'custom'> }>,
                      ) =>
                        this.applyRange(
                          resolveReportRangePreset(
                            e.detail.preset,
                            this.referenceDate,
                            this.fiscalStartMonth,
                            bounds,
                          ),
                        )}
                      @select-year=${(e: CustomEvent<{ startYear: number }>) =>
                        this.applyRange(
                          resolveFiscalOrCalendarYearRange(
                            e.detail.startYear,
                            this.fiscalStartMonth,
                            this.referenceDate,
                          ),
                        )}
                      @step-year=${(e: CustomEvent<{ delta: -1 | 1 }>) => {
                        if (availableYears.length === 0) return;
                        const currentRefStart =
                          this.selectedYearStart ??
                          parseIsoDateParts(
                            fiscalYearStartForDate(
                              this.endDate || this.referenceDate,
                              this.fiscalStartMonth,
                            ),
                          )?.year ??
                          availableYears[0];
                        const clamped = Math.min(
                          availableYears[0],
                          Math.max(
                            availableYears[availableYears.length - 1],
                            currentRefStart + e.detail.delta,
                          ),
                        );
                        this.applyRange(
                          resolveFiscalOrCalendarYearRange(
                            clamped,
                            this.fiscalStartMonth,
                            this.referenceDate,
                          ),
                        );
                      }}
                      @fiscal-month-change=${(e: CustomEvent<{ month: number }>) => {
                        this.fiscalStartMonth = e.detail.month;
                        try {
                          localStorage.setItem(FISCAL_MONTH_STORAGE_KEY, String(e.detail.month));
                        } catch {
                          // Ignore storage errors
                        }
                        if (this.activePreset === 'year' && this.selectedYearStart !== null) {
                          this.applyRange(
                            resolveFiscalOrCalendarYearRange(
                              this.selectedYearStart,
                              this.fiscalStartMonth,
                              this.referenceDate,
                            ),
                          );
                        } else if (
                          this.activePreset === 'ytd' ||
                          this.activePreset === 'this-quarter'
                        ) {
                          this.applyRange(
                            resolveReportRangePreset(
                              this.activePreset,
                              this.referenceDate,
                              this.fiscalStartMonth,
                              bounds,
                            ),
                          );
                        }
                      }}
                      @custom-date-change=${(
                        e: CustomEvent<{ startDate: IsoDate; endDate: IsoDate }>,
                      ) =>
                        this.applyRange({
                          startDate: e.detail.startDate,
                          endDate: e.detail.endDate,
                          preset: 'custom',
                          selectedYearStart: null,
                        })}
                      @interval-change=${(
                        e: CustomEvent<{ interval: 'auto' | ReportInterval }>,
                      ) => {
                        this.intervalChoice = e.detail.interval;
                      }}
                    ></te-report-period-bar>
                  `
                : nothing
            }
            ${this.renderReportBody(baseCcy, saved)}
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
