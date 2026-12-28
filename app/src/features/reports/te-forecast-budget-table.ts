// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Child table element (`<te-forecast-budget-table>`) rendering the **Budget Forecast**
 * tab of `<te-forecast-report-panel>` comparing monthly projected actuals vs. budget.
 */

import {
  formatCommodityMoney,
  type CashFlowForecastResult,
  type LedgerState,
  type Rational,
} from '@twinentry/core';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, html, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import type { LedgerFilterSpec } from '../../state/workspace-state.js';
import { teForecastReportPanelCss } from './te-forecast-report-panel.css.js';

/**
 * Category-level monthly Budget Forecast table (`<te-forecast-budget-table>`).
 *
 * @fires report-drilldown - Emitted with `LedgerFilterSpec` when clicking a category row.
 */
@customElement('te-forecast-budget-table')
export class TeForecastBudgetTable extends LitElement {
  static styles = [teTokensCss, ...teForecastReportPanelCss];

  @property({ attribute: false }) public ledgerState!: LedgerState;
  @property({ attribute: false }) public forecast!: CashFlowForecastResult;

  private fmt(commodityId: string, value: Rational): string {
    return formatCommodityMoney(this.ledgerState, commodityId, value);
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

  protected render() {
    if (!this.ledgerState || !this.forecast) return nothing;
    const fc = this.forecast;
    if (!fc.budgetId) {
      return html`<div class="empty-state">
        No budgets defined yet. Open <strong>Budgets</strong> in the left rail to create a budget
        for projected variance tracking.
      </div>`;
    }
    if (fc.budgetForecastRows.length === 0) {
      return html`<div class="empty-state">
        Budget "${fc.budgetName}" has no allocated or projected category activity in this forecast
        horizon.
      </div>`;
    }
    const baseId = fc.baseCurrencyId;
    return html`
      <div class="card">
        <div class="budget-head">
          <span>Budget Forecast — ${fc.budgetName}</span>
          <span class="sub-meta">${fc.startDate} → ${fc.endDate} (${baseId})</span>
        </div>
        <div
          class="table-scroll"
          tabindex="0"
          role="region"
          aria-label="Budget forecast comparison"
        >
          <table>
            <thead>
              <tr>
                <th scope="col" rowspan="2" class="sticky-col">Category</th>
                ${fc.budgetMonths.map(
                  (m) => html`<th scope="colgroup" colspan="3" class="group-head">${m.label}</th>`,
                )}
                <th scope="colgroup" colspan="3" class="group-head">Horizon Total</th>
                <th scope="col" rowspan="2" class="sticky-end">Status</th>
              </tr>
              <tr>
                ${fc.budgetMonths.map(
                  () => html`
                    <th scope="col" class="te-num sub-col">Projected</th>
                    <th scope="col" class="te-num">Budget</th>
                    <th scope="col" class="te-num">Var.</th>
                  `,
                )}
                <th scope="col" class="te-num sub-col">Projected</th>
                <th scope="col" class="te-num">Budget</th>
                <th scope="col" class="te-num">Var.</th>
              </tr>
            </thead>
            <tbody>
              ${fc.budgetForecastRows.map(
                (row) => html`
                  <tr data-testid="forecast-budget-row-${row.accountId}">
                    <th scope="row" class="row-label">
                      <button
                        type="button"
                        class="acct-link"
                        title=${row.accountPath}
                        @click=${() =>
                          this.emitDrilldown({
                            categoryId: row.accountId,
                            startDate: fc.startDate,
                            endDate: fc.endDate,
                          })}
                      >
                        ${row.accountPath}
                      </button>
                    </th>
                    ${row.months.map(
                      (mc) => html`
                        <td class="te-num sub-col">${this.fmt(baseId, mc.projected)}</td>
                        <td class="te-num">${this.fmt(baseId, mc.budgeted)}</td>
                        <td class="te-num ${mc.variance.num < 0n ? 'te-neg' : 'te-pos'}">
                          ${this.fmt(baseId, mc.variance)}
                        </td>
                      `,
                    )}
                    <td class="te-num sub-col">${this.fmt(baseId, row.totalProjected)}</td>
                    <td class="te-num">${this.fmt(baseId, row.totalBudgeted)}</td>
                    <td class="te-num ${row.totalVariance.num < 0n ? 'te-neg' : 'te-pos'}">
                      ${this.fmt(baseId, row.totalVariance)}
                    </td>
                    <td class="sticky-end">
                      ${
                        row.isOverBudget
                          ? html`<span class="te-badge te-badge-danger">Over Budget</span>`
                          : html`<span class="te-badge te-badge-ok">On Track</span>`
                      }
                    </td>
                  </tr>
                `,
              )}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-forecast-budget-table': TeForecastBudgetTable;
  }
}
