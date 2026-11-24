// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Statement Reconciliation banner (`<te-reconcile-bar>`) computing cleared & reconciled
 * balances strictly as of `statementDate` with commodity-accurate decimal precision.
 */

import {
  ZERO_RATIONAL,
  computeAccountBalances,
  currencySpecForCommodity,
  decimalsForSmallestFraction,
  formatDecimal,
  formatMoney,
  isValidIsoDate,
  parseAmountExpression,
  quantizeRational,
  smallestFractionForCommodity,
  subRational,
  type Account,
  type IsoDate,
  type LedgerState,
} from '@twinentry/core';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { emitLedgerCommand } from '../../state/command-event.js';

@customElement('te-reconcile-bar')
export class TeReconcileBar extends LitElement {
  static styles = [
    teTokensCss,
    css`
      :host {
        display: block;
      }

      .reconcile-bar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 12px;
        padding: 8px 12px;
        background: var(--_te-warning-bg);
        border: 1px solid var(--_te-warning);
        border-radius: var(--_te-radius-md);
        font-size: 12px;
      }

      .reconcile-bar.balanced {
        background: var(--_te-positive-bg);
        border-color: var(--_te-positive);
      }

      .spacer {
        flex: 1;
      }
    `,
  ];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ attribute: false })
  public account!: Account;

  @property({ type: String })
  public referenceDate: IsoDate = '';

  @state()
  private statementDate: IsoDate = '';

  @state()
  private statementEndingInput = '';

  @state()
  private endingTouchedByUser = false;

  protected willUpdate(changed: PropertyValues<this>): void {
    if (!this.ledgerState || !this.account) return;
    if (!this.statementDate && this.referenceDate) {
      this.statementDate = this.referenceDate;
    }
    if (
      (changed.has('account') || changed.has('referenceDate')) &&
      !this.endingTouchedByUser
    ) {
      this.prefillEndingForDate(this.statementDate || this.referenceDate);
    }
  }

  private prefillEndingForDate(date: IsoDate): void {
    if (!isValidIsoDate(date)) return;
    const sf = smallestFractionForCommodity(this.ledgerState, this.account.currencyId);
    const decimals = decimalsForSmallestFraction(sf);
    const snap = computeAccountBalances(this.ledgerState, date);
    const cleared = snap.byAccount[this.account.id]?.nativeCleared ?? ZERO_RATIONAL;
    this.statementEndingInput = formatDecimal(cleared, decimals, {
      groupThousands: false,
    });
  }

  private handleFinish(): void {
    if (!isValidIsoDate(this.statementDate)) return;
    const parsed = parseAmountExpression(this.statementEndingInput);
    if (!parsed) return;
    const sf = smallestFractionForCommodity(this.ledgerState, this.account.currencyId);
    const outcome = emitLedgerCommand(this, {
      type: 'finish-reconciliation',
      accountId: this.account.id,
      statementDate: this.statementDate,
      endingBalance: quantizeRational(parsed, sf),
    });
    if (outcome.ok) {
      this.dispatchEvent(
        new CustomEvent('close-reconcile', { bubbles: true, composed: true })
      );
    }
  }

  protected render() {
    if (!this.ledgerState || !this.account) return nothing;
    const ccy = this.account.currencyId;
    const ccySpec = currencySpecForCommodity(this.ledgerState, ccy);
    const sf = smallestFractionForCommodity(this.ledgerState, ccy);

    const effectiveDate = isValidIsoDate(this.statementDate)
      ? this.statementDate
      : this.referenceDate;
    const snap = computeAccountBalances(this.ledgerState, effectiveDate);
    const acctBal = snap.byAccount[this.account.id];
    const startingReconciled = acctBal?.nativeReconciled ?? ZERO_RATIONAL;
    const clearedAsOfStmt = acctBal?.nativeCleared ?? ZERO_RATIONAL;

    const parsedEnding = this.statementEndingInput.trim()
      ? parseAmountExpression(this.statementEndingInput)
      : null;
    const targetEnding = parsedEnding ?? ZERO_RATIONAL;
    const reconcileDiff = subRational(targetEnding, clearedAsOfStmt);
    const isBalanced =
      parsedEnding !== null &&
      isValidIsoDate(this.statementDate) &&
      quantizeRational(reconcileDiff, sf).num === 0n;

    return html`
      <div
        class="reconcile-bar ${isBalanced ? 'balanced' : ''}"
        data-doc-region="reconcile-banner"
      >
        <strong>Reconcile ${this.account.name}</strong>
        <label>
          Statement Date:
          <input
            type="date"
            class="te-input"
            .value=${this.statementDate}
            @input=${(e: Event) => {
              const nextDate = (e.currentTarget as HTMLInputElement).value;
              this.statementDate = nextDate;
              if (!this.endingTouchedByUser) {
                this.prefillEndingForDate(nextDate);
              }
            }}
          />
        </label>
        <span>
          Starting:
          <strong class="te-num">
            ${formatMoney(startingReconciled, ccySpec, sf)}
          </strong>
        </span>
        <label>
          Ending Balance (${ccy}):
          <input
            type="text"
            class="te-input te-num"
            style="width:110px"
            data-testid="reconcile-ending-input"
            .value=${this.statementEndingInput}
            @input=${(e: Event) => {
              this.endingTouchedByUser = true;
              this.statementEndingInput = (e.currentTarget as HTMLInputElement).value;
            }}
          />
        </label>
        <span>
          Cleared:
          <strong class="te-num">${formatMoney(clearedAsOfStmt, ccySpec, sf)}</strong>
        </span>
        <span class="te-badge ${isBalanced ? 'te-badge-ok' : 'te-badge-warn'}">
          Difference: ${formatMoney(reconcileDiff, ccySpec, sf)}
        </span>
        <div class="spacer"></div>
        <button
          type="button"
          class="te-btn te-btn-primary te-btn-sm"
          data-testid="finish-reconcile-btn"
          ?disabled=${!isBalanced}
          @click=${() => this.handleFinish()}
        >
          Finish Reconciliation
        </button>
        <button
          type="button"
          class="te-btn te-btn-sm"
          @click=${() =>
            this.dispatchEvent(
              new CustomEvent('close-reconcile', { bubbles: true, composed: true })
            )}
        >
          Cancel
        </button>
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-reconcile-bar': TeReconcileBar;
  }
}
