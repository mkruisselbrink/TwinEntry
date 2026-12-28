// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Labeled modal dialog (`<te-category-dialog>`) for creating and editing Income and
 * Expense Categories while preserving KMyMoney passthrough metadata (`kmyMeta`).
 */

import {
  STANDARD_ACCOUNT_IDS,
  buildAccountHierarchyRows,
  hasAccountParentCycle,
  isCategoryAccountType,
  isStandardRootAccountId,
  type AccountType,
  type IsoDate,
  type LedgerState,
} from '@twinentry/core';
import '@twinentry/ui/define/te-account-picker';
import '@twinentry/ui/define/te-commodity-picker';
import '@twinentry/ui/define/te-modal';
import { TeDialogBase, buildCommodityPickerOptions, teTokensCss } from '@twinentry/ui';
import { html, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { emitLedgerCommand, requestActionConfirmation } from '../../state/command-event.js';
import { teModalFormCss } from '../../shared/styles/modal-form.css.js';
import {
  countReferencedTransactions,
  hasChildAccounts,
  submitAccountDialogDraft,
} from './account-form-submit.js';

/** Modal dialog (`<te-category-dialog>`) for creating and editing income/expense categories. */
@customElement('te-category-dialog')
export class TeCategoryDialog extends TeDialogBase {
  static styles = [teTokensCss, teModalFormCss];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ type: String })
  public referenceDate: IsoDate = '';

  @state()
  private editingCategoryId: string | null = null;

  @state()
  private name = '';

  @state()
  private categoryGroup: 'expense' | 'income' = 'expense';

  @state()
  private parentId = '';

  @state()
  private currencyId = '';

  @state()
  private description = '';

  @state()
  private closed = false;

  @state()
  private taxRelated = false;

  protected willUpdate(changed: PropertyValues): void {
    if (!this.currencyId && this.ledgerState && changed.has('ledgerState')) {
      this.currencyId = this.ledgerState.fileMeta.baseCurrencyId;
    }
  }

  public openNew(group: 'expense' | 'income' = 'expense', defaultParentId: string = ''): void {
    this.editingCategoryId = null;
    this.name = '';
    this.categoryGroup = group;
    this.parentId =
      defaultParentId && !isStandardRootAccountId(defaultParentId) ? defaultParentId : '';
    this.currencyId = this.ledgerState?.fileMeta.baseCurrencyId ?? 'USD';
    this.description = '';
    this.closed = false;
    this.taxRelated = false;
    this.formError = '';
    this.open = true;
    this.focusNameInput();
  }

  public openEdit(categoryId: string): void {
    const cat = this.ledgerState?.accounts[categoryId];
    if (!cat || isStandardRootAccountId(cat.id) || !isCategoryAccountType(cat.type)) {
      return;
    }
    this.editingCategoryId = cat.id;
    this.name = cat.name;
    this.categoryGroup = cat.type === 'income' ? 'income' : 'expense';
    this.parentId = cat.parentId && !isStandardRootAccountId(cat.parentId) ? cat.parentId : '';
    this.currencyId = cat.currencyId;
    this.description = cat.description ?? '';
    this.closed = cat.closed;
    this.taxRelated = Boolean(cat.taxRelated);
    this.formError = '';
    this.open = true;
    this.focusNameInput();
  }

  public closeModal(): void {
    this.open = false;
    this.editingCategoryId = null;
    this.formError = '';
  }

  private focusNameInput(): void {
    queueMicrotask(() => {
      void this.updateComplete.then(() => {
        this.renderRoot
          .querySelector<HTMLInputElement>('[data-testid="category-modal-name-input"]')
          ?.focus();
      });
    });
  }

  private handleSubmit(ev: Event): void {
    ev.preventDefault();
    const err = submitAccountDialogDraft(this, this.ledgerState, this.referenceDate, {
      categoryMode: true,
      editingAccountId: this.editingCategoryId,
      name: this.name,
      accountType: this.categoryGroup as AccountType,
      parentId: this.parentId,
      currencyId: this.currencyId,
      institutionId: '',
      brokerageAccountId: '',
      openingDate: '',
      openingBalanceInput: '',
      accountNumber: '',
      description: this.description,
      favorite: false,
      closed: this.closed,
      taxRelated: this.taxRelated,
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
        modalTitle="Category"
        maxWidth="560px"
        dialogTestId="category-modal"
      ></te-modal>`;
    }

    const existing = this.editingCategoryId
      ? this.ledgerState.accounts[this.editingCategoryId]
      : undefined;
    const txCount = existing ? countReferencedTransactions(this.ledgerState, existing.id) : 0;
    const hasChildren = existing ? hasChildAccounts(this.ledgerState, existing.id) : false;
    const canDelete = Boolean(existing && txCount === 0 && !hasChildren);

    const rootId =
      this.categoryGroup === 'income' ? STANDARD_ACCOUNT_IDS.income : STANDARD_ACCOUNT_IDS.expense;
    const eligibleParents = buildAccountHierarchyRows(this.ledgerState, {
      rootIds: [rootId],
      includeRootNodes: false,
      includeClosed: true,
      filterAccount: (cand) =>
        !existing || !hasAccountParentCycle(this.ledgerState.accounts, existing.id, cand.id),
    });

    return html`
      <te-modal
        .open=${this.open}
        .modalTitle=${existing ? `Edit Category — ${existing.name}` : 'New Category'}
        maxWidth="560px"
        dialogTestId="category-modal"
        @close-modal=${() => this.closeModal()}
      >
        <form class="dlg-form" @submit=${(e: Event) => this.handleSubmit(e)}>
          <div class="grid-2">
            <label class="field">
              <span class="field-label">Category Name</span>
              <input
                type="text"
                class="te-input"
                autofocus
                data-testid="category-modal-name-input"
                placeholder="e.g. Utilities, Property Tax…"
                .value=${this.name}
                @input=${(e: Event) => {
                  this.name = (e.currentTarget as HTMLInputElement).value;
                }}
              />
            </label>

            <label class="field">
              <span class="field-label">Category Group</span>
              <select
                class="te-select"
                aria-label="Category group"
                data-testid="category-modal-group-select"
                ?disabled=${txCount > 0}
                .value=${this.categoryGroup}
                @change=${(e: Event) => {
                  this.categoryGroup = (e.currentTarget as HTMLSelectElement).value as
                    'expense' | 'income';
                  this.parentId = '';
                }}
              >
                <option value="expense" ?selected=${this.categoryGroup === 'expense'}>
                  Expense
                </option>
                <option value="income" ?selected=${this.categoryGroup === 'income'}>Income</option>
              </select>
            </label>
          </div>

          <div class="grid-2">
            <div class="field">
              <span class="field-label">Parent Category</span>
              <te-account-picker
                ariaLabel="Parent category"
                inputTestId="category-modal-parent-select"
                .options=${[
                  {
                    id: '',
                    label: `Top-Level (${this.categoryGroup === 'income' ? 'Income' : 'Expense'})`,
                    searchText: `top level ${this.categoryGroup}`,
                  },
                  ...eligibleParents.map((node) => ({
                    id: node.account.id,
                    label: `${'\u00A0\u00A0'.repeat(node.depth)}${node.account.name}`,
                    searchText: `${node.account.name} ${node.account.id}`.toLowerCase(),
                  })),
                ]}
                .value=${this.parentId}
                @account-pick=${(e: CustomEvent<{ value: string }>) => {
                  this.parentId = e.detail.value;
                }}
              ></te-account-picker>
            </div>

            <div class="field">
              <span class="field-head">
                <span class="field-label">Currency</span>
                ${
                  txCount > 0
                    ? html`<span class="field-hint">Locked (has activity)</span>`
                    : nothing
                }
              </span>
              <te-commodity-picker
                ariaLabel="Currency"
                ?disabled=${txCount > 0}
                .options=${buildCommodityPickerOptions(this.ledgerState, { kind: 'currency' })}
                .value=${this.currencyId}
                @commodity-pick=${(e: CustomEvent<{ commodityId: string }>) => {
                  this.currencyId = e.detail.commodityId;
                }}
              ></te-commodity-picker>
            </div>
          </div>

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
                data-testid="category-tax-related-checkbox"
                .checked=${this.taxRelated}
                @change=${(e: Event) => {
                  this.taxRelated = (e.currentTarget as HTMLInputElement).checked;
                }}
              />
              Tax-related (Tax=Yes)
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
                      Category is closed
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
                        data-testid="category-modal-delete-btn"
                        @click=${() => {
                          const targetId = existing.id;
                          const label = existing.name;
                          requestActionConfirmation(this, {
                            title: 'Delete Category',
                            message: `Delete empty category "${label}"?`,
                            confirmLabel: 'Delete Category',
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
                        Delete Category
                      </button>
                    `
                  : nothing
              }
            </div>

            <div class="footer-group">
              <button
                type="button"
                class="te-btn"
                data-testid="category-modal-cancel-btn"
                @click=${() => this.closeModal()}
              >
                Cancel
              </button>
              <button
                type="submit"
                class="te-btn te-btn-primary"
                data-testid="category-modal-save-btn"
              >
                ${existing ? 'Save Changes' : 'Create Category'}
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
    'te-category-dialog': TeCategoryDialog;
  }
}
