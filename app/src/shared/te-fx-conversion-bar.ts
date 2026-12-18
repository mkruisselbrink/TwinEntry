// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Cross-currency FX conversion bar (`<te-fx-conversion-bar>`) for entering a
 * converted target amount, exchange rate, and optional Price Table save toggle.
 */

import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { teModalFormCss } from './styles/modal-form.css.js';

/** Two-way foreign-currency converted-amount and exchange-rate editor bar (`<te-fx-conversion-bar>`). */
@customElement('te-fx-conversion-bar')
export class TeFxConversionBar extends LitElement {
  static styles = [
    teTokensCss,
    teModalFormCss,
    css`
      :host {
        display: block;
      }

      .fx-bar {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 8px;
        align-items: end;
        padding: 8px 10px;
        border-radius: var(--_te-radius-sm);
        background: var(--_te-bg-subtle);
        border: 1px solid var(--_te-border);
        font-size: 12px;
      }

      .fx-title {
        grid-column: 1 / -1;
        font-weight: 700;
        color: var(--_te-accent);
      }

      @media (max-width: 640px) {
        .fx-bar {
          grid-template-columns: 1fr;
        }
      }

      .fx-save-toggle {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding-bottom: 6px;
      }
    `,
  ];

  @property({ type: String })
  public fromCurrency = '';

  @property({ type: String })
  public toCurrency = '';

  @property({ type: String })
  public targetAmountInput = '';

  @property({ type: String })
  public rateInput = '';

  @property({ type: Boolean })
  public saveToPriceTable = true;

  protected render() {
    return html`
      <div class="fx-bar" data-doc-region="fx-converter">
        <div class="fx-title">Currency Conversion (${this.fromCurrency} → ${this.toCurrency})</div>
        <label class="field">
          <span class="field-label">Converted Amount (${this.toCurrency})</span>
          <input
            type="text"
            class="te-input te-num"
            data-testid="fx-converted-amount-input"
            .value=${this.targetAmountInput}
            @input=${(e: Event) =>
              this.dispatchEvent(
                new CustomEvent<{ value: string }>('target-amount-input', {
                  detail: { value: (e.currentTarget as HTMLInputElement).value },
                  bubbles: true,
                  composed: true,
                }),
              )}
          />
        </label>
        <label class="field">
          <span class="field-label">
            Exchange Rate (1 ${this.fromCurrency} = X ${this.toCurrency})
          </span>
          <input
            type="text"
            class="te-input te-num"
            data-testid="fx-rate-input"
            .value=${this.rateInput}
            @input=${(e: Event) =>
              this.dispatchEvent(
                new CustomEvent<{ value: string }>('rate-input', {
                  detail: { value: (e.currentTarget as HTMLInputElement).value },
                  bubbles: true,
                  composed: true,
                }),
              )}
          />
        </label>
        <label class="fx-save-toggle" data-testid="fx-save-rate-label">
          <input
            type="checkbox"
            data-testid="fx-save-rate-checkbox"
            .checked=${this.saveToPriceTable}
            @change=${(e: Event) =>
              this.dispatchEvent(
                new CustomEvent<{ checked: boolean }>('save-rate-toggle', {
                  detail: { checked: (e.currentTarget as HTMLInputElement).checked },
                  bubbles: true,
                  composed: true,
                }),
              )}
          />
          Save rate to Price Table
        </label>
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-fx-conversion-bar': TeFxConversionBar;
  }
}
