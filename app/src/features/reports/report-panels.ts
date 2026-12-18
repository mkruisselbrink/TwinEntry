// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure Lit template renderers for the tabular + chart financial report panels
 * (`Income & Expenses`, `Net Worth`, `Category Breakdown`, `Payee Summary`,
 * `Tag Summary`, and `Investment Performance`), supporting adaptive 2D Pivot Grids,
 * multi-series KMyMoney pivot charts, and single-sided chart scaling.
 */

import type { CartesianChartStyle, ChartDatum } from '@twinentry/charts';
import {
  PIVOT_AUTO_MAX_COLUMNS,
  accountGroupForType,
  computeAccountBalances,
  computeIncomeExpenseByPeriod,
  computeIncomeExpensePivot,
  computeNetWorthPivot,
  computeNetWorthTimeline,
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
import { html, nothing, type TemplateResult } from 'lit';
import type { LedgerFilterSpec } from '../../state/workspace-state.js';
import './te-pivot-report-table.js';

export {
  renderCategoriesPanel,
  renderInvestmentReportPanel,
  renderPayeeSummaryPanel,
  renderTagSummaryPanel,
} from './report-entity-panels.js';

export interface ReportPanelContext {
  readonly ledgerState: LedgerState;
  readonly isSavedReport: boolean;
  readonly activeTitle: string;
  readonly startDate: IsoDate;
  readonly endDate: IsoDate;
  readonly interval: ReportInterval;
  readonly fiscalStartMonth: number;
  readonly baseCcy: string;
  readonly baseSpec: CurrencyFormatSpec;
  readonly filter?: TransactionFilterSpec;
  readonly detailLevel: ReportDetailLevel;
  readonly convertCurrency: boolean;
  readonly showRowTotals: boolean;
  readonly showColumnTotals: boolean;
  readonly includeUnused: boolean;
  readonly skipZero: boolean;
  readonly negateExpenses: boolean;
  readonly tableLayoutChoice: PivotTableLayoutMode;
  readonly effectiveTableLayout: 'pivot' | 'timeline';
  readonly chartType?: ReportChartType;
  readonly showChart?: boolean;
  readonly onTableLayoutChange: (mode: 'pivot' | 'timeline') => void;
  readonly onOpenAccount?: (accountId: string) => void;
  readonly onDrilldown: (filter: LedgerFilterSpec) => void;
}

function handleDrillKey(
  ev: KeyboardEvent,
  filter: LedgerFilterSpec,
  onDrilldown: (filter: LedgerFilterSpec) => void,
): void {
  if (ev.key === 'Enter' || ev.key === ' ') {
    ev.preventDefault();
    onDrilldown(filter);
  }
}

function cartesianStyleFor(chartType?: ReportChartType): CartesianChartStyle {
  if (chartType === 'line') return 'line';
  if (chartType === 'stacked-bar') return 'stacked-bar';
  return 'bar';
}

function multiSeriesCurrencyLabel(ctx: ReportPanelContext, grid: PivotReportGrid): string {
  if (ctx.convertCurrency) return ctx.baseCcy;
  const ccys = new Set<string>();
  for (const sec of grid.sections) {
    if (sec.commodityId === '__mixed__') return 'Native';
    ccys.add(sec.commodityId);
  }
  if (ccys.size === 1) return Array.from(ccys)[0];
  return ccys.size === 0 ? ctx.baseCcy : 'Native';
}

function renderTableModeBar(ctx: ReportPanelContext, columnCount: number): TemplateResult {
  const isPivot = ctx.effectiveTableLayout === 'pivot';
  const autoSwitchedToTimeline =
    ctx.tableLayoutChoice === 'auto' && !isPivot && columnCount > PIVOT_AUTO_MAX_COLUMNS;

  return html`
    <div class="pivot-mode-bar" data-testid="report-table-mode-bar">
      <span class="pivot-mode-hint">
        ${
          isPivot
            ? `${
                ctx.detailLevel === 'top-level'
                  ? 'Top-level'
                  : ctx.detailLevel === 'groups'
                    ? 'Group totals'
                    : ctx.detailLevel === 'total'
                      ? 'Grand total'
                      : 'All rows & subtotals'
              } · ${columnCount} ${columnCount === 1 ? 'period' : 'periods'}`
            : autoSwitchedToTimeline
              ? `Timeline Summary (${columnCount} periods > ${PIVOT_AUTO_MAX_COLUMNS})`
              : `Timeline Summary (${columnCount} ${columnCount === 1 ? 'period' : 'periods'})`
        }
      </span>
      <div class="pivot-mode-btns" role="group" aria-label="Report table layout">
        <button
          type="button"
          class="te-btn te-btn-sm ${isPivot ? 'te-btn-primary' : ''}"
          data-testid="report-layout-pivot"
          aria-pressed=${isPivot ? 'true' : 'false'}
          @click=${() => ctx.onTableLayoutChange('pivot')}
        >
          Pivot Grid
        </button>
        <button
          type="button"
          class="te-btn te-btn-sm ${!isPivot ? 'te-btn-primary' : ''}"
          data-testid="report-layout-timeline"
          aria-pressed=${!isPivot ? 'true' : 'false'}
          @click=${() => ctx.onTableLayoutChange('timeline')}
        >
          Timeline
        </button>
      </div>
    </div>
  `;
}

export function renderIncomeExpensePanel(ctx: ReportPanelContext): TemplateResult {
  const grid = computeIncomeExpensePivot(ctx.ledgerState, ctx.startDate, ctx.endDate, {
    interval: ctx.interval,
    fiscalStartMonth: ctx.fiscalStartMonth,
    detailLevel: ctx.detailLevel,
    showRowTotals: ctx.showRowTotals,
    showColumnTotals: ctx.showColumnTotals,
    includeUnused: ctx.includeUnused,
    negateExpenses: ctx.negateExpenses,
    convertCurrency: ctx.convertCurrency,
    filter: ctx.filter,
  });

  const rows = computeIncomeExpenseByPeriod(
    ctx.ledgerState,
    ctx.startDate,
    ctx.endDate,
    ctx.interval,
    ctx.fiscalStartMonth,
    ctx.filter,
  );

  const hasIncome = rows.some((r) => r.income.num !== 0n);
  const hasExpense = rows.some((r) => r.expense.num !== 0n);
  const expenseOnly = !hasIncome && hasExpense;
  const incomeOnly = hasIncome && !hasExpense;

  const chartStyle = cartesianStyleFor(ctx.chartType);
  const useMultiSeries =
    (ctx.isSavedReport || ctx.chartType === 'line' || ctx.chartType === 'stacked-bar') &&
    (ctx.detailLevel === 'all' || ctx.detailLevel === 'top-level');
  const multiSeries = useMultiSeries ? extractPivotChartSeries(ctx.ledgerState, grid) : [];

  const chartData: ChartDatum[] = rows.map((r) => ({
    key: `${r.startDate}..${r.endDate}`,
    label: r.label,
    primary: expenseOnly ? 0 : rationalToApproxNumber(r.income),
    secondary: incomeOnly ? 0 : rationalToApproxNumber(r.expense),
    net: expenseOnly || incomeOnly ? undefined : rationalToApproxNumber(r.netSavings),
    formattedPrimary: incomeOnly
      ? formatMoney(r.income, ctx.baseSpec)
      : `In ${formatMoney(r.income, ctx.baseSpec)}`,
    formattedSecondary: expenseOnly
      ? formatMoney(r.expense, ctx.baseSpec)
      : incomeOnly
        ? undefined
        : `Out ${formatMoney(r.expense, ctx.baseSpec)}`,
    formattedNet: expenseOnly || incomeOnly ? undefined : formatMoney(r.netSavings, ctx.baseSpec),
  }));

  const chartTitle = useMultiSeries
    ? `${ctx.activeTitle} (${multiSeriesCurrencyLabel(ctx, grid)})`
    : expenseOnly
      ? `Expenses (${ctx.baseCcy})`
      : incomeOnly
        ? `Income (${ctx.baseCcy})`
        : `Income vs. Expenses (${ctx.baseCcy})`;
  const shouldRenderChart = ctx.showChart !== false && ctx.chartType !== 'none';

  return html`
    ${
      shouldRenderChart
        ? useMultiSeries
          ? html`
              <te-financial-chart
                chartTitle=${chartTitle}
                mode="multi-series"
                .chartStyle=${chartStyle}
                .skipZero=${ctx.skipZero}
                .series=${multiSeries}
                .xLabels=${grid.columns.map((c) => c.label)}
                .xKeys=${grid.columns.map((c) => c.key)}
                @chart-drilldown=${(e: CustomEvent<{ key: string }>) => {
                  const [s, end] = e.detail.key.split('..');
                  if (s && end) ctx.onDrilldown({ startDate: s, endDate: end });
                }}
              ></te-financial-chart>
            `
          : html`
              <te-financial-chart
                chartTitle=${chartTitle}
                mode="income-expense"
                .chartStyle=${chartStyle}
                .skipZero=${ctx.skipZero}
                .data=${chartData}
                @chart-drilldown=${(e: CustomEvent<{ key: string }>) => {
                  const [s, end] = e.detail.key.split('..');
                  ctx.onDrilldown({ startDate: s, endDate: end });
                }}
              ></te-financial-chart>
            `
        : nothing
    }

    <div class="card">
      ${renderTableModeBar(ctx, grid.columns.length)}
      ${
        ctx.effectiveTableLayout === 'pivot'
          ? html`
              <te-pivot-report-table
                .ledgerState=${ctx.ledgerState}
                .grid=${grid}
                .startDate=${ctx.startDate}
                .endDate=${ctx.endDate}
                @pivot-drilldown=${(e: CustomEvent<LedgerFilterSpec>) => ctx.onDrilldown(e.detail)}
                @pivot-open-account=${(e: CustomEvent<{ accountId: string }>) =>
                  ctx.onOpenAccount?.(e.detail.accountId)}
              ></te-pivot-report-table>
            `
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
                    const spec: LedgerFilterSpec = {
                      startDate: r.startDate,
                      endDate: r.endDate,
                    };
                    return html`
                      <tr
                        tabindex="0"
                        class="drill-row"
                        @click=${() => ctx.onDrilldown(spec)}
                        @keydown=${(e: KeyboardEvent) => handleDrillKey(e, spec, ctx.onDrilldown)}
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
                                ${formatMoney(r.income, ctx.baseSpec)}
                              </td>`
                            : nothing
                        }
                        ${
                          !incomeOnly
                            ? html`<td class="te-num te-neg">
                                ${formatMoney(r.expense, ctx.baseSpec)}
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
                                ${formatMoney(r.netSavings, ctx.baseSpec)}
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

export function renderNetWorthPanel(ctx: ReportPanelContext): TemplateResult {
  const grid = computeNetWorthPivot(ctx.ledgerState, ctx.startDate, ctx.endDate, {
    interval: ctx.interval,
    fiscalStartMonth: ctx.fiscalStartMonth,
    detailLevel: ctx.detailLevel,
    showRowTotals: ctx.showRowTotals,
    showColumnTotals: ctx.showColumnTotals,
    includeUnused: ctx.includeUnused,
    convertCurrency: ctx.convertCurrency,
    filter: ctx.filter,
  });

  const points = computeNetWorthTimeline(
    ctx.ledgerState,
    ctx.startDate,
    ctx.endDate,
    ctx.interval,
    ctx.fiscalStartMonth,
    ctx.filter,
  );

  const isPieOrRing = ctx.chartType === 'pie' || ctx.chartType === 'ring';
  const chartStyle = cartesianStyleFor(ctx.chartType);
  const useMultiSeries =
    !isPieOrRing &&
    (ctx.isSavedReport || ctx.chartType === 'line' || ctx.chartType === 'stacked-bar') &&
    (ctx.detailLevel === 'all' || ctx.detailLevel === 'top-level');
  const multiSeries = useMultiSeries ? extractPivotChartSeries(ctx.ledgerState, grid) : [];

  const chartData: ChartDatum[] = isPieOrRing
    ? (() => {
        const snap = computeAccountBalances(ctx.ledgerState, ctx.endDate);
        const acctFilter =
          ctx.filter?.accountIds && ctx.filter.accountIds.length > 0
            ? new Set(ctx.filter.accountIds)
            : null;
        const acctGroups =
          ctx.filter?.accountGroups && ctx.filter.accountGroups.length > 0
            ? ctx.filter.accountGroups
            : null;
        return Object.entries(snap.byAccount)
          .filter(([id, bal]) => {
            if (bal.baseTotal.num === 0n) return false;
            if (acctFilter && !acctFilter.has(id)) return false;
            const acct = ctx.ledgerState.accounts[id];
            if (!acct) return false;
            const grp = accountGroupForType(acct.type);
            if (grp !== 'asset' && grp !== 'liability') return false;
            if (acctGroups && !matchesAccountGroupFilter(acct.type, acctGroups)) return false;
            return true;
          })
          .map(([id, bal]) => ({
            key: id,
            label: formatAccountPath(ctx.ledgerState.accounts, id),
            primary: Math.abs(rationalToApproxNumber(bal.baseTotal)),
            formattedPrimary: formatMoney(bal.baseTotal, ctx.baseSpec),
          }))
          .sort((a, b) => b.primary - a.primary);
      })()
    : points.map((p) => ({
        key: p.asOfDate,
        label: p.label,
        primary: rationalToApproxNumber(p.assets),
        secondary: rationalToApproxNumber(p.liabilities),
        net: rationalToApproxNumber(p.netWorth),
        formattedPrimary: `Assets ${formatMoney(p.assets, ctx.baseSpec)}`,
        formattedSecondary: `Liab ${formatMoney(p.liabilities, ctx.baseSpec)}`,
        formattedNet: formatMoney(p.netWorth, ctx.baseSpec),
      }));

  const shouldRenderChart = ctx.showChart !== false && ctx.chartType !== 'none';

  return html`
    ${
      shouldRenderChart
        ? useMultiSeries
          ? html`
              <te-financial-chart
                chartTitle="${ctx.activeTitle} (${multiSeriesCurrencyLabel(ctx, grid)})"
                mode="multi-series"
                .chartStyle=${chartStyle}
                .skipZero=${ctx.skipZero}
                .series=${multiSeries}
                .xLabels=${grid.columns.map((c) => c.label)}
                .xKeys=${grid.columns.map((c) => c.key)}
                @chart-drilldown=${(e: CustomEvent<{ key: string }>) => {
                  ctx.onDrilldown({ endDate: e.detail.key || ctx.endDate });
                }}
              ></te-financial-chart>
            `
          : html`
              <te-financial-chart
                chartTitle=${
                  isPieOrRing
                    ? `Account Balances as of ${ctx.endDate} (${ctx.baseCcy})`
                    : `Net Worth Over Time (${ctx.baseCcy})`
                }
                mode=${isPieOrRing ? ctx.chartType! : 'net-worth'}
                .chartStyle=${chartStyle}
                .skipZero=${ctx.skipZero}
                .data=${chartData}
                @chart-drilldown=${(e: CustomEvent<{ key: string }>) => {
                  if (isPieOrRing && e.detail.key && ctx.onOpenAccount) {
                    ctx.onOpenAccount(e.detail.key);
                  } else {
                    ctx.onDrilldown({ endDate: e.detail.key || ctx.endDate });
                  }
                }}
              ></te-financial-chart>
            `
        : nothing
    }

    <div class="card">
      ${renderTableModeBar(ctx, grid.columns.length)}
      ${
        ctx.effectiveTableLayout === 'pivot'
          ? html`
              <te-pivot-report-table
                .ledgerState=${ctx.ledgerState}
                .grid=${grid}
                .startDate=${ctx.startDate}
                .endDate=${ctx.endDate}
                @pivot-drilldown=${(e: CustomEvent<LedgerFilterSpec>) => ctx.onDrilldown(e.detail)}
                @pivot-open-account=${(e: CustomEvent<{ accountId: string }>) =>
                  ctx.onOpenAccount?.(e.detail.accountId)}
              ></te-pivot-report-table>
            `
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
                        @click=${() => ctx.onDrilldown({ endDate: p.asOfDate })}
                        @keydown=${(e: KeyboardEvent) =>
                          handleDrillKey(e, { endDate: p.asOfDate }, ctx.onDrilldown)}
                      >
                        <td><strong>${p.label}</strong> (${p.asOfDate})</td>
                        <td class="te-num te-pos">${formatMoney(p.assets, ctx.baseSpec)}</td>
                        <td class="te-num te-neg">${formatMoney(p.liabilities, ctx.baseSpec)}</td>
                        <td class="te-num" style="font-weight:700">
                          ${formatMoney(p.netWorth, ctx.baseSpec)}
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
