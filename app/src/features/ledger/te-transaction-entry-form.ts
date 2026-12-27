// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Modal Double-Entry Transaction Dialog (`<te-transaction-entry-form>`) coordinating
 * modal open/close state, `<te-transaction-entry-fields>` draft hydration,
 * counter-split-preserving submission (`buildTransactionFromDraft`), reconciled-split
 * confirmation guards, `Save & New` batch entry, and explicit `Cancel` (`Esc`) / `Delete`.
 */

import {
  KVP_VOIDED,
  KVP_VOIDED_YES,
  buildCounterSplitsFromDraftForm,
  buildTransactionFromDraft,
  detectReconciledSplitImpact,
  findPayeeByName,
  hasReconciledOrFrozenSplit,
  hydrateTransactionDraft,
  isInvestmentTransaction,
  isTransactionVoided,
  isVoidReversalTransaction,
  type Account,
  type BuiltRegisterTransaction,
  type IsoDate,
  type LedgerState,
  type Payee,
} from '@twinentry/core';
import '@twinentry/ui/define/te-modal';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { teModalFormCss } from '../../shared/styles/modal-form.css.js';
import { emitLedgerCommand, requestActionConfirmation } from '../../state/command-event.js';
import './te-transaction-entry-fields.js';
import type { TeTransactionEntryFields } from './te-transaction-entry-fields.js';
import {
  parseDraftPrimarySignedAmount,
  type TransactionEntrySessionDraft,
} from './transaction-entry-draft.js';

/**
 * Labeled modal dialog (`<te-transaction-entry-form>`) for creating and editing
 * register transactions and splits.
 *
 * @fires transaction-created - Emitted with `{ postDate }` when a newly created transaction is saved.
 */
@customElement('te-transaction-entry-form')
export class TeTransactionEntryForm extends LitElement {
  static styles = [
    teTokensCss,
    teModalFormCss,
    css`
      .voided-notice {
        padding: 8px 10px;
        border-radius: var(--_te-radius-sm);
        background: var(--_te-warning-bg);
        border: 1px solid color-mix(in srgb, var(--_te-warning) 50%, var(--_te-border));
        font-size: 12px;
        color: var(--_te-text);
      }
    `,
  ];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ attribute: false })
  public account!: Account;

  @property({ type: String })
  public referenceDate: IsoDate = '';

  @property({ type: String })
  public defaultDate: IsoDate = '';

  @state()
  private open = false;

  @state()
  private editingTransactionId: string | null = null;

  @state()
  private sessionDraft: TransactionEntrySessionDraft | null = null;

  @state()
  private formError = '';

  private draftSeq = 0;

  private get fieldsEl(): TeTransactionEntryFields | null {
    return this.renderRoot.querySelector<TeTransactionEntryFields>('te-transaction-entry-fields');
  }

  protected override willUpdate(changed: PropertyValues): void {
    if (changed.has('account') && this.open) {
      this.closeModal();
    }
  }

  /** Resets the dialog draft fields for creating a new transaction, optionally preserving the current entry date. */
  public resetFields(preserveDate: boolean = false): void {
    const currentDate = preserveDate ? this.fieldsEl?.readDraft().entryDate : undefined;
    const initialDate = currentDate || this.defaultDate || this.referenceDate;
    this.editingTransactionId = null;
    this.formError = '';
    this.sessionDraft = {
      mode: 'new',
      initialDate,
      seq: ++this.draftSeq,
    };
  }

  /** Opens the modal for creating a new transaction, optionally seeded with `initialDate`. */
  public openNew(initialDate?: IsoDate): void {
    this.editingTransactionId = null;
    this.formError = '';
    this.sessionDraft = {
      mode: 'new',
      initialDate: initialDate || this.defaultDate || this.referenceDate,
      seq: ++this.draftSeq,
    };
    this.open = true;
    this.focusDateField();
  }

  /** Opens the modal for editing an existing transaction by ID. */
  public openEdit(transactionId: string): void {
    this.loadTransaction(transactionId);
    this.open = true;
    this.focusPrimaryField();
  }

  /** Closes the modal and resets draft fields. */
  public closeModal(): void {
    this.open = false;
    this.resetFields(false);
  }

  /** Hydrates the draft fields from an existing transaction in `ledgerState`. */
  public loadTransaction(transactionId: string): void {
    if (!this.ledgerState || !this.account) return;
    const hydrated = hydrateTransactionDraft(this.ledgerState, this.account, transactionId);
    if (!hydrated) return;

    const rawPrimary = this.ledgerState.transactions[hydrated.editingTransactionId]?.splits.find(
      (s) => s.accountId === this.account.id,
    );
    const tagIds = rawPrimary
      ? [...rawPrimary.tagIds]
      : hydrated.entryTagId
        ? [hydrated.entryTagId]
        : [];

    this.editingTransactionId = hydrated.editingTransactionId;
    this.formError = '';
    this.sessionDraft = {
      mode: 'edit',
      hydrated,
      tagIds,
      seq: ++this.draftSeq,
    };
  }

  private focusDateField(): void {
    queueMicrotask(() => {
      void this.updateComplete.then(() => this.fieldsEl?.focusDateField());
    });
  }

  private focusPrimaryField(): void {
    queueMicrotask(() => {
      void this.updateComplete.then(() => this.fieldsEl?.focusPrimaryField());
    });
  }

  private handleVoidEditing(): void {
    const txId = this.editingTransactionId;
    const tx = txId ? this.ledgerState?.transactions[txId] : undefined;
    if (!tx || isInvestmentTransaction(this.ledgerState, tx)) return;
    if (isTransactionVoided(this.ledgerState, tx) || isVoidReversalTransaction(tx)) return;

    if (hasReconciledOrFrozenSplit(tx)) {
      this.closeModal();
      this.dispatchEvent(
        new CustomEvent<{ transactionId: string }>('request-void-transaction', {
          detail: { transactionId: tx.id },
          bubbles: true,
          composed: true,
        }),
      );
      return;
    }

    requestActionConfirmation(this, {
      title: 'Void Transaction',
      message:
        'Void this transaction? Its splits will be zeroed to $0.00 and marked VOID (reversible via Unvoid or Cmd/Ctrl+Z).',
      confirmLabel: 'Void Transaction',
      onConfirm: () => {
        const res = emitLedgerCommand(this, {
          type: 'void-transaction',
          transactionId: tx.id,
        });
        if (res.ok) {
          this.closeModal();
          this.dispatchEvent(
            new CustomEvent('ledger-feedback', {
              detail: { message: 'Transaction voided (Undo available)', tone: 'info' },
              bubbles: true,
              composed: true,
            }),
          );
        } else {
          this.formError = res.error;
        }
      },
    });
  }

  private handleUnvoidEditing(): void {
    const txId = this.editingTransactionId;
    if (!txId) return;
    const res = emitLedgerCommand(this, {
      type: 'unvoid-transaction',
      transactionId: txId,
    });
    if (res.ok) {
      this.closeModal();
      this.dispatchEvent(
        new CustomEvent('ledger-feedback', {
          detail: { message: 'Transaction unvoided (Undo available)', tone: 'info' },
          bubbles: true,
          composed: true,
        }),
      );
    } else {
      this.formError = res.error;
      this.dispatchEvent(
        new CustomEvent('ledger-feedback', {
          detail: { message: res.error, tone: 'error' },
          bubbles: true,
          composed: true,
        }),
      );
    }
  }

  private handleDeleteEditing(): void {
    const txId = this.editingTransactionId;
    if (!txId) return;
    const draft = this.fieldsEl?.readDraft();
    const recWarning = detectReconciledSplitImpact(this.ledgerState, txId, null);
    const dateLabel = draft?.entryDate || '';
    const payeeLabel = draft?.entryPayeeName ? ` · ${draft.entryPayeeName}` : '';
    requestActionConfirmation(this, {
      title: recWarning ? 'Delete Reconciled Transaction' : 'Delete Transaction',
      message:
        recWarning ??
        `Delete this transaction (${dateLabel}${payeeLabel})? You can Undo immediately with Cmd/Ctrl+Z.`,
      confirmLabel: 'Delete Transaction',
      onConfirm: () => {
        const res = emitLedgerCommand(this, {
          type: 'delete-transaction',
          transactionId: txId,
        });
        if (res.ok) {
          this.closeModal();
        } else {
          this.formError = res.error;
        }
      },
    });
  }

  private commitBuiltTransaction(
    built: BuiltRegisterTransaction,
    existingPayee: Payee | undefined,
    trimmedPayee: string,
    keepOpenForAnother: boolean,
  ): void {
    const outcome = emitLedgerCommand(this, {
      type: 'upsert-transaction',
      transaction: built.transaction,
      newPayeeName: !existingPayee && trimmedPayee ? trimmedPayee : undefined,
      impliedPrices: built.impliedPrices.length > 0 ? built.impliedPrices : undefined,
    });

    if (!outcome.ok) {
      this.formError = outcome.error;
      return;
    }

    const wasCreatingNew = !this.editingTransactionId;
    if (wasCreatingNew) {
      this.dispatchEvent(
        new CustomEvent<{ postDate: IsoDate }>('transaction-created', {
          detail: { postDate: built.transaction.postDate },
          bubbles: true,
          composed: true,
        }),
      );
    }

    if (keepOpenForAnother) {
      this.resetFields(true);
      this.focusDateField();
    } else {
      this.closeModal();
    }
  }

  private submitTransaction(keepOpenForAnother: boolean): void {
    this.formError = '';
    const editingTx = this.editingTransactionId
      ? this.ledgerState?.transactions[this.editingTransactionId]
      : undefined;
    if (editingTx?.kmyMeta?.kvp?.[KVP_VOIDED] === KVP_VOIDED_YES) {
      this.formError =
        'This transaction is voided. Click Unvoid to restore original amounts before editing.';
      return;
    }
    const draft = this.fieldsEl?.readDraft();
    if (!draft) return;

    const signedPrimary = parseDraftPrimarySignedAmount(draft.entryDirection, draft.entryAmount);
    if (!signedPrimary || signedPrimary.num === 0n) {
      this.formError = 'Enter a non-zero transaction amount.';
      return;
    }

    const counterRes = buildCounterSplitsFromDraftForm({
      splitMode: draft.splitMode,
      draftSplits: [...draft.draftSplits],
      entryCounterAccountId: draft.entryCounterAccountId,
      signedPrimary,
      fxTargetAmountInput: draft.fxTargetAmountInput,
      fxRateInput: draft.fxRateInput,
    });
    if (!counterRes.ok) {
      this.formError = counterRes.error;
      return;
    }

    const trimmedPayee = draft.entryPayeeName.trim();
    const existingPayee = trimmedPayee
      ? findPayeeByName(this.ledgerState, trimmedPayee)
      : undefined;

    try {
      const built = buildTransactionFromDraft(this.ledgerState, {
        editingTransactionId: this.editingTransactionId ?? undefined,
        primaryAccountId: this.account.id,
        postDate: draft.entryDate,
        number: draft.entryNumber,
        payeeId: existingPayee?.id,
        tagIds: Array.from(new Set(draft.entryTagIds)),
        memo: draft.entryMemo,
        primarySignedAmount: signedPrimary,
        counterSplits: counterRes.counterSplits,
        saveImpliedFxPrice: draft.saveFxToPriceTable,
      });

      if (this.editingTransactionId) {
        const recWarning = detectReconciledSplitImpact(
          this.ledgerState,
          this.editingTransactionId,
          built.transaction,
        );
        if (recWarning) {
          requestActionConfirmation(this, {
            title: 'Modify Reconciled Transaction',
            message: recWarning,
            confirmLabel: 'Save Changes',
            onConfirm: () => {
              this.commitBuiltTransaction(built, existingPayee, trimmedPayee, keepOpenForAnother);
            },
          });
          return;
        }
      }

      this.commitBuiltTransaction(built, existingPayee, trimmedPayee, keepOpenForAnother);
    } catch (err) {
      this.formError = err instanceof Error ? err.message : String(err);
    }
  }

  protected override render() {
    if (!this.ledgerState || !this.account) return nothing;
    if (!this.open) {
      return html`<te-modal
        .open=${false}
        modalTitle="Transaction"
        maxWidth="760px"
        dialogTestId="transaction-modal"
        docRegion="ledger-entry-bar"
      ></te-modal>`;
    }

    const ccy = this.account.currencyId;
    const editingTx = this.editingTransactionId
      ? this.ledgerState.transactions[this.editingTransactionId]
      : undefined;
    const isVoidOrReversal = Boolean(
      editingTx &&
      (isTransactionVoided(this.ledgerState, editingTx) || isVoidReversalTransaction(editingTx)),
    );
    const isInPlaceVoided = Boolean(editingTx?.kmyMeta?.kvp?.[KVP_VOIDED] === KVP_VOIDED_YES);
    const isInvestment = Boolean(editingTx && isInvestmentTransaction(this.ledgerState, editingTx));
    const modalTitle = this.editingTransactionId
      ? `Edit Transaction — ${this.account.name} (${ccy})`
      : `New Transaction — ${this.account.name} (${ccy})`;

    return html`
      <te-modal
        .open=${this.open}
        .modalTitle=${modalTitle}
        maxWidth="760px"
        dialogTestId="transaction-modal"
        docRegion="ledger-entry-bar"
        @close-modal=${() => this.closeModal()}
      >
        <form
          class="dlg-form"
          @submit=${(e: Event) => {
            e.preventDefault();
            this.submitTransaction(false);
          }}
        >
          <te-transaction-entry-fields
            .ledgerState=${this.ledgerState}
            .account=${this.account}
            .referenceDate=${this.referenceDate}
            .defaultDate=${this.defaultDate}
            .isEditing=${Boolean(this.editingTransactionId)}
            .sessionDraft=${this.sessionDraft}
            @submit-form=${() => this.submitTransaction(false)}
          ></te-transaction-entry-fields>
          ${
            isInPlaceVoided
              ? html`<div class="voided-notice" data-testid="entry-voided-notice">
                  This transaction is voided ($0.00). Click <strong>Unvoid</strong> below to restore
                  its original amounts before editing.
                </div>`
              : nothing
          }
          ${
            this.formError
              ? html`<div class="error-msg" role="alert">${this.formError}</div>`
              : nothing
          }

          <div class="modal-footer">
            <div class="footer-group">
              ${
                this.editingTransactionId
                  ? html`
                      <button
                        type="button"
                        class="te-btn te-btn-danger"
                        data-testid="entry-delete-btn"
                        @click=${() => this.handleDeleteEditing()}
                      >
                        Delete Transaction
                      </button>
                      ${
                        isVoidOrReversal
                          ? html`
                              <button
                                type="button"
                                class="te-btn"
                                data-testid="entry-unvoid-btn"
                                @click=${() => this.handleUnvoidEditing()}
                              >
                                Unvoid
                              </button>
                            `
                          : html`
                              <button
                                type="button"
                                class="te-btn"
                                data-testid="entry-void-btn"
                                ?disabled=${isInvestment}
                                title=${
                                  isInvestment
                                    ? 'Investment transactions cannot be voided'
                                    : 'Void this transaction'
                                }
                                @click=${() => this.handleVoidEditing()}
                              >
                                Void…
                              </button>
                            `
                      }
                    `
                  : nothing
              }
            </div>

            <div class="footer-group">
              <button
                type="button"
                class="te-btn"
                data-testid="entry-cancel-btn"
                @click=${() => this.closeModal()}
              >
                Cancel
              </button>
              ${
                !this.editingTransactionId
                  ? html`
                      <button
                        type="button"
                        class="te-btn"
                        data-testid="entry-save-and-new-btn"
                        @click=${() => this.submitTransaction(true)}
                      >
                        Save &amp; New
                      </button>
                    `
                  : nothing
              }
              <button
                type="submit"
                class="te-btn te-btn-primary"
                data-testid="entry-save-btn"
                ?disabled=${isInPlaceVoided}
                title=${
                  isInPlaceVoided
                    ? 'Click Unvoid first to restore original amounts before editing'
                    : ''
                }
              >
                ${this.editingTransactionId ? 'Save Changes' : 'Enter Transaction'}
              </button>
            </div>
          </div>
        </form>
      </te-modal>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-transaction-entry-form': TeTransactionEntryForm;
  }
}
