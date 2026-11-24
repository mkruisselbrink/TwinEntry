// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Interactive Financial Reports & Charts workspace (`<te-reports-view>`) with 1-click
 * and keyboard (`Enter`/`Space`) drilldown into `<te-ledger-pane>` via `LedgerFilterSpec`.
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
  computeTagSummary,
  currencySpecForCommodity,
  formatMoney,
  isNegativeRational,
  rationalToApproxNumber,
  startOfYearIso,
  type CurrencyFormatSpec,
  type IsoDate,
  type LedgerState,
  type ReportInterval,
  type ReportKind,
} from '@twinentry/core';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import type { LedgerFilterSpec } from '../state/workspace-state.js';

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

      tr.drill-row:focus-visible {
        outline: 2px solid var(--_te-accent);
        outline-offset: -2px;
      }

      tr:last-child td {
        border-bottom: none;
      }
    `,
  ];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ type: String })
  public referenceDate: IsoDate = '';

  @state()
  private reportKind: ReportKind = 'income-expense';

  @state()
  private startDate: IsoDate = '';

  @state()
  private endDate: IsoDate = '';

  @state()
  private datesCustomized = false;

  @state()
  private interval: ReportInterval = 'month';

  protected willUpdate(changed: PropertyValues<this>): void {
    if (this.referenceDate && (!this.endDate || (changed.has('referenceDate') && !this.datesCustomized))) {
      this.endDate = this.referenceDate;
      this.startDate = startOfYearIso(this.referenceDate);
    }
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

  private handleDrillKey(ev: KeyboardEvent, filter: LedgerFilterSpec): void {
    if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      this.emitDrilldown(filter);
    }
  }

  private renderIncomeExpense(baseCcy: string, baseSpec: CurrencyFormatSpec) {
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
      formattedPrimary: `In ${formatMoney(r.income, baseSpec)}`,
      formattedSecondary: `Out ${formatMoney(r.expense, baseSpec)}`,
      formattedNet: formatMoney(r.netSavings, baseSpec),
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
              <th scope="col">Period</th>
              <th scope="col" class="te-num">Income</th>
              <th scope="col" class="te-num">Expenses</th>
              <th scope="col" class="te-num">Net Savings</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map((r) => {
              const spec: LedgerFilterSpec = {
                startDate: r.startDate,
                endDate: r.endDate,
              };
              return html`
                <tr
                  tabindex="0"
                  class="drill-row"
                  @click=${() => this.emitDrilldown(spec)}
                  @keydown=${(e: KeyboardEvent) => this.handleDrillKey(e, spec)}
                >
                  <td><strong>${r.label}</strong></td>
                  <td class="te-num te-pos">${formatMoney(r.income, baseSpec)}</td>
                  <td class="te-num te-neg">${formatMoney(r.expense, baseSpec)}</td>
                  <td
                    class="te-num ${isNegativeRational(r.netSavings)
                      ? 'te-neg'
                      : 'te-pos'}"
                    style="font-weight:600"
                  >
                    ${formatMoney(r.netSavings, baseSpec)}
                  </td>
                </tr>
              `;
            })}
          </tbody>
        </table>
      </div>
    `;
  }

  private renderNetWorth(baseCcy: string, baseSpec: CurrencyFormatSpec) {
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
      formattedPrimary: `Assets ${formatMoney(p.assets, baseSpec)}`,
      formattedSecondary: `Liab ${formatMoney(p.liabilities, baseSpec)}`,
      formattedNet: formatMoney(p.netWorth, baseSpec),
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
              <th scope="col">As Of</th>
              <th scope="col" class="te-num">Total Assets</th>
              <th scope="col" class="te-num">Total Liabilities</th>
              <th scope="col" class="te-num">Net Worth</th>
            </tr>
          </thead>
          <tbody>
            ${points.map(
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
              `
            )}
          </tbody>
        </table>
      </div>
    `;
  }

  private renderCategories(baseCcy: string, baseSpec: CurrencyFormatSpec) {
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
      formattedPrimary: formatMoney(r.total, baseSpec),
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

  private renderPayeeSummary(baseSpec: CurrencyFormatSpec) {
    const rows = computePayeeSummary(this.ledgerState, this.startDate, this.endDate);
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

  private renderTagSummary(baseSpec: CurrencyFormatSpec) {
    const rows = computeTagSummary(this.ledgerState, this.startDate, this.endDate);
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

  private renderInvestmentReport(baseCcy: string, baseSpec: CurrencyFormatSpec) {
    const holdings = computeInvestmentHoldings(
      this.ledgerState,
      undefined,
      this.endDate
    );
    const chartData: ChartDatum[] = holdings.map((h) => ({
      key: h.symbol,
      label: `${h.symbol} — ${h.name}`,
      primary: rationalToApproxNumber(h.marketValueBase),
      formattedPrimary: formatMoney(h.marketValueBase, baseSpec),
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
              const trSpec = currencySpecForCommodity(
                this.ledgerState,
                h.tradingCurrency
              );
              return html`
                <tr>
                  <td><strong>${h.symbol}</strong></td>
                  <td>${h.name}</td>
                  <td class="te-num">${formatMoney(h.netInvestedTrading, trSpec)}</td>
                  <td class="te-num">${formatMoney(h.marketValueTrading, trSpec)}</td>
                  <td class="te-num te-pos">
                    ${formatMoney(h.dividendsTrading, trSpec)}
                  </td>
                  <td
                    class="te-num ${isNegativeRational(h.totalReturnTrading)
                      ? 'te-neg'
                      : 'te-pos'}"
                    style="font-weight:700"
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

    const presets: ReadonlyArray<{ id: ReportKind; label: string }> = [
      { id: 'income-expense', label: 'Income & Expenses' },
      { id: 'net-worth', label: 'Net Worth Over Time' },
      { id: 'category-breakdown', label: 'Category Breakdown' },
      { id: 'payee-summary', label: 'Transactions by Payee' },
      { id: 'tag-summary', label: 'Transactions by Tag' },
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
                this.datesCustomized = true;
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
                this.datesCustomized = true;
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
              <option value="month" ?selected=${this.interval === 'month'}>
                Monthly
              </option>
              <option value="quarter" ?selected=${this.interval === 'quarter'}>
                Quarterly
              </option>
              <option value="year" ?selected=${this.interval === 'year'}>Yearly</option>
            </select>
          </label>
          <button
            type="button"
            class="te-btn te-btn-sm"
            @click=${() => {
              this.datesCustomized = false;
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
              this.datesCustomized = true;
              this.startDate = addMonthsIso(this.referenceDate, -5, 1);
              this.endDate = this.referenceDate;
            }}
          >
            Last 6 Months
          </button>
        </div>

        ${this.reportKind === 'income-expense'
          ? this.renderIncomeExpense(baseCcy, baseSpec)
          : this.reportKind === 'net-worth'
            ? this.renderNetWorth(baseCcy, baseSpec)
            : this.reportKind === 'category-breakdown'
              ? this.renderCategories(baseCcy, baseSpec)
              : this.reportKind === 'payee-summary'
                ? this.renderPayeeSummary(baseSpec)
                : this.reportKind === 'tag-summary'
                  ? this.renderTagSummary(baseSpec)
                  : this.renderInvestmentReport(baseCcy, baseSpec)}
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-reports-view': TeReportsView;
  }
}
