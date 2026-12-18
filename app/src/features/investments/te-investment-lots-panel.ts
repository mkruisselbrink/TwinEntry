// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Open Tax Lots & Cost Basis Breakdown Panel (`<te-investment-lots-panel>`) embedded
 * inside `<te-investments-view>`, showing per-lot acquired date, shares, unit/total
 * cost basis (with `Zero Basis` badge for $0 `add-shares`), market value, unrealized
 * gain/loss, and `ST` / `LT` holding period.
 */

import {
  computeInvestmentLots,
  decimalsForSmallestFraction,
  formatCommodityMoney,
  formatDecimal,
  isNegativeRational,
  type CostBasisMethod,
  type IsoDate,
  type LedgerState,
} from '@twinentry/core';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';

/** Open tax-lots breakdown panel (`<te-investment-lots-panel>`) for investment holdings. */
@customElement('te-investment-lots-panel')
export class TeInvestmentLotsPanel extends LitElement {
  static styles = [
    teTokensCss,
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
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 10px 14px;
        background: var(--_te-bg-subtle);
        border-bottom: 1px solid var(--_te-border);
      }

      .card-title {
        margin: 0;
        font-size: 13px;
        font-weight: 700;
      }

      .method-pills {
        display: flex;
        align-items: center;
        gap: 6px;
      }

      table {
        width: 100%;
        border-collapse: collapse;
        font-size: 12px;
      }

      th,
      td {
        padding: 7px 12px;
        border-bottom: 1px solid var(--_te-border);
        text-align: left;
      }

      th {
        font-weight: 600;
        color: var(--_te-text-muted);
        border-bottom: 1px solid var(--_te-border-strong);
      }

      th.te-num,
      td.te-num {
        text-align: right;
      }

      tr:last-child td {
        border-bottom: none;
      }

      .empty {
        padding: 18px;
        color: var(--_te-text-muted);
        font-size: 12px;
      }

      .sec-name {
        color: var(--_te-text-muted);
        margin-left: 4px;
      }

      .zero-basis-badge {
        margin-left: 6px;
      }

      td.acquired-date {
        text-align: left;
      }

      .gain-cell {
        font-weight: 700;
      }
    `,
  ];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ type: String })
  public investmentAccountId = '';

  @property({ type: String })
  public referenceDate: IsoDate = '';

  @state()
  private method: CostBasisMethod = 'fifo';

  protected render() {
    if (!this.ledgerState) return nothing;

    const report = computeInvestmentLots(this.ledgerState, {
      method: this.method,
      investmentAccountId: this.investmentAccountId || undefined,
      asOfDate: this.referenceDate || undefined,
    });

    return html`
      <section class="card" data-testid="investment-lots-panel">
        <div class="card-head">
          <h2 class="card-title">Open Tax Lots & Cost Basis (${report.openLots.length})</h2>
          <div class="method-pills">
            <button
              type="button"
              data-testid="lots-method-fifo"
              class="te-btn te-btn-sm ${this.method === 'fifo' ? 'te-btn-primary' : ''}"
              @click=${() => {
                this.method = 'fifo';
              }}
            >
              FIFO
            </button>
            <button
              type="button"
              data-testid="lots-method-avg"
              class="te-btn te-btn-sm ${this.method === 'average-cost' ? 'te-btn-primary' : ''}"
              @click=${() => {
                this.method = 'average-cost';
              }}
            >
              Average Cost
            </button>
          </div>
        </div>

        ${
          report.openLots.length === 0
            ? html`<div class="empty">No open security lots in this portfolio.</div>`
            : html`
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Security</th>
                      <th scope="col">Acquired</th>
                      <th scope="col">Term</th>
                      <th scope="col" class="te-num">Shares</th>
                      <th scope="col" class="te-num">Unit Cost</th>
                      <th scope="col" class="te-num">Cost Basis</th>
                      <th scope="col" class="te-num">Market Value</th>
                      <th scope="col" class="te-num">Unrealized Gain / (Loss)</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${report.openLots.map((lot) => {
                      const sec = this.ledgerState.securities[lot.securityId];
                      const shDec = decimalsForSmallestFraction(
                        sec?.smallestAccountFraction ?? 10000,
                      );
                      return html`
                        <tr>
                          <td>
                            <strong>${lot.symbol}</strong>
                            <span class="sec-name"> ${lot.securityName} </span>
                            ${
                              lot.isZeroBasis
                                ? html`<span class="te-badge te-badge-warn zero-basis-badge">
                                    Zero Basis
                                  </span>`
                                : nothing
                            }
                          </td>
                          <td class="te-num acquired-date">${lot.acquiredDate}</td>
                          <td>
                            <span class="te-badge ${lot.term === 'long-term' ? 'te-badge-ok' : ''}">
                              ${lot.term === 'long-term' ? 'LT' : 'ST'} (${lot.holdingDays}d)
                            </span>
                          </td>
                          <td class="te-num">${formatDecimal(lot.shares, shDec)}</td>
                          <td class="te-num">
                            ${formatCommodityMoney(this.ledgerState, lot.tradingCurrency, lot.unitCost)}
                          </td>
                          <td class="te-num">
                            ${formatCommodityMoney(this.ledgerState, lot.tradingCurrency, lot.costBasis)}
                          </td>
                          <td class="te-num">
                            ${
                              lot.unpriced
                                ? html`<span class="te-badge te-badge-warn">Unpriced</span>`
                                : formatCommodityMoney(
                                    this.ledgerState,
                                    lot.tradingCurrency,
                                    lot.marketValue,
                                  )
                            }
                          </td>
                          <td
                            class="te-num gain-cell ${
                              isNegativeRational(lot.unrealizedGain) ? 'te-neg' : 'te-pos'
                            }"
                          >
                            ${
                              lot.unpriced
                                ? '—'
                                : formatCommodityMoney(
                                    this.ledgerState,
                                    lot.tradingCurrency,
                                    lot.unrealizedGain,
                                  )
                            }
                          </td>
                        </tr>
                      `;
                    })}
                  </tbody>
                </table>
              `
        }
      </section>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-investment-lots-panel': TeInvestmentLotsPanel;
  }
}
