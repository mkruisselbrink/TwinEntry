// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Loan Interest Rate History editor (`<te-loan-rate-history-editor>`) for
 * managing `ir-YYYY-MM-DD` KMyMoney loan KVP rate change entries.
 */

import { formatDecimal, type IsoDate, type Rational } from '@twinentry/core';
import '@twinentry/ui/define/te-date-input';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html } from 'lit';
import { customElement, property } from 'lit/decorators.js';

/** Inline variable-interest-rate (`ir-YYYY-MM-DD`) history editor (`<te-loan-rate-history-editor>`). */
@customElement('te-loan-rate-history-editor')
export class TeLoanRateHistoryEditor extends LitElement {
  static styles = [
    teTokensCss,
    css`
      :host {
        display: block;
      }

      .section-box {
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-md);
        padding: 10px 12px;
        background: var(--_te-bg-subtle);
        display: flex;
        flex-direction: column;
        gap: 8px;
      }

      .section-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        font-size: 12px;
        font-weight: 700;
        flex-wrap: wrap;
      }

      .field-hint {
        font-size: 11px;
        font-weight: 400;
        color: var(--_te-text-muted);
      }

      .rate-row {
        display: grid;
        grid-template-columns: minmax(120px, 1fr) minmax(100px, 1fr) auto;
        gap: 8px;
        align-items: center;
        font-size: 12px;
      }
    `,
  ];

  @property({ attribute: false })
  public rateHistory: Readonly<Record<IsoDate, Rational>> = {};

  @property({ type: String })
  public newRateDate: IsoDate = '';

  @property({ type: String })
  public newRateInput = '';

  protected render() {
    const sortedRateDates = Object.keys(this.rateHistory).sort();

    return html`
      <div class="section-box">
        <div class="section-head">
          <span>Interest Rate History (ir-YYYY-MM-DD)</span>
          <span class="field-hint">
            Adding a rate change recalculates P&amp;I from remaining balance
          </span>
        </div>
        ${sortedRateDates.map(
          (d) => html`
            <div class="rate-row">
              <span class="te-num">Effective ${d}</span>
              <strong class="te-num">
                ${formatDecimal(this.rateHistory[d], 4).replace(/(\.\d{2})0+$/, '$1')}%
              </strong>
              ${
                sortedRateDates.length > 1
                  ? html`
                      <button
                        type="button"
                        class="te-btn te-btn-sm"
                        @click=${() =>
                          this.dispatchEvent(
                            new CustomEvent<{ date: IsoDate }>('remove-rate-date', {
                              detail: { date: d },
                              bubbles: true,
                              composed: true,
                            }),
                          )}
                      >
                        Remove
                      </button>
                    `
                  : html`<span></span>`
              }
            </div>
          `,
        )}
        <div class="rate-row">
          <te-date-input
            ariaLabel="New rate effective date"
            testId="loan-new-rate-date"
            .value=${this.newRateDate}
            @date-change=${(e: CustomEvent<{ date: string }>) =>
              this.dispatchEvent(
                new CustomEvent<{ value: string }>('new-rate-date-input', {
                  detail: { value: e.detail.date },
                  bubbles: true,
                  composed: true,
                }),
              )}
          ></te-date-input>
          <input
            class="te-input te-num"
            aria-label="New annual interest rate percent"
            data-testid="loan-new-rate-input"
            placeholder="New rate %"
            .value=${this.newRateInput}
            @input=${(e: Event) =>
              this.dispatchEvent(
                new CustomEvent<{ value: string }>('new-rate-input', {
                  detail: { value: (e.currentTarget as HTMLInputElement).value },
                  bubbles: true,
                  composed: true,
                }),
              )}
          />
          <button
            type="button"
            class="te-btn te-btn-sm"
            data-testid="loan-add-rate-btn"
            @click=${() =>
              this.dispatchEvent(
                new CustomEvent('add-rate-change', { bubbles: true, composed: true }),
              )}
          >
            + Record Rate Change
          </button>
        </div>
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-loan-rate-history-editor': TeLoanRateHistoryEditor;
  }
}
