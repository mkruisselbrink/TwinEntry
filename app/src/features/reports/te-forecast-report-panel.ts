// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * 5-tab Cash Flow Forecast report panel (`<te-forecast-report-panel>`) rendering
 * `Summary`, `Details`, `Advanced`, `Budget Forecast`, and `Chart` views with
 * M3 Balance Limit alert badges, cycle/horizon/method controls, and CSV export.
 */

import '@twinentry/charts/define/te-financial-chart';
import {
  addDaysIso,
  computeCashFlowForecast,
  convertCommodityAmount,
  exportForecastReportCsv,
  formatCommodityMoney,
  isNegativeRational,
  isZeroRational,
  sumRationals,
  toDisplayAccountBalance,
  todayIsoDate,
  type AccountBalanceLimitKind,
  type CashFlowForecastResult,
  type ForecastBalanceAlert,
  type ForecastMethod,
  type IsoDate,
  type LedgerState,
  type Rational,
  type TransactionFilterSpec,
} from '@twinentry/core';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, html, nothing, type PropertyValues, type TemplateResult } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { handleTablistKeydown } from 'stagebus/ui/keyboard';
import { downloadTextFile } from 'stagebus/utils';
import './te-forecast-budget-table.js';
import './te-forecast-details-table.js';
import { teForecastReportPanelCss } from './te-forecast-report-panel.css.js';

export type ForecastReportTabId = 'summary' | 'details' | 'advanced' | 'budget' | 'chart';

const FORECAST_TABS: ReadonlyArray<{ readonly id: ForecastReportTabId; readonly label: string }> = [
  { id: 'summary', label: 'Summary' },
  { id: 'details', label: 'Details' },
  { id: 'advanced', label: 'Advanced' },
  { id: 'budget', label: 'Budget Forecast' },
  { id: 'chart', label: 'Chart' },
];
const FORECAST_TAB_IDS = FORECAST_TABS.map((t) => t.id);

const ALERT_META: Readonly<
  Record<AccountBalanceLimitKind, { readonly label: string; readonly badgeClass: string }>
> = {
  'min-early': { label: 'Low Warning', badgeClass: 'te-badge-warn' },
  'min-absolute': { label: 'Below Minimum', badgeClass: 'te-badge-danger' },
  'max-credit-early': { label: 'Credit Warning', badgeClass: 'te-badge-warn' },
  'max-credit-absolute': { label: 'Over Credit Limit', badgeClass: 'te-badge-danger' },
};

/**
 * Interactive 5-tab Cash Flow Forecast workspace (`<te-forecast-report-panel>`).
 *
 * @fires open-account-ledger - Bubbled or emitted with `{ accountId }` when clicking an account link.
 * @fires report-drilldown - Bubbled from `<te-forecast-budget-table>` when drilling into a budget category.
 */
@customElement('te-forecast-report-panel')
export class TeForecastReportPanel extends LitElement {
  static styles = [teTokensCss, ...teForecastReportPanelCss];

  @property({ attribute: false }) public ledgerState!: LedgerState;
  @property({ type: String }) public referenceDate: IsoDate = '';
  @property({ attribute: false }) public filter?: TransactionFilterSpec;
  @property({ type: Boolean }) public includeUnused = false;
  @property({ type: String }) public savedBudgetId = '';
  @property({ type: String }) public activeTitle = 'Cash Flow Forecast';

  @state() private activeTab: ForecastReportTabId = 'summary';
  @state() private method: ForecastMethod = 'scheduled';
  @state() private cycleDays: 7 | 14 | 30 | 90 = 30;
  @state() private horizonDays: 90 | 180 | 365 = 90;
  @state() private historyDays: 30 | 60 | 90 | 180 = 90;
  @state() private selectedBudgetId = '';

  protected willUpdate(changed: PropertyValues): void {
    const budgetsMap = this.ledgerState?.budgets ?? {};
    if (changed.has('savedBudgetId') && this.savedBudgetId && budgetsMap[this.savedBudgetId]) {
      this.selectedBudgetId = this.savedBudgetId;
    }
    if (changed.has('ledgerState') && this.ledgerState) {
      if (!this.selectedBudgetId || !budgetsMap[this.selectedBudgetId]) {
        const sorted = Object.values(budgetsMap).sort((a, b) => a.id.localeCompare(b.id));
        this.selectedBudgetId =
          (this.savedBudgetId && budgetsMap[this.savedBudgetId]
            ? this.savedBudgetId
            : sorted[0]?.id) ?? '';
      }
    }
  }

  private fmt(commodityId: string, value: Rational): string {
    return formatCommodityMoney(this.ledgerState, commodityId, value);
  }

  private computeForecast(): CashFlowForecastResult {
    const startDate =
      this.referenceDate || this.ledgerState.fileMeta.lastModifiedDate || todayIsoDate();
    return computeCashFlowForecast(this.ledgerState, {
      startDate,
      endDate: addDaysIso(startDate, this.horizonDays),
      cycleDays: this.cycleDays,
      method: this.method,
      historyDays: this.historyDays,
      accountIds:
        this.filter?.accountIds && this.filter.accountIds.length > 0
          ? this.filter.accountIds
          : undefined,
      includeUnused: this.includeUnused,
      budgetId: this.selectedBudgetId || undefined,
    });
  }

  /** Builds CSV text for the currently configured Forecast parameters. */
  public buildCsv(): string {
    return exportForecastReportCsv(this.ledgerState, this.computeForecast());
  }

  private downloadCsv(): void {
    const fc = this.computeForecast();
    const slug = (this.activeTitle || 'cash-flow-forecast')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
    downloadTextFile(
      exportForecastReportCsv(this.ledgerState, fc),
      `${slug || 'cash-flow-forecast'}-${fc.endDate}.csv`,
      'text/csv;charset=utf-8',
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

  private formatAlertAmount(a: ForecastBalanceAlert): string {
    const acct = this.ledgerState.accounts[a.accountId];
    const ccy = acct?.currencyId ?? this.ledgerState.fileMeta.baseCurrencyId;
    const isCredit = a.limitKind === 'max-credit-early' || a.limitKind === 'max-credit-absolute';
    const shown =
      isCredit && acct
        ? toDisplayAccountBalance(acct.type, a.projectedBalance)
        : a.projectedBalance;
    return `${this.fmt(ccy, shown)} vs ${this.fmt(ccy, a.limitValue)}`;
  }

  private accountLink(accountId: string, label: string): TemplateResult {
    return html`<button
      type="button"
      class="acct-link"
      title=${label}
      @click=${() => this.emitOpenAccount(accountId)}
    >
      ${label}
    </button>`;
  }

  private renderAlertsBanner(
    alerts: readonly ForecastBalanceAlert[],
  ): TemplateResult | typeof nothing {
    if (alerts.length === 0) return nothing;
    return html`
      <div class="alerts-banner" role="status" data-testid="forecast-alerts-banner">
        <div class="alerts-title">
          Balance Limit Alerts (${alerts.length} triggered in forecast horizon)
        </div>
        <div class="alerts-list">
          ${alerts.map((a) => {
            const meta = ALERT_META[a.limitKind];
            return html`
              <span class="alert-chip" data-testid="forecast-alert-${a.accountId}-${a.limitKind}">
                <span class="te-badge ${meta.badgeClass}">${meta.label}</span>
                ${this.accountLink(a.accountId, a.accountName)}
                <span class="sub-meta">${a.date} · ${this.formatAlertAmount(a)}</span>
              </span>
            `;
          })}
        </div>
      </div>
    `;
  }

  private renderSummaryTab(fc: CashFlowForecastResult): TemplateResult {
    if (fc.summaryRows.length === 0) {
      return html`<div class="empty-state">
        No asset or liability accounts match this forecast.
      </div>`;
    }
    const baseId = fc.baseCurrencyId;
    const totalStart = sumRationals(fc.summaryRows.map((r) => r.baseStartingBalance));
    const totalEnd = sumRationals(fc.summaryRows.map((r) => r.baseEndingBalance));
    const totalNet = sumRationals(fc.summaryRows.map((r) => r.baseNetChange));
    const cycleTotals = fc.cycles.map((c, idx) =>
      sumRationals(
        fc.summaryRows.map((r) =>
          convertCommodityAmount(
            this.ledgerState,
            r.cycleEndBalances[idx],
            r.commodityId,
            baseId,
            c.endDate,
          ),
        ),
      ),
    );
    return html`
      ${this.renderAlertsBanner(fc.alerts)}
      <div class="card">
        <div
          class="table-scroll"
          tabindex="0"
          role="region"
          aria-label="Cash flow forecast summary"
        >
          <table>
            <thead>
              <tr>
                <th scope="col" class="sticky-col">Account</th>
                <th scope="col" class="te-num">Starting</th>
                ${fc.cycles.map(
                  (c) => html`
                    <th scope="col" class="te-num">
                      ${c.label}<br /><span class="sub-meta">${c.endDate}</span>
                    </th>
                  `,
                )}
                <th scope="col" class="te-num">Ending</th>
                <th scope="col" class="te-num sticky-end">Net Change</th>
                <th scope="col">Alerts</th>
              </tr>
            </thead>
            <tbody>
              ${fc.summaryRows.map((r) => {
                const netCls = isNegativeRational(r.netChange)
                  ? 'te-neg'
                  : isZeroRational(r.netChange)
                    ? ''
                    : 'te-pos';
                return html`
                  <tr data-testid="forecast-summary-row-${r.accountId}">
                    <th scope="row" class="row-label">
                      ${this.accountLink(r.accountId, r.accountPath)}
                    </th>
                    <td class="te-num">${this.fmt(r.commodityId, r.displayStartingBalance)}</td>
                    ${r.displayCycleEndBalances.map(
                      (b) => html`<td class="te-num">${this.fmt(r.commodityId, b)}</td>`,
                    )}
                    <td class="te-num">${this.fmt(r.commodityId, r.displayEndingBalance)}</td>
                    <td class="te-num sticky-end ${netCls}">
                      ${this.fmt(r.commodityId, r.netChange)}
                    </td>
                    <td>
                      ${
                        r.alerts.length === 0
                          ? html`<span class="sub-meta">—</span>`
                          : html`<span class="badge-row">
                              ${r.alerts.map((a) => {
                                const meta = ALERT_META[a.limitKind];
                                return html`<span
                                  class="te-badge ${meta.badgeClass}"
                                  title="${a.date}: ${this.formatAlertAmount(a)}"
                                  >${meta.label} (${a.date})</span
                                >`;
                              })}
                            </span>`
                      }
                    </td>
                  </tr>
                `;
              })}
              <tr class="total-row" data-testid="forecast-summary-total">
                <th scope="row" class="row-label">Net Worth (${baseId})</th>
                <td class="te-num">${this.fmt(baseId, totalStart)}</td>
                ${cycleTotals.map((tot) => html`<td class="te-num">${this.fmt(baseId, tot)}</td>`)}
                <td class="te-num">${this.fmt(baseId, totalEnd)}</td>
                <td class="te-num sticky-end ${isNegativeRational(totalNet) ? 'te-neg' : 'te-pos'}">
                  ${this.fmt(baseId, totalNet)}
                </td>
                <td></td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  private renderChartTab(fc: CashFlowForecastResult): TemplateResult {
    if (fc.chartXLabels.length === 0 || fc.chartSeries.length === 0) {
      return html`<div class="empty-state">No chart series available for this horizon.</div>`;
    }
    return html`
      <te-financial-chart
        chartTitle=${`Projected Account & Net Worth Curves (${fc.baseCurrencyId})`}
        mode="multi-series"
        chartStyle="line"
        .series=${fc.chartSeries}
        .xLabels=${fc.chartXLabels}
        .xKeys=${fc.chartXKeys}
      ></te-financial-chart>
    `;
  }

  protected render() {
    if (!this.ledgerState) return nothing;
    const budgets = Object.values(this.ledgerState.budgets ?? {}).sort((a, b) =>
      b.startDate.localeCompare(a.startDate),
    );
    const fc = this.computeForecast();
    return html`
      <div class="controls-bar no-print" data-testid="forecast-controls">
        <div class="ctrl-group">
          <div class="method-group" role="group" aria-label="Forecast projection method">
            <button
              type="button"
              class="te-btn te-btn-sm ${this.method === 'scheduled' ? 'te-btn-primary' : ''}"
              data-testid="forecast-method-scheduled"
              aria-pressed=${this.method === 'scheduled' ? 'true' : 'false'}
              @click=${() => {
                this.method = 'scheduled';
              }}
            >
              Scheduled &amp; Future
            </button>
            <button
              type="button"
              class="te-btn te-btn-sm ${this.method === 'moving-average' ? 'te-btn-primary' : ''}"
              data-testid="forecast-method-moving-average"
              aria-pressed=${this.method === 'moving-average' ? 'true' : 'false'}
              @click=${() => {
                this.method = 'moving-average';
              }}
            >
              History Moving Average
            </button>
          </div>
          ${
            this.method === 'moving-average'
              ? html`<label class="ctrl-label">
                  History:
                  <select
                    class="te-select"
                    data-testid="forecast-history-select"
                    .value=${String(this.historyDays)}
                    @change=${(e: Event) => {
                      this.historyDays = Number((e.currentTarget as HTMLSelectElement).value) as
                        30 | 60 | 90 | 180;
                    }}
                  >
                    <option value="30">30 days</option>
                    <option value="60">60 days</option>
                    <option value="90">90 days</option>
                    <option value="180">180 days</option>
                  </select>
                </label>`
              : nothing
          }
          <label class="ctrl-label">
            Cycle:
            <select
              class="te-select"
              data-testid="forecast-cycle-select"
              .value=${String(this.cycleDays)}
              @change=${(e: Event) => {
                this.cycleDays = Number((e.currentTarget as HTMLSelectElement).value) as
                  7 | 14 | 30 | 90;
              }}
            >
              <option value="7">7 days</option>
              <option value="14">14 days</option>
              <option value="30">30 days</option>
              <option value="90">90 days</option>
            </select>
          </label>
          <label class="ctrl-label">
            Horizon:
            <select
              class="te-select"
              data-testid="forecast-horizon-select"
              .value=${String(this.horizonDays)}
              @change=${(e: Event) => {
                this.horizonDays = Number((e.currentTarget as HTMLSelectElement).value) as
                  90 | 180 | 365;
              }}
            >
              <option value="90">90 days</option>
              <option value="180">180 days</option>
              <option value="365">365 days</option>
            </select>
          </label>
          ${
            budgets.length > 0
              ? html`<label class="ctrl-label">
                  Budget:
                  <select
                    class="te-select"
                    data-testid="forecast-budget-select"
                    .value=${this.selectedBudgetId}
                    @change=${(e: Event) => {
                      this.selectedBudgetId = (e.currentTarget as HTMLSelectElement).value;
                    }}
                  >
                    ${budgets.map(
                      (b) => html`<option value=${b.id}>${b.name} (${b.startDate})</option>`,
                    )}
                  </select>
                </label>`
              : nothing
          }
        </div>
        <div class="ctrl-group">
          <span class="horizon-range">${fc.startDate} → ${fc.endDate}</span>
          <button
            type="button"
            class="te-btn te-btn-sm"
            data-testid="forecast-export-csv"
            @click=${() => this.downloadCsv()}
          >
            Export CSV
          </button>
        </div>
      </div>
      <div
        class="forecast-tabs no-print"
        role="tablist"
        aria-label="Forecast report tabs"
        data-testid="forecast-tablist"
        @keydown=${(e: KeyboardEvent) => {
          handleTablistKeydown(e, {
            tabs: FORECAST_TAB_IDS,
            activeTab: this.activeTab,
            onSelect: (tab) => {
              this.activeTab = tab;
            },
            focusTab: (_tab, index) => {
              this.renderRoot
                .querySelectorAll<HTMLButtonElement>('.forecast-tabs button[role="tab"]')
                [index]?.focus();
            },
          });
        }}
      >
        ${FORECAST_TABS.map(
          (tab) => html`
            <button
              type="button"
              role="tab"
              id="fc-tab-${tab.id}"
              class="forecast-tab"
              aria-selected=${this.activeTab === tab.id ? 'true' : 'false'}
              tabindex=${this.activeTab === tab.id ? '0' : '-1'}
              data-testid="forecast-tab-${tab.id}"
              @click=${() => {
                this.activeTab = tab.id;
              }}
            >
              ${tab.label}
            </button>
          `,
        )}
      </div>
      <div
        role="tabpanel"
        aria-labelledby="fc-tab-${this.activeTab}"
        data-testid="forecast-panel-${this.activeTab}"
      >
        ${
          this.activeTab === 'summary'
            ? this.renderSummaryTab(fc)
            : this.activeTab === 'details' || this.activeTab === 'advanced'
              ? html`<te-forecast-details-table
                  .mode=${this.activeTab}
                  .ledgerState=${this.ledgerState}
                  .forecast=${fc}
                ></te-forecast-details-table>`
              : this.activeTab === 'budget'
                ? html`<te-forecast-budget-table
                    .ledgerState=${this.ledgerState}
                    .forecast=${fc}
                  ></te-forecast-budget-table>`
                : this.renderChartTab(fc)
        }
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-forecast-report-panel': TeForecastReportPanel;
  }
}
