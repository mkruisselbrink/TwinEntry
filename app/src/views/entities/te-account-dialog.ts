// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Labeled modal dialog (`<te-account-dialog>`) for creating and editing Asset, Liability,
 * and Equity Accounts while preserving KMyMoney passthrough metadata (`kmyMeta`, `loan`,
 * `reconciliationHistory`) and supporting optional coalesced Opening Balance creation.
 */

import {
  STANDARD_ACCOUNT_IDS,
  accountGroupForType,
  buildAccountHierarchyRows,
  hasAccountParentCycle,
  isCategoryAccountType,
  isStandardRootAccountId,
  type AccountType,
  type IsoDate,
  type LedgerState,
} from '@twinentry/core';
import '@twinentry/ui';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, html, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { emitLedgerCommand, requestActionConfirmation } from '../../state/command-event.js';
import { teModalFormCss } from '../../styles/modal-form.css.js';
import {
  countReferencedTransactions,
  hasChildAccounts,
  submitAccountDialogDraft,
} from './account-form-submit.js';

const ACCOUNT_TYPE_OPTIONS: ReadonlyArray<readonly [AccountType, string]> = [
  ['checking', 'Checking'],
  ['savings', 'Savings'],
  ['cash', 'Cash'],
  ['money-market', 'Money Market'],
  ['certificate-dep', 'Certificate of Deposit'],
  ['credit-card', 'Credit Card'],
  ['investment', 'Investment Portfolio'],
  ['asset', 'Other Asset'],
  ['liability', 'Other Liability'],
  ['loan', 'Loan'],
  ['equity', 'Equity'],
];

@customElement('te-account-dialog')
export class TeAccountDialog extends LitElement {
  static styles = [teTokensCss, teModalFormCss];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ type: String })
  public referenceDate: IsoDate = '';

  @state()
  private open = false;

  @state()
  private editingAccountId: string | null = null;

  @state()
  private name = '';

  @state()
  private accountType: AccountType = 'checking';

  @state()
  private parentId = '';

  @state()
  private currencyId = '';

  @state()
  private institutionId = '';

  @state()
  private brokerageAccountId = '';

  @state()
  private openingDate: IsoDate = '';

  @state()
  private openingBalanceInput = '';

  @state()
  private accountNumber = '';

  @state()
  private description = '';

  @state()
  private favorite = false;

  @state()
  private closed = false;

  @state()
  private createMatchingBrokerage = true;

  @state()
  private formError = '';

  protected willUpdate(changed: PropertyValues): void {
    if (!this.currencyId && this.ledgerState && changed.has('ledgerState')) {
      this.currencyId = this.ledgerState.fileMeta.baseCurrencyId;
    }
  }

  public openNewAccount(defaultParentId: string = ''): void {
    this.editingAccountId = null;
    this.name = '';
    const parentAcct = defaultParentId ? this.ledgerState?.accounts[defaultParentId] : undefined;
    this.accountType =
      parentAcct && !isStandardRootAccountId(parentAcct.id) && parentAcct.type !== 'investment'
        ? parentAcct.type
        : 'checking';
    this.parentId =
      defaultParentId && !isStandardRootAccountId(defaultParentId) ? defaultParentId : '';
    this.currencyId = parentAcct?.currencyId ?? this.ledgerState?.fileMeta.baseCurrencyId ?? 'USD';
    this.institutionId = parentAcct?.institutionId ?? '';
    this.brokerageAccountId = '';
    this.createMatchingBrokerage = true;
    this.openingDate = this.referenceDate;
    this.openingBalanceInput = '';
    this.accountNumber = '';
    this.description = '';
    this.favorite = false;
    this.closed = false;
    this.formError = '';
    this.open = true;
    this.focusNameInput();
  }

  public openEdit(accountId: string): void {
    const acct = this.ledgerState?.accounts[accountId];
    if (!acct || isStandardRootAccountId(acct.id) || isCategoryAccountType(acct.type)) {
      return;
    }

    this.editingAccountId = acct.id;
    this.name = acct.name;
    this.accountType = acct.type;
    this.parentId = acct.parentId && !isStandardRootAccountId(acct.parentId) ? acct.parentId : '';
    this.currencyId = acct.currencyId;
    this.institutionId = acct.institutionId ?? '';
    this.brokerageAccountId = acct.brokerageAccountId ?? '';
    this.openingDate = acct.openingDate ?? this.referenceDate;
    this.openingBalanceInput = '';
    this.accountNumber = acct.number ?? '';
    this.description = acct.description ?? '';
    this.favorite = acct.favorite;
    this.closed = acct.closed;
    this.formError = '';
    this.open = true;
    this.focusNameInput();
  }

  public closeModal(): void {
    this.open = false;
    this.editingAccountId = null;
    this.formError = '';
  }

  private focusNameInput(): void {
    queueMicrotask(() => {
      void this.updateComplete.then(() => {
        this.renderRoot
          .querySelector<HTMLInputElement>('[data-testid="account-modal-name-input"]')
          ?.focus();
      });
    });
  }

  private handleSubmit(ev: Event): void {
    ev.preventDefault();
    const err = submitAccountDialogDraft(this, this.ledgerState, this.referenceDate, {
      categoryMode: false,
      editingAccountId: this.editingAccountId,
      name: this.name,
      accountType: this.accountType,
      parentId: this.parentId,
      currencyId: this.currencyId,
      institutionId: this.institutionId,
      brokerageAccountId: this.brokerageAccountId,
      createMatchingBrokerage: this.createMatchingBrokerage,
      openingDate: this.openingDate,
      openingBalanceInput: this.openingBalanceInput,
      accountNumber: this.accountNumber,
      description: this.description,
      favorite: this.favorite,
      closed: this.closed,
    });
    if (err) {
      this.formError = err;
      return;
    }
    this.closeModal();
  }

  protected render() {
    if (!this.ledgerState) return nothing;
    if (!this.open) {
      return html`<te-modal
        .open=${false}
        modalTitle="Account"
        maxWidth="620px"
        dialogTestId="account-modal"
      ></te-modal>`;
    }

    const existing = this.editingAccountId
      ? this.ledgerState.accounts[this.editingAccountId]
      : undefined;
    const txCount = existing ? countReferencedTransactions(this.ledgerState, existing.id) : 0;
    const hasChildren = existing ? hasChildAccounts(this.ledgerState, existing.id) : false;
    const isStockOrLoan =
      existing?.type === 'stock' || existing?.type === 'loan' || existing?.type === 'asset-loan';
    const lockCurrency = Boolean(existing && (txCount > 0 || existing.type === 'stock'));
    const canDelete = Boolean(existing && txCount === 0 && !hasChildren);

    const group = accountGroupForType(this.accountType);
    const parentRoot =
      group === 'liability'
        ? STANDARD_ACCOUNT_IDS.liability
        : group === 'equity'
          ? STANDARD_ACCOUNT_IDS.equity
          : STANDARD_ACCOUNT_IDS.asset;

    const eligibleParents = buildAccountHierarchyRows(this.ledgerState, {
      rootIds: [parentRoot],
      includeRootNodes: false,
      includeClosed: true,
      filterAccount: (cand) => {
        if (cand.type === 'stock') return false;
        if (!existing) return true;
        return !hasAccountParentCycle(this.ledgerState.accounts, existing.id, cand.id);
      },
    });

    const cashAccountsForBrokerage = Object.values(this.ledgerState.accounts)
      .filter(
        (a) =>
          !isStandardRootAccountId(a.id) &&
          !isCategoryAccountType(a.type) &&
          a.type !== 'investment' &&
          a.type !== 'stock' &&
          a.id !== this.editingAccountId &&
          !a.closed,
      )
      .sort((a, b) => a.name.localeCompare(b.name));

    return html`
      <te-modal
        .open=${this.open}
        .modalTitle=${existing ? `Edit Account — ${existing.name}` : 'New Account'}
        maxWidth="620px"
        dialogTestId="account-modal"
        @close-modal=${() => this.closeModal()}
      >
        <form class="dlg-form" @submit=${(e: Event) => this.handleSubmit(e)}>
          <div class="grid-2">
            <label class="field">
              <span class="field-label">Account Name</span>
              <input
                type="text"
                class="te-input"
                autofocus
                data-testid="account-modal-name-input"
                placeholder="e.g. Primary Checking, Visa…"
                .value=${this.name}
                @input=${(e: Event) => {
                  this.name = (e.currentTarget as HTMLInputElement).value;
                }}
              />
            </label>

            <label class="field">
              <span class="field-head">
                <span class="field-label">Account Type</span>
                ${isStockOrLoan ? html`<span class="field-hint">Managed type</span>` : nothing}
              </span>
              <select
                class="te-select"
                aria-label="Account type"
                data-testid="account-modal-type-select"
                ?disabled=${isStockOrLoan}
                .value=${this.accountType}
                @change=${(e: Event) => {
                  const prevGroup = accountGroupForType(this.accountType);
                  const nextType = (e.currentTarget as HTMLSelectElement).value as AccountType;
                  this.accountType = nextType;
                  if (accountGroupForType(nextType) !== prevGroup) {
                    this.parentId = '';
                  }
                }}
              >
                ${ACCOUNT_TYPE_OPTIONS.map(
                  ([val, label]) =>
                    html`<option value=${val} ?selected=${this.accountType === val}>
                      ${label}
                    </option>`,
                )}
                ${
                  this.accountType === 'stock'
                    ? html`<option value="stock" selected>Security Sub-account</option>`
                    : nothing
                }
              </select>
            </label>
          </div>

          <div class="grid-2">
            <label class="field">
              <span class="field-label">Parent Account</span>
              <select
                class="te-select"
                aria-label="Parent account"
                data-testid="account-modal-parent-select"
                ?disabled=${existing?.type === 'stock'}
                .value=${this.parentId}
                @change=${(e: Event) => {
                  this.parentId = (e.currentTarget as HTMLSelectElement).value;
                }}
              >
                <option value="" ?selected=${!this.parentId}>
                  Top-Level (${group.charAt(0).toUpperCase() + group.slice(1)})
                </option>
                ${eligibleParents.map(
                  (node) =>
                    html`<option
                      value=${node.account.id}
                      ?selected=${node.account.id === this.parentId}
                    >
                      ${'\u00A0\u00A0'.repeat(node.depth)}${node.account.name}
                    </option>`,
                )}
              </select>
            </label>

            <label class="field">
              <span class="field-head">
                <span class="field-label">Currency</span>
                ${
                  lockCurrency
                    ? html`<span class="field-hint">Locked (has activity)</span>`
                    : nothing
                }
              </span>
              <select
                class="te-select"
                aria-label="Currency"
                ?disabled=${lockCurrency}
                .value=${this.currencyId}
                @change=${(e: Event) => {
                  this.currencyId = (e.currentTarget as HTMLSelectElement).value;
                }}
              >
                ${
                  existing?.type === 'stock'
                    ? html`<option value=${existing.currencyId} selected>
                        ${existing.currencyId}
                      </option>`
                    : Object.values(this.ledgerState.currencies).map(
                        (c) =>
                          html`<option value=${c.id} ?selected=${c.id === this.currencyId}>
                            ${c.id} — ${c.name}
                          </option>`,
                      )
                }
              </select>
            </label>
          </div>

          <div class="grid-3">
            <label class="field">
              <span class="field-label">Institution</span>
              <select
                class="te-select"
                aria-label="Institution"
                data-testid="account-modal-institution-select"
                .value=${this.institutionId}
                @change=${(e: Event) => {
                  this.institutionId = (e.currentTarget as HTMLSelectElement).value;
                }}
              >
                <option value="" ?selected=${!this.institutionId}>No Institution</option>
                ${Object.values(this.ledgerState.institutions).map(
                  (inst) =>
                    html`<option value=${inst.id} ?selected=${inst.id === this.institutionId}>
                      ${inst.name}
                    </option>`,
                )}
              </select>
            </label>

            <label class="field">
              <span class="field-label">Account / Card Number</span>
              <input
                type="text"
                class="te-input"
                placeholder="Optional #"
                .value=${this.accountNumber}
                @input=${(e: Event) => {
                  this.accountNumber = (e.currentTarget as HTMLInputElement).value;
                }}
              />
            </label>

            <label class="field">
              <span class="field-label">Opening Date</span>
              <input
                type="date"
                class="te-input"
                .value=${this.openingDate}
                @input=${(e: Event) => {
                  this.openingDate = (e.currentTarget as HTMLInputElement).value;
                }}
              />
            </label>
          </div>

          ${
            this.accountType === 'investment'
              ? html`
                  <label class="field">
                    <span class="field-label"> Linked Brokerage / Cash Settlement Account </span>
                    <select
                      class="te-select"
                      ?disabled=${!existing && this.createMatchingBrokerage}
                      .value=${this.brokerageAccountId}
                      @change=${(e: Event) => {
                        this.brokerageAccountId = (e.currentTarget as HTMLSelectElement).value;
                      }}
                    >
                      <option value="" ?selected=${!this.brokerageAccountId}>None</option>
                      ${cashAccountsForBrokerage.map(
                        (ca) =>
                          html`<option
                            value=${ca.id}
                            ?selected=${ca.id === this.brokerageAccountId}
                          >
                            ${ca.name} (${ca.currencyId})
                          </option>`,
                      )}
                    </select>
                  </label>
                  ${
                    !existing
                      ? html`
                          <label
                            style="display:inline-flex;align-items:center;gap:6px;font-size:12px"
                          >
                            <input
                              type="checkbox"
                              data-testid="account-auto-brokerage-checkbox"
                              .checked=${this.createMatchingBrokerage}
                              @change=${(e: Event) => {
                                this.createMatchingBrokerage = (
                                  e.currentTarget as HTMLInputElement
                                ).checked;
                                if (this.createMatchingBrokerage) {
                                  this.brokerageAccountId = '';
                                }
                              }}
                            />
                            Create matching Brokerage account
                            (${
                              this.name.trim()
                                ? `${this.name.trim()} (Brokerage)`
                                : '<Name> (Brokerage)'
                            })
                          </label>
                        `
                      : nothing
                  }
                `
              : !existing
                ? html`
                    <label class="field">
                      <span class="field-head">
                        <span class="field-label"> Opening Balance (${this.currencyId}) </span>
                        <span class="field-hint">
                          Optional — creates an Opening Balances entry
                        </span>
                      </span>
                      <input
                        type="text"
                        class="te-input te-num"
                        data-testid="account-modal-opening-balance"
                        placeholder="0.00"
                        .value=${this.openingBalanceInput}
                        @input=${(e: Event) => {
                          this.openingBalanceInput = (e.currentTarget as HTMLInputElement).value;
                        }}
                      />
                    </label>
                  `
                : nothing
          }

          <label class="field">
            <span class="field-label">Notes / Description</span>
            <input
              type="text"
              class="te-input"
              placeholder="Optional notes…"
              .value=${this.description}
              @input=${(e: Event) => {
                this.description = (e.currentTarget as HTMLInputElement).value;
              }}
            />
          </label>

          <div class="checks-row">
            <label>
              <input
                type="checkbox"
                .checked=${this.favorite}
                @change=${(e: Event) => {
                  this.favorite = (e.currentTarget as HTMLInputElement).checked;
                }}
              />
              Preferred account on Home Dashboard (★)
            </label>
            ${
              existing
                ? html`
                    <label>
                      <input
                        type="checkbox"
                        .checked=${this.closed}
                        @change=${(e: Event) => {
                          this.closed = (e.currentTarget as HTMLInputElement).checked;
                        }}
                      />
                      Account is closed
                    </label>
                  `
                : nothing
            }
          </div>

          ${
            this.formError
              ? html`<div class="error-msg" role="alert">${this.formError}</div>`
              : nothing
          }

          <div class="modal-footer">
            <div class="footer-group">
              ${
                existing && canDelete
                  ? html`
                      <button
                        type="button"
                        class="te-btn te-btn-danger"
                        data-testid="account-modal-delete-btn"
                        @click=${() => {
                          const targetId = existing.id;
                          const label = existing.name;
                          requestActionConfirmation(this, {
                            title: 'Delete Account',
                            message: `Delete empty account "${label}"?`,
                            confirmLabel: 'Delete Account',
                            onConfirm: () => {
                              const delOut = emitLedgerCommand(this, {
                                type: 'delete-account',
                                accountId: targetId,
                              });
                              if (delOut.ok) this.closeModal();
                            },
                          });
                        }}
                      >
                        Delete Account
                      </button>
                    `
                  : nothing
              }
            </div>

            <div class="footer-group">
              <button
                type="button"
                class="te-btn"
                data-testid="account-modal-cancel-btn"
                @click=${() => this.closeModal()}
              >
                Cancel
              </button>
              <button
                type="submit"
                class="te-btn te-btn-primary"
                data-testid="account-modal-save-btn"
              >
                ${existing ? 'Save Changes' : 'Create Account'}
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
    'te-account-dialog': TeAccountDialog;
  }
}
