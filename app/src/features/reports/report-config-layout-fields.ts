// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure Lit template renderer for the **Report Layout & Chart** tab of
 * `<te-report-config-dialog>`, including KMyMoney `pivottable` and `account-balances`
 * options (`showRowTotals`, `showColumnTotals`, `includeUnused`, `negateExpenses`,
 * `hideTransactions`, `skipZero`, and expanded `ReportInterval` options).
 */

import type {
  AccountBalanceGroupBy,
  InvestmentPerformanceGroupBy,
  LedgerState,
  ReportChartType,
  ReportDetailLevel,
  ReportInterval,
  ReportKind,
  SavedReportConfig,
  TransactionFilterSpec,
  TransactionReportGroupBy,
} from '@twinentry/core';
import { html, nothing, type TemplateResult } from 'lit';
import { renderReportConfigForecastFields } from './report-config-forecast-fields.js';

export interface ReportConfigDraft {
  readonly id?: string;
  readonly name: string;
  readonly comment: string;
  readonly kind: ReportKind;
  readonly group?: string;
  readonly favorite: boolean;
  readonly dateLock?: string;
  readonly budgetId?: string;
  readonly interval: ReportInterval;
  readonly groupBy: TransactionReportGroupBy;
  readonly accountBalanceGroupBy: AccountBalanceGroupBy;
  readonly investmentGroupBy?: InvestmentPerformanceGroupBy;
  readonly hideTransactions: boolean;
  readonly detailLevel: ReportDetailLevel;
  readonly chartType: ReportChartType;
  readonly showChart: boolean;
  readonly convertCurrency: boolean;
  readonly showRowTotals: boolean;
  readonly showColumnTotals: boolean;
  readonly includeUnused: boolean;
  readonly skipZero: boolean;
  readonly negateExpenses: boolean;
  readonly includeForecast?: boolean;
  readonly includeSchedules?: boolean;
  readonly includeActuals?: boolean;
  readonly includeMovingAverage?: boolean;
  readonly forecastHistoryDays?: number;
  readonly filter: TransactionFilterSpec;
  readonly kmyMeta?: SavedReportConfig['kmyMeta'];
}

export function renderReportConfigLayoutTab(params: {
  readonly draft: ReportConfigDraft;
  readonly ledgerState: LedgerState;
  readonly patchDraft: (patch: Partial<ReportConfigDraft>) => void;
}): TemplateResult {
  const { draft, ledgerState, patchDraft } = params;
  const isPivotKind =
    draft.kind === 'income-expense' || draft.kind === 'net-worth' || draft.kind === 'forecast';

  return html`
    <div class="grid-2 row-gap">
      <div class="field">
        <label for="te-rcfg-name">Report Name</label>
        <input
          id="te-rcfg-name"
          type="text"
          class="te-input"
          data-testid="report-cfg-name"
          .value=${draft.name}
          @input=${(e: Event) => patchDraft({ name: (e.currentTarget as HTMLInputElement).value })}
        />
      </div>
      <div class="field">
        <label for="te-rcfg-kind">Report Type</label>
        <select
          id="te-rcfg-kind"
          class="te-input"
          data-testid="report-cfg-kind"
          .value=${draft.kind}
          @change=${(e: Event) => {
            const nextKind = (e.currentTarget as HTMLSelectElement).value as ReportKind;
            const nextChart =
              nextKind === 'income-expense' &&
              (draft.chartType === 'pie' || draft.chartType === 'ring')
                ? 'bar'
                : draft.chartType;
            patchDraft({
              kind: nextKind,
              chartType: nextChart,
              ...(nextKind !== draft.kind
                ? {
                    group: undefined,
                    showRowTotals: nextKind === 'income-expense',
                    ...(nextKind === 'tax-transactions'
                      ? { groupBy: draft.groupBy === 'payee' ? 'payee' : 'category' }
                      : {}),
                    ...(nextKind === 'investment-performance'
                      ? { investmentGroupBy: draft.investmentGroupBy ?? 'account' }
                      : {}),
                    ...(nextKind === 'forecast'
                      ? {
                          includeForecast: true,
                          includeSchedules: true,
                          includeActuals: true,
                          includeMovingAverage: false,
                          chartType: nextChart === 'none' ? 'line' : nextChart,
                        }
                      : {}),
                  }
                : {}),
            });
          }}
        >
          <option value="transactions">Itemized Transactions</option>
          <option value="tax-transactions">Tax Transactions</option>
          <option value="income-expense">Income vs. Expenses</option>
          <option value="cash-flow">Cash Flow (Liquidity)</option>
          <option value="net-worth">Net Worth Over Time</option>
          <option value="forecast">Cash Flow Forecast</option>
          <option value="account-balances">Account Balances</option>
          <option value="category-breakdown">Category Breakdown</option>
          <option value="payee-summary">Payee Summary</option>
          <option value="tag-summary">Tag Summary</option>
          <option value="budget-vs-actual">Budget vs. Actual</option>
          <option value="capital-gains">Capital Gains &amp; Lots</option>
          <option value="reconciliation">Reconciliation Summary</option>
          <option value="investment-worth">Investments &amp; Holdings</option>
          <option value="investment-performance">Investment Holdings &amp; IRR</option>
        </select>
      </div>
    </div>

    <div class="field row-gap">
      <label for="te-rcfg-comment">Comment / Description</label>
      <input
        id="te-rcfg-comment"
        type="text"
        class="te-input"
        data-testid="report-cfg-comment"
        placeholder="Optional note stored in <REPORT comment='...'>"
        .value=${draft.comment}
        @input=${(e: Event) => patchDraft({ comment: (e.currentTarget as HTMLInputElement).value })}
      />
    </div>

    <div class="grid-2 row-gap">
      ${
        draft.kind === 'transactions'
          ? html`
              <div class="field">
                <label for="te-rcfg-groupby">Group Transactions By</label>
                <select
                  id="te-rcfg-groupby"
                  class="te-input"
                  data-testid="report-cfg-group-by"
                  .value=${draft.groupBy}
                  @change=${(e: Event) =>
                    patchDraft({
                      groupBy: (e.currentTarget as HTMLSelectElement)
                        .value as TransactionReportGroupBy,
                    })}
                >
                  <option value="account">Account (with Running Balance)</option>
                  <option value="category">Category</option>
                  <option value="payee">Payee</option>
                  <option value="tag">Tag</option>
                  <option value="month">Month</option>
                  <option value="reconcile-state">Reconcile State</option>
                  <option value="none">None (Flat List)</option>
                </select>
              </div>
            `
          : draft.kind === 'tax-transactions'
            ? html`
                <div class="field">
                  <label for="te-rcfg-tax-groupby">Group Tax Transactions By</label>
                  <select
                    id="te-rcfg-tax-groupby"
                    class="te-input"
                    data-testid="report-cfg-tax-group-by"
                    .value=${draft.groupBy === 'payee' ? 'payee' : 'category'}
                    @change=${(e: Event) =>
                      patchDraft({
                        groupBy: (e.currentTarget as HTMLSelectElement)
                          .value as TransactionReportGroupBy,
                      })}
                  >
                    <option value="category">Category</option>
                    <option value="payee">Payee</option>
                  </select>
                </div>
              `
            : draft.kind === 'investment-performance'
              ? html`
                  <div class="field">
                    <label for="te-rcfg-inv-groupby">Group Holdings By</label>
                    <select
                      id="te-rcfg-inv-groupby"
                      class="te-input"
                      data-testid="report-cfg-inv-group-by"
                      .value=${draft.investmentGroupBy ?? 'account'}
                      @change=${(e: Event) =>
                        patchDraft({
                          investmentGroupBy: (e.currentTarget as HTMLSelectElement)
                            .value as InvestmentPerformanceGroupBy,
                        })}
                    >
                      <option value="account">Investment Account</option>
                      <option value="security-type">Security Type</option>
                    </select>
                  </div>
                `
              : draft.kind === 'account-balances'
                ? html`
                    <div class="field">
                      <label for="te-rcfg-acct-groupby">Group Accounts By</label>
                      <select
                        id="te-rcfg-acct-groupby"
                        class="te-input"
                        data-testid="report-cfg-acct-group-by"
                        .value=${draft.accountBalanceGroupBy}
                        @change=${(e: Event) =>
                          patchDraft({
                            accountBalanceGroupBy: (e.currentTarget as HTMLSelectElement)
                              .value as AccountBalanceGroupBy,
                          })}
                      >
                        <option value="type">Account Type</option>
                        <option value="institution">Institution</option>
                      </select>
                    </div>
                  `
                : draft.kind === 'budget-vs-actual'
                  ? html`
                      <div class="field">
                        <label for="te-rcfg-budget">Budget</label>
                        <select
                          id="te-rcfg-budget"
                          class="te-input"
                          data-testid="report-cfg-budget"
                          .value=${draft.budgetId ?? ''}
                          @change=${(e: Event) =>
                            patchDraft({
                              budgetId: (e.currentTarget as HTMLSelectElement).value || undefined,
                            })}
                        >
                          <option value="">(Active / Latest Budget)</option>
                          ${Object.values(ledgerState?.budgets ?? {}).map(
                            (b) => html`<option value=${b.id}>${b.name}</option>`,
                          )}
                        </select>
                      </div>
                    `
                  : html`
                      <div class="field">
                        <label for="te-rcfg-interval">Time Interval</label>
                        <select
                          id="te-rcfg-interval"
                          class="te-input"
                          data-testid="report-cfg-interval"
                          .value=${draft.interval}
                          @change=${(e: Event) =>
                            patchDraft({
                              interval: (e.currentTarget as HTMLSelectElement)
                                .value as ReportInterval,
                            })}
                        >
                          <option value="month">Monthly</option>
                          <option value="bimonth">Bi-Monthly</option>
                          <option value="quarter">Quarterly</option>
                          <option value="year">Yearly</option>
                          <option value="week">Weekly</option>
                          <option value="day">Daily</option>
                          <option value="none">None (Single Column)</option>
                        </select>
                      </div>
                    `
      }

      <div class="field">
        <label for="te-rcfg-detail">Detail Level</label>
        <select
          id="te-rcfg-detail"
          class="te-input"
          data-testid="report-cfg-detail"
          .value=${draft.detailLevel}
          @change=${(e: Event) =>
            patchDraft({
              detailLevel: (e.currentTarget as HTMLSelectElement).value as ReportDetailLevel,
            })}
        >
          <option value="all">All rows &amp; subtotals</option>
          <option value="top-level">Top-level accounts/categories</option>
          <option value="groups">Group subtotals only</option>
          <option value="total">Grand total only</option>
        </select>
      </div>
    </div>

    <div class="grid-2 grid-start">
      <div class="field">
        <label for="te-rcfg-chart">Chart Type</label>
        <select
          id="te-rcfg-chart"
          data-testid="report-cfg-chart"
          class="te-input"
          .value=${draft.chartType}
          @change=${(e: Event) =>
            patchDraft({
              chartType: (e.currentTarget as HTMLSelectElement).value as ReportChartType,
            })}
        >
          <option value="none">None (Table only)</option>
          <option value="bar">Bar chart</option>
          <option value="stacked-bar">Stacked bar chart</option>
          <option value="line">Line chart</option>
          ${
            draft.kind !== 'income-expense'
              ? html`
                  <option value="pie">Pie chart</option>
                  <option value="ring">Ring chart</option>
                `
              : nothing
          }
        </select>
      </div>
      <div class="checks-col">
        <label class="check-item">
          <input
            type="checkbox"
            data-testid="report-cfg-favorite"
            .checked=${draft.favorite}
            @change=${(e: Event) =>
              patchDraft({ favorite: (e.currentTarget as HTMLInputElement).checked })}
          />
          ★ Pin to Favorites
        </label>
        <label class="check-item">
          <input
            type="checkbox"
            data-testid="report-cfg-show-chart"
            .checked=${draft.showChart}
            @change=${(e: Event) =>
              patchDraft({ showChart: (e.currentTarget as HTMLInputElement).checked })}
          />
          Show chart by default
        </label>
        <label class="check-item">
          <input
            type="checkbox"
            data-testid="report-cfg-convert-currency"
            .checked=${draft.convertCurrency}
            @change=${(e: Event) =>
              patchDraft({ convertCurrency: (e.currentTarget as HTMLInputElement).checked })}
          />
          Convert values to base currency
        </label>
        ${
          isPivotKind
            ? html`
                <label class="check-item">
                  <input
                    type="checkbox"
                    data-testid="report-cfg-row-totals"
                    .checked=${draft.showRowTotals}
                    @change=${(e: Event) =>
                      patchDraft({
                        showRowTotals: (e.currentTarget as HTMLInputElement).checked,
                      })}
                  />
                  Show row totals column
                </label>
              `
            : nothing
        }
        ${
          isPivotKind || draft.kind === 'account-balances'
            ? html`
                <label class="check-item">
                  <input
                    type="checkbox"
                    data-testid="report-cfg-col-totals"
                    .checked=${draft.showColumnTotals}
                    @change=${(e: Event) =>
                      patchDraft({
                        showColumnTotals: (e.currentTarget as HTMLInputElement).checked,
                      })}
                  />
                  Show column &amp; grand totals
                </label>
                <label class="check-item">
                  <input
                    type="checkbox"
                    data-testid="report-cfg-include-unused"
                    .checked=${draft.includeUnused}
                    @change=${(e: Event) =>
                      patchDraft({
                        includeUnused: (e.currentTarget as HTMLInputElement).checked,
                      })}
                  />
                  Include unused accounts/categories
                </label>
              `
            : nothing
        }
        ${
          isPivotKind || draft.kind === 'account-balances' || draft.kind === 'investment-worth'
            ? html`
                <label class="check-item">
                  <input
                    type="checkbox"
                    data-testid="report-cfg-skip-zero"
                    .checked=${draft.skipZero}
                    @change=${(e: Event) =>
                      patchDraft({
                        skipZero: (e.currentTarget as HTMLInputElement).checked,
                      })}
                  />
                  ${
                    draft.kind === 'account-balances'
                      ? 'Hide zero-balance accounts'
                      : 'Skip zero values on line charts'
                  }
                </label>
              `
            : nothing
        }
        ${
          draft.kind === 'income-expense'
            ? html`
                <label class="check-item">
                  <input
                    type="checkbox"
                    data-testid="report-cfg-neg-expenses"
                    .checked=${draft.negateExpenses}
                    @change=${(e: Event) =>
                      patchDraft({
                        negateExpenses: (e.currentTarget as HTMLInputElement).checked,
                      })}
                  />
                  Display expenses as negative
                </label>
              `
            : nothing
        }
        ${
          draft.kind === 'transactions'
            ? html`
                <label class="check-item">
                  <input
                    type="checkbox"
                    data-testid="report-cfg-hide-transactions"
                    .checked=${draft.hideTransactions}
                    @change=${(e: Event) =>
                      patchDraft({
                        hideTransactions: (e.currentTarget as HTMLInputElement).checked,
                      })}
                  />
                  Hide individual transaction rows (subtotals only)
                </label>
              `
            : nothing
        }
        ${renderReportConfigForecastFields({ draft, patchDraft })}
      </div>
    </div>
  `;
}
