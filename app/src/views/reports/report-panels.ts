// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure Lit template renderers for the 6 tabular + chart financial report panels
 * (`Income & Expenses`, `Net Worth`, `Category Breakdown`, `Payee Summary`,
 * `Tag Summary`, and `Investment Performance`), extracted from `reports-view.ts`.
 */

import type { ChartDatum } from '@twinentry/charts';
import {
  accountGroupForType,
  computeAccountBalances,
  computeCategoryBreakdown,
  computeIncomeExpenseByPeriod,
  computeInvestmentHoldings,
  computeNetWorthTimeline,
  computePayeeSummary,
  computeTagSummary,
  currencySpecForCommodity,
  formatAccountPath,
  formatMoney,
  isNegativeRational,
  matchesAccountGroupFilter,
  rationalToApproxNumber,
  type CurrencyFormatSpec,
  type IsoDate,
  type LedgerState,
  type ReportChartType,
  type ReportInterval,
  type TransactionFilterSpec,
} from '@twinentry/core';
import { html, nothing, type TemplateResult } from 'lit';
import type { LedgerFilterSpec } from '../../state/workspace-state.js';

export interface ReportPanelContext {
  readonly ledgerState: LedgerState;
  readonly startDate: IsoDate;
  readonly endDate: IsoDate;
  readonly interval: ReportInterval;
  readonly fiscalStartMonth: number;
  readonly baseCcy: string;
  readonly baseSpec: CurrencyFormatSpec;
  readonly filter?: TransactionFilterSpec;
  readonly chartType?: ReportChartType;
  readonly showChart?: boolean;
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

export function renderIncomeExpensePanel(ctx: ReportPanelContext): TemplateResult {
  const rows = computeIncomeExpenseByPeriod(
    ctx.ledgerState,
    ctx.startDate,
    ctx.endDate,
    ctx.interval,
    ctx.fiscalStartMonth,
    ctx.filter,
  );

  const chartData: ChartDatum[] = rows.map((r) => ({
    key: `${r.startDate}..${r.endDate}`,
    label: r.label,
    primary: rationalToApproxNumber(r.income),
    secondary: rationalToApproxNumber(r.expense),
    net: rationalToApproxNumber(r.netSavings),
    formattedPrimary: `In ${formatMoney(r.income, ctx.baseSpec)}`,
    formattedSecondary: `Out ${formatMoney(r.expense, ctx.baseSpec)}`,
    formattedNet: formatMoney(r.netSavings, ctx.baseSpec),
  }));

  const shouldRenderChart = ctx.showChart !== false && ctx.chartType !== 'none';

  return html`
    ${
      shouldRenderChart
        ? html`
            <te-financial-chart
              chartTitle="Income vs. Expenses (${ctx.baseCcy})"
              mode="income-expense"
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
                @click=${() => ctx.onDrilldown(spec)}
                @keydown=${(e: KeyboardEvent) => handleDrillKey(e, spec, ctx.onDrilldown)}
              >
                <td>
                  <strong>${r.label}</strong>
                  <span style="color:var(--_te-text-muted);font-size:11px">
                    (${r.startDate} → ${r.endDate})
                  </span>
                </td>
                <td class="te-num te-pos">${formatMoney(r.income, ctx.baseSpec)}</td>
                <td class="te-num te-neg">${formatMoney(r.expense, ctx.baseSpec)}</td>
                <td
                  class="te-num ${isNegativeRational(r.netSavings) ? 'te-neg' : 'te-pos'}"
                  style="font-weight:600"
                >
                  ${formatMoney(r.netSavings, ctx.baseSpec)}
                </td>
              </tr>
            `;
          })}
        </tbody>
      </table>
    </div>
  `;
}

export function renderNetWorthPanel(ctx: ReportPanelContext): TemplateResult {
  const points = computeNetWorthTimeline(
    ctx.ledgerState,
    ctx.startDate,
    ctx.endDate,
    ctx.interval,
    ctx.fiscalStartMonth,
    ctx.filter,
  );

  const isPieOrRing = ctx.chartType === 'pie' || ctx.chartType === 'ring';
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
        ? html`
            <te-financial-chart
              chartTitle=${
                isPieOrRing
                  ? `Account Balances as of ${ctx.endDate} (${ctx.baseCcy})`
                  : `Net Worth Over Time (${ctx.baseCcy})`
              }
              mode=${isPieOrRing ? ctx.chartType! : 'net-worth'}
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
    </div>
  `;
}

export function renderCategoriesPanel(ctx: ReportPanelContext): TemplateResult {
  const breakdown = computeCategoryBreakdown(
    ctx.ledgerState,
    ctx.startDate,
    ctx.endDate,
    ctx.filter,
  );
  const expenseRows = breakdown.rows.filter((r) => r.group === 'expense');
  const incomeRows = breakdown.rows.filter((r) => r.group === 'income');
  const chartRows = expenseRows.length > 0 ? expenseRows : incomeRows;
  const chartLabelPrefix = expenseRows.length > 0 ? 'Expense' : 'Income';
  const chartMode =
    ctx.chartType === 'pie' ? 'pie' : ctx.chartType === 'ring' ? 'ring' : 'category-bars';

  const chartData: ChartDatum[] = chartRows.map((r) => ({
    key: r.categoryId,
    label: r.categoryPath,
    primary: rationalToApproxNumber(r.total),
    formattedPrimary: formatMoney(r.total, ctx.baseSpec),
  }));

  const shouldRenderChart = ctx.showChart !== false && ctx.chartType !== 'none';

  return html`
    ${
      shouldRenderChart
        ? html`
            <te-financial-chart
              chartTitle="${chartLabelPrefix} Breakdown by Category (${ctx.baseCcy})"
              mode=${chartMode}
              .data=${chartData}
              @chart-drilldown=${(e: CustomEvent<{ key: string }>) => {
                ctx.onDrilldown({
                  categoryId: e.detail.key,
                  startDate: ctx.startDate,
                  endDate: ctx.endDate,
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
            <th scope="col" class="te-num">Total (${ctx.baseCcy})</th>
          </tr>
        </thead>
        <tbody>
          ${breakdown.rows.map((r) => {
            const spec: LedgerFilterSpec = {
              categoryId: r.categoryId,
              startDate: ctx.startDate,
              endDate: ctx.endDate,
            };
            return html`
              <tr
                tabindex="0"
                class="drill-row"
                data-testid="report-cat-row-${r.categoryId}"
                @click=${() => ctx.onDrilldown(spec)}
                @keydown=${(e: KeyboardEvent) => handleDrillKey(e, spec, ctx.onDrilldown)}
              >
                <td><strong>${r.categoryPath}</strong></td>
                <td><span class="te-badge">${r.group}</span></td>
                <td class="te-num">${r.transactionCount}</td>
                <td class="te-num ${r.group === 'income' ? 'te-pos' : 'te-neg'}">
                  ${formatMoney(r.total, ctx.baseSpec)}
                </td>
              </tr>
            `;
          })}
        </tbody>
      </table>
    </div>
  `;
}

export function renderPayeeSummaryPanel(ctx: ReportPanelContext): TemplateResult {
  const rows = computePayeeSummary(ctx.ledgerState, ctx.startDate, ctx.endDate, ctx.filter);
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
              startDate: ctx.startDate,
              endDate: ctx.endDate,
            };
            return html`
              <tr
                tabindex="0"
                class="drill-row"
                @click=${() => ctx.onDrilldown(spec)}
                @keydown=${(e: KeyboardEvent) => handleDrillKey(e, spec, ctx.onDrilldown)}
              >
                <td><strong>${r.name}</strong></td>
                <td class="te-num">${r.transactionCount}</td>
                <td class="te-num">${formatMoney(r.netOutflow, ctx.baseSpec)}</td>
              </tr>
            `;
          })}
        </tbody>
      </table>
    </div>
  `;
}

export function renderTagSummaryPanel(ctx: ReportPanelContext): TemplateResult {
  const rows = computeTagSummary(ctx.ledgerState, ctx.startDate, ctx.endDate, ctx.filter);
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
              startDate: ctx.startDate,
              endDate: ctx.endDate,
            };
            return html`
              <tr
                tabindex="0"
                class="drill-row"
                @click=${() => ctx.onDrilldown(spec)}
                @keydown=${(e: KeyboardEvent) => handleDrillKey(e, spec, ctx.onDrilldown)}
              >
                <td><strong>${r.name}</strong></td>
                <td class="te-num">${r.transactionCount}</td>
                <td class="te-num">${formatMoney(r.netOutflow, ctx.baseSpec)}</td>
              </tr>
            `;
          })}
        </tbody>
      </table>
    </div>
  `;
}

export function renderInvestmentReportPanel(ctx: ReportPanelContext): TemplateResult {
  const allHoldings = computeInvestmentHoldings(ctx.ledgerState, undefined, ctx.endDate);
  const acctFilter =
    ctx.filter?.accountIds && ctx.filter.accountIds.length > 0
      ? new Set(ctx.filter.accountIds)
      : null;
  const holdings = acctFilter
    ? allHoldings.filter(
        (h) => acctFilter.has(h.stockAccountId) || acctFilter.has(h.investmentParentId),
      )
    : allHoldings;
  const chartMode =
    ctx.chartType === 'pie' ? 'pie' : ctx.chartType === 'ring' ? 'ring' : 'category-bars';
  const chartData: ChartDatum[] = holdings.map((h) => ({
    key: h.stockAccountId,
    label: `${h.symbol} — ${h.name}`,
    primary: rationalToApproxNumber(h.marketValueBase),
    formattedPrimary: formatMoney(h.marketValueBase, ctx.baseSpec),
  }));
  const shouldRenderChart = ctx.showChart !== false && ctx.chartType !== 'none';

  return html`
    ${
      shouldRenderChart
        ? html`
            <te-financial-chart
              chartTitle="Holdings Allocation (${ctx.baseCcy})"
              mode=${chartMode}
              .data=${chartData}
              @chart-drilldown=${(e: CustomEvent<{ key: string }>) => {
                if (e.detail.key && ctx.onOpenAccount) {
                  ctx.onOpenAccount(e.detail.key);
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
            const trSpec = currencySpecForCommodity(ctx.ledgerState, h.tradingCurrency);
            return html`
              <tr>
                <td><strong>${h.symbol}</strong></td>
                <td>${h.name}</td>
                <td class="te-num">${formatMoney(h.netInvestedTrading, trSpec)}</td>
                <td class="te-num">${formatMoney(h.marketValueTrading, trSpec)}</td>
                <td class="te-num te-pos">${formatMoney(h.dividendsTrading, trSpec)}</td>
                <td
                  class="te-num ${isNegativeRational(h.totalReturnTrading) ? 'te-neg' : 'te-pos'}"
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
