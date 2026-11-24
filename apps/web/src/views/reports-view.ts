// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Interactive Financial Reports & Charts workspace (`<te-reports-view>`).
 *
 * Renders:
 * - Income & Expenses by Period,
 * - Net Worth Over Time,
 * - Category Breakdown,
 * - Payee Summary,
 * - Investment Portfolio Performance,
 * with 1-click drilldown from any chart bar/point or table row into a filtered Ledger view.
 */

import '@twinentry/charts';
import type { ChartDatum } from '@twinentry/charts';
import {
  addMonthsIso,
  computeCategoryBreakdown,
  computeIncomeExpenseByPeriod,
  computeInvestmentHoldings,
  computeNetWorthTimeline,
  computePayeeSummary,
  formatMoney,
  isNegativeRational,
  rationalToApproxNumber,
  startOfYearIso,
  type IsoDate,
  type LedgerState,
  type ReportInterval,
  type ReportKind,
} from '@twinentry/core';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';

export interface ReportDrilldownEventDetail {
  readonly categoryId?: string;
  readonly query?: string;
  readonly startDate?: IsoDate;
  readonly endDate?: IsoDate;
}

@customElement('te-reports-view')
export class TeReportsView extends LitElement {
  static styles = [
    teTokensCss,
    css`
      :host {
        display: block;
        height: 100%;
        overflow-y: auto;
        padding: 16px 20px 28px;
      }

      .wrap {
        max-width: 1280px;
        margin: 0 auto;
        display: flex;
        flex-direction: column;
        gap: 14px;
      }

      .preset-bar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
      }

      .preset-tabs {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }

      .filter-row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 10px;
        padding: 8px 12px;
        background: var(--_te-bg-surface);
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-md);
        font-size: 12px;
      }

      .card {
        background: var(--_te-bg-surface);
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-md);
        overflow: hidden;
      }

      table {
        width: 100%;
        border-collapse: collapse;
        font-size: 12px;
      }

      th {
        padding: 7px 12px;
        text-align: left;
        color: var(--_te-text-muted);
        border-bottom: 1px solid var(--_te-border-strong);
        background: var(--_te-bg-subtle);
      }

      th.te-num {
        text-align: right;
      }

      td {
        padding: 7px 12px;
        border-bottom: 1px solid var(--_te-border);
      }

      tr.drill-row {
        cursor: pointer;
      }

      tr.drill-row:hover td {
        background: var(--_te-bg-hover);
      }

      tr:last-child td {
        border-bottom: none;
      }
    `,
  ];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ type: String })
  public referenceDate: IsoDate = '2026-04-15';

  @state()
  private reportKind: ReportKind = 'income-expense';

  @state()
  private startDate: IsoDate = '2026-01-01';

  @state()
  private endDate: IsoDate = '';

  @state()
  private interval: ReportInterval = 'month';

  protected willUpdate(): void {
    if (!this.endDate) {
      this.endDate = this.referenceDate;
      this.startDate = startOfYearIso(this.referenceDate);
    }
  }

  private emitDrilldown(detail: ReportDrilldownEventDetail): void {
    this.dispatchEvent(
      new CustomEvent('report-drilldown', {
        detail,
        bubbles: true,
        composed: true,
      })
    );
  }

  private renderIncomeExpense(baseCcy: string) {
    const rows = computeIncomeExpenseByPeriod(
      this.ledgerState,
      this.startDate,
      this.endDate,
      this.interval
    );

    const chartData: ChartDatum[] = rows.map((r) => ({
      key: `${r.startDate}..${r.endDate}`,
      label: r.label,
      primary: rationalToApproxNumber(r.income),
      secondary: rationalToApproxNumber(r.expense),
      net: rationalToApproxNumber(r.netSavings),
      formattedPrimary: `In ${formatMoney(r.income, baseCcy)}`,
      formattedSecondary: `Out ${formatMoney(r.expense, baseCcy)}`,
      formattedNet: formatMoney(r.netSavings, baseCcy),
    }));

    return html`
      <te-financial-chart
        chartTitle="Income vs. Expenses (${baseCcy})"
        mode="income-expense"
        .data=${chartData}
        @chart-drilldown=${(e: CustomEvent<{ key: string }>) => {
          const [s, end] = e.detail.key.split('..');
          this.emitDrilldown({ startDate: s, endDate: end });
        }}
      ></te-financial-chart>

      <div class="card">
        <table>
          <thead>
            <tr>
              <th>Period</th>
              <th class="te-num">Income</th>
              <th class="te-num">Expenses</th>
              <th class="te-num">Net Savings</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map(
              (r) => html`
                <tr
                  class="drill-row"
                  @click=${() =>
                    this.emitDrilldown({
                      startDate: r.startDate,
                      endDate: r.endDate,
                    })}
                >
                  <td><strong>${r.label}</strong></td>
                  <td class="te-num te-pos">${formatMoney(r.income, baseCcy)}</td>
                  <td class="te-num te-neg">${formatMoney(r.expense, baseCcy)}</td>
                  <td
                    class="te-num ${isNegativeRational(r.netSavings) ? 'te-neg' : 'te-pos'}"
                    style="font-weight:600"
                  >
                    ${formatMoney(r.netSavings, baseCcy)}
                  </td>
                </tr>
              `
            )}
          </tbody>
        </table>
      </div>
    `;
  }

  private renderNetWorth(baseCcy: string) {
    const points = computeNetWorthTimeline(
      this.ledgerState,
      this.startDate,
      this.endDate,
      this.interval
    );

    const chartData: ChartDatum[] = points.map((p) => ({
      key: p.asOfDate,
      label: p.label,
      primary: rationalToApproxNumber(p.assets),
      secondary: rationalToApproxNumber(p.liabilities),
      net: rationalToApproxNumber(p.netWorth),
      formattedPrimary: `Assets ${formatMoney(p.assets, baseCcy)}`,
      formattedSecondary: `Liab ${formatMoney(p.liabilities, baseCcy)}`,
      formattedNet: formatMoney(p.netWorth, baseCcy),
    }));

    return html`
      <te-financial-chart
        chartTitle="Net Worth Over Time (${baseCcy})"
        mode="net-worth"
        .data=${chartData}
        @chart-drilldown=${(e: CustomEvent<{ key: string }>) => {
          this.emitDrilldown({ endDate: e.detail.key });
        }}
      ></te-financial-chart>

      <div class="card">
        <table>
          <thead>
            <tr>
              <th>As Of</th>
              <th class="te-num">Total Assets</th>
              <th class="te-num">Total Liabilities</th>
              <th class="te-num">Net Worth</th>
            </tr>
          </thead>
          <tbody>
            ${points.map(
              (p) => html`
                <tr
                  class="drill-row"
                  @click=${() => this.emitDrilldown({ endDate: p.asOfDate })}
                >
                  <td><strong>${p.label}</strong> (${p.asOfDate})</td>
                  <td class="te-num te-pos">${formatMoney(p.assets, baseCcy)}</td>
                  <td class="te-num te-neg">${formatMoney(p.liabilities, baseCcy)}</td>
                  <td class="te-num" style="font-weight:700">
                    ${formatMoney(p.netWorth, baseCcy)}
                  </td>
                </tr>
              `
            )}
          </tbody>
        </table>
      </div>
    `;
  }

  private renderCategories(baseCcy: string) {
    const breakdown = computeCategoryBreakdown(
      this.ledgerState,
      this.startDate,
      this.endDate
    );
    const expenseRows = breakdown.rows.filter((r) => r.group === 'expense');

    const chartData: ChartDatum[] = expenseRows.map((r) => ({
      key: r.categoryId,
      label: r.categoryPath,
      primary: rationalToApproxNumber(r.total),
      formattedPrimary: formatMoney(r.total, baseCcy),
    }));

    return html`
      <te-financial-chart
        chartTitle="Expense Breakdown by Category (${baseCcy})"
        mode="category-bars"
        .data=${chartData}
        @chart-drilldown=${(e: CustomEvent<{ key: string }>) => {
          this.emitDrilldown({
            categoryId: e.detail.key,
            startDate: this.startDate,
            endDate: this.endDate,
          });
        }}
      ></te-financial-chart>

      <div class="card">
        <table>
          <thead>
            <tr>
              <th>Category</th>
              <th>Type</th>
              <th class="te-num">Transactions</th>
              <th class="te-num">Total (${baseCcy})</th>
            </tr>
          </thead>
          <tbody>
            ${breakdown.rows.map(
              (r) => html`
                <tr
                  class="drill-row"
                  data-testid="report-cat-row-${r.categoryId}"
                  @click=${() =>
                    this.emitDrilldown({
                      categoryId: r.categoryId,
                      startDate: this.startDate,
                      endDate: this.endDate,
                    })}
                >
                  <td><strong>${r.categoryPath}</strong></td>
                  <td><span class="te-badge">${r.group}</span></td>
                  <td class="te-num">${r.transactionCount}</td>
                  <td class="te-num ${r.group === 'income' ? 'te-pos' : 'te-neg'}">
                    ${formatMoney(r.total, baseCcy)}
                  </td>
                </tr>
              `
            )}
          </tbody>
        </table>
      </div>
    `;
  }

  private renderPayeeSummary(baseCcy: string) {
    const rows = computePayeeSummary(this.ledgerState, this.startDate, this.endDate);
    return html`
      <div class="card">
        <table>
          <thead>
            <tr>
              <th>Payee</th>
              <th class="te-num">Transactions</th>
              <th class="te-num">Net Expense / (Income)</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map(
              (r) => html`
                <tr
                  class="drill-row"
                  @click=${() =>
                    this.emitDrilldown({
                      query: r.name,
                      startDate: this.startDate,
                      endDate: this.endDate,
                    })}
                >
                  <td><strong>${r.name}</strong></td>
                  <td class="te-num">${r.transactionCount}</td>
                  <td class="te-num">${formatMoney(r.netOutflow, baseCcy)}</td>
                </tr>
              `
            )}
          </tbody>
        </table>
      </div>
    `;
  }

  private renderInvestmentReport(baseCcy: string) {
    const holdings = computeInvestmentHoldings(
      this.ledgerState,
      undefined,
      this.endDate
    );
    const chartData: ChartDatum[] = holdings.map((h) => ({
      key: h.symbol,
      label: `${h.symbol} — ${h.name}`,
      primary: rationalToApproxNumber(h.marketValueBase),
      formattedPrimary: formatMoney(h.marketValueBase, baseCcy),
    }));

    return html`
      <te-financial-chart
        chartTitle="Holdings Allocation (${baseCcy})"
        mode="category-bars"
        .data=${chartData}
      ></te-financial-chart>
      <div class="card">
        <table>
          <thead>
            <tr>
              <th>Symbol</th>
              <th>Name</th>
              <th class="te-num">Net Invested</th>
              <th class="te-num">Market Value</th>
              <th class="te-num">Dividends</th>
              <th class="te-num">Total Return</th>
            </tr>
          </thead>
          <tbody>
            ${holdings.map(
              (h) => html`
                <tr>
                  <td><strong>${h.symbol}</strong></td>
                  <td>${h.name}</td>
                  <td class="te-num">
                    ${formatMoney(h.netInvestedTrading, h.tradingCurrency)}
                  </td>
                  <td class="te-num">
                    ${formatMoney(h.marketValueTrading, h.tradingCurrency)}
                  </td>
                  <td class="te-num te-pos">
                    ${formatMoney(h.dividendsTrading, h.tradingCurrency)}
                  </td>
                  <td
                    class="te-num ${isNegativeRational(h.totalReturnTrading)
                      ? 'te-neg'
                      : 'te-pos'}"
                    style="font-weight:700"
                  >
                    ${formatMoney(h.totalReturnTrading, h.tradingCurrency)}
                  </td>
                </tr>
              `
            )}
          </tbody>
        </table>
      </div>
    `;
  }

  protected render() {
    if (!this.ledgerState) return nothing;
    const baseCcy = this.ledgerState.fileMeta.baseCurrencyId;

    const presets: ReadonlyArray<{ id: ReportKind; label: string }> = [
      { id: 'income-expense', label: 'Income & Expenses' },
      { id: 'net-worth', label: 'Net Worth Over Time' },
      { id: 'category-breakdown', label: 'Category Breakdown' },
      { id: 'payee-summary', label: 'Transactions by Payee' },
      { id: 'investment-worth', label: 'Investment Performance' },
    ];

    return html`
      <div class="wrap" data-doc-region="reports-workspace">
        <div class="preset-bar">
          <div class="preset-tabs">
            ${presets.map(
              (p) => html`
                <button
                  type="button"
                  class="te-btn te-btn-sm ${this.reportKind === p.id ? 'te-btn-primary' : ''}"
                  data-testid="report-tab-${p.id}"
                  @click=${() => {
                    this.reportKind = p.id;
                  }}
                >
                  ${p.label}
                </button>
              `
            )}
          </div>
        </div>

        <div class="filter-row">
          <label>
            From:
            <input
              type="date"
              class="te-input"
              .value=${this.startDate}
              @input=${(e: Event) => {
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
                this.endDate = (e.currentTarget as HTMLInputElement).value;
              }}
            />
          </label>
          <label>
            Interval:
            <select
              class="te-select"
              .value=${this.interval}
              @change=${(e: Event) => {
                this.interval = (e.currentTarget as HTMLSelectElement)
                  .value as ReportInterval;
              }}
            >
              <option value="month">Monthly</option>
              <option value="quarter">Quarterly</option>
              <option value="year">Yearly</option>
            </select>
          </label>
          <button
            type="button"
            class="te-btn te-btn-sm"
            @click=${() => {
              this.startDate = startOfYearIso(this.referenceDate);
              this.endDate = this.referenceDate;
            }}
          >
            YTD
          </button>
          <button
            type="button"
            class="te-btn te-btn-sm"
            @click=${() => {
              this.startDate = addMonthsIso(this.referenceDate, -5, 1);
              this.endDate = this.referenceDate;
            }}
          >
            Last 6 Months
          </button>
        </div>

        ${this.reportKind === 'income-expense'
          ? this.renderIncomeExpense(baseCcy)
          : this.reportKind === 'net-worth'
            ? this.renderNetWorth(baseCcy)
            : this.reportKind === 'category-breakdown'
              ? this.renderCategories(baseCcy)
              : this.reportKind === 'payee-summary'
                ? this.renderPayeeSummary(baseCcy)
                : this.renderInvestmentReport(baseCcy)}
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-reports-view': TeReportsView;
  }
}
