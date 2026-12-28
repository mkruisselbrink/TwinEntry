// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Child table element (`<te-forecast-details-table>`) rendering the **Details**
 * (per-date balances + daily net changes) and **Advanced** (min/max/average per cycle)
 * tabs of `<te-forecast-report-panel>`.
 */

import {
  formatCommodityMoney,
  isNegativeRational,
  isZeroRational,
  type CashFlowForecastResult,
  type LedgerState,
  type Rational,
} from '@twinentry/core';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, html, nothing, type TemplateResult } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { teForecastReportPanelCss } from './te-forecast-report-panel.css.js';

/**
 * Details & Advanced forecast table component (`<te-forecast-details-table>`).
 *
 * @fires open-account-ledger - Emitted with `{ accountId }` when clicking an account link.
 */
@customElement('te-forecast-details-table')
export class TeForecastDetailsTable extends LitElement {
  static styles = [teTokensCss, ...teForecastReportPanelCss];

  @property({ type: String }) public mode: 'details' | 'advanced' = 'details';
  @property({ attribute: false }) public ledgerState!: LedgerState;
  @property({ attribute: false }) public forecast!: CashFlowForecastResult;

  private fmt(commodityId: string, value: Rational): string {
    return formatCommodityMoney(this.ledgerState, commodityId, value);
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

  private renderDetails(): TemplateResult {
    const fc = this.forecast;
    if (fc.detailRows.length === 0 || fc.detailColumns.length === 0) {
      return html`<div class="empty-state">No daily forecast data in this horizon.</div>`;
    }
    const netByAcct = new Map(fc.summaryRows.map((r) => [r.accountId, r.netChange]));
    return html`
      <div class="card">
        <div class="table-scroll" tabindex="0" role="region" aria-label="Daily forecast details">
          <table>
            <thead>
              <tr>
                <th scope="col" class="sticky-col">Account</th>
                ${fc.detailColumns.map((c) => html`<th scope="col" class="te-num">${c.label}</th>`)}
                <th scope="col" class="te-num sticky-end">Net Change</th>
              </tr>
            </thead>
            <tbody>
              ${fc.detailRows.map((r) => {
                const net = netByAcct.get(r.accountId);
                const netCls =
                  net && isNegativeRational(net)
                    ? 'te-neg'
                    : net && !isZeroRational(net)
                      ? 'te-pos'
                      : '';
                return html`
                  <tr data-testid="forecast-detail-row-${r.accountId}">
                    <th scope="row" class="row-label">
                      ${this.accountLink(r.accountId, r.accountPath)}
                    </th>
                    ${r.cells.map(
                      (cell) => html`
                        <td class="te-num">
                          ${this.fmt(r.commodityId, cell.displayBalance)}
                          ${
                            !isZeroRational(cell.netChange)
                              ? html`<span
                                  class="cell-delta ${
                                    isNegativeRational(cell.netChange) ? 'te-neg' : 'te-pos'
                                  }"
                                  >${isNegativeRational(cell.netChange) ? '' : '+'}${this.fmt(
                                    r.commodityId,
                                    cell.netChange,
                                  )}</span
                                >`
                              : nothing
                          }
                        </td>
                      `,
                    )}
                    <td class="te-num sticky-end ${netCls}">
                      ${net ? this.fmt(r.commodityId, net) : '—'}
                    </td>
                  </tr>
                `;
              })}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  private renderAdvanced(): TemplateResult {
    const fc = this.forecast;
    if (fc.advancedRows.length === 0 || fc.cycles.length === 0) {
      return html`<div class="empty-state">No cycle statistics available for this horizon.</div>`;
    }
    return html`
      <div class="card">
        <div
          class="table-scroll"
          tabindex="0"
          role="region"
          aria-label="Forecast cycle min max average"
        >
          <table>
            <thead>
              <tr>
                <th scope="col" rowspan="2" class="sticky-col">Account</th>
                ${fc.cycles.map(
                  (c) => html`
                    <th scope="colgroup" colspan="3" class="group-head">
                      ${c.label} <span class="sub-meta">(${c.startDate} → ${c.endDate})</span>
                    </th>
                  `,
                )}
              </tr>
              <tr>
                ${fc.cycles.map(
                  () => html`
                    <th scope="col" class="te-num sub-col">Min</th>
                    <th scope="col" class="te-num">Max</th>
                    <th scope="col" class="te-num">Avg</th>
                  `,
                )}
              </tr>
            </thead>
            <tbody>
              ${fc.advancedRows.map(
                (r) => html`
                  <tr data-testid="forecast-advanced-row-${r.accountId}">
                    <th scope="row" class="row-label">
                      ${this.accountLink(r.accountId, r.accountPath)}
                    </th>
                    ${r.cycles.map(
                      (cs) => html`
                        <td class="te-num sub-col">
                          ${this.fmt(r.commodityId, cs.displayMinBalance)}
                        </td>
                        <td class="te-num">${this.fmt(r.commodityId, cs.displayMaxBalance)}</td>
                        <td class="te-num">${this.fmt(r.commodityId, cs.displayAverageBalance)}</td>
                      `,
                    )}
                  </tr>
                `,
              )}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  protected render() {
    if (!this.ledgerState || !this.forecast) return nothing;
    return this.mode === 'advanced' ? this.renderAdvanced() : this.renderDetails();
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-forecast-details-table': TeForecastDetailsTable;
  }
}
