// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Save Transaction as Memorized Template Modal (`<te-save-template-dialog>`),
 * prompting for a template name and dispatching `upsert-transaction-template`.
 */

import { buildTemplateDraftFromTransaction, type Account, type LedgerState } from '@twinentry/core';
import '@twinentry/ui/define/te-modal';
import { TeDialogBase, teTokensCss } from '@twinentry/ui';
import { html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { teModalFormCss } from '../../shared/styles/modal-form.css.js';
import { emitLedgerCommand } from '../../state/command-event.js';

/**
 * Modal dialog (`<te-save-template-dialog>`) prompting for a memorized template name
 * from an existing transaction.
 *
 * @fires ledger-feedback - Emitted with `{ message, tone }` after saving a template or on failure.
 */
@customElement('te-save-template-dialog')
export class TeSaveTemplateDialog extends TeDialogBase {
  static styles = [teTokensCss, teModalFormCss];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ attribute: false })
  public account!: Account;

  @state()
  private transactionId = '';

  @state()
  private templateName = '';

  /** Opens the Save Template prompt pre-filled from `transactionId`. */
  public openForTransaction(transactionId: string): void {
    const tx = this.ledgerState?.transactions[transactionId];
    if (!tx) return;
    const primarySplit = tx.splits.find((s) => s.accountId === this.account?.id) ?? tx.splits[0];
    const payeeId = primarySplit?.payeeId || tx.splits.find((s) => Boolean(s.payeeId))?.payeeId;
    const payeeName = payeeId ? (this.ledgerState.payees[payeeId]?.name ?? '') : '';
    this.transactionId = transactionId;
    this.templateName = payeeName || tx.memo?.trim() || '';
    this.formError = '';
    this.open = true;
    queueMicrotask(() => {
      void this.updateComplete.then(() => {
        this.renderRoot
          .querySelector<HTMLInputElement>('[data-testid="save-template-name-input"]')
          ?.select();
      });
    });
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
    try {
      const draft = buildTemplateDraftFromTransaction(
        this.ledgerState,
        this.transactionId,
        this.templateName,
        this.account?.id,
      );
      const outcome = emitLedgerCommand(this, {
        type: 'upsert-transaction-template',
        template: draft,
      });
      if (!outcome.ok) {
        this.formError = outcome.error;
        return;
      }
      this.open = false;
      this.emitFeedback(`Saved template "${draft.name}" (Undo available)`, 'info');
    } catch (err) {
      this.formError = err instanceof Error ? err.message : String(err);
    }
  }

  protected override render() {
    if (!this.ledgerState) return nothing;
    if (!this.open) {
      return html`<te-modal
        .open=${false}
        modalTitle="Save as Template"
        maxWidth="440px"
        dialogTestId="save-template-modal"
      ></te-modal>`;
    }

    return html`
      <te-modal
        .open=${this.open}
        modalTitle="Save Transaction as Template"
        maxWidth="440px"
        dialogTestId="save-template-modal"
        @close-modal=${() => {
          this.open = false;
        }}
      >
        <form class="dlg-form" @submit=${this.handleSubmit}>
          <label class="field">
            <span class="field-label">Template Name</span>
            <input
              type="text"
              class="te-input"
              required
              autofocus
              data-testid="save-template-name-input"
              placeholder="e.g. Monthly Groceries, Paycheck…"
              .value=${this.templateName}
              @input=${(e: Event) => {
                this.templateName = (e.currentTarget as HTMLInputElement).value;
                this.formError = '';
              }}
            />
          </label>

          ${
            this.formError
              ? html`<div class="error-msg" role="alert" data-testid="save-template-error">
                  ${this.formError}
                </div>`
              : nothing
          }

          <div class="modal-footer">
            <button
              type="button"
              class="te-btn"
              data-testid="save-template-cancel-btn"
              @click=${() => {
                this.open = false;
              }}
            >
              Cancel
            </button>
            <button
              type="submit"
              class="te-btn te-btn-primary"
              data-testid="save-template-submit-btn"
            >
              Save Template
            </button>
          </div>
        </form>
      </te-modal>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-save-template-dialog': TeSaveTemplateDialog;
  }
}
