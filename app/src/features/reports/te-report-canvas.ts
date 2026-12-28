// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Report canvas dispatcher component (`<te-report-canvas>`) routing `<te-reports-view>`'s
 * active `ReportKind` to its dedicated Web Component (`<te-transaction-report>`,
 * `<te-account-balances-report>`, `<te-reconciliation-report>`, `<te-budget-vs-actual-report>`,
 * `<te-capital-gains-report>`, `<te-summary-report-panel>`, or `<te-entity-report-panel>`).
 */

import type {
  AccountBalanceGroupBy,
  InvestmentPerformanceGroupBy,
  IsoDate,
  LedgerState,
  PivotTableLayoutMode,
  ReportChartType,
  ReportDetailLevel,
  ReportInterval,
  ReportKind,
  TransactionFilterSpec,
  TransactionReportGroupBy,
} from '@twinentry/core';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import type { BudgetReportTarget, ReconciliationReportTarget } from './report-view-controller.js';
import './te-account-balances-report.js';
import './te-budget-vs-actual-report.js';
import './te-capital-gains-report.js';
import './te-cash-flow-report.js';
import './te-entity-report-panel.js';
import './te-forecast-report-panel.js';
import type { TeForecastReportPanel } from './te-forecast-report-panel.js';
import './te-investment-performance-report.js';
import './te-reconciliation-report.js';
import './te-summary-report-panel.js';
import './te-tax-transactions-report.js';
import './te-transaction-report.js';
import type { TeTransactionReport } from './te-transaction-report.js';

/**
 * Report canvas body switcher (`<te-report-canvas>`) dispatching the active `ReportKind` to its panel element.
 *
 * @fires group-by-change - Bubbled from `<te-transaction-report>` or `<te-tax-transactions-report>` when grouping dimension changes.
 * @fires account-balance-group-change - Bubbled from `<te-account-balances-report>` when balance grouping changes.
 * @fires investment-group-change - Bubbled from `<te-investment-performance-report>` when holding grouping changes.
 * @fires table-layout-change - Bubbled from `<te-summary-report-panel>` when switching between Pivot Grid and Timeline.
 * @fires jump-to-transaction - Bubbled from `<te-transaction-report>` when jumping to a transaction in its account ledger.
 * @fires open-account-ledger - Bubbled from child report panels when opening an account ledger.
 * @fires report-drilldown - Bubbled from child report panels when drilling down into transactions.
 * @fires filter-account-reconciliation - Bubbled from `<te-reconciliation-report>` when filtering by reconciliation statement.
 */
@customElement('te-report-canvas')
export class TeReportCanvas extends LitElement {
  static styles = css`
    :host {
      display: block;
    }
  `;

  @property({ type: String }) public reportKind: ReportKind = 'income-expense';
  @property({ attribute: false }) public ledgerState!: LedgerState;
  @property({ type: String }) public referenceDate: IsoDate = '';
  @property({ type: String }) public startDate: IsoDate = '';
  @property({ type: String }) public endDate: IsoDate = '';
  @property({ attribute: false }) public effectiveTransactionFilter: TransactionFilterSpec = {};
  @property({ attribute: false }) public nonDateFilter?: TransactionFilterSpec;
  @property({ type: String }) public groupBy: TransactionReportGroupBy = 'account';
  @property({ type: String }) public accountBalanceGroupBy: AccountBalanceGroupBy = 'type';
  @property({ type: String }) public investmentGroupBy: InvestmentPerformanceGroupBy = 'account';
  @property({ type: String }) public detailLevel: ReportDetailLevel = 'all';
  @property({ type: Boolean }) public hideTransactions = false;
  @property({ type: Boolean }) public convertCurrency = true;
  @property({ type: Boolean }) public includeUnused = false;
  @property({ type: Boolean }) public skipZero = false;
  @property({ type: Boolean }) public showRowTotals = true;
  @property({ type: Boolean }) public showColumnTotals = true;
  @property({ type: Boolean }) public negateExpenses = false;
  @property({ type: Boolean }) public includeForecast = false;
  @property({ type: Boolean }) public includeSchedules = false;
  @property({ type: Boolean }) public includeActuals = true;
  @property({ type: Boolean }) public includeMovingAverage = false;
  @property({ type: Number }) public forecastHistoryDays = 90;
  @property({ type: String }) public interval: ReportInterval = 'month';
  @property({ type: String }) public tableLayoutChoice: PivotTableLayoutMode = 'auto';
  @property({ type: String }) public effectiveTableLayout: 'pivot' | 'timeline' = 'pivot';
  @property({ type: String }) public chartType: ReportChartType = 'bar';
  @property({ type: Boolean }) public showChart = true;
  @property({ type: Boolean }) public isSavedReport = false;
  @property({ type: String }) public activeTitle = '';
  @property({ type: Number }) public fiscalStartMonth = 1;
  @property({ type: String }) public savedBudgetId = '';
  @property({ attribute: false }) public reconciliationTarget?: ReconciliationReportTarget;
  @property({ attribute: false }) public budgetTarget?: BudgetReportTarget;

  /** Builds CSV text from the mounted `<te-transaction-report>` element, if active. */
  public buildTransactionCsv(): string | null {
    const el = this.renderRoot.querySelector<TeTransactionReport>('te-transaction-report');
    return el ? el.buildCsv() : null;
  }

  /** Builds CSV text from the mounted `<te-forecast-report-panel>` element, if active. */
  public buildForecastCsv(): string | null {
    const el = this.renderRoot.querySelector<TeForecastReportPanel>('te-forecast-report-panel');
    return el ? el.buildCsv() : null;
  }

  protected render() {
    if (!this.ledgerState) return nothing;

    switch (this.reportKind) {
      case 'transactions':
        return html`
          <te-transaction-report
            .ledgerState=${this.ledgerState}
            .filter=${this.effectiveTransactionFilter}
            .groupBy=${this.groupBy}
            .detailLevel=${this.detailLevel}
            .hideTransactions=${this.hideTransactions}
          ></te-transaction-report>
        `;

      case 'tax-transactions':
        return html`
          <te-tax-transactions-report
            .ledgerState=${this.ledgerState}
            startDate=${this.startDate}
            endDate=${this.endDate}
            .groupBy=${this.groupBy}
            .filter=${this.nonDateFilter}
          ></te-tax-transactions-report>
        `;

      case 'cash-flow':
        return html`
          <te-cash-flow-report
            .ledgerState=${this.ledgerState}
            startDate=${this.startDate}
            endDate=${this.endDate}
            .filter=${this.nonDateFilter}
          ></te-cash-flow-report>
        `;

      case 'investment-performance':
        return html`
          <te-investment-performance-report
            .ledgerState=${this.ledgerState}
            startDate=${this.startDate}
            endDate=${this.endDate}
            .groupBy=${this.investmentGroupBy}
            .filter=${this.nonDateFilter}
          ></te-investment-performance-report>
        `;

      case 'account-balances':
        return html`
          <te-account-balances-report
            .ledgerState=${this.ledgerState}
            asOfDate=${this.endDate}
            .groupBy=${this.accountBalanceGroupBy}
            .convertCurrency=${this.convertCurrency}
            .includeUnused=${this.includeUnused}
            .skipZero=${this.skipZero}
            .showColumnTotals=${this.showColumnTotals}
            .filter=${this.nonDateFilter}
          ></te-account-balances-report>
        `;

      case 'reconciliation':
        return html`
          <te-reconciliation-report
            .ledgerState=${this.ledgerState}
            .initialAccountId=${this.reconciliationTarget?.accountId ?? ''}
            .initialStatementDate=${this.reconciliationTarget?.statementDate ?? ''}
            .targetSeq=${this.reconciliationTarget?.seq ?? 0}
          ></te-reconciliation-report>
        `;

      case 'budget-vs-actual':
        return html`
          <te-budget-vs-actual-report
            .ledgerState=${this.ledgerState}
            .referenceDate=${this.referenceDate}
            .initialBudgetId=${this.savedBudgetId || this.budgetTarget?.budgetId || ''}
            .targetSeq=${this.budgetTarget?.seq ?? 0}
          ></te-budget-vs-actual-report>
        `;

      case 'capital-gains':
        return html`
          <te-capital-gains-report
            .ledgerState=${this.ledgerState}
            startDate=${this.startDate}
            endDate=${this.endDate}
          ></te-capital-gains-report>
        `;

      case 'forecast':
      case 'income-expense':
      case 'net-worth':
        if (this.reportKind === 'forecast' && this.effectiveTableLayout !== 'pivot') {
          return html`
            <te-forecast-report-panel
              .ledgerState=${this.ledgerState}
              .referenceDate=${this.referenceDate}
              .filter=${this.nonDateFilter}
              .includeUnused=${this.includeUnused}
              .savedBudgetId=${this.savedBudgetId}
              .activeTitle=${this.activeTitle}
            ></te-forecast-report-panel>
          `;
        }
        return html`
          <te-summary-report-panel
            .reportKind=${this.reportKind}
            .ledgerState=${this.ledgerState}
            .referenceDate=${this.referenceDate}
            .isSavedReport=${this.isSavedReport}
            .activeTitle=${this.activeTitle}
            .startDate=${this.startDate}
            .endDate=${this.endDate}
            .interval=${this.interval}
            .fiscalStartMonth=${this.fiscalStartMonth}
            .filter=${this.nonDateFilter}
            .detailLevel=${this.detailLevel}
            .convertCurrency=${this.convertCurrency}
            .showRowTotals=${this.showRowTotals}
            .showColumnTotals=${this.showColumnTotals}
            .includeUnused=${this.includeUnused}
            .skipZero=${this.skipZero}
            .negateExpenses=${this.negateExpenses}
            .includeForecast=${this.includeForecast}
            .includeSchedules=${this.includeSchedules}
            .includeActuals=${this.includeActuals}
            .includeMovingAverage=${this.includeMovingAverage}
            .forecastHistoryDays=${this.forecastHistoryDays}
            .tableLayoutChoice=${this.tableLayoutChoice}
            .effectiveTableLayout=${this.effectiveTableLayout}
            .chartType=${this.chartType}
            .showChart=${this.showChart}
          ></te-summary-report-panel>
        `;

      case 'category-breakdown':
      case 'payee-summary':
      case 'tag-summary':
      case 'investment-worth':
        return html`
          <te-entity-report-panel
            .reportKind=${this.reportKind}
            .ledgerState=${this.ledgerState}
            .startDate=${this.startDate}
            .endDate=${this.endDate}
            .filter=${this.nonDateFilter}
            .chartType=${this.chartType}
            .showChart=${this.showChart}
          ></te-entity-report-panel>
        `;
    }
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-report-canvas': TeReportCanvas;
  }
}
