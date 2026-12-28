// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Master-Detail Categorized Reports Hub (`<te-reports-view>`) orchestrating
 * `<te-reports-catalog>`, `<te-reports-header>`, `<te-report-period-bar>`,
 * `<te-report-canvas>`, and `<te-report-config-dialog>` via `ReportViewController`.
 */

import {
  getAvailableFiscalYearStarts,
  type AccountBalanceGroupBy,
  type InvestmentPerformanceGroupBy,
  type IsoDate,
  type LedgerState,
  type ReportInterval,
  type ReportKind,
  type ReportRangePresetId,
  type SavedReportConfig,
  type TransactionReportGroupBy,
} from '@twinentry/core';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, html, nothing, type PropertyValues } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import {
  canExportReportCsv,
  hasMeaningfulNonDateFilter,
  isChartCapableReportKind,
} from './report-config-drafts.js';
import {
  ReportViewController,
  type BudgetReportTarget,
  type ForecastReportTarget,
  type PendingReportFilterTarget,
  type ReconciliationReportTarget,
  type SavedReportTarget,
} from './report-view-controller.js';
import './te-report-canvas.js';
import type { TeReportCanvas } from './te-report-canvas.js';
import './te-report-config-dialog.js';
import type { ReportConfigDraft } from './te-report-config-dialog.js';
import './te-report-period-bar.js';
import './te-reports-catalog.js';
import { BUILTIN_REPORT_LABELS } from './te-reports-catalog.js';
import './te-reports-header.js';
import { teReportsViewCss } from './te-reports-view.css.js';

export type {
  BudgetReportTarget,
  ForecastReportTarget,
  PendingReportFilterTarget,
  ReconciliationReportTarget,
  SavedReportTarget,
} from './report-view-controller.js';

/**
 * Master-detail Reports Hub workspace view (`<te-reports-view>`).
 *
 * @fires jump-to-transaction - Bubbled from `<te-transaction-report>` when jumping to a transaction in its account ledger.
 * @fires open-account-ledger - Bubbled from report panels when opening an account ledger.
 * @fires report-drilldown - Bubbled from report panels when drilling down into filtered ledger transactions.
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
  @property({ attribute: false }) public forecastTarget?: ForecastReportTarget;
  @property({ attribute: false }) public savedReportTarget?: SavedReportTarget;

  private readonly ctrl = new ReportViewController(this);

  protected willUpdate(changed: PropertyValues): void {
    this.ctrl.syncInputs(
      {
        ledgerState: this.ledgerState,
        referenceDate: this.referenceDate,
        reconciliationTarget: this.reconciliationTarget,
        budgetTarget: this.budgetTarget,
        pendingFilterTarget: this.pendingFilterTarget,
        forecastTarget: this.forecastTarget,
        savedReportTarget: this.savedReportTarget,
      },
      changed,
    );
  }

  private handleExportCsv(): void {
    const canvas = this.renderRoot.querySelector<TeReportCanvas>('te-report-canvas');
    const customCsv =
      this.ctrl.reportKind === 'transactions'
        ? (canvas?.buildTransactionCsv() ?? null)
        : this.ctrl.reportKind === 'forecast' && this.ctrl.effectiveTableLayout() !== 'pivot'
          ? (canvas?.buildForecastCsv() ?? null)
          : null;
    this.ctrl.exportCsv(customCsv);
  }

  protected render() {
    if (!this.ledgerState) return nothing;
    const saved = this.ctrl.activeSavedReport;
    const activeTitle = saved ? saved.name : BUILTIN_REPORT_LABELS[this.ctrl.reportKind];
    const bounds = this.ctrl.dateBounds();
    const availableYears = getAvailableFiscalYearStarts(bounds, this.ctrl.fiscalStartMonth);
    const safeRange = this.ctrl.safeDateRange();
    const resolvedInterval = this.ctrl.effectiveInterval();
    const effectiveLayout = this.ctrl.effectiveTableLayout();
    const showPeriodBar =
      this.ctrl.reportKind !== 'reconciliation' &&
      this.ctrl.reportKind !== 'budget-vs-actual' &&
      (this.ctrl.reportKind !== 'forecast' || (Boolean(saved) && effectiveLayout === 'pivot'));
    const { grouping, presentation } = this.ctrl;

    return html`
      <div class="hub-shell" data-doc-region="reports-workspace">
        <te-reports-catalog
          ?collapsed=${this.ctrl.catalogCollapsed}
          .savedReports=${this.ctrl.getHydratedSavedReports()}
          .activeReportKind=${this.ctrl.reportKind}
          .activeSavedReportId=${this.ctrl.activeSavedReportId}
          @select-builtin-report=${(e: CustomEvent<{ kind: ReportKind }>) =>
            this.ctrl.selectBuiltinReport(e.detail.kind)}
          @select-saved-report=${(e: CustomEvent<{ report: SavedReportConfig }>) =>
            this.ctrl.selectSavedReport(e.detail.report)}
          @delete-saved-report=${(e: CustomEvent<{ report: SavedReportConfig }>) =>
            this.ctrl.deleteSavedReport(e.detail.report.id)}
        ></te-reports-catalog>

        <div class="canvas">
          <div class="wrap">
            <te-reports-header
              .activeTitle=${activeTitle}
              .subtitle=${saved?.comment ?? ''}
              .isFavorite=${Boolean(saved?.favorite)}
              .catalogCollapsed=${this.ctrl.catalogCollapsed}
              .showFilterBadge=${hasMeaningfulNonDateFilter(
                this.ctrl.reportKind,
                this.ctrl.activeFilter,
              )}
              .chartCapable=${
                isChartCapableReportKind(this.ctrl.reportKind) &&
                (this.ctrl.reportKind !== 'forecast' || effectiveLayout === 'pivot')
              }
              .isChartShown=${presentation.showChart && presentation.chartType !== 'none'}
              .canExportCsv=${canExportReportCsv(this.ctrl.reportKind)}
              @toggle-catalog=${() => this.ctrl.toggleCatalog()}
              @clear-filters=${() => this.ctrl.clearFilters()}
              @toggle-chart=${() => this.ctrl.toggleChartVisible()}
              @toggle-favorite=${() => this.ctrl.toggleFavoriteCurrent()}
              @configure-report=${() => this.ctrl.openConfigDialog('filters')}
              @save-as-report=${() => this.ctrl.openConfigDialog('layout', undefined, true)}
              @export-csv=${() => this.handleExportCsv()}
              @print-report=${() => window.print()}
            ></te-reports-header>

            ${
              showPeriodBar
                ? html`
                    <te-report-period-bar
                      .activePreset=${this.ctrl.activePreset}
                      .selectedYearStart=${this.ctrl.selectedYearStart}
                      .fiscalStartMonth=${this.ctrl.fiscalStartMonth}
                      .availableYears=${availableYears}
                      .startDate=${this.ctrl.startDate}
                      .endDate=${this.ctrl.endDate}
                      .referenceDate=${this.referenceDate}
                      .showsInterval=${
                        this.ctrl.reportKind === 'income-expense' ||
                        this.ctrl.reportKind === 'net-worth' ||
                        this.ctrl.reportKind === 'forecast'
                      }
                      .intervalChoice=${grouping.intervalChoice}
                      .resolvedInterval=${resolvedInterval}
                      @select-preset=${(
                        e: CustomEvent<{ preset: Exclude<ReportRangePresetId, 'year' | 'custom'> }>,
                      ) => this.ctrl.selectRangePreset(e.detail.preset)}
                      @select-year=${(e: CustomEvent<{ startYear: number }>) =>
                        this.ctrl.selectYearRange(e.detail.startYear)}
                      @step-year=${(e: CustomEvent<{ delta: -1 | 1 }>) =>
                        this.ctrl.stepYearRange(e.detail.delta, availableYears)}
                      @fiscal-month-change=${(e: CustomEvent<{ month: number }>) =>
                        this.ctrl.handleFiscalMonthChange(e.detail.month)}
                      @custom-date-change=${(
                        e: CustomEvent<{ startDate: IsoDate; endDate: IsoDate }>,
                      ) => this.ctrl.applyCustomDates(e.detail.startDate, e.detail.endDate)}
                      @interval-change=${(e: CustomEvent<{ interval: 'auto' | ReportInterval }>) =>
                        this.ctrl.updateGrouping({ intervalChoice: e.detail.interval })}
                    ></te-report-period-bar>
                  `
                : nothing
            }

            <te-report-canvas
              .reportKind=${this.ctrl.reportKind}
              .ledgerState=${this.ledgerState}
              .referenceDate=${this.referenceDate}
              .startDate=${safeRange.startDate}
              .endDate=${safeRange.endDate}
              .effectiveTransactionFilter=${this.ctrl.effectiveTransactionFilter()}
              .nonDateFilter=${
                this.ctrl.hasActiveNonDateFilter() ? this.ctrl.activeFilter : undefined
              }
              .groupBy=${grouping.groupBy}
              .accountBalanceGroupBy=${grouping.accountBalanceGroupBy}
              .investmentGroupBy=${grouping.investmentGroupBy}
              .detailLevel=${grouping.detailLevel}
              .hideTransactions=${grouping.hideTransactions}
              .convertCurrency=${presentation.convertCurrency}
              .includeUnused=${presentation.includeUnused}
              .skipZero=${presentation.skipZero}
              .showRowTotals=${presentation.showRowTotals}
              .showColumnTotals=${presentation.showColumnTotals}
              .negateExpenses=${presentation.negateExpenses}
              .includeForecast=${presentation.includeForecast}
              .includeSchedules=${presentation.includeSchedules}
              .includeActuals=${presentation.includeActuals}
              .includeMovingAverage=${presentation.includeMovingAverage}
              .forecastHistoryDays=${presentation.forecastHistoryDays}
              .interval=${resolvedInterval}
              .tableLayoutChoice=${grouping.tableLayoutChoice}
              .effectiveTableLayout=${effectiveLayout}
              .chartType=${presentation.chartType}
              .showChart=${presentation.showChart}
              .isSavedReport=${Boolean(this.ctrl.activeSavedReportId)}
              .activeTitle=${activeTitle}
              .fiscalStartMonth=${this.ctrl.fiscalStartMonth}
              .savedBudgetId=${saved?.budgetId ?? ''}
              .reconciliationTarget=${this.reconciliationTarget}
              .budgetTarget=${this.budgetTarget}
              @group-by-change=${(e: CustomEvent<{ groupBy: TransactionReportGroupBy }>) =>
                this.ctrl.updateGrouping({ groupBy: e.detail.groupBy })}
              @account-balance-group-change=${(
                e: CustomEvent<{ groupBy: AccountBalanceGroupBy }>,
              ) => this.ctrl.updateGrouping({ accountBalanceGroupBy: e.detail.groupBy })}
              @investment-group-change=${(
                e: CustomEvent<{ groupBy: InvestmentPerformanceGroupBy }>,
              ) => this.ctrl.updateGrouping({ investmentGroupBy: e.detail.groupBy })}
              @table-layout-change=${(e: CustomEvent<{ mode: 'pivot' | 'timeline' }>) =>
                this.ctrl.updateGrouping({ tableLayoutChoice: e.detail.mode })}
            ></te-report-canvas>
          </div>
        </div>
      </div>

      <te-report-config-dialog
        .open=${this.ctrl.configDialogOpen}
        .ledgerState=${this.ledgerState}
        .referenceDate=${this.referenceDate}
        .initialDraft=${this.ctrl.configDialogDraft}
        .initialTab=${this.ctrl.configDialogTab}
        @close-report-config=${() => this.ctrl.closeConfigDialog()}
        @apply-report-config=${(e: CustomEvent<{ draft: ReportConfigDraft }>) =>
          this.ctrl.handleApplyConfig(e.detail.draft)}
        @save-report-config=${(e: CustomEvent<{ draft: ReportConfigDraft; saveAsNew: boolean }>) =>
          this.ctrl.handleSaveConfig(e.detail.draft, e.detail.saveAsNew)}
      ></te-report-config-dialog>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-reports-view': TeReportsView;
  }
}
