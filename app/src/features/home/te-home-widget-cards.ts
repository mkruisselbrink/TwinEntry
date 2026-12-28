// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Analytical and shortcut Home Dashboard widget cards (`<te-home-widget-card>`):
 * - `favorite-reports` (1-click saved favorite reports)
 * - `budget-overruns` (current-month budget & overrun monitor)
 * - `cash-flow-summary` (current-month liquidity-only cash flow)
 * - `net-worth-forecast` (90-day forecast summary + direct `Reports -> Forecast` link)
 */

import {
  addDaysIso,
  budgetMonthStarts,
  computeBudgetVsActual,
  computeCashFlowForecast,
  computeLiquidityCashFlowReport,
  convertCommodityAmount,
  currencySpecForCommodity,
  endOfMonthIso,
  formatDecimal,
  formatMoney,
  isNegativeRational,
  isZeroRational,
  rational,
  smallestFractionForCommodity,
  startOfMonthIso,
  sumRationals,
  todayIsoDate,
  mulRational,
  type Budget,
  type IsoDate,
  type LedgerState,
} from '@twinentry/core';
import { teDataTableCss, teSurfaceCss, teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import type { HomeWidgetId } from '../../state/home-widgets.js';

export type AnalyticalHomeWidgetId = Extract<
  HomeWidgetId,
  'favorite-reports' | 'budget-overruns' | 'cash-flow-summary' | 'net-worth-forecast'
>;

function selectActiveBudget(state: LedgerState, refDate: IsoDate): Budget | null {
  const budgets = Object.values(state.budgets ?? {}).sort((a, b) =>
    b.startDate.localeCompare(a.startDate),
  );
  if (budgets.length === 0) return null;
  const covering = budgets.find((b) => {
    const months = budgetMonthStarts(b.startDate);
    return refDate >= months[0] && refDate <= endOfMonthIso(months[11]);
  });
  return covering ?? budgets[0];
}

/**
 * Renders one of the 4 M5 Home Dashboard analytical/shortcut cards (`<te-home-widget-card>`).
 *
 * @fires navigate-view - Emitted with `{ view }` when clicking section shortcut buttons.
 * @fires open-saved-report - Emitted with `{ reportId }` when clicking a favorite report.
 * @fires open-forecast-report - Emitted when opening the full 5-tab Forecast report.
 */
@customElement('te-home-widget-card')
export class TeHomeWidgetCard extends LitElement {
  static styles = [
    teTokensCss,
    teSurfaceCss,
    teDataTableCss,
    css`
      :host {
        display: block;
      }

      .card {
        background: var(--_te-bg-surface);
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-md);
        overflow: hidden;
      }

      .card-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 10px 14px;
        background: var(--_te-bg-subtle);
        border-bottom: 1px solid var(--_te-border);
      }

      .card-title {
        margin: 0;
        font-size: 13px;
        font-weight: 700;
      }

      .card-body {
        padding: 12px 14px;
        display: flex;
        flex-direction: column;
        gap: 10px;
      }

      .fav-grid {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
      }

      .fav-btn {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 6px 11px;
        border-radius: var(--_te-radius-sm);
        border: 1px solid var(--_te-border-strong);
        background: var(--_te-bg-subtle);
        color: var(--_te-text);
        font: inherit;
        font-size: 12.5px;
        font-weight: 600;
        cursor: pointer;
      }

      .fav-btn:hover {
        border-color: var(--_te-accent);
        background: var(--_te-bg-selected);
      }

      .summary-strip {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
        gap: 10px;
      }

      .mini-stat {
        padding: 8px 10px;
        border-radius: var(--_te-radius-sm);
        border: 1px solid var(--_te-border);
        background: var(--_te-bg-subtle);
      }

      .mini-lbl {
        font-size: 11px;
        color: var(--_te-text-muted);
        font-weight: 600;
      }

      .mini-val {
        margin-top: 2px;
        font-size: 15px;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
      }

      table {
        width: 100%;
        border-collapse: collapse;
        font-size: 12px;
      }

      th {
        padding: 6px 10px;
        text-align: left;
        font-weight: 600;
        color: var(--_te-text-muted);
        border-bottom: 1px solid var(--_te-border);
      }

      th.te-num {
        text-align: right;
      }

      td {
        padding: 6px 10px;
        border-bottom: 1px solid var(--_te-border);
      }

      tr:last-child td {
        border-bottom: none;
      }

      .muted-note {
        font-size: 12px;
        color: var(--_te-text-muted);
      }
    `,
  ];

  @property({ type: String })
  public widgetId: AnalyticalHomeWidgetId = 'favorite-reports';

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ type: String })
  public referenceDate: IsoDate = '';

  private emit(name: string, detail?: unknown): void {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }

  private renderFavoriteReports() {
    const favorites = Object.values(this.ledgerState.reports ?? {})
      .filter((r) => Boolean(r.favorite))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));

    return html`
      <section
        class="card"
        data-doc-region="home-favorite-reports"
        data-testid="home-widget-favorite-reports"
      >
        <div class="card-head">
          <h2 class="card-title">★ Favorite Reports</h2>
          <button
            type="button"
            class="te-btn te-btn-sm"
            @click=${() => this.emit('navigate-view', { view: 'reports' })}
          >
            All Reports
          </button>
        </div>
        <div class="card-body">
          ${
            favorites.length === 0
              ? html`<div class="muted-note">
                  No favorite reports starred yet. Open Reports and star a saved report for 1-click
                  access here.
                </div>`
              : html`
                  <div class="fav-grid">
                    ${favorites.map(
                      (rep) => html`
                        <button
                          type="button"
                          class="fav-btn"
                          data-testid="home-fav-report-${rep.id}"
                          title=${rep.comment || rep.name}
                          @click=${() => this.emit('open-saved-report', { reportId: rep.id })}
                        >
                          <span>★ ${rep.name}</span>
                          <span class="te-badge">${rep.kind}</span>
                        </button>
                      `,
                    )}
                  </div>
                `
          }
        </div>
      </section>
    `;
  }

  private renderBudgetOverruns(refDate: IsoDate) {
    const budget = selectActiveBudget(this.ledgerState, refDate);
    if (!budget) {
      return html`
        <section
          class="card"
          data-doc-region="home-budget-overruns"
          data-testid="home-widget-budget-overruns"
        >
          <div class="card-head">
            <h2 class="card-title">Current-Month Budget & Overruns</h2>
            <button
              type="button"
              class="te-btn te-btn-sm"
              @click=${() => this.emit('navigate-view', { view: 'budgets' })}
            >
              Create Budget
            </button>
          </div>
          <div class="card-body">
            <div class="muted-note">No budgets configured yet.</div>
          </div>
        </section>
      `;
    }

    const months = budgetMonthStarts(budget.startDate);
    const targetMonthStart = startOfMonthIso(refDate);
    const matchedIdx = months.indexOf(targetMonthStart);
    const monthIndex = matchedIdx >= 0 ? matchedIdx : refDate < months[0] ? 0 : 11;

    const report = computeBudgetVsActual(this.ledgerState, budget.id, {
      period: { mode: 'month', monthIndex },
      asOfDate: refDate,
      includeUnbudgeted: true,
    });
    if (!report) return nothing;

    const ccySpec = currencySpecForCommodity(this.ledgerState, report.currencyId);
    const sf = smallestFractionForCommodity(this.ledgerState, report.currencyId);
    const overruns = report.expenseRows.filter((r) => r.isOverBudget);

    return html`
      <section
        class="card"
        data-doc-region="home-budget-overruns"
        data-testid="home-widget-budget-overruns"
      >
        <div class="card-head">
          <h2 class="card-title">Current-Month Budget & Overruns — ${report.budgetName}</h2>
          <button
            type="button"
            class="te-btn te-btn-sm"
            @click=${() => this.emit('navigate-view', { view: 'budgets' })}
          >
            Open Budgets
          </button>
        </div>
        <div class="card-body">
          <div class="summary-strip">
            <div class="mini-stat">
              <div class="mini-lbl">Budgeted Expenses (${months[monthIndex].slice(0, 7)})</div>
              <div class="mini-val">
                ${formatMoney(report.expenseTotals.periodBudget, ccySpec, sf)}
              </div>
            </div>
            <div class="mini-stat">
              <div class="mini-lbl">Actual Spending</div>
              <div class="mini-val">
                ${formatMoney(report.expenseTotals.periodActual, ccySpec, sf)}
              </div>
            </div>
            <div class="mini-stat">
              <div class="mini-lbl">Remaining / Variance</div>
              <div
                class="mini-val ${
                  isNegativeRational(report.expenseTotals.periodVariance) ? 'te-neg' : 'te-pos'
                }"
              >
                ${formatMoney(report.expenseTotals.periodVariance, ccySpec, sf)}
              </div>
            </div>
          </div>

          ${
            overruns.length === 0
              ? html`<div class="muted-note">
                  All budgeted expense categories are within monthly limits.
                </div>`
              : html`
                  <table>
                    <thead>
                      <tr>
                        <th scope="col">Over-Budget Category</th>
                        <th scope="col" class="te-num">Budget</th>
                        <th scope="col" class="te-num">Actual</th>
                        <th scope="col" class="te-num">Used</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${overruns.slice(0, 5).map((row) => {
                        const pct = row.percentUsed
                          ? `${formatDecimal(mulRational(row.percentUsed, rational(100, 1)), 0)}%`
                          : 'Unbudgeted';
                        return html`
                          <tr>
                            <td><strong>${row.accountPath}</strong></td>
                            <td class="te-num">${formatMoney(row.periodBudget, ccySpec, sf)}</td>
                            <td class="te-num te-neg">
                              ${formatMoney(row.periodActual, ccySpec, sf)}
                            </td>
                            <td class="te-num">
                              <span class="te-badge te-badge-danger">${pct}</span>
                            </td>
                          </tr>
                        `;
                      })}
                    </tbody>
                  </table>
                `
          }
        </div>
      </section>
    `;
  }

  private renderCashFlowSummary(refDate: IsoDate) {
    const monthStart = startOfMonthIso(refDate);
    const monthEnd = endOfMonthIso(refDate);
    const cf = computeLiquidityCashFlowReport(this.ledgerState, monthStart, monthEnd);
    const ccySpec = currencySpecForCommodity(this.ledgerState, cf.baseCurrencyId);
    const sf = smallestFractionForCommodity(this.ledgerState, cf.baseCurrencyId);

    return html`
      <section
        class="card"
        data-doc-region="home-cash-flow"
        data-testid="home-widget-cash-flow-summary"
      >
        <div class="card-head">
          <h2 class="card-title">Current-Month Cash Flow Summary (${monthStart.slice(0, 7)})</h2>
          <button
            type="button"
            class="te-btn te-btn-sm"
            @click=${() => this.emit('navigate-view', { view: 'reports' })}
          >
            Reports
          </button>
        </div>
        <div class="card-body">
          <div class="summary-strip">
            <div class="mini-stat">
              <div class="mini-lbl">Inflows</div>
              <div class="mini-val te-pos">${formatMoney(cf.inflows, ccySpec, sf)}</div>
            </div>
            <div class="mini-stat">
              <div class="mini-lbl">Outflows</div>
              <div class="mini-val te-neg">${formatMoney(cf.outflows, ccySpec, sf)}</div>
            </div>
            <div class="mini-stat">
              <div class="mini-lbl">Net Cash Flow</div>
              <div class="mini-val ${isNegativeRational(cf.netCashFlow) ? 'te-neg' : 'te-pos'}">
                ${formatMoney(cf.netCashFlow, ccySpec, sf)}
              </div>
            </div>
          </div>
          <div class="muted-note">
            ${cf.transactionCount} external liquid transactions (${cf.excludedInternalTransferCount}
            internal transfers excluded).
          </div>
        </div>
      </section>
    `;
  }

  private renderForecastSummary(refDate: IsoDate) {
    const fc = computeCashFlowForecast(this.ledgerState, {
      startDate: refDate,
      endDate: addDaysIso(refDate, 90),
      cycleDays: 30,
      method: 'scheduled',
    });
    const baseId = fc.baseCurrencyId;
    const baseSpec = currencySpecForCommodity(this.ledgerState, baseId);
    const baseSf = smallestFractionForCommodity(this.ledgerState, baseId);

    const startNw = sumRationals(fc.summaryRows.map((r) => r.baseStartingBalance));
    const endNw = sumRationals(fc.summaryRows.map((r) => r.baseEndingBalance));
    const netChange = sumRationals(fc.summaryRows.map((r) => r.baseNetChange));
    const cycleTotals = fc.cycles.map((c, idx) => ({
      label: c.label,
      endDate: c.endDate,
      total: sumRationals(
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
    }));

    return html`
      <section
        class="card"
        data-doc-region="home-net-worth-forecast"
        data-testid="home-widget-net-worth-forecast"
      >
        <div class="card-head">
          <h2 class="card-title">Account / Net Worth Forecast Summary (90 Days)</h2>
          <button
            type="button"
            class="te-btn te-btn-sm te-btn-primary"
            data-testid="home-open-forecast-btn"
            @click=${() => this.emit('open-forecast-report')}
          >
            Forecast Report →
          </button>
        </div>
        <div class="card-body">
          <div class="summary-strip">
            <div class="mini-stat">
              <div class="mini-lbl">Current Forecast Base (${refDate})</div>
              <div class="mini-val">${formatMoney(startNw, baseSpec, baseSf)}</div>
            </div>
            ${cycleTotals.map(
              (c) => html`
                <div class="mini-stat">
                  <div class="mini-lbl">${c.label} (${c.endDate})</div>
                  <div class="mini-val">${formatMoney(c.total, baseSpec, baseSf)}</div>
                </div>
              `,
            )}
            <div class="mini-stat">
              <div class="mini-lbl">Projected 90d Net Change</div>
              <div
                class="mini-val ${
                  isNegativeRational(netChange)
                    ? 'te-neg'
                    : isZeroRational(netChange)
                      ? ''
                      : 'te-pos'
                }"
              >
                ${formatMoney(netChange, baseSpec, baseSf)} (→
                ${formatMoney(endNw, baseSpec, baseSf)})
              </div>
            </div>
          </div>

          ${
            fc.alerts.length > 0
              ? html`<div class="muted-note">
                  <span class="te-badge te-badge-warn">
                    ${fc.alerts.length} balance limit alert${fc.alerts.length === 1 ? '' : 's'}
                  </span>
                  — first on ${fc.alerts[0].accountName} (${fc.alerts[0].date}).
                </div>`
              : nothing
          }
        </div>
      </section>
    `;
  }

  protected override render() {
    if (!this.ledgerState) return nothing;
    const refDate =
      this.referenceDate || this.ledgerState.fileMeta.lastModifiedDate || todayIsoDate();

    switch (this.widgetId) {
      case 'favorite-reports':
        return this.renderFavoriteReports();
      case 'budget-overruns':
        return this.renderBudgetOverruns(refDate);
      case 'cash-flow-summary':
        return this.renderCashFlowSummary(refDate);
      case 'net-worth-forecast':
        return this.renderForecastSummary(refDate);
    }
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-home-widget-card': TeHomeWidgetCard;
  }
}
