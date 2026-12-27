// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Move Transaction to Another Account Modal (`<te-move-account-dialog>`),
 * reusing `<te-account-picker>` and dispatching `move-transaction-account`.
 */

import {
  currencySpecForCommodity,
  formatMoney,
  isCategoryAccountType,
  isStandardRootAccountId,
  smallestFractionForCommodity,
  type Account,
  type LedgerState,
} from '@twinentry/core';
import '@twinentry/ui/define/te-account-picker';
import '@twinentry/ui/define/te-modal';
import { TeDialogBase, buildAccountPickerOptions, teTokensCss } from '@twinentry/ui';
import { html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { teModalFormCss } from '../../shared/styles/modal-form.css.js';
import { emitLedgerCommand } from '../../state/command-event.js';

/**
 * Modal dialog (`<te-move-account-dialog>`) moving a transaction split from the active
 * account to another open non-category, non-investment account.
 *
 * @fires ledger-feedback - Emitted with `{ message, tone }` on completion or guard rejection.
 */
@customElement('te-move-account-dialog')
export class TeMoveAccountDialog extends TeDialogBase {
  static styles = [teTokensCss, teModalFormCss];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ attribute: false })
  public account!: Account;

  @state()
  private transactionId = '';

  @state()
  private targetAccountId = '';

  /** Opens the Move Account modal for `transactionId` in the active register. */
  public openForTransaction(transactionId: string): void {
    const tx = this.ledgerState?.transactions[transactionId];
    if (!tx || !this.account) return;
    this.transactionId = transactionId;
    this.targetAccountId = '';
    this.formError = '';
    this.open = true;
  }

  private emitFeedback(message: string, tone: 'info' | 'error'): void {
    this.dispatchEvent(
      new CustomEvent<{ message: string; tone: 'info' | 'error' }>('ledger-feedback', {
        detail: { message, tone },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private handleSubmit(ev: Event): void {
    ev.preventDefault();
    this.formError = '';
    if (!this.targetAccountId) {
      this.formError = 'Select a destination account.';
      return;
    }

    const outcome = emitLedgerCommand(this, {
      type: 'move-transaction-account',
      transactionId: this.transactionId,
      fromAccountId: this.account.id,
      toAccountId: this.targetAccountId,
    });
    if (!outcome.ok) {
      this.formError = outcome.error;
      this.emitFeedback(outcome.error, 'error');
      return;
    }

    const destName = this.ledgerState.accounts[this.targetAccountId]?.name ?? this.targetAccountId;
    this.open = false;
    this.emitFeedback(`Moved transaction to ${destName} (Undo available)`, 'info');
  }

  protected override render() {
    if (!this.ledgerState || !this.account) return nothing;
    if (!this.open) {
      return html`<te-modal
        .open=${false}
        modalTitle="Move Transaction"
        maxWidth="480px"
        dialogTestId="move-account-modal"
      ></te-modal>`;
    }

    const tx = this.ledgerState.transactions[this.transactionId];
    const primarySplit = tx?.splits.find((s) => s.accountId === this.account.id);
    const payeeId = primarySplit?.payeeId || tx?.splits.find((s) => Boolean(s.payeeId))?.payeeId;
    const payeeName = payeeId ? (this.ledgerState.payees[payeeId]?.name ?? '') : '';
    const ccySpec = currencySpecForCommodity(this.ledgerState, this.account.currencyId);
    const sf = smallestFractionForCommodity(this.ledgerState, this.account.currencyId);

    const eligibleTargets = Object.values(this.ledgerState.accounts).filter(
      (a) =>
        !isStandardRootAccountId(a.id) &&
        !isCategoryAccountType(a.type) &&
        a.type !== 'investment' &&
        a.type !== 'stock',
    );
    const pickerOptions = buildAccountPickerOptions(this.ledgerState, {
      mode: 'payment-accounts',
      accounts: eligibleTargets,
      excludeAccountId: this.account.id,
      primaryCurrencyId: this.account.currencyId,
    });

    return html`
      <te-modal
        .open=${this.open}
        modalTitle="Move Transaction to Another Account"
        maxWidth="480px"
        dialogTestId="move-account-modal"
        @close-modal=${() => {
          this.open = false;
        }}
      >
        <form class="dlg-form" @submit=${this.handleSubmit}>
          ${
            tx && primarySplit
              ? html`
                  <div class="field-hint">
                    ${tx.postDate} · ${payeeName || tx.memo || 'Transaction'} ·
                    <strong class="te-num">${formatMoney(primarySplit.shares, ccySpec, sf)}</strong>
                    (from <strong>${this.account.name}</strong>)
                  </div>
                `
              : nothing
          }

          <div class="field">
            <label class="field-label">Destination Account</label>
            <te-account-picker
              ariaLabel="Destination account"
              inputTestId="move-account-picker"
              placeholder="Search destination account…"
              .options=${pickerOptions}
              .value=${this.targetAccountId}
              @account-pick=${(e: CustomEvent<{ value: string }>) => {
                e.stopPropagation();
                this.targetAccountId = e.detail.value;
                this.formError = '';
              }}
            ></te-account-picker>
          </div>

          ${
            this.formError
              ? html`<div class="error-msg" role="alert" data-testid="move-account-error">
                  ${this.formError}
                </div>`
              : nothing
          }

          <div class="modal-footer">
            <button
              type="button"
              class="te-btn"
              data-testid="move-account-cancel-btn"
              @click=${() => {
                this.open = false;
              }}
            >
              Cancel
            </button>
            <button
              type="submit"
              class="te-btn te-btn-primary"
              data-testid="move-account-submit-btn"
            >
              Move Transaction
            </button>
          </div>
        </form>
      </te-modal>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-move-account-dialog': TeMoveAccountDialog;
  }
}
