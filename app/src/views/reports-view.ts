// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Interactive Financial Reports & Charts workspace (`<te-reports-view>`) with:
 * - Quick time-range presets (`This Month`, `This Quarter`, `YTD`, `Last 12M`, `3Y`, `5Y`, `All Time`),
 * - 1-click Calendar / Fiscal Year stepper (`‹ Year ›`) + configurable Fiscal Year start month,
 * - Smart `Auto` interval scaling across multi-year timelines (`Monthly` / `Quarterly` / `Yearly`),
 * - 1-click and keyboard (`Enter`/`Space`) drilldown into `<te-ledger-pane>`.
 */

import '@twinentry/charts';
import type { ChartDatum } from '@twinentry/charts';
import {
  addMonthsIso,
  compareIsoDates,
  computeCategoryBreakdown,
  computeIncomeExpenseByPeriod,
  computeInvestmentHoldings,
  computeNetWorthTimeline,
  computePayeeSummary,
  computeTagSummary,
  currencySpecForCommodity,
  endOfMonthIso,
  fiscalYearStartForDate,
  formatMoney,
  getLedgerDateBounds,
  isNegativeRational,
  parseIsoDateParts,
  rationalToApproxNumber,
  resolveAutoReportInterval,
  startOfMonthIso,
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
import './reports/te-reconciliation-report.js';

export interface ReconciliationReportTarget {
  readonly accountId: string;
  readonly statementDate: IsoDate;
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
        gap: 12px;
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

      .period-panel {
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding: 10px 12px;
        background: var(--_te-bg-surface);
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-md);
        font-size: 12px;
      }

      .period-row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 8px 12px;
      }

      .quick-pills {
        display: inline-flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px;
      }

      .year-stepper {
        display: inline-flex;
        align-items: center;
        gap: 4px;
      }

      .custom-dates {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 10px;
        color: var(--_te-text-muted);
      }

      .custom-dates label {
        display: inline-flex;
        align-items: center;
        gap: 5px;
      }

      .divider {
        width: 1px;
        height: 20px;
        background: var(--_te-border);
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

      @media print {
        :host,
        .wrap {
          display: block !important;
          max-width: none !important;
          height: auto !important;
          overflow: visible !important;
          padding: 0 !important;
        }
        .preset-bar,
        .period-panel {
          display: none !important;
        }
      }
    `,
  ];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ type: String })
  public referenceDate: IsoDate = '';

  @property({ attribute: false })
  public reconciliationTarget?: ReconciliationReportTarget;

  @state()
  private reportKind: ReportKind = 'income-expense';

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

  protected willUpdate(changed: PropertyValues): void {
    if (changed.has('reconciliationTarget') && this.reconciliationTarget) {
      this.reportKind = 'reconciliation';
    }
    if (!this.fiscalMonthInitialized && this.ledgerState) {
      this.fiscalStartMonth = readInitialFiscalMonth(this.ledgerState);
      this.fiscalMonthInitialized = true;
    }
    if (
      this.referenceDate &&
      (!this.endDate ||
        (changed.has('referenceDate') && this.activePreset === 'ytd'))
    ) {
      this.applyRangePreset('ytd');
    }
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
    // Clip the in-progress current year at referenceDate so future empty months don't dilute Net Worth / YTD charts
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
    const years = this.getAvailableYearStarts(); // descending: [2026, 2025, ...]
    if (years.length === 0) return;

    const currentRefStart =
      this.selectedYearStart ??
      parseIsoDateParts(fiscalYearStartForDate(this.endDate || this.referenceDate, this.fiscalStartMonth))
        ?.year ??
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

  private handleDrillKey(ev: KeyboardEvent, filter: LedgerFilterSpec): void {
    if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      this.emitDrilldown(filter);
    }
  }

  private renderIncomeExpense(baseCcy: string, baseSpec: CurrencyFormatSpec) {
    const interval = this.effectiveInterval();
    const rows = computeIncomeExpenseByPeriod(
      this.ledgerState,
      this.startDate,
      this.endDate,
      interval,
      this.fiscalStartMonth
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
                  <td>
                    <strong>${r.label}</strong>
                    <span style="color:var(--_te-text-muted);font-size:11px">
                      (${r.startDate} → ${r.endDate})
                    </span>
                  </td>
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
    const interval = this.effectiveInterval();
    const points = computeNetWorthTimeline(
      this.ledgerState,
      this.startDate,
      this.endDate,
      interval,
      this.fiscalStartMonth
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
      { id: 'reconciliation', label: 'Reconciliations' },
    ];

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

        ${this.reportKind !== 'reconciliation'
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
                ?disabled=${currentEffectiveYear <= minYear && this.activePreset === 'year'}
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
                  ?selected=${this.activePreset !== 'year' || this.selectedYearStart === null}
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
                ?disabled=${currentEffectiveYear >= maxYear && this.activePreset === 'year'}
                @click=${() => this.stepYear(1)}
              >
                ›
              </button>

              <span class="divider" aria-hidden="true"></span>

              <label style="display:inline-flex;align-items:center;gap:4px;color:var(--_te-text-muted)">
                Year Starts:
                <select
                  class="te-select"
                  aria-label="Fiscal year start month"
                  data-testid="report-fy-month-select"
                  .value=${String(this.fiscalStartMonth)}
                  @change=${(e: Event) => {
                    const nextMonth = Number((e.currentTarget as HTMLSelectElement).value) || 1;
                    this.fiscalStartMonth = nextMonth;
                    try {
                      localStorage.setItem(FISCAL_MONTH_STORAGE_KEY, String(nextMonth));
                    } catch {
                      // Ignore storage write errors
                    }
                    if (this.activePreset === 'year' && this.selectedYearStart !== null) {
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
                      this.intervalChoice = (e.currentTarget as HTMLSelectElement).value as
                        | 'auto'
                        | ReportInterval;
                    }}
                  >
                    <option value="auto" ?selected=${this.intervalChoice === 'auto'}>
                      Auto (${resolvedIntervalName})
                    </option>
                    <option value="month" ?selected=${this.intervalChoice === 'month'}>
                      Monthly
                    </option>
                    <option value="quarter" ?selected=${this.intervalChoice === 'quarter'}>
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

        ${this.reportKind === 'reconciliation'
          ? html`
              <te-reconciliation-report
                .ledgerState=${this.ledgerState}
                .initialAccountId=${this.reconciliationTarget?.accountId ?? ''}
                .initialStatementDate=${this.reconciliationTarget?.statementDate ?? ''}
                .targetSeq=${this.reconciliationTarget?.seq ?? 0}
              ></te-reconciliation-report>
            `
          : this.reportKind === 'income-expense'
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
