// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Audit-Safe Reconciled Void Date Prompt Dialog (`<te-void-transaction-dialog>`)
 * creating a linked Path B reversing transaction (`te-void-of`) without altering
 * previously reconciled statement balances.
 */

import { isValidIsoDate, todayIsoDate, type IsoDate, type LedgerState } from '@twinentry/core';
import '@twinentry/ui/define/te-date-input';
import '@twinentry/ui/define/te-modal';
import { TeDialogBase, teTokensCss } from '@twinentry/ui';
import { css, html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { teModalFormCss } from '../../shared/styles/modal-form.css.js';
import { emitLedgerCommand } from '../../state/command-event.js';

/**
 * Modal dialog (`<te-void-transaction-dialog>`) prompting for a void date and optional
 * reversal memo when voiding a transaction with reconciled or frozen splits.
 *
 * @fires ledger-feedback - Emitted with `{ message, tone }` after creating the void reversal.
 */
@customElement('te-void-transaction-dialog')
export class TeVoidTransactionDialog extends TeDialogBase {
  static styles = [
    teTokensCss,
    teModalFormCss,
    css`
      .void-info {
        padding: 9px 11px;
        border-radius: var(--_te-radius-sm);
        border: 1px solid color-mix(in srgb, var(--_te-warning) 50%, var(--_te-border));
        background: var(--_te-warning-bg);
        color: var(--_te-text);
        font-size: 12px;
        line-height: 1.45;
      }

      .void-tx-summary {
        padding: 7px 10px;
        border-radius: var(--_te-radius-sm);
        background: var(--_te-bg-subtle);
        border: 1px solid var(--_te-border);
        font-size: 12px;
        color: var(--_te-text-muted);
      }
    `,
  ];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ type: String })
  public referenceDate: IsoDate = '';

  @state()
  private transactionId = '';

  @state()
  private voidDate: IsoDate = '';

  @state()
  private memo = '';

  /** Opens the Void Date dialog for `transactionId`, defaulting the void date to today. */
  public openForTransaction(transactionId: string): void {
    const tx = this.ledgerState?.transactions[transactionId];
    if (!tx) return;
    this.transactionId = transactionId;
    this.voidDate =
      this.referenceDate && isValidIsoDate(this.referenceDate)
        ? this.referenceDate
        : todayIsoDate();
    this.memo = '';
    this.openWithFocus('[data-testid="void-date-input"]');
  }

  private handleSubmit(ev: Event): void {
    ev.preventDefault();
    this.formError = '';

    if (!isValidIsoDate(this.voidDate)) {
      this.formError = 'Enter a valid YYYY-MM-DD void date.';
      return;
    }

    const outcome = emitLedgerCommand(this, {
      type: 'void-transaction',
      transactionId: this.transactionId,
      voidDate: this.voidDate,
      memo: this.memo.trim() || undefined,
    });

    if (!outcome.ok) {
      this.formError = outcome.error;
      return;
    }

    this.closeModal();
    this.dispatchEvent(
      new CustomEvent<{ message: string; tone: 'info' | 'error' }>('ledger-feedback', {
        detail: {
          message: 'Created void reversal transaction (Undo available)',
          tone: 'info',
        },
        bubbles: true,
        composed: true,
      }),
    );
  }

  protected override render() {
    if (!this.ledgerState) return nothing;
    const tx = this.transactionId ? this.ledgerState.transactions[this.transactionId] : undefined;
    const checkNum = tx?.splits.map((s) => s.number?.trim()).find(Boolean);
    const defaultMemoPreview = checkNum
      ? `Void of Check #${checkNum}`
      : `Void of ${tx?.memo || tx?.postDate || ''}`;

    return this.renderModalFrame({
      title: 'Void Reconciled Transaction',
      maxWidth: '480px',
      dialogTestId: 'void-transaction-modal',
      body: html`
        <form class="dlg-form" @submit=${(e: Event) => this.handleSubmit(e)}>
          <div class="void-info">
            This transaction has reconciled or frozen splits. Your reconciled statement will remain
            untouched, and a linked reversing transaction will be created on the void date below.
          </div>

          ${
            tx
              ? html`<div class="void-tx-summary">
                  Original post date: <strong>${tx.postDate}</strong>
                  ${tx.memo ? html` · ${tx.memo}` : nothing}
                </div>`
              : nothing
          }

          <div class="field">
            <span class="field-head">
              <span class="field-label">Void Date</span>
              <span class="field-hint">+ / − / T</span>
            </span>
            <te-date-input
              ariaLabel="Void date"
              testId="void-date-input"
              .value=${this.voidDate}
              .referenceDate=${this.referenceDate}
              .required=${true}
              @date-change=${(e: CustomEvent<{ date: IsoDate }>) => {
                this.voidDate = e.detail.date;
                this.formError = '';
              }}
            ></te-date-input>
          </div>

          <label class="field">
            <span class="field-label">Reversal Memo (Optional)</span>
            <input
              type="text"
              class="te-input"
              placeholder=${defaultMemoPreview}
              aria-label="Reversal memo"
              data-testid="void-memo-input"
              .value=${this.memo}
              @input=${(e: Event) => {
                this.memo = (e.currentTarget as HTMLInputElement).value;
              }}
            />
          </label>

          ${this.renderFormError()}

          <div class="modal-footer">
            <div></div>
            <div class="footer-group">
              <button
                type="button"
                class="te-btn"
                data-testid="void-cancel-btn"
                @click=${() => this.closeModal()}
              >
                Cancel
              </button>
              <button type="submit" class="te-btn te-btn-primary" data-testid="void-confirm-btn">
                Create Void Reversal
              </button>
            </div>
          </div>
        </form>
      `,
    });
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-void-transaction-dialog': TeVoidTransactionDialog;
  }
}
