// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Modal Double-Entry Transaction Dialog (`<te-transaction-entry-form>`) coordinating
 * modal open/close state, `<te-transaction-entry-fields>` draft hydration, memorized
 * template recall (`<te-tx-template-bar>`), `Save as Template…`, and submission via
 * {@link TransactionEntryActionsController}.
 */

import {
  KVP_VOIDED,
  KVP_VOIDED_YES,
  hydrateTransactionDraft,
  isInvestmentTransaction,
  isTransactionVoided,
  isVoidReversalTransaction,
  type Account,
  type IsoDate,
  type LedgerState,
} from '@twinentry/core';
import '@twinentry/ui/define/te-modal';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, html, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { teModalFormCss } from '../../shared/styles/modal-form.css.js';
import './te-transaction-entry-fields.js';
import type { TeTransactionEntryFields } from './te-transaction-entry-fields.js';
import { teTransactionEntryFormCss } from './te-transaction-entry-form.css.js';
import './te-tx-template-bar.js';
import {
  TransactionEntryActionsController,
  type TransactionEntryActionsHost,
} from './transaction-entry-actions-controller.js';
import {
  hydrateDraftFromTemplate,
  type TransactionEntryDraftValues,
  type TransactionEntrySessionDraft,
} from './transaction-entry-draft.js';

/**
 * Labeled modal dialog (`<te-transaction-entry-form>`) for creating and editing
 * register transactions and splits.
 *
 * @fires transaction-created - Emitted with `{ postDate }` when a newly created transaction is saved.
 * @fires request-void-transaction - Emitted with `{ transactionId }` when Path B void modal is requested.
 * @fires request-save-template - Emitted with `{ transactionId }` when Save as Template is clicked.
 */
@customElement('te-transaction-entry-form')
export class TeTransactionEntryForm extends LitElement implements TransactionEntryActionsHost {
  static styles = [teTokensCss, teModalFormCss, teTransactionEntryFormCss];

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
  public editingTransactionId: string | null = null;

  @state()
  private sessionDraft: TransactionEntrySessionDraft | null = null;

  @state()
  private formError = '';

  private draftSeq = 0;
  private readonly actions = new TransactionEntryActionsController(this);

  private get fieldsEl(): TeTransactionEntryFields | null {
    return this.renderRoot.querySelector<TeTransactionEntryFields>('te-transaction-entry-fields');
  }

  protected override willUpdate(changed: PropertyValues): void {
    if (changed.has('account') && this.open) {
      this.closeModal();
    }
  }

  /** Reads the current draft snapshot from `<te-transaction-entry-fields>`. */
  public readFormDraft(): TransactionEntryDraftValues | undefined {
    return this.fieldsEl?.readDraft();
  }

  /** Sets the inline alert error message. */
  public setFormError(message: string): void {
    this.formError = message;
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

  /** Resets draft fields and returns focus to the date input for Save & New. */
  public resetForAnother(): void {
    this.resetFields(true);
    this.focusDateField();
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

  private applyTemplate(templateId: string): void {
    this.formError = '';
    const postDate = this.fieldsEl?.readDraft().entryDate || this.defaultDate || this.referenceDate;
    try {
      const result = hydrateDraftFromTemplate({
        ledgerState: this.ledgerState,
        account: this.account,
        templateId,
        postDate,
      });
      if (!result) return;
      this.editingTransactionId = null;
      this.sessionDraft = {
        mode: 'template',
        hydrated: result.hydrated,
        tagIds: result.tagIds,
        seq: ++this.draftSeq,
      };
    } catch (err) {
      this.formError = err instanceof Error ? err.message : String(err);
    }
  }

  private handleSaveAsTemplate(): void {
    if (!this.editingTransactionId) return;
    this.dispatchEvent(
      new CustomEvent<{ transactionId: string }>('request-save-template', {
        detail: { transactionId: this.editingTransactionId },
        bubbles: true,
        composed: true,
      }),
    );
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
            this.actions.submit(false);
          }}
        >
          ${
            !this.editingTransactionId
              ? html`
                  <te-tx-template-bar
                    .ledgerState=${this.ledgerState}
                    .account=${this.account}
                    @apply-template=${(e: CustomEvent<{ templateId: string }>) => {
                      e.stopPropagation();
                      this.applyTemplate(e.detail.templateId);
                    }}
                    @template-deleted=${(e: CustomEvent<{ name: string }>) => {
                      e.stopPropagation();
                      this.dispatchEvent(
                        new CustomEvent('ledger-feedback', {
                          detail: {
                            message: `Deleted template "${e.detail.name}" (Undo available)`,
                            tone: 'info',
                          },
                          bubbles: true,
                          composed: true,
                        }),
                      );
                    }}
                  ></te-tx-template-bar>
                `
              : nothing
          }
          <te-transaction-entry-fields
            .ledgerState=${this.ledgerState}
            .account=${this.account}
            .referenceDate=${this.referenceDate}
            .defaultDate=${this.defaultDate}
            .isEditing=${Boolean(this.editingTransactionId)}
            .sessionDraft=${this.sessionDraft}
            @submit-form=${() => this.actions.submit(false)}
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
                        @click=${() => this.actions.deleteEditing()}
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
                                @click=${() => this.actions.unvoidEditing()}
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
                                @click=${() => this.actions.voidEditing()}
                              >
                                Void…
                              </button>
                            `
                      }
                      ${
                        !isInvestment
                          ? html`
                              <button
                                type="button"
                                class="te-btn"
                                data-testid="entry-save-template-btn"
                                @click=${() => this.handleSaveAsTemplate()}
                              >
                                Save as Template…
                              </button>
                            `
                          : nothing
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
                        @click=${() => this.actions.submit(true)}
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
