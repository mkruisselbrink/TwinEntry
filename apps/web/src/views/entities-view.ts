// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Management & master-detail directory views (`<te-entities-view>`) for:
 * - Accounts (`accounts`),
 * - Institutions (`institutions`),
 * - Income & Expense Categories (`categories`),
 * - Payees (`payees` — with Rename, Email/Reference, Merge Duplicate Payees, Default Category, and Delete),
 * - Tags (`tags` — with color badges, filtered transactions, and Delete).
 */

import {
  STANDARD_ACCOUNT_IDS,
  computeAccountBalances,
  currencySpecForCommodity,
  defaultParentForAccountType,
  formatAccountPath,
  formatMoney,
  getLedgerIndex,
  isCategoryAccountType,
  isNegativeRational,
  isStandardRootAccountId,
  smallestFractionForCommodity,
  summarizeTransactionForEntityView,
  type AccountType,
  type IsoDate,
  type LedgerState,
  type Transaction,
} from '@twinentry/core';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import {
  emitLedgerCommand,
  requestActionConfirmation,
} from '../state/command-event.js';

@customElement('te-entities-view')
export class TeEntitiesView extends LitElement {
  static styles = [
    teTokensCss,
    css`
      :host {
        display: flex;
        flex-direction: column;
        height: 100%;
        overflow-y: auto;
        padding: 16px 20px;
      }

      .wrap {
        width: 100%;
        max-width: 1240px;
        margin: 0 auto;
        display: flex;
        flex-direction: column;
        gap: 14px;
      }

      .wrap.wrap-fill {
        flex: 1;
        min-height: 0;
        overflow: hidden;
      }

      .head-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
      }

      .head-title {
        margin: 0;
        font-size: 16px;
        font-weight: 700;
      }

      .card {
        background: var(--_te-bg-surface);
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-md);
        overflow: hidden;
      }

      .form-bar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
        padding: 10px 12px;
        background: var(--_te-bg-subtle);
        border-bottom: 1px solid var(--_te-border);
      }

      table {
        width: 100%;
        border-collapse: collapse;
        font-size: 12px;
      }

      th {
        padding: 8px 12px;
        text-align: left;
        color: var(--_te-text-muted);
        border-bottom: 1px solid var(--_te-border-strong);
        background: var(--_te-bg-subtle);
      }

      th.te-num {
        text-align: right;
      }

      td {
        padding: 7px 12px;
        border-bottom: 1px solid var(--_te-border);
      }

      tr:last-child td {
        border-bottom: none;
      }

      tr.selectable-row {
        cursor: pointer;
      }

      tr.selectable-row:hover td {
        background: var(--_te-bg-hover);
      }

      tr.selected td {
        background: var(--_te-bg-selected);
      }

      tr.selectable-row:focus-visible {
        outline: 2px solid var(--_te-accent);
        outline-offset: -2px;
      }

      .split-master {
        flex: 1;
        min-height: 0;
        display: grid;
        grid-template-columns: minmax(300px, 380px) 1fr;
        grid-template-rows: minmax(0, 1fr);
        gap: 14px;
      }

      .split-pane-card {
        display: flex;
        flex-direction: column;
        min-height: 0;
        height: 100%;
      }

      .pane-scroll {
        flex: 1;
        min-height: 0;
        overflow-y: auto;
        overscroll-behavior: contain;
      }

      .pane-scroll thead th {
        position: sticky;
        inset-block-start: 0;
        z-index: 1;
      }

      @media (max-width: 900px) {
        .wrap.wrap-fill {
          overflow: visible;
        }

        .split-master {
          grid-template-columns: 1fr;
          grid-template-rows: auto auto;
        }

        .split-pane-card {
          height: auto;
          max-height: 60vh;
        }
      }

      .swatch {
        display: inline-block;
        width: 11px;
        height: 11px;
        border-radius: 999px;
        margin-right: 6px;
        vertical-align: middle;
      }

      .ledger-link {
        display: inline-flex;
        align-items: center;
        gap: 3px;
        padding: 1px 5px;
        margin: -1px -5px;
        border: none;
        border-radius: var(--_te-radius-sm);
        background: transparent;
        color: var(--_te-accent);
        font: inherit;
        font-weight: 500;
        text-align: left;
        cursor: pointer;
        text-decoration: underline;
        text-decoration-color: transparent;
        text-underline-offset: 2px;
      }

      .ledger-link:hover {
        background: var(--_te-bg-hover);
        text-decoration-color: currentColor;
      }

      .ledger-link:focus-visible {
        outline: 2px solid var(--_te-accent);
        outline-offset: 1px;
      }

      .link-stack {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px 8px;
      }

      .transfer-prefix {
        color: var(--_te-text-muted);
        font-size: 11px;
      }
    `,
  ];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ type: String })
  public mode: 'accounts' | 'institutions' | 'categories' | 'payees' | 'tags' =
    'accounts';

  @property({ type: String })
  public referenceDate: IsoDate = '';

  @state()
  private newName = '';

  @state()
  private newAccountType: AccountType = 'checking';

  @state()
  private newCurrencyId = '';

  @state()
  private newInstitutionId = '';

  @state()
  private newCategoryGroup: 'expense' | 'income' = 'expense';

  @state()
  private newParentCategoryId = '';

  @state()
  private selectedPayeeId = '';

  @state()
  private payeeFilterQuery = '';

  @state()
  private mergeTargetPayeeId = '';

  @state()
  private selectedTagId = '';

  @state()
  private tagFilterQuery = '';

  @state()
  private newTagColor = '#2563eb';

  private selectPayee(payeeId: string): void {
    this.selectedPayeeId = payeeId;
    const txScroll = this.renderRoot.querySelector<HTMLElement>('#detail-tx-scroll');
    if (txScroll) txScroll.scrollTop = 0;
  }

  private selectTag(tagId: string): void {
    this.selectedTagId = tagId;
    const txScroll = this.renderRoot.querySelector<HTMLElement>('#detail-tx-scroll');
    if (txScroll) txScroll.scrollTop = 0;
  }

  protected willUpdate(): void {
    if (!this.newCurrencyId && this.ledgerState) {
      this.newCurrencyId = this.ledgerState.fileMeta.baseCurrencyId;
    }
  }

  private emitOpenAccount(
    accountId: string,
    transactionId?: string,
    splitId?: string
  ): void {
    this.dispatchEvent(
      new CustomEvent('open-account-ledger', {
        detail: { accountId, transactionId, splitId },
        bubbles: true,
        composed: true,
      })
    );
  }

  private renderEntityTransactionTable(
    matchingTxs: readonly Transaction[],
    filter: { readonly payeeId?: string; readonly tagId?: string }
  ) {
    return html`
      <table>
        <thead>
          <tr>
            <th scope="col">Date</th>
            <th scope="col">Account</th>
            <th scope="col">Category / Transfer</th>
            <th scope="col">Memo</th>
            <th scope="col" class="te-num">Amount</th>
          </tr>
        </thead>
        <tbody>
          ${matchingTxs.length === 0
            ? html`<tr>
                <td colspan="5" style="color:var(--_te-text-muted)">
                  No matching transactions.
                </td>
              </tr>`
            : matchingTxs.map((tx) => {
                const summary = summarizeTransactionForEntityView(
                  this.ledgerState,
                  tx,
                  filter
                );
                const txSpec = currencySpecForCommodity(
                  this.ledgerState,
                  summary.amountCommodity
                );
                const txSf = smallestFractionForCommodity(
                  this.ledgerState,
                  summary.amountCommodity
                );
                const defaultTarget =
                  summary.accountLinks[0] ?? summary.categoryOrTransferLinks[0];

                return html`
                  <tr>
                    <td style="white-space:nowrap">
                      ${defaultTarget
                        ? html`<button
                            type="button"
                            class="ledger-link"
                            title="View transaction in ${defaultTarget.label} ledger"
                            @click=${() =>
                              this.emitOpenAccount(
                                defaultTarget.accountId,
                                summary.transactionId,
                                defaultTarget.splitId
                              )}
                          >
                            ${summary.postDate}
                          </button>`
                        : summary.postDate}
                    </td>
                    <td>
                      ${summary.accountLinks.length > 0
                        ? html`<div class="link-stack">
                            ${summary.accountLinks.map(
                              (link) => html`
                                <button
                                  type="button"
                                  class="ledger-link"
                                  data-testid="entity-tx-acct-link-${summary.transactionId}-${link.accountId}"
                                  title="Open ${link.label} ledger at this transaction"
                                  @click=${() =>
                                    this.emitOpenAccount(
                                      link.accountId,
                                      summary.transactionId,
                                      link.splitId
                                    )}
                                >
                                  ${link.label}
                                </button>
                              `
                            )}
                          </div>`
                        : '—'}
                    </td>
                    <td>
                      ${summary.categoryOrTransferLinks.length > 0
                        ? html`<div class="link-stack">
                            ${summary.categoryOrTransferLinks.map(
                              (link) => html`
                                <button
                                  type="button"
                                  class="ledger-link"
                                  data-testid="entity-tx-cat-link-${summary.transactionId}-${link.accountId}"
                                  title="Open ${link.label} ledger at this transaction"
                                  @click=${() =>
                                    this.emitOpenAccount(
                                      link.accountId,
                                      summary.transactionId,
                                      link.splitId
                                    )}
                                >
                                  ${link.isTransfer
                                    ? html`<span class="transfer-prefix">Transfer:</span>`
                                    : nothing}
                                  ${link.label}
                                </button>
                              `
                            )}
                          </div>`
                        : '—'}
                    </td>
                    <td>${summary.memo || '—'}</td>
                    <td
                      class="te-num ${isNegativeRational(summary.amount) ? 'te-neg' : ''}"
                      style="white-space:nowrap"
                    >
                      ${formatMoney(summary.amount, txSpec, txSf)}
                    </td>
                  </tr>
                `;
              })}
        </tbody>
      </table>
    `;
  }

  private renderAccountsView() {
    const summary = computeAccountBalances(this.ledgerState, this.referenceDate);
    const accounts = Object.values(this.ledgerState.accounts)
      .filter((a) => !isStandardRootAccountId(a.id) && !isCategoryAccountType(a.type))
      .sort((a, b) => a.name.localeCompare(b.name));
    const ccy = this.newCurrencyId || this.ledgerState.fileMeta.baseCurrencyId;

    return html`
      <div class="head-row">
        <h1 class="head-title">Accounts</h1>
      </div>

      <div class="card">
        <form
          class="form-bar"
          @submit=${(e: Event) => {
            e.preventDefault();
            if (!this.newName.trim()) return;
            const out = emitLedgerCommand(this, {
              type: 'upsert-account',
              account: {
                name: this.newName.trim(),
                type: this.newAccountType,
                parentId: defaultParentForAccountType(this.newAccountType),
                institutionId: this.newInstitutionId || null,
                currencyId: ccy,
                openingDate: this.referenceDate,
                closed: false,
                favorite: false,
              },
            });
            if (out.ok) this.newName = '';
          }}
        >
          <input
            type="text"
            class="te-input"
            aria-label="New account name"
            placeholder="New account name…"
            .value=${this.newName}
            @input=${(e: Event) => {
              this.newName = (e.currentTarget as HTMLInputElement).value;
            }}
          />
          <select
            class="te-select"
            aria-label="Account type"
            .value=${this.newAccountType}
            @change=${(e: Event) => {
              this.newAccountType = (e.currentTarget as HTMLSelectElement)
                .value as AccountType;
            }}
          >
            <option value="checking" ?selected=${this.newAccountType === 'checking'}>
              Checking
            </option>
            <option value="savings" ?selected=${this.newAccountType === 'savings'}>
              Savings
            </option>
            <option value="cash" ?selected=${this.newAccountType === 'cash'}>Cash</option>
            <option
              value="credit-card"
              ?selected=${this.newAccountType === 'credit-card'}
            >
              Credit Card
            </option>
            <option
              value="investment"
              ?selected=${this.newAccountType === 'investment'}
            >
              Investment
            </option>
            <option value="asset" ?selected=${this.newAccountType === 'asset'}>
              Asset
            </option>
            <option value="liability" ?selected=${this.newAccountType === 'liability'}>
              Liability
            </option>
            <option value="loan" ?selected=${this.newAccountType === 'loan'}>Loan</option>
          </select>
          <select
            class="te-select"
            aria-label="Account currency"
            .value=${ccy}
            @change=${(e: Event) => {
              this.newCurrencyId = (e.currentTarget as HTMLSelectElement).value;
            }}
          >
            ${Object.keys(this.ledgerState.currencies).map(
              (cid) => html`<option value=${cid} ?selected=${cid === ccy}>${cid}</option>`
            )}
          </select>
          <select
            class="te-select"
            aria-label="Institution"
            .value=${this.newInstitutionId}
            @change=${(e: Event) => {
              this.newInstitutionId = (e.currentTarget as HTMLSelectElement).value;
            }}
          >
            <option value="" ?selected=${!this.newInstitutionId}>No Institution</option>
            ${Object.values(this.ledgerState.institutions).map(
              (inst) =>
                html`<option
                  value=${inst.id}
                  ?selected=${inst.id === this.newInstitutionId}
                >
                  ${inst.name}
                </option>`
            )}
          </select>
          <button type="submit" class="te-btn te-btn-primary">+ Create Account</button>
        </form>

        <table>
          <thead>
            <tr>
              <th scope="col">Preferred</th>
              <th scope="col">Account</th>
              <th scope="col">Type</th>
              <th scope="col">Institution</th>
              <th scope="col">Currency</th>
              <th scope="col" class="te-num">Transactions</th>
              <th scope="col" class="te-num">Balance</th>
              <th scope="col" class="te-num">Actions</th>
            </tr>
          </thead>
          <tbody>
            ${accounts.map((a) => {
              const bal = summary.byAccount[a.id];
              const ccySpec = currencySpecForCommodity(this.ledgerState, a.currencyId);
              const sf = smallestFractionForCommodity(this.ledgerState, a.currencyId);
              const instName = a.institutionId
                ? (this.ledgerState.institutions[a.institutionId]?.name ?? '')
                : '';
              return html`
                <tr>
                  <td>
                    <button
                      type="button"
                      class="te-btn te-btn-sm"
                      aria-label="${a.favorite
                        ? `Remove ${a.name} from preferred accounts`
                        : `Mark ${a.name} as preferred account`}"
                      title="Toggle preferred on Home Dashboard"
                      @click=${() =>
                        emitLedgerCommand(this, {
                          type: 'toggle-account-favorite',
                          accountId: a.id,
                        })}
                    >
                      ${a.favorite ? '★' : '☆'}
                    </button>
                  </td>
                  <td><strong>${a.name}</strong></td>
                  <td><span class="te-badge">${a.type}</span></td>
                  <td>${instName || '—'}</td>
                  <td>${a.currencyId}</td>
                  <td class="te-num">${bal.transactionCount}</td>
                  <td
                    class="te-num ${isNegativeRational(bal.nativeTotal) ? 'te-neg' : ''}"
                    style="font-weight:600"
                  >
                    ${formatMoney(bal.nativeTotal, ccySpec, sf)}
                  </td>
                  <td class="te-num">
                    <button
                      type="button"
                      class="te-btn te-btn-sm"
                      @click=${() => this.emitOpenAccount(a.id)}
                    >
                      Open Ledger
                    </button>
                    ${bal.transactionCount === 0
                      ? html`<button
                          type="button"
                          class="te-btn te-btn-danger te-btn-sm"
                          @click=${() =>
                            requestActionConfirmation(this, {
                              title: 'Delete Account',
                              message: `Delete empty account "${a.name}"?`,
                              confirmLabel: 'Delete Account',
                              onConfirm: () => {
                                emitLedgerCommand(this, {
                                  type: 'delete-account',
                                  accountId: a.id,
                                });
                              },
                            })}
                        >
                          Delete
                        </button>`
                      : nothing}
                  </td>
                </tr>
              `;
            })}
          </tbody>
        </table>
      </div>
    `;
  }

  private renderInstitutionsView() {
    const insts = Object.values(this.ledgerState.institutions);
    return html`
      <div class="head-row">
        <h1 class="head-title">Institutions</h1>
      </div>
      <div class="card">
        <form
          class="form-bar"
          @submit=${(e: Event) => {
            e.preventDefault();
            if (!this.newName.trim()) return;
            const out = emitLedgerCommand(this, {
              type: 'upsert-institution',
              institution: { name: this.newName.trim() },
            });
            if (out.ok) this.newName = '';
          }}
        >
          <input
            type="text"
            class="te-input"
            aria-label="New institution name"
            placeholder="New bank or institution name…"
            .value=${this.newName}
            @input=${(e: Event) => {
              this.newName = (e.currentTarget as HTMLInputElement).value;
            }}
          />
          <button type="submit" class="te-btn te-btn-primary">+ Add Institution</button>
        </form>
        <table>
          <thead>
            <tr>
              <th scope="col">Institution</th>
              <th scope="col">City</th>
              <th scope="col">Routing / Sort Code</th>
              <th scope="col" class="te-num">Linked Accounts</th>
              <th scope="col" class="te-num">Actions</th>
            </tr>
          </thead>
          <tbody>
            ${insts.map((inst) => {
              const linked = Object.values(this.ledgerState.accounts).filter(
                (a) => a.institutionId === inst.id
              );
              return html`
                <tr>
                  <td><strong>${inst.name}</strong></td>
                  <td>${inst.city || '—'}</td>
                  <td>${inst.routingCode || '—'}</td>
                  <td class="te-num">${linked.map((a) => a.name).join(', ') || '0'}</td>
                  <td class="te-num">
                    <button
                      type="button"
                      class="te-btn te-btn-danger te-btn-sm"
                      @click=${() =>
                        requestActionConfirmation(this, {
                          title: 'Delete Institution',
                          message: `Delete institution "${inst.name}"? Linked accounts will remain intact.`,
                          confirmLabel: 'Delete Institution',
                          onConfirm: () => {
                            emitLedgerCommand(this, {
                              type: 'delete-institution',
                              institutionId: inst.id,
                            });
                          },
                        })}
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              `;
            })}
          </tbody>
        </table>
      </div>
    `;
  }

  private renderCategoriesView() {
    const summary = computeAccountBalances(this.ledgerState, this.referenceDate);
    const baseSpec = currencySpecForCommodity(this.ledgerState, summary.baseCurrencyId);
    const baseSf = smallestFractionForCommodity(this.ledgerState, summary.baseCurrencyId);
    const categories = Object.values(this.ledgerState.accounts)
      .filter((a) => !isStandardRootAccountId(a.id) && isCategoryAccountType(a.type))
      .sort((a, b) =>
        a.type !== b.type
          ? a.type.localeCompare(b.type)
          : formatAccountPath(this.ledgerState.accounts, a.id).localeCompare(
              formatAccountPath(this.ledgerState.accounts, b.id)
            )
      );

    return html`
      <div class="head-row">
        <h1 class="head-title">Income & Expense Categories</h1>
      </div>
      <div class="card">
        <form
          class="form-bar"
          @submit=${(e: Event) => {
            e.preventDefault();
            if (!this.newName.trim()) return;
            const defaultRoot =
              this.newCategoryGroup === 'income'
                ? STANDARD_ACCOUNT_IDS.income
                : STANDARD_ACCOUNT_IDS.expense;
            const out = emitLedgerCommand(this, {
              type: 'upsert-account',
              account: {
                name: this.newName.trim(),
                type: this.newCategoryGroup,
                parentId: this.newParentCategoryId || defaultRoot,
                institutionId: null,
                currencyId: this.ledgerState.fileMeta.baseCurrencyId,
                closed: false,
                favorite: false,
              },
            });
            if (out.ok) this.newName = '';
          }}
        >
          <input
            type="text"
            class="te-input"
            aria-label="New category name"
            placeholder="New category name…"
            .value=${this.newName}
            @input=${(e: Event) => {
              this.newName = (e.currentTarget as HTMLInputElement).value;
            }}
          />
          <select
            class="te-select"
            aria-label="Category group"
            .value=${this.newCategoryGroup}
            @change=${(e: Event) => {
              this.newCategoryGroup = (e.currentTarget as HTMLSelectElement).value as
                | 'expense'
                | 'income';
              this.newParentCategoryId = '';
            }}
          >
            <option value="expense" ?selected=${this.newCategoryGroup === 'expense'}>
              Expense
            </option>
            <option value="income" ?selected=${this.newCategoryGroup === 'income'}>
              Income
            </option>
          </select>
          <select
            class="te-select"
            aria-label="Parent category"
            .value=${this.newParentCategoryId}
            @change=${(e: Event) => {
              this.newParentCategoryId = (e.currentTarget as HTMLSelectElement).value;
            }}
          >
            <option value="" ?selected=${!this.newParentCategoryId}>
              Top-Level Category
            </option>
            ${categories
              .filter((c) => c.type === this.newCategoryGroup)
              .map(
                (c) =>
                  html`<option
                    value=${c.id}
                    ?selected=${c.id === this.newParentCategoryId}
                  >
                    ${formatAccountPath(this.ledgerState.accounts, c.id)}
                  </option>`
              )}
          </select>
          <button type="submit" class="te-btn te-btn-primary">+ Add Category</button>
        </form>

        <table>
          <thead>
            <tr>
              <th scope="col">Category Path</th>
              <th scope="col">Group</th>
              <th scope="col" class="te-num">Transactions</th>
              <th scope="col" class="te-num">Cumulative Total</th>
              <th scope="col" class="te-num">Actions</th>
            </tr>
          </thead>
          <tbody>
            ${categories.map((cat) => {
              const bal = summary.byAccount[cat.id];
              return html`
                <tr>
                  <td>
                    <strong>${formatAccountPath(this.ledgerState.accounts, cat.id)}</strong>
                  </td>
                  <td><span class="te-badge">${cat.type}</span></td>
                  <td class="te-num">${bal.transactionCount}</td>
                  <td class="te-num">
                    ${formatMoney(bal.rollupBaseTotal, baseSpec, baseSf)}
                  </td>
                  <td class="te-num">
                    <button
                      type="button"
                      class="te-btn te-btn-sm"
                      @click=${() => this.emitOpenAccount(cat.id)}
                    >
                      Open Ledger
                    </button>
                  </td>
                </tr>
              `;
            })}
          </tbody>
        </table>
      </div>
    `;
  }

  private renderPayeesView() {
    const allPayees = Object.values(this.ledgerState.payees).sort((a, b) =>
      a.name.localeCompare(b.name)
    );
    const filterNeedle = this.payeeFilterQuery.trim().toLowerCase();
    const filteredPayees = filterNeedle
      ? allPayees.filter((p) => p.name.toLowerCase().includes(filterNeedle))
      : allPayees;

    const activeId =
      this.selectedPayeeId && this.ledgerState.payees[this.selectedPayeeId]
        ? this.selectedPayeeId
        : (filteredPayees[0]?.id ?? allPayees[0]?.id ?? '');
    const activePayee = this.ledgerState.payees[activeId];

    const categories = Object.values(this.ledgerState.accounts)
      .filter((a) => !isStandardRootAccountId(a.id) && isCategoryAccountType(a.type))
      .sort((a, b) => a.name.localeCompare(b.name));

    const { sortedTransactions } = getLedgerIndex(this.ledgerState);
    const matchingTxs = sortedTransactions
      .filter((tx) => tx.splits.some((s) => s.payeeId === activeId))
      .reverse();

    return html`
      <div class="head-row">
        <h1 class="head-title">Payees & Autofill Rules</h1>
        <span style="font-size:12px;color:var(--_te-text-muted)">
          ${filteredPayees.length === allPayees.length
            ? `${allPayees.length} payees`
            : `${filteredPayees.length} of ${allPayees.length} payees`}
        </span>
      </div>

      <div class="split-master">
        <div class="card split-pane-card">
          <div class="form-bar" style="padding-bottom:8px">
            <input
              type="search"
              class="te-input"
              style="width:100%"
              aria-label="Filter payees"
              data-testid="payee-filter-input"
              placeholder="Search ${allPayees.length} payees…"
              .value=${this.payeeFilterQuery}
              @input=${(e: Event) => {
                this.payeeFilterQuery = (e.currentTarget as HTMLInputElement).value;
              }}
            />
          </div>
          <form
            class="form-bar"
            @submit=${(e: Event) => {
              e.preventDefault();
              if (!this.newName.trim()) return;
              const out = emitLedgerCommand(this, {
                type: 'upsert-payee',
                payee: { name: this.newName.trim() },
              });
              if (out.ok) {
                this.newName = '';
                if (out.result.createdIds.payeeId) {
                  this.selectPayee(out.result.createdIds.payeeId);
                }
              }
            }}
          >
            <input
              type="text"
              class="te-input"
              style="flex:1"
              aria-label="New payee name"
              placeholder="New payee…"
              .value=${this.newName}
              @input=${(e: Event) => {
                this.newName = (e.currentTarget as HTMLInputElement).value;
              }}
            />
            <button type="submit" class="te-btn te-btn-primary">Add</button>
          </form>
          <div
            class="pane-scroll"
            data-testid="payee-master-scroll"
            role="region"
            aria-label="Payees list"
          >
            <table>
              <tbody>
                ${filteredPayees.length === 0
                  ? html`<tr>
                      <td style="color:var(--_te-text-muted)">No matching payees.</td>
                    </tr>`
                  : filteredPayees.map(
                      (p, idx) => html`
                        <tr
                          tabindex="0"
                          class="selectable-row ${p.id === activeId ? 'selected' : ''}"
                          @click=${() => {
                            this.selectPayee(p.id);
                          }}
                          @keydown=${(e: KeyboardEvent) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              this.selectPayee(p.id);
                            } else if (
                              e.key === 'ArrowDown' &&
                              idx + 1 < filteredPayees.length
                            ) {
                              e.preventDefault();
                              this.selectPayee(filteredPayees[idx + 1].id);
                              const nextRow = (
                                e.currentTarget as HTMLElement
                              ).nextElementSibling as HTMLElement | null;
                              nextRow?.focus();
                              nextRow?.scrollIntoView({ block: 'nearest' });
                            } else if (e.key === 'ArrowUp' && idx > 0) {
                              e.preventDefault();
                              this.selectPayee(filteredPayees[idx - 1].id);
                              const prevRow = (
                                e.currentTarget as HTMLElement
                              ).previousElementSibling as HTMLElement | null;
                              prevRow?.focus();
                              prevRow?.scrollIntoView({ block: 'nearest' });
                            }
                          }}
                        >
                          <td><strong>${p.name}</strong></td>
                          <td style="color:var(--_te-text-muted);text-align:right">
                            ${p.defaultAccountId
                              ? (this.ledgerState.accounts[p.defaultAccountId]?.name ?? '')
                              : ''}
                          </td>
                        </tr>
                      `
                    )}
              </tbody>
            </table>
          </div>
        </div>

        <div class="card split-pane-card">
          ${activePayee
            ? html`
                <div class="form-bar">
                  <label>
                    Name:
                    <input
                      type="text"
                      class="te-input"
                      data-testid="active-payee-name-input"
                      .value=${activePayee.name}
                      @change=${(e: Event) => {
                        const nextName = (
                          e.currentTarget as HTMLInputElement
                        ).value.trim();
                        if (nextName && nextName !== activePayee.name) {
                          emitLedgerCommand(this, {
                            type: 'upsert-payee',
                            payee: { ...activePayee, name: nextName },
                          });
                        }
                      }}
                    />
                  </label>

                  <label>
                    Default Category:
                    <select
                      class="te-select"
                      .value=${activePayee.defaultAccountId ?? ''}
                      @change=${(e: Event) => {
                        const val = (e.currentTarget as HTMLSelectElement).value;
                        emitLedgerCommand(this, {
                          type: 'upsert-payee',
                          payee: {
                            ...activePayee,
                            defaultAccountId: val || undefined,
                          },
                        });
                      }}
                    >
                      <option value="" ?selected=${!activePayee.defaultAccountId}>
                        Use last transaction
                      </option>
                      ${categories.map(
                        (c) =>
                          html`<option
                            value=${c.id}
                            ?selected=${c.id === activePayee.defaultAccountId}
                          >
                            ${c.name}
                          </option>`
                      )}
                    </select>
                  </label>

                  <label>
                    Merge into:
                    <select
                      class="te-select"
                      .value=${this.mergeTargetPayeeId}
                      @change=${(e: Event) => {
                        this.mergeTargetPayeeId = (
                          e.currentTarget as HTMLSelectElement
                        ).value;
                      }}
                    >
                      <option value="" ?selected=${!this.mergeTargetPayeeId}>
                        Select target payee…
                      </option>
                      ${allPayees
                        .filter((p) => p.id !== activePayee.id)
                        .map(
                          (p) =>
                            html`<option
                              value=${p.id}
                              ?selected=${p.id === this.mergeTargetPayeeId}
                            >
                              ${p.name}
                            </option>`
                        )}
                    </select>
                  </label>
                  <button
                    type="button"
                    class="te-btn te-btn-sm"
                    ?disabled=${!this.mergeTargetPayeeId}
                    @click=${() => {
                      if (!this.mergeTargetPayeeId) return;
                      const target = this.mergeTargetPayeeId;
                      emitLedgerCommand(this, {
                        type: 'merge-payees',
                        targetPayeeId: target,
                        sourcePayeeIds: [activePayee.id],
                      });
                      this.selectPayee(target);
                      this.mergeTargetPayeeId = '';
                    }}
                  >
                    Merge Duplicate
                  </button>
                  <button
                    type="button"
                    class="te-btn te-btn-danger te-btn-sm"
                    @click=${() =>
                      requestActionConfirmation(this, {
                        title: 'Delete Payee',
                        message: `Delete payee "${activePayee.name}" and clear its payee link from ${matchingTxs.length} transaction(s)?`,
                        confirmLabel: 'Delete Payee',
                        onConfirm: () => {
                          emitLedgerCommand(this, {
                            type: 'delete-payee',
                            payeeId: activePayee.id,
                          });
                          this.selectPayee('');
                        },
                      })}
                  >
                    Delete
                  </button>
                </div>

                <div
                  id="detail-tx-scroll"
                  class="pane-scroll"
                  data-testid="payee-detail-scroll"
                  role="region"
                  aria-label="Transactions for ${activePayee.name}"
                >
                  ${this.renderEntityTransactionTable(matchingTxs, {
                    payeeId: activePayee.id,
                  })}
                </div>
              `
            : html`<div style="padding:18px">Select a payee.</div>`}
        </div>
      </div>
    `;
  }

  private renderTagsView() {
    const allTags = Object.values(this.ledgerState.tags).sort((a, b) =>
      a.name.localeCompare(b.name)
    );
    const filterNeedle = this.tagFilterQuery.trim().toLowerCase();
    const tags = filterNeedle
      ? allTags.filter((t) => t.name.toLowerCase().includes(filterNeedle))
      : allTags;
    const activeId =
      this.selectedTagId && this.ledgerState.tags[this.selectedTagId]
        ? this.selectedTagId
        : (tags[0]?.id ?? allTags[0]?.id ?? '');
    const activeTag = this.ledgerState.tags[activeId];
    const { sortedTransactions } = getLedgerIndex(this.ledgerState);
    const matchingTxs = sortedTransactions
      .filter((tx) => tx.splits.some((s) => s.tagIds.includes(activeId)))
      .reverse();

    return html`
      <div class="head-row">
        <h1 class="head-title">Tags</h1>
      </div>
      <div class="split-master">
        <div class="card split-pane-card">
          ${allTags.length > 6
            ? html`<div class="form-bar" style="padding-bottom:8px">
                <input
                  type="search"
                  class="te-input"
                  style="width:100%"
                  aria-label="Filter tags"
                  placeholder="Search tags…"
                  .value=${this.tagFilterQuery}
                  @input=${(e: Event) => {
                    this.tagFilterQuery = (e.currentTarget as HTMLInputElement).value;
                  }}
                />
              </div>`
            : nothing}
          <form
            class="form-bar"
            @submit=${(e: Event) => {
              e.preventDefault();
              if (!this.newName.trim()) return;
              const out = emitLedgerCommand(this, {
                type: 'upsert-tag',
                tag: { name: this.newName.trim(), color: this.newTagColor },
              });
              if (out.ok) {
                this.newName = '';
                if (out.result.createdIds.tagId) {
                  this.selectTag(out.result.createdIds.tagId);
                }
              }
            }}
          >
            <input
              type="color"
              aria-label="Tag color"
              .value=${this.newTagColor}
              @input=${(e: Event) => {
                this.newTagColor = (e.currentTarget as HTMLInputElement).value;
              }}
            />
            <input
              type="text"
              class="te-input"
              style="flex:1"
              aria-label="New tag name"
              placeholder="New tag name…"
              .value=${this.newName}
              @input=${(e: Event) => {
                this.newName = (e.currentTarget as HTMLInputElement).value;
              }}
            />
            <button type="submit" class="te-btn te-btn-primary">Add Tag</button>
          </form>
          <div class="pane-scroll" role="region" aria-label="Tags list">
            <table>
              <tbody>
                ${tags.map(
                  (t) => html`
                    <tr
                      tabindex="0"
                      class="selectable-row ${t.id === activeId ? 'selected' : ''}"
                      @click=${() => {
                        this.selectTag(t.id);
                      }}
                      @keydown=${(e: KeyboardEvent) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          this.selectTag(t.id);
                        }
                      }}
                    >
                      <td>
                        <span
                          class="swatch"
                          style="background:${t.color ?? '#64748b'}"
                        ></span>
                        <strong>${t.name}</strong>
                      </td>
                      <td class="te-num">
                        <button
                          type="button"
                          class="te-btn te-btn-danger te-btn-sm"
                          @click=${(e: Event) => {
                            e.stopPropagation();
                            requestActionConfirmation(this, {
                              title: 'Delete Tag',
                              message: `Delete tag "${t.name}" and remove it from tagged transactions?`,
                              confirmLabel: 'Delete Tag',
                              onConfirm: () => {
                                emitLedgerCommand(this, {
                                  type: 'delete-tag',
                                  tagId: t.id,
                                });
                              },
                            });
                          }}
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  `
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div class="card split-pane-card">
          ${activeTag
            ? html`
                <div class="form-bar">
                  <strong>Transactions tagged "${activeTag.name}" (${matchingTxs.length})</strong>
                </div>
              `
            : nothing}
          <div
            id="detail-tx-scroll"
            class="pane-scroll"
            role="region"
            aria-label="Tagged transactions"
          >
            ${this.renderEntityTransactionTable(matchingTxs, {
              tagId: activeTag?.id,
            })}
          </div>
        </div>
      </div>
    `;
  }

  protected render() {
    if (!this.ledgerState) return nothing;
    const isMasterDetail = this.mode === 'payees' || this.mode === 'tags';
    return html`
      <div class="wrap ${isMasterDetail ? 'wrap-fill' : ''}">
        ${this.mode === 'accounts'
          ? this.renderAccountsView()
          : this.mode === 'institutions'
            ? this.renderInstitutionsView()
            : this.mode === 'categories'
              ? this.renderCategoriesView()
              : this.mode === 'payees'
                ? this.renderPayeesView()
                : this.renderTagsView()}
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-entities-view': TeEntitiesView;
  }
}
