// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Labeled modal dialog (`<te-account-dialog>`) for creating and editing Asset, Liability,
 * and Equity Accounts while preserving KMyMoney passthrough metadata (`kmyMeta`, `loan`,
 * `reconciliationHistory`) and supporting optional coalesced Opening Balance creation.
 */

import {
  accountGroupForType,
  decimalsForSmallestFraction,
  formatDecimal,
  isCategoryAccountType,
  isLiabilityAccountType,
  isStandardRootAccountId,
  smallestFractionForCommodity,
  type AccountType,
  type IsoDate,
  type LedgerState,
  type Rational,
} from '@twinentry/core';
import '@twinentry/ui/define/te-modal';
import { TeDialogBase, teTokensCss } from '@twinentry/ui';
import { html, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { emitLedgerCommand, requestActionConfirmation } from '../../state/command-event.js';
import { teModalFormCss } from '../../shared/styles/modal-form.css.js';
import {
  ACCOUNT_TYPE_OPTIONS,
  countReferencedTransactions,
  hasChildAccounts,
  submitAccountDialogDraft,
} from './account-form-submit.js';
import { type AccountOpeningFieldChangeDetail } from './te-account-opening-fields.js';
import './te-account-opening-fields.js';

/** Modal dialog (`<te-account-dialog>`) for creating and editing asset, liability, and equity accounts. */
@customElement('te-account-dialog')
export class TeAccountDialog extends TeDialogBase {
  static styles = [teTokensCss, teModalFormCss];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ type: String })
  public referenceDate: IsoDate = '';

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
  private minBalanceEarlyInput = '';

  @state()
  private minBalanceAbsoluteInput = '';

  @state()
  private maxCreditEarlyInput = '';

  @state()
  private maxCreditAbsoluteInput = '';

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
    this.minBalanceEarlyInput = '';
    this.minBalanceAbsoluteInput = '';
    this.maxCreditEarlyInput = '';
    this.maxCreditAbsoluteInput = '';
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
    const dec = decimalsForSmallestFraction(
      smallestFractionForCommodity(this.ledgerState, acct.currencyId),
    );
    const fmtLimit = (val: Rational | undefined): string =>
      val !== undefined ? formatDecimal(val, dec, { groupThousands: false }) : '';
    this.minBalanceEarlyInput = fmtLimit(acct.balanceLimits?.minBalanceEarly);
    this.minBalanceAbsoluteInput = fmtLimit(acct.balanceLimits?.minBalanceAbsolute);
    this.maxCreditEarlyInput = fmtLimit(acct.balanceLimits?.maxCreditEarly);
    this.maxCreditAbsoluteInput = fmtLimit(acct.balanceLimits?.maxCreditAbsolute);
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

  private handleOpeningFieldChange(detail: AccountOpeningFieldChangeDetail): void {
    switch (detail.field) {
      case 'parentId':
        this.parentId = detail.value;
        break;
      case 'currencyId':
        this.currencyId = detail.value;
        break;
      case 'institutionId':
        this.institutionId = detail.value;
        break;
      case 'accountNumber':
        this.accountNumber = detail.value;
        break;
      case 'openingDate':
        this.openingDate = detail.value;
        break;
      case 'brokerageAccountId':
        this.brokerageAccountId = detail.value;
        break;
      case 'createMatchingBrokerage':
        this.createMatchingBrokerage = detail.value;
        if (detail.value) {
          this.brokerageAccountId = '';
        }
        break;
      case 'openingBalanceInput':
        this.openingBalanceInput = detail.value;
        break;
    }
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
      ...(isCategoryAccountType(this.accountType) || this.accountType === 'stock'
        ? {}
        : {
            minBalanceEarlyInput: this.minBalanceEarlyInput,
            minBalanceAbsoluteInput: this.minBalanceAbsoluteInput,
            maxCreditEarlyInput: isLiabilityAccountType(this.accountType)
              ? this.maxCreditEarlyInput
              : '',
            maxCreditAbsoluteInput: isLiabilityAccountType(this.accountType)
              ? this.maxCreditAbsoluteInput
              : '',
          }),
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

          <te-account-opening-fields
            .ledgerState=${this.ledgerState}
            .editingAccountId=${this.editingAccountId}
            .accountType=${this.accountType}
            .accountName=${this.name}
            .parentId=${this.parentId}
            .currencyId=${this.currencyId}
            .lockCurrency=${lockCurrency}
            .institutionId=${this.institutionId}
            .accountNumber=${this.accountNumber}
            .openingDate=${this.openingDate}
            .brokerageAccountId=${this.brokerageAccountId}
            .createMatchingBrokerage=${this.createMatchingBrokerage}
            .openingBalanceInput=${this.openingBalanceInput}
            @account-field-change=${(e: CustomEvent<AccountOpeningFieldChangeDetail>) =>
              this.handleOpeningFieldChange(e.detail)}
          ></te-account-opening-fields>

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

          ${
            !isCategoryAccountType(this.accountType) && this.accountType !== 'stock'
              ? html`
                  <div class="grid-2">
                    <label class="field">
                      <span class="field-label"
                        >Min Balance Early Warning (${this.currencyId})</span
                      >
                      <input
                        type="text"
                        class="te-input te-num"
                        data-testid="account-min-balance-early-input"
                        placeholder="Optional"
                        .value=${this.minBalanceEarlyInput}
                        @input=${(e: Event) => {
                          this.minBalanceEarlyInput = (e.currentTarget as HTMLInputElement).value;
                        }}
                      />
                    </label>
                    <label class="field">
                      <span class="field-label">Min Balance Absolute (${this.currencyId})</span>
                      <input
                        type="text"
                        class="te-input te-num"
                        data-testid="account-min-balance-absolute-input"
                        placeholder="Optional"
                        .value=${this.minBalanceAbsoluteInput}
                        @input=${(e: Event) => {
                          this.minBalanceAbsoluteInput = (
                            e.currentTarget as HTMLInputElement
                          ).value;
                        }}
                      />
                    </label>
                  </div>
                  ${
                    isLiabilityAccountType(this.accountType)
                      ? html`
                          <div class="grid-2">
                            <label class="field">
                              <span class="field-label">
                                Max Credit Limit Early Warning (${this.currencyId})
                              </span>
                              <input
                                type="text"
                                class="te-input te-num"
                                data-testid="account-max-credit-early-input"
                                placeholder="Optional"
                                .value=${this.maxCreditEarlyInput}
                                @input=${(e: Event) => {
                                  this.maxCreditEarlyInput = (
                                    e.currentTarget as HTMLInputElement
                                  ).value;
                                }}
                              />
                            </label>
                            <label class="field">
                              <span class="field-label">
                                Max Credit Limit Absolute (${this.currencyId})
                              </span>
                              <input
                                type="text"
                                class="te-input te-num"
                                data-testid="account-max-credit-absolute-input"
                                placeholder="Optional"
                                .value=${this.maxCreditAbsoluteInput}
                                @input=${(e: Event) => {
                                  this.maxCreditAbsoluteInput = (
                                    e.currentTarget as HTMLInputElement
                                  ).value;
                                }}
                              />
                            </label>
                          </div>
                        `
                      : nothing
                  }
                `
              : nothing
          }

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
