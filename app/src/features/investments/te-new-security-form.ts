// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Quick Security / ETF creation drawer (`<te-new-security-form>`).
 */

import type { CurrencyDef, SecurityType } from '@twinentry/core';
import '@twinentry/ui/define/te-commodity-picker';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { emitLedgerCommand } from '../../state/command-event.js';

/** Inline form (`<te-new-security-form>`) for adding a new security/stock sub-account to an investment account. */
@customElement('te-new-security-form')
export class TeNewSecurityForm extends LitElement {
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

      .grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
        gap: 8px;
        padding: 12px 14px;
        align-items: end;
      }

      .field-lbl {
        display: flex;
        flex-direction: column;
        gap: 4px;
        font-size: 11px;
        font-weight: 600;
        color: var(--_te-text-muted);
      }
    `,
  ];

  @property({ type: String })
  public defaultCurrencyId = 'USD';

  @property({ attribute: false })
  public currencies: Readonly<Record<string, CurrencyDef>> = {};

  @state()
  private symbol = '';

  @state()
  private name = '';

  @state()
  private secType: SecurityType = 'stock';

  @state()
  private tradingCurrency = '';

  private handleSubmit(ev: Event): void {
    ev.preventDefault();
    const cleanSymbol = this.symbol.trim().toUpperCase();
    if (!cleanSymbol) return;
    const cleanName = this.name.trim() || cleanSymbol;
    const ccy = this.tradingCurrency || this.defaultCurrencyId;

    const outcome = emitLedgerCommand(this, {
      type: 'upsert-security',
      security: {
        symbol: cleanSymbol,
        name: cleanName,
        type: this.secType,
        tradingCurrency: ccy,
        smallestAccountFraction: 10000,
        pricePrecision: 4,
      },
    });

    if (!outcome.ok) return;
    const createdId = outcome.result.createdIds.securityId;
    this.symbol = '';
    this.name = '';
    this.dispatchEvent(
      new CustomEvent('security-created', {
        detail: { securityId: createdId },
        bubbles: true,
        composed: true,
      }),
    );
  }

  protected render() {
    const ccy = this.tradingCurrency || this.defaultCurrencyId;
    return html`
      <section class="card">
        <form class="grid" @submit=${(e: Event) => this.handleSubmit(e)}>
          <label class="field-lbl">
            Ticker Symbol
            <input
              type="text"
              class="te-input"
              placeholder="BND"
              data-testid="new-sec-symbol"
              .value=${this.symbol}
              @input=${(e: Event) => {
                this.symbol = (e.currentTarget as HTMLInputElement).value;
              }}
            />
          </label>
          <label class="field-lbl">
            Security Name
            <input
              type="text"
              class="te-input"
              placeholder="Vanguard Total Bond ETF"
              data-testid="new-sec-name"
              .value=${this.name}
              @input=${(e: Event) => {
                this.name = (e.currentTarget as HTMLInputElement).value;
              }}
            />
          </label>
          <label class="field-lbl">
            Type
            <select
              class="te-select"
              .value=${this.secType}
              @change=${(e: Event) => {
                this.secType = (e.currentTarget as HTMLSelectElement).value as SecurityType;
              }}
            >
              <option value="stock" ?selected=${this.secType === 'stock'}>Stock / ETF</option>
              <option value="mutual-fund" ?selected=${this.secType === 'mutual-fund'}>
                Mutual Fund
              </option>
              <option value="bond" ?selected=${this.secType === 'bond'}>Bond</option>
            </select>
          </label>
          <div class="field-lbl">
            Trading Currency
            <te-commodity-picker
              ariaLabel="Trading currency"
              .options=${Object.entries(this.currencies).map(([cid, cur]) => ({
                id: cid,
                label: `${cid} — ${cur.name}`,
                searchText: `${cid} ${cur.name}`.toLowerCase(),
              }))}
              .value=${ccy}
              @commodity-pick=${(e: CustomEvent<{ commodityId: string }>) => {
                this.tradingCurrency = e.detail.commodityId;
              }}
            ></te-commodity-picker>
          </div>
          <button type="submit" class="te-btn te-btn-primary" data-testid="save-security-btn">
            Create Security
          </button>
        </form>
      </section>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-new-security-form': TeNewSecurityForm;
  }
}
