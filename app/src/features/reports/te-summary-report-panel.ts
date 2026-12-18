// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Interactive 2D Pivot / Timeline + Chart panel component (`<te-summary-report-panel>`)
 * rendering `Income & Expenses` and `Net Worth Over Time` reports with multi-series
 * KMyMoney pivot charts, single-sided chart scaling, and click-to-drilldown.
 */

import '@twinentry/charts/define/te-financial-chart';
import type {
  CartesianChartStyle,
  ChartDatum,
  ChartSeries,
  TeFinancialChart,
} from '@twinentry/charts';
import {
  PIVOT_AUTO_MAX_COLUMNS,
  accountGroupForType,
  computeAccountBalances,
  computeIncomeExpenseByPeriod,
  computeIncomeExpensePivot,
  computeNetWorthPivot,
  computeNetWorthTimeline,
  currencySpecForCommodity,
  extractPivotChartSeries,
  formatAccountPath,
  formatMoney,
  isNegativeRational,
  matchesAccountGroupFilter,
  rationalToApproxNumber,
  type CurrencyFormatSpec,
  type IsoDate,
  type LedgerState,
  type PivotReportGrid,
  type PivotTableLayoutMode,
  type ReportChartType,
  type ReportDetailLevel,
  type ReportInterval,
  type TransactionFilterSpec,
} from '@twinentry/core';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, html, nothing, type TemplateResult } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import type { LedgerFilterSpec } from '../../state/workspace-state.js';
import './te-pivot-report-table.js';
import { teSummaryReportPanelCss } from './te-summary-report-panel.css.js';

function cartesianStyleFor(chartType?: ReportChartType): CartesianChartStyle {
  if (chartType === 'line') return 'line';
  if (chartType === 'stacked-bar') return 'stacked-bar';
  return 'bar';
}

/**
 * Summary Pivot & Chart report panel (`<te-summary-report-panel>`) for Income & Expenses and Net Worth.
 *
 * @fires table-layout-change - Emitted with `{ mode }` when switching between Pivot Grid and Timeline.
 * @fires open-account-ledger - Emitted with `{ accountId }` when opening an account ledger from a chart or pivot row.
 * @fires report-drilldown - Emitted with `LedgerFilterSpec` when drilling down from a chart point, pivot cell, or timeline row.
 */
@customElement('te-summary-report-panel')
export class TeSummaryReportPanel extends LitElement {
  static styles = [teTokensCss, ...teSummaryReportPanelCss];

  @property({ type: String }) public reportKind: 'income-expense' | 'net-worth' = 'income-expense';
  @property({ attribute: false }) public ledgerState!: LedgerState;
  @property({ type: Boolean }) public isSavedReport = false;
  @property({ type: String }) public activeTitle = '';
  @property({ type: String }) public startDate: IsoDate = '';
  @property({ type: String }) public endDate: IsoDate = '';
  @property({ type: String }) public interval: ReportInterval = 'month';
  @property({ type: Number }) public fiscalStartMonth = 1;
  @property({ attribute: false }) public filter?: TransactionFilterSpec;
  @property({ type: String }) public detailLevel: ReportDetailLevel = 'all';
  @property({ type: Boolean }) public convertCurrency = true;
  @property({ type: Boolean }) public showRowTotals = true;
  @property({ type: Boolean }) public showColumnTotals = true;
  @property({ type: Boolean }) public includeUnused = false;
  @property({ type: Boolean }) public skipZero = false;
  @property({ type: Boolean }) public negateExpenses = false;
  @property({ type: String }) public tableLayoutChoice: PivotTableLayoutMode = 'auto';
  @property({ type: String }) public effectiveTableLayout: 'pivot' | 'timeline' = 'pivot';
  @property({ type: String }) public chartType: ReportChartType = 'bar';
  @property({ type: Boolean }) public showChart = true;

  private emitLayoutChange(mode: 'pivot' | 'timeline'): void {
    this.dispatchEvent(
      new CustomEvent<{ mode: 'pivot' | 'timeline' }>('table-layout-change', {
        detail: { mode },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private emitOpenAccount(accountId: string): void {
    this.dispatchEvent(
      new CustomEvent<{ accountId: string }>('open-account-ledger', {
        detail: { accountId },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private emitDrilldown(filter: LedgerFilterSpec): void {
    this.dispatchEvent(
      new CustomEvent<LedgerFilterSpec>('report-drilldown', {
        detail: { ...filter, globalAllAccounts: true },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private handleDrillKey(ev: KeyboardEvent, filter: LedgerFilterSpec): void {
    if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      this.emitDrilldown(filter);
    }
  }

  private multiSeriesCurrencyLabel(baseCcy: string, grid: PivotReportGrid): string {
    if (this.convertCurrency) return baseCcy;
    const ccys = new Set<string>();
    for (const sec of grid.sections) {
      if (sec.commodityId === '__mixed__') return 'Native';
      ccys.add(sec.commodityId);
    }
    if (ccys.size === 1) return Array.from(ccys)[0];
    return ccys.size === 0 ? baseCcy : 'Native';
  }

  private renderChart(
    chartTitle: string,
    mode: TeFinancialChart['mode'],
    data: ChartDatum[],
    multiSeries: readonly ChartSeries[] | null,
    grid: PivotReportGrid,
    onDrill: (key: string) => void,
  ): TemplateResult | typeof nothing {
    if (!this.showChart || this.chartType === 'none') return nothing;
    const chartStyle = cartesianStyleFor(this.chartType);
    if (multiSeries) {
      return html`
        <te-financial-chart
          chartTitle=${chartTitle}
          mode="multi-series"
          .chartStyle=${chartStyle}
          .skipZero=${this.skipZero}
          .series=${multiSeries}
          .xLabels=${grid.columns.map((c) => c.label)}
          .xKeys=${grid.columns.map((c) => c.key)}
          @chart-drilldown=${(e: CustomEvent<{ key: string }>) => onDrill(e.detail.key)}
        ></te-financial-chart>
      `;
    }
    return html`
      <te-financial-chart
        chartTitle=${chartTitle}
        mode=${mode}
        .chartStyle=${chartStyle}
        .skipZero=${this.skipZero}
        .data=${data}
        @chart-drilldown=${(e: CustomEvent<{ key: string }>) => onDrill(e.detail.key)}
      ></te-financial-chart>
    `;
  }

  private renderTableModeBar(columnCount: number): TemplateResult {
    const isPivot = this.effectiveTableLayout === 'pivot';
    const autoSwitchedToTimeline =
      this.tableLayoutChoice === 'auto' && !isPivot && columnCount > PIVOT_AUTO_MAX_COLUMNS;
    const detailLabel =
      this.detailLevel === 'top-level'
        ? 'Top-level'
        : this.detailLevel === 'groups'
          ? 'Group totals'
          : this.detailLevel === 'total'
            ? 'Grand total'
            : 'All rows & subtotals';
    const unit = columnCount === 1 ? 'period' : 'periods';
    const hint = isPivot
      ? `${detailLabel} · ${columnCount} ${unit}`
      : autoSwitchedToTimeline
        ? `Timeline Summary (${columnCount} periods > ${PIVOT_AUTO_MAX_COLUMNS})`
        : `Timeline Summary (${columnCount} ${unit})`;

    return html`
      <div class="pivot-mode-bar" data-testid="report-table-mode-bar">
        <span class="pivot-mode-hint">${hint}</span>
        <div class="pivot-mode-btns" role="group" aria-label="Report table layout">
          <button
            type="button"
            class="te-btn te-btn-sm ${isPivot ? 'te-btn-primary' : ''}"
            data-testid="report-layout-pivot"
            aria-pressed=${isPivot ? 'true' : 'false'}
            @click=${() => this.emitLayoutChange('pivot')}
          >
            Pivot Grid
          </button>
          <button
            type="button"
            class="te-btn te-btn-sm ${!isPivot ? 'te-btn-primary' : ''}"
            data-testid="report-layout-timeline"
            aria-pressed=${!isPivot ? 'true' : 'false'}
            @click=${() => this.emitLayoutChange('timeline')}
          >
            Timeline
          </button>
        </div>
      </div>
    `;
  }

  private renderPivotTable(grid: PivotReportGrid): TemplateResult {
    return html`
      <te-pivot-report-table
        .ledgerState=${this.ledgerState}
        .grid=${grid}
        .startDate=${this.startDate}
        .endDate=${this.endDate}
        @pivot-drilldown=${(e: CustomEvent<LedgerFilterSpec>) => {
          e.stopPropagation();
          this.emitDrilldown(e.detail);
        }}
        @pivot-open-account=${(e: CustomEvent<{ accountId: string }>) => {
          e.stopPropagation();
          this.emitOpenAccount(e.detail.accountId);
        }}
      ></te-pivot-report-table>
    `;
  }

  private renderIncomeExpense(baseCcy: string, baseSpec: CurrencyFormatSpec): TemplateResult {
    const grid = computeIncomeExpensePivot(this.ledgerState, this.startDate, this.endDate, {
      interval: this.interval,
      fiscalStartMonth: this.fiscalStartMonth,
      detailLevel: this.detailLevel,
      showRowTotals: this.showRowTotals,
      showColumnTotals: this.showColumnTotals,
      includeUnused: this.includeUnused,
      negateExpenses: this.negateExpenses,
      convertCurrency: this.convertCurrency,
      filter: this.filter,
    });
    const rows = computeIncomeExpenseByPeriod(
      this.ledgerState,
      this.startDate,
      this.endDate,
      this.interval,
      this.fiscalStartMonth,
      this.filter,
    );
    const hasIncome = rows.some((r) => r.income.num !== 0n);
    const hasExpense = rows.some((r) => r.expense.num !== 0n);
    const expenseOnly = !hasIncome && hasExpense;
    const incomeOnly = hasIncome && !hasExpense;
    const useMultiSeries =
      (this.isSavedReport || this.chartType === 'line' || this.chartType === 'stacked-bar') &&
      (this.detailLevel === 'all' || this.detailLevel === 'top-level');
    const multiSeries = useMultiSeries ? extractPivotChartSeries(this.ledgerState, grid) : null;
    const chartData: ChartDatum[] = rows.map((r) => ({
      key: `${r.startDate}..${r.endDate}`,
      label: r.label,
      primary: expenseOnly ? 0 : rationalToApproxNumber(r.income),
      secondary: incomeOnly ? 0 : rationalToApproxNumber(r.expense),
      net: expenseOnly || incomeOnly ? undefined : rationalToApproxNumber(r.netSavings),
      formattedPrimary: incomeOnly
        ? formatMoney(r.income, baseSpec)
        : `In ${formatMoney(r.income, baseSpec)}`,
      formattedSecondary: expenseOnly
        ? formatMoney(r.expense, baseSpec)
        : incomeOnly
          ? undefined
          : `Out ${formatMoney(r.expense, baseSpec)}`,
      formattedNet: expenseOnly || incomeOnly ? undefined : formatMoney(r.netSavings, baseSpec),
    }));
    const chartTitle = useMultiSeries
      ? `${this.activeTitle} (${this.multiSeriesCurrencyLabel(baseCcy, grid)})`
      : expenseOnly
        ? `Expenses (${baseCcy})`
        : incomeOnly
          ? `Income (${baseCcy})`
          : `Income vs. Expenses (${baseCcy})`;

    return html`
      ${this.renderChart(chartTitle, 'income-expense', chartData, multiSeries, grid, (key) => {
        const [s, end] = key.split('..');
        if (!useMultiSeries || (s && end)) this.emitDrilldown({ startDate: s, endDate: end });
      })}
      <div class="card">
        ${this.renderTableModeBar(grid.columns.length)}
        ${
          this.effectiveTableLayout === 'pivot'
            ? this.renderPivotTable(grid)
            : html`
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Period</th>
                      ${!expenseOnly ? html`<th scope="col" class="te-num">Income</th>` : nothing}
                      ${!incomeOnly ? html`<th scope="col" class="te-num">Expenses</th>` : nothing}
                      ${
                        !expenseOnly && !incomeOnly
                          ? html`<th scope="col" class="te-num">Net Savings</th>`
                          : nothing
                      }
                    </tr>
                  </thead>
                  <tbody>
                    ${rows.map((r) => {
                      const spec: LedgerFilterSpec = { startDate: r.startDate, endDate: r.endDate };
                      return html`
                        <tr
                          tabindex="0"
                          class="drill-row"
                          @click=${() => this.emitDrilldown(spec)}
                          @keydown=${(e: KeyboardEvent) => this.handleDrillKey(e, spec)}
                        >
                          <td>
                            <strong>${r.label}</strong>
                            <span style="color:var(--_te-text-muted);font-size:11px">
                              (${r.startDate} → ${r.endDate})
                            </span>
                          </td>
                          ${
                            !expenseOnly
                              ? html`<td class="te-num te-pos">
                                  ${formatMoney(r.income, baseSpec)}
                                </td>`
                              : nothing
                          }
                          ${
                            !incomeOnly
                              ? html`<td class="te-num te-neg">
                                  ${formatMoney(r.expense, baseSpec)}
                                </td>`
                              : nothing
                          }
                          ${
                            !expenseOnly && !incomeOnly
                              ? html`<td
                                  class="te-num ${
                                    isNegativeRational(r.netSavings) ? 'te-neg' : 'te-pos'
                                  }"
                                  style="font-weight:600"
                                >
                                  ${formatMoney(r.netSavings, baseSpec)}
                                </td>`
                              : nothing
                          }
                        </tr>
                      `;
                    })}
                  </tbody>
                </table>
              `
        }
      </div>
    `;
  }

  private buildNetWorthPieData(baseSpec: CurrencyFormatSpec): ChartDatum[] {
    const snap = computeAccountBalances(this.ledgerState, this.endDate);
    const acctFilter =
      this.filter?.accountIds && this.filter.accountIds.length > 0
        ? new Set(this.filter.accountIds)
        : null;
    const acctGroups =
      this.filter?.accountGroups && this.filter.accountGroups.length > 0
        ? this.filter.accountGroups
        : null;
    return Object.entries(snap.byAccount)
      .filter(([id, bal]) => {
        if (bal.baseTotal.num === 0n) return false;
        if (acctFilter && !acctFilter.has(id)) return false;
        const acct = this.ledgerState.accounts[id];
        if (!acct) return false;
        const grp = accountGroupForType(acct.type);
        if (grp !== 'asset' && grp !== 'liability') return false;
        return !acctGroups || matchesAccountGroupFilter(acct.type, acctGroups);
      })
      .map(([id, bal]) => ({
        key: id,
        label: formatAccountPath(this.ledgerState.accounts, id),
        primary: Math.abs(rationalToApproxNumber(bal.baseTotal)),
        formattedPrimary: formatMoney(bal.baseTotal, baseSpec),
      }))
      .sort((a, b) => b.primary - a.primary);
  }

  private renderNetWorth(baseCcy: string, baseSpec: CurrencyFormatSpec): TemplateResult {
    const grid = computeNetWorthPivot(this.ledgerState, this.startDate, this.endDate, {
      interval: this.interval,
      fiscalStartMonth: this.fiscalStartMonth,
      detailLevel: this.detailLevel,
      showRowTotals: this.showRowTotals,
      showColumnTotals: this.showColumnTotals,
      includeUnused: this.includeUnused,
      convertCurrency: this.convertCurrency,
      filter: this.filter,
    });
    const points = computeNetWorthTimeline(
      this.ledgerState,
      this.startDate,
      this.endDate,
      this.interval,
      this.fiscalStartMonth,
      this.filter,
    );
    const isPieOrRing = this.chartType === 'pie' || this.chartType === 'ring';
    const useMultiSeries =
      !isPieOrRing &&
      (this.isSavedReport || this.chartType === 'line' || this.chartType === 'stacked-bar') &&
      (this.detailLevel === 'all' || this.detailLevel === 'top-level');
    const multiSeries = useMultiSeries ? extractPivotChartSeries(this.ledgerState, grid) : null;
    const chartData: ChartDatum[] = isPieOrRing
      ? this.buildNetWorthPieData(baseSpec)
      : points.map((p) => ({
          key: p.asOfDate,
          label: p.label,
          primary: rationalToApproxNumber(p.assets),
          secondary: rationalToApproxNumber(p.liabilities),
          net: rationalToApproxNumber(p.netWorth),
          formattedPrimary: `Assets ${formatMoney(p.assets, baseSpec)}`,
          formattedSecondary: `Liab ${formatMoney(p.liabilities, baseSpec)}`,
          formattedNet: formatMoney(p.netWorth, baseSpec),
        }));
    const chartTitle = useMultiSeries
      ? `${this.activeTitle} (${this.multiSeriesCurrencyLabel(baseCcy, grid)})`
      : isPieOrRing
        ? `Account Balances as of ${this.endDate} (${baseCcy})`
        : `Net Worth Over Time (${baseCcy})`;
    const mode: TeFinancialChart['mode'] = isPieOrRing
      ? (this.chartType as 'pie' | 'ring')
      : 'net-worth';

    return html`
      ${this.renderChart(chartTitle, mode, chartData, multiSeries, grid, (key) => {
        if (isPieOrRing && key) {
          this.emitOpenAccount(key);
        } else {
          this.emitDrilldown({ endDate: key || this.endDate });
        }
      })}
      <div class="card">
        ${this.renderTableModeBar(grid.columns.length)}
        ${
          this.effectiveTableLayout === 'pivot'
            ? this.renderPivotTable(grid)
            : html`
                <table>
                  <thead>
                    <tr>
                      <th scope="col">As Of</th>
                      <th scope="col" class="te-num">Total Assets</th>
                      <th scope="col" class="te-num">Total Liabilities</th>
                      <th scope="col" class="te-num">Net Worth</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${[...points].reverse().map(
                      (p) => html`
                        <tr
                          tabindex="0"
                          class="drill-row"
                          @click=${() => this.emitDrilldown({ endDate: p.asOfDate })}
                          @keydown=${(e: KeyboardEvent) =>
                            this.handleDrillKey(e, { endDate: p.asOfDate })}
                        >
                          <td><strong>${p.label}</strong> (${p.asOfDate})</td>
                          <td class="te-num te-pos">${formatMoney(p.assets, baseSpec)}</td>
                          <td class="te-num te-neg">${formatMoney(p.liabilities, baseSpec)}</td>
                          <td class="te-num" style="font-weight:700">
                            ${formatMoney(p.netWorth, baseSpec)}
                          </td>
                        </tr>
                      `,
                    )}
                  </tbody>
                </table>
              `
        }
      </div>
    `;
  }

  protected render() {
    if (!this.ledgerState) return nothing;
    const baseCcy = this.ledgerState.fileMeta.baseCurrencyId;
    const baseSpec = currencySpecForCommodity(this.ledgerState, baseCcy);
    return this.reportKind === 'net-worth'
      ? this.renderNetWorth(baseCcy, baseSpec)
      : this.renderIncomeExpense(baseCcy, baseSpec);
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-summary-report-panel': TeSummaryReportPanel;
  }
}
