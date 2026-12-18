// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Active Statement Reconciliation status banner (`<te-reconcile-bar>`) displayed above
 * the account register after `<te-reconcile-setup-dialog>` locks in the statement date
 * and target ending balance.
 */

import {
  ZERO_RATIONAL,
  computeAccountBalances,
  formatCommodityMoney,
  isLiabilityAccountType,
  isValidIsoDate,
  quantizeRational,
  smallestFractionForCommodity,
  subRational,
  toDisplayAccountBalance,
  type Account,
  type IsoDate,
  type LedgerState,
  type Rational,
} from '@twinentry/core';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { emitLedgerCommand } from '../../state/command-event.js';

/** Active statement reconciliation progress bar (`<te-reconcile-bar>`) with live difference, Hide reconciled toggle, and Finish/Postpone actions. */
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
        gap: 10px 14px;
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

      .hide-rec-toggle {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        cursor: pointer;
      }
    `,
  ];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ attribute: false })
  public account!: Account;

  @property({ type: String })
  public statementDate: IsoDate = '';

  @property({ attribute: false })
  public endingBalance: Rational = ZERO_RATIONAL;

  @property({ type: Boolean })
  public hideReconciled = true;

  private handleFinish(): void {
    if (!isValidIsoDate(this.statementDate)) return;
    const sf = smallestFractionForCommodity(this.ledgerState, this.account.currencyId);
    const outcome = emitLedgerCommand(this, {
      type: 'finish-reconciliation',
      accountId: this.account.id,
      statementDate: this.statementDate,
      endingBalance: quantizeRational(this.endingBalance, sf),
    });
    if (outcome.ok) {
      this.dispatchEvent(new CustomEvent('close-reconcile', { bubbles: true, composed: true }));
    }
  }

  protected render() {
    if (!this.ledgerState || !this.account || !isValidIsoDate(this.statementDate)) {
      return nothing;
    }
    const ccy = this.account.currencyId;
    const sf = smallestFractionForCommodity(this.ledgerState, ccy);
    const isLiability = isLiabilityAccountType(this.account.type);

    const snap = computeAccountBalances(this.ledgerState, this.statementDate);
    const acctBal = snap.byAccount[this.account.id];
    const startingReconciled = acctBal?.nativeReconciled ?? ZERO_RATIONAL;
    const clearedAsOfStmt = acctBal?.nativeCleared ?? ZERO_RATIONAL;

    const targetEnding = quantizeRational(this.endingBalance, sf);
    const displayStarting = toDisplayAccountBalance(this.account.type, startingReconciled);
    const displayTarget = toDisplayAccountBalance(this.account.type, targetEnding);
    const displayCleared = toDisplayAccountBalance(this.account.type, clearedAsOfStmt);
    const reconcileDiff = subRational(displayTarget, displayCleared);
    const isBalanced = quantizeRational(reconcileDiff, sf).num === 0n;

    return html`
      <div class="reconcile-bar ${isBalanced ? 'balanced' : ''}" data-doc-region="reconcile-banner">
        <strong>Reconciling ${this.account.name} (${this.statementDate})</strong>

        <span>
          ${isLiability ? 'Starting Owed:' : 'Starting:'}
          <strong class="te-num">
            ${formatCommodityMoney(this.ledgerState, ccy, displayStarting)}
          </strong>
        </span>

        <span>
          ${isLiability ? 'Statement Owed:' : 'Statement Ending:'}
          <strong class="te-num">
            ${formatCommodityMoney(this.ledgerState, ccy, displayTarget)}
          </strong>
        </span>

        <span>
          ${isLiability ? 'Cleared Owed:' : 'Cleared:'}
          <strong class="te-num">
            ${formatCommodityMoney(this.ledgerState, ccy, displayCleared)}
          </strong>
        </span>

        <span
          class="te-badge ${isBalanced ? 'te-badge-ok' : 'te-badge-warn'}"
          data-testid="reconcile-difference-badge"
        >
          Difference: ${formatCommodityMoney(this.ledgerState, ccy, reconcileDiff)}
        </span>

        <div class="spacer"></div>

        <label class="hide-rec-toggle">
          <input
            type="checkbox"
            data-testid="reconcile-hide-reconciled-checkbox"
            .checked=${this.hideReconciled}
            @change=${(e: Event) => {
              this.dispatchEvent(
                new CustomEvent('toggle-hide-reconciled', {
                  detail: { checked: (e.currentTarget as HTMLInputElement).checked },
                  bubbles: true,
                  composed: true,
                }),
              );
            }}
          />
          Hide reconciled
        </label>

        <button
          type="button"
          class="te-btn te-btn-sm"
          data-testid="edit-reconcile-setup-btn"
          @click=${() =>
            this.dispatchEvent(
              new CustomEvent('edit-reconcile-setup', {
                bubbles: true,
                composed: true,
              }),
            )}
        >
          Statement Info…
        </button>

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
          data-testid="cancel-reconcile-btn"
          title="Exit reconciliation mode while keeping cleared (C) marks"
          @click=${() =>
            this.dispatchEvent(
              new CustomEvent('close-reconcile', { bubbles: true, composed: true }),
            )}
        >
          Postpone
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
