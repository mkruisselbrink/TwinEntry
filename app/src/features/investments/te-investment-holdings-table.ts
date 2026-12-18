// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Portfolio Holdings Summary Table (`<te-investment-holdings-table>`) rendered inside
 * `<te-investments-view>`, showing per-security shares, latest price, net invested,
 * market value, unrealized gain/loss, dividends, and quick trade actions.
 */

import {
  currencySpecForCommodity,
  formatDecimal,
  formatMoney,
  isNegativeRational,
  type InvestmentHoldingRow,
  type LedgerState,
} from '@twinentry/core';
import { teDataTableCss, teSurfaceCss, teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';

/**
 * Portfolio holdings table (`<te-investment-holdings-table>`) for investment accounts.
 *
 * @fires trade-holding - Fired with `{ securityId }` when the user clicks `Trade…` on a row.
 */
@customElement('te-investment-holdings-table')
export class TeInvestmentHoldingsTable extends LitElement {
  static styles = [
    teTokensCss,
    teSurfaceCss,
    teDataTableCss,
    css`
      :host {
        display: block;
      }

      :host([hidden]) {
        display: none;
      }

      th {
        background: var(--_te-bg-surface);
      }

      td {
        padding: 7px 12px;
        border-bottom: 1px solid var(--_te-border);
      }

      tr:last-child td {
        border-bottom: none;
      }

      .market-val {
        font-weight: 600;
      }
    `,
  ];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ attribute: false })
  public holdings: readonly InvestmentHoldingRow[] = [];

  private requestTrade(securityId: string): void {
    this.dispatchEvent(
      new CustomEvent<{ securityId: string }>('trade-holding', {
        detail: { securityId },
        bubbles: true,
        composed: true,
      }),
    );
  }

  protected render() {
    if (!this.ledgerState) return nothing;

    return html`
      <section class="card" data-doc-region="investments-holdings">
        <div class="card-head">
          <h2 class="card-title">Portfolio Holdings</h2>
        </div>
        <table>
          <thead>
            <tr>
              <th scope="col">Symbol</th>
              <th scope="col">Security</th>
              <th scope="col" class="te-num">Shares</th>
              <th scope="col" class="te-num">Latest Price</th>
              <th scope="col" class="te-num">Net Invested</th>
              <th scope="col" class="te-num">Market Value</th>
              <th scope="col" class="te-num">Unrealized Gain</th>
              <th scope="col" class="te-num">Dividends</th>
              <th scope="col" class="te-num">Actions</th>
            </tr>
          </thead>
          <tbody>
            ${this.holdings.map((h) => {
              const trSpec = currencySpecForCommodity(this.ledgerState, h.tradingCurrency);
              return html`
                <tr>
                  <td>
                    <strong>${h.symbol}</strong>
                    ${
                      h.unpriced
                        ? html`<span class="te-badge te-badge-warn">Unpriced</span>`
                        : nothing
                    }
                  </td>
                  <td>${h.name}</td>
                  <td class="te-num">${formatDecimal(h.shares, 4, { trimTrailingZeros: true })}</td>
                  <td class="te-num">${h.unpriced ? '—' : formatMoney(h.latestPrice, trSpec)}</td>
                  <td class="te-num">${formatMoney(h.netInvestedTrading, trSpec)}</td>
                  <td class="te-num market-val">${formatMoney(h.marketValueTrading, trSpec)}</td>
                  <td
                    class="te-num ${
                      isNegativeRational(h.unrealizedGainTrading) ? 'te-neg' : 'te-pos'
                    }"
                  >
                    ${formatMoney(h.unrealizedGainTrading, trSpec)}
                  </td>
                  <td class="te-num te-pos">${formatMoney(h.dividendsTrading, trSpec)}</td>
                  <td class="te-num">
                    <button
                      type="button"
                      class="te-btn te-btn-sm"
                      data-testid="inv-holding-trade-btn"
                      @click=${() => this.requestTrade(h.securityId)}
                    >
                      Trade…
                    </button>
                  </td>
                </tr>
              `;
            })}
          </tbody>
        </table>
      </section>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-investment-holdings-table': TeInvestmentHoldingsTable;
  }
}
