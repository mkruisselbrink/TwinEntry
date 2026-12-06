// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Shared Multi-Split Expected Net Total & Live Sum Sanity-Check Bar (`<te-split-total-bar>`).
 *
 * Used whenever a Scheduled Transaction template or occurrence entry has multiple counter-splits
 * (`rows.length > 1`) so users explicitly confirm the expected net amount on the primary account
 * (or click `= Splits Sum`) and immediately see both the live sum of splits and any unassigned
 * remainder before saving or posting.
 */

import type { PrimaryFlowDirection } from '@twinentry/core';
import { LitElement, css, html } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { teTokensCss } from './tokens.css.js';

/** Live split-sum and unassigned-remainder status bar (`<te-split-total-bar>`). */
@customElement('te-split-total-bar')
export class TeSplitTotalBar extends LitElement {
  static styles = [
    teTokensCss,
    css`
      :host {
        display: block;
      }

      .bar {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-end;
        gap: 10px 12px;
        padding: 8px 12px;
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-md);
        background: var(--_te-bg-subtle);
        font-size: 12px;
      }

      .dir-fieldset {
        border: 0;
        padding: 0;
        margin: 0;
        display: flex;
        flex-direction: column;
        gap: 4px;
      }

      .field-label {
        font-size: 11px;
        font-weight: 600;
        color: var(--_te-text-muted);
      }

      .seg-group {
        display: inline-flex;
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-sm);
        overflow: hidden;
        background: var(--_te-bg-surface);
      }

      .seg-opt {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        padding: 4px 9px;
        min-block-size: 28px;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
        color: var(--_te-text-muted);
        user-select: none;
      }

      .seg-opt input {
        position: absolute;
        opacity: 0;
        pointer-events: none;
      }

      .seg-opt:has(input:checked) {
        background: var(--_te-accent-strong);
        color: var(--_te-accent-fg);
      }

      .seg-opt:has(input:focus-visible) {
        outline: 2px solid var(--_te-accent);
        outline-offset: -2px;
      }

      .amt-field {
        display: flex;
        flex-direction: column;
        gap: 4px;
        width: 152px;
      }

      .amt-field input[aria-invalid='true'] {
        border-color: var(--_te-negative);
      }

      .summary {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px 10px;
        margin-inline-start: auto;
        min-block-size: 28px;
      }
    `,
  ];

  @property({ type: String })
  public currencyId = 'USD';

  @property({ type: String })
  public direction: PrimaryFlowDirection = 'decrease';

  @property({ type: String })
  public decreaseLabel = 'Payment';

  @property({ type: String })
  public increaseLabel = 'Deposit';

  @property({ type: String })
  public expectedAmountInput = '';

  @property({ type: String })
  public formattedSplitsNet = '$0.00';

  @property({ type: String })
  public formattedUnassigned = '';

  @property({ type: Boolean })
  public isBalanced = false;

  @property({ type: Boolean })
  public hasInvalidSplitAmount = false;

  @property({ type: Boolean })
  public invalid = false;

  @property({ type: String })
  public testIdPrefix = 'split-total-';

  public focusExpectedInput(): void {
    const input = this.renderRoot.querySelector<HTMLInputElement>('#expected-net-input');
    input?.focus();
    input?.select();
  }

  private emitDirection(direction: PrimaryFlowDirection): void {
    this.dispatchEvent(
      new CustomEvent<{ direction: PrimaryFlowDirection }>('direction-change', {
        detail: { direction },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private emitExpectedAmount(value: string): void {
    this.dispatchEvent(
      new CustomEvent<{ value: string }>('expected-amount-input', {
        detail: { value },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private emitUseSplitsSum(): void {
    this.dispatchEvent(
      new CustomEvent('use-splits-sum', {
        bubbles: true,
        composed: true,
      }),
    );
  }

  protected render() {
    const pfx = this.testIdPrefix;
    const radioName = `${pfx}net-dir`;

    return html`
      <div class="bar" data-testid="${pfx}bar">
        <fieldset class="dir-fieldset">
          <legend class="field-label">Expected Net Flow</legend>
          <div class="seg-group">
            <label class="seg-opt" data-testid="${pfx}dir-decrease">
              <input
                type="radio"
                name=${radioName}
                value="decrease"
                .checked=${this.direction === 'decrease'}
                @change=${() => this.emitDirection('decrease')}
              />
              ${this.decreaseLabel}
            </label>
            <label class="seg-opt" data-testid="${pfx}dir-increase">
              <input
                type="radio"
                name=${radioName}
                value="increase"
                .checked=${this.direction === 'increase'}
                @change=${() => this.emitDirection('increase')}
              />
              ${this.increaseLabel}
            </label>
          </div>
        </fieldset>

        <div class="amt-field">
          <label class="field-label" for="expected-net-input">
            Expected Net (${this.currencyId})
          </label>
          <input
            id="expected-net-input"
            name="expectedNet"
            type="text"
            class="te-input te-num"
            placeholder="0.00 or 40+9.75"
            aria-invalid=${this.invalid ? 'true' : 'false'}
            data-testid="${pfx}expected-input"
            .value=${this.expectedAmountInput}
            @input=${(e: Event) =>
              this.emitExpectedAmount((e.currentTarget as HTMLInputElement).value)}
          />
        </div>

        <button
          type="button"
          class="te-btn te-btn-sm"
          data-testid="${pfx}use-sum-btn"
          title="Set expected net total equal to the current sum of splits"
          @click=${() => this.emitUseSplitsSum()}
        >
          = Splits Sum
        </button>

        <div class="summary">
          <span>
            Splits Sum:
            <strong class="te-num" data-testid="${pfx}splits-sum">
              ${this.formattedSplitsNet}
            </strong>
          </span>
          ${
            this.hasInvalidSplitAmount
              ? html`<span class="te-badge te-badge-warn" data-testid="${pfx}status-badge">
                  Invalid split amount
                </span>`
              : !this.formattedUnassigned
                ? html`<span class="te-badge te-badge-warn" data-testid="${pfx}status-badge">
                    Confirm expected net
                  </span>`
                : this.isBalanced
                  ? html`<span class="te-badge te-badge-ok" data-testid="${pfx}status-badge">
                      ✓ Matched
                    </span>`
                  : html`<span class="te-badge te-badge-warn" data-testid="${pfx}status-badge">
                      Unassigned: ${this.formattedUnassigned}
                    </span>`
          }
        </div>
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-split-total-bar': TeSplitTotalBar;
  }
}
