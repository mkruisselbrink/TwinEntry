// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Categorical & entity report panel component (`<te-entity-report-panel>`) rendering
 * `Category Breakdown`, `Payee Summary`, `Tag Summary`, and `Investment Performance`
 * with interactive charts and click-to-drilldown rows.
 */

import '@twinentry/charts/define/te-financial-chart';
import type { ChartDatum } from '@twinentry/charts';
import {
  computeCategoryBreakdown,
  computeInvestmentHoldings,
  computePayeeSummary,
  computeTagSummary,
  currencySpecForCommodity,
  formatMoney,
  isNegativeRational,
  rationalToApproxNumber,
  type CurrencyFormatSpec,
  type IsoDate,
  type LedgerState,
  type ReportChartType,
  type TransactionFilterSpec,
} from '@twinentry/core';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, html, nothing, type TemplateResult } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import type { LedgerFilterSpec } from '../../state/workspace-state.js';
import { teSummaryReportPanelCss } from './te-summary-report-panel.css.js';

export type EntityReportKind =
  'category-breakdown' | 'payee-summary' | 'tag-summary' | 'investment-worth';

/**
 * Categorical & entity summary report panel (`<te-entity-report-panel>`).
 *
 * @fires open-account-ledger - Emitted with `{ accountId }` when opening a security/account ledger from the investment chart.
 * @fires report-drilldown - Emitted with `LedgerFilterSpec` when clicking a category, payee, or tag row or chart slice.
 */
@customElement('te-entity-report-panel')
export class TeEntityReportPanel extends LitElement {
  static styles = [teTokensCss, ...teSummaryReportPanelCss];

  @property({ type: String }) public reportKind: EntityReportKind = 'category-breakdown';
  @property({ attribute: false }) public ledgerState!: LedgerState;
  @property({ type: String }) public startDate: IsoDate = '';
  @property({ type: String }) public endDate: IsoDate = '';
  @property({ attribute: false }) public filter?: TransactionFilterSpec;
  @property({ type: String }) public chartType: ReportChartType = 'bar';
  @property({ type: Boolean }) public showChart = true;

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

  private renderCategories(baseCcy: string, baseSpec: CurrencyFormatSpec): TemplateResult {
    const breakdown = computeCategoryBreakdown(
      this.ledgerState,
      this.startDate,
      this.endDate,
      this.filter,
    );
    const expenseRows = breakdown.rows.filter((r) => r.group === 'expense');
    const incomeRows = breakdown.rows.filter((r) => r.group === 'income');
    const chartRows = expenseRows.length > 0 ? expenseRows : incomeRows;
    const chartLabelPrefix = expenseRows.length > 0 ? 'Expense' : 'Income';
    const chartMode =
      this.chartType === 'pie' ? 'pie' : this.chartType === 'ring' ? 'ring' : 'category-bars';

    const chartData: ChartDatum[] = chartRows.map((r) => ({
      key: r.categoryId,
      label: r.categoryPath,
      primary: rationalToApproxNumber(r.total),
      formattedPrimary: formatMoney(r.total, baseSpec),
    }));

    const shouldRenderChart = this.showChart && this.chartType !== 'none';

    return html`
      ${
        shouldRenderChart
          ? html`
              <te-financial-chart
                chartTitle="${chartLabelPrefix} Breakdown by Category (${baseCcy})"
                mode=${chartMode}
                .data=${chartData}
                @chart-drilldown=${(e: CustomEvent<{ key: string }>) => {
                  this.emitDrilldown({
                    categoryId: e.detail.key,
                    startDate: this.startDate,
                    endDate: this.endDate,
                  });
                }}
              ></te-financial-chart>
            `
          : nothing
      }

      <div class="card">
        <table>
          <thead>
            <tr>
              <th scope="col">Category</th>
              <th scope="col">Type</th>
              <th scope="col" class="te-num">Transactions</th>
              <th scope="col" class="te-num">Total (${baseCcy})</th>
            </tr>
          </thead>
          <tbody>
            ${breakdown.rows.map((r) => {
              const spec: LedgerFilterSpec = {
                categoryId: r.categoryId,
                startDate: this.startDate,
                endDate: this.endDate,
              };
              return html`
                <tr
                  tabindex="0"
                  class="drill-row"
                  data-testid="report-cat-row-${r.categoryId}"
                  @click=${() => this.emitDrilldown(spec)}
                  @keydown=${(e: KeyboardEvent) => this.handleDrillKey(e, spec)}
                >
                  <td><strong>${r.categoryPath}</strong></td>
                  <td><span class="te-badge">${r.group}</span></td>
                  <td class="te-num">${r.transactionCount}</td>
                  <td class="te-num ${r.group === 'income' ? 'te-pos' : 'te-neg'}">
                    ${formatMoney(r.total, baseSpec)}
                  </td>
                </tr>
              `;
            })}
          </tbody>
        </table>
      </div>
    `;
  }

  private renderPayeeSummary(baseSpec: CurrencyFormatSpec): TemplateResult {
    const rows = computePayeeSummary(this.ledgerState, this.startDate, this.endDate, this.filter);
    return html`
      <div class="card">
        <table>
          <thead>
            <tr>
              <th scope="col">Payee</th>
              <th scope="col" class="te-num">Transactions</th>
              <th scope="col" class="te-num">Net Expense / (Income)</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map((r) => {
              const spec: LedgerFilterSpec = {
                payeeId: r.entityId,
                startDate: this.startDate,
                endDate: this.endDate,
              };
              return html`
                <tr
                  tabindex="0"
                  class="drill-row"
                  @click=${() => this.emitDrilldown(spec)}
                  @keydown=${(e: KeyboardEvent) => this.handleDrillKey(e, spec)}
                >
                  <td><strong>${r.name}</strong></td>
                  <td class="te-num">${r.transactionCount}</td>
                  <td class="te-num">${formatMoney(r.netOutflow, baseSpec)}</td>
                </tr>
              `;
            })}
          </tbody>
        </table>
      </div>
    `;
  }

  private renderTagSummary(baseSpec: CurrencyFormatSpec): TemplateResult {
    const rows = computeTagSummary(this.ledgerState, this.startDate, this.endDate, this.filter);
    return html`
      <div class="card">
        <table>
          <thead>
            <tr>
              <th scope="col">Tag</th>
              <th scope="col" class="te-num">Transactions</th>
              <th scope="col" class="te-num">Net Expense / (Income)</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map((r) => {
              const spec: LedgerFilterSpec = {
                tagId: r.entityId,
                startDate: this.startDate,
                endDate: this.endDate,
              };
              return html`
                <tr
                  tabindex="0"
                  class="drill-row"
                  @click=${() => this.emitDrilldown(spec)}
                  @keydown=${(e: KeyboardEvent) => this.handleDrillKey(e, spec)}
                >
                  <td><strong>${r.name}</strong></td>
                  <td class="te-num">${r.transactionCount}</td>
                  <td class="te-num">${formatMoney(r.netOutflow, baseSpec)}</td>
                </tr>
              `;
            })}
          </tbody>
        </table>
      </div>
    `;
  }

  private renderInvestmentReport(baseCcy: string, baseSpec: CurrencyFormatSpec): TemplateResult {
    const allHoldings = computeInvestmentHoldings(this.ledgerState, undefined, this.endDate);
    const acctFilter =
      this.filter?.accountIds && this.filter.accountIds.length > 0
        ? new Set(this.filter.accountIds)
        : null;
    const holdings = acctFilter
      ? allHoldings.filter(
          (h) => acctFilter.has(h.stockAccountId) || acctFilter.has(h.investmentParentId),
        )
      : allHoldings;
    const chartMode =
      this.chartType === 'pie' ? 'pie' : this.chartType === 'ring' ? 'ring' : 'category-bars';
    const chartData: ChartDatum[] = holdings.map((h) => ({
      key: h.stockAccountId,
      label: `${h.symbol} — ${h.name}`,
      primary: rationalToApproxNumber(h.marketValueBase),
      formattedPrimary: formatMoney(h.marketValueBase, baseSpec),
    }));
    const shouldRenderChart = this.showChart && this.chartType !== 'none';

    return html`
      ${
        shouldRenderChart
          ? html`
              <te-financial-chart
                chartTitle="Holdings Allocation (${baseCcy})"
                mode=${chartMode}
                .data=${chartData}
                @chart-drilldown=${(e: CustomEvent<{ key: string }>) => {
                  if (e.detail.key) {
                    this.emitOpenAccount(e.detail.key);
                  }
                }}
              ></te-financial-chart>
            `
          : nothing
      }
      <div class="card">
        <table>
          <thead>
            <tr>
              <th scope="col">Symbol</th>
              <th scope="col">Name</th>
              <th scope="col" class="te-num">Net Invested</th>
              <th scope="col" class="te-num">Market Value</th>
              <th scope="col" class="te-num">Dividends</th>
              <th scope="col" class="te-num">Total Return</th>
            </tr>
          </thead>
          <tbody>
            ${holdings.map((h) => {
              const trSpec = currencySpecForCommodity(this.ledgerState, h.tradingCurrency);
              return html`
                <tr>
                  <td><strong>${h.symbol}</strong></td>
                  <td>${h.name}</td>
                  <td class="te-num">${formatMoney(h.netInvestedTrading, trSpec)}</td>
                  <td class="te-num">${formatMoney(h.marketValueTrading, trSpec)}</td>
                  <td class="te-num te-pos">${formatMoney(h.dividendsTrading, trSpec)}</td>
                  <td
                    class="te-num summary-num-bold ${
                      isNegativeRational(h.totalReturnTrading) ? 'te-neg' : 'te-pos'
                    }"
                  >
                    ${formatMoney(h.totalReturnTrading, trSpec)}
                  </td>
                </tr>
              `;
            })}
          </tbody>
        </table>
      </div>
    `;
  }

  protected render() {
    if (!this.ledgerState) return nothing;
    const baseCcy = this.ledgerState.fileMeta.baseCurrencyId;
    const baseSpec = currencySpecForCommodity(this.ledgerState, baseCcy);
    switch (this.reportKind) {
      case 'category-breakdown':
        return this.renderCategories(baseCcy, baseSpec);
      case 'payee-summary':
        return this.renderPayeeSummary(baseSpec);
      case 'tag-summary':
        return this.renderTagSummary(baseSpec);
      case 'investment-worth':
        return this.renderInvestmentReport(baseCcy, baseSpec);
    }
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-entity-report-panel': TeEntityReportPanel;
  }
}
