// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Management & master-detail directory views (`<te-entities-view>`) for:
 * - Accounts (`accounts`),
 * - Institutions (`institutions`),
 * - Income & Expense Categories (`categories`),
 * - Payees (`payees` — with Rename, Merge Duplicate Payees, and default category autofill),
 * - Tags (`tags` — with color badges and filtered transactions).
 */

import {
  STANDARD_ACCOUNT_IDS,
  computeAccountBalances,
  formatAccountPath,
  formatMoney,
  isCategoryAccountType,
  isNegativeRational,
  isStandardRootAccountId,
  sortTransactionsChronologically,
  type AccountType,
  type IsoDate,
  type LedgerCommand,
  type LedgerState,
} from '@twinentry/core';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';

@customElement('te-entities-view')
export class TeEntitiesView extends LitElement {
  static styles = [
    teTokensCss,
    css`
      :host {
        display: block;
        height: 100%;
        overflow-y: auto;
        padding: 16px 20px;
      }

      .wrap {
        max-width: 1240px;
        margin: 0 auto;
        display: flex;
        flex-direction: column;
        gap: 14px;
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

      tr.selected td {
        background: var(--_te-bg-selected);
      }

      .split-master {
        display: grid;
        grid-template-columns: minmax(300px, 400px) 1fr;
        gap: 14px;
        align-items: start;
      }

      @media (max-width: 900px) {
        .split-master {
          grid-template-columns: 1fr;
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
    `,
  ];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ type: String })
  public mode: 'accounts' | 'institutions' | 'categories' | 'payees' | 'tags' = 'accounts';

  @property({ type: String })
  public referenceDate: IsoDate = '2026-04-15';

  // New Account / Category form state
  @state()
  private newName = '';

  @state()
  private newAccountType: AccountType = 'checking';

  @state()
  private newCurrencyId = 'USD';

  @state()
  private newInstitutionId = '';

  @state()
  private newCategoryGroup: 'expense' | 'income' = 'expense';

  @state()
  private newParentCategoryId = '';

  // Payees / Tags state
  @state()
  private selectedPayeeId = '';

  @state()
  private mergeTargetPayeeId = '';

  @state()
  private selectedTagId = '';

  @state()
  private newTagColor = '#2563eb';

  private emitCommand(command: LedgerCommand): void {
    this.dispatchEvent(
      new CustomEvent('ledger-command', {
        detail: command,
        bubbles: true,
        composed: true,
      })
    );
  }

  private emitOpenAccount(accountId: string): void {
    this.dispatchEvent(
      new CustomEvent('open-account-ledger', {
        detail: { accountId },
        bubbles: true,
        composed: true,
      })
    );
  }

  private renderAccountsView() {
    const summary = computeAccountBalances(this.ledgerState, this.referenceDate);
    const accounts = Object.values(this.ledgerState.accounts)
      .filter((a) => !isStandardRootAccountId(a.id) && !isCategoryAccountType(a.type))
      .sort((a, b) => a.name.localeCompare(b.name));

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
            const parentId =
              this.newAccountType === 'credit-card' ||
              this.newAccountType === 'loan' ||
              this.newAccountType === 'liability'
                ? STANDARD_ACCOUNT_IDS.liability
                : STANDARD_ACCOUNT_IDS.asset;
            this.emitCommand({
              type: 'upsert-account',
              account: {
                name: this.newName.trim(),
                type: this.newAccountType,
                parentId,
                institutionId: this.newInstitutionId || null,
                currencyId: this.newCurrencyId,
                openingDate: this.referenceDate,
                closed: false,
                favorite: false,
              },
            });
            this.newName = '';
          }}
        >
          <input
            type="text"
            class="te-input"
            placeholder="New account name…"
            .value=${this.newName}
            @input=${(e: Event) => {
              this.newName = (e.currentTarget as HTMLInputElement).value;
            }}
          />
          <select
            class="te-select"
            .value=${this.newAccountType}
            @change=${(e: Event) => {
              this.newAccountType = (e.currentTarget as HTMLSelectElement).value as AccountType;
            }}
          >
            <option value="checking">Checking</option>
            <option value="savings">Savings</option>
            <option value="cash">Cash</option>
            <option value="credit-card">Credit Card</option>
            <option value="investment">Investment</option>
            <option value="asset">Asset</option>
            <option value="liability">Liability</option>
            <option value="loan">Loan</option>
          </select>
          <select
            class="te-select"
            .value=${this.newCurrencyId}
            @change=${(e: Event) => {
              this.newCurrencyId = (e.currentTarget as HTMLSelectElement).value;
            }}
          >
            ${Object.keys(this.ledgerState.currencies).map(
              (cid) => html`<option value=${cid}>${cid}</option>`
            )}
          </select>
          <select
            class="te-select"
            .value=${this.newInstitutionId}
            @change=${(e: Event) => {
              this.newInstitutionId = (e.currentTarget as HTMLSelectElement).value;
            }}
          >
            <option value="">No Institution</option>
            ${Object.values(this.ledgerState.institutions).map(
              (inst) => html`<option value=${inst.id}>${inst.name}</option>`
            )}
          </select>
          <button type="submit" class="te-btn te-btn-primary">+ Create Account</button>
        </form>

        <table>
          <thead>
            <tr>
              <th>Preferred</th>
              <th>Account</th>
              <th>Type</th>
              <th>Institution</th>
              <th>Currency</th>
              <th class="te-num">Transactions</th>
              <th class="te-num">Balance</th>
              <th class="te-num">Actions</th>
            </tr>
          </thead>
          <tbody>
            ${accounts.map((a) => {
              const bal = summary.byAccount[a.id];
              const instName = a.institutionId
                ? (this.ledgerState.institutions[a.institutionId]?.name ?? '')
                : '';
              return html`
                <tr>
                  <td>
                    <button
                      type="button"
                      class="te-btn te-btn-sm"
                      title="Toggle preferred on Home Dashboard"
                      @click=${() =>
                        this.emitCommand({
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
                    ${formatMoney(bal.nativeTotal, a.currencyId)}
                  </td>
                  <td class="te-num">
                    <button
                      type="button"
                      class="te-btn te-btn-sm"
                      @click=${() => this.emitOpenAccount(a.id)}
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
            this.emitCommand({
              type: 'upsert-institution',
              institution: { name: this.newName.trim() },
            });
            this.newName = '';
          }}
        >
          <input
            type="text"
            class="te-input"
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
              <th>Institution</th>
              <th>City</th>
              <th>Routing / Sort Code</th>
              <th class="te-num">Linked Accounts</th>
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
            this.emitCommand({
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
            this.newName = '';
          }}
        >
          <input
            type="text"
            class="te-input"
            placeholder="New category name…"
            .value=${this.newName}
            @input=${(e: Event) => {
              this.newName = (e.currentTarget as HTMLInputElement).value;
            }}
          />
          <select
            class="te-select"
            .value=${this.newCategoryGroup}
            @change=${(e: Event) => {
              this.newCategoryGroup = (e.currentTarget as HTMLSelectElement).value as
                | 'expense'
                | 'income';
            }}
          >
            <option value="expense">Expense</option>
            <option value="income">Income</option>
          </select>
          <select
            class="te-select"
            .value=${this.newParentCategoryId}
            @change=${(e: Event) => {
              this.newParentCategoryId = (e.currentTarget as HTMLSelectElement).value;
            }}
          >
            <option value="">Top-Level Category</option>
            ${categories
              .filter((c) => c.type === this.newCategoryGroup)
              .map(
                (c) =>
                  html`<option value=${c.id}>
                    ${formatAccountPath(this.ledgerState.accounts, c.id)}
                  </option>`
              )}
          </select>
          <button type="submit" class="te-btn te-btn-primary">+ Add Category</button>
        </form>

        <table>
          <thead>
            <tr>
              <th>Category Path</th>
              <th>Group</th>
              <th class="te-num">Transactions</th>
              <th class="te-num">Cumulative Total</th>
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
                    ${formatMoney(bal.rollupBaseTotal, summary.baseCurrencyId)}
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
    const payees = Object.values(this.ledgerState.payees).sort((a, b) =>
      a.name.localeCompare(b.name)
    );
    const activeId = this.selectedPayeeId || payees[0]?.id || '';
    const activePayee = this.ledgerState.payees[activeId];

    const categories = Object.values(this.ledgerState.accounts)
      .filter((a) => !isStandardRootAccountId(a.id) && isCategoryAccountType(a.type))
      .sort((a, b) => a.name.localeCompare(b.name));

    const matchingTxs = sortTransactionsChronologically(
      Object.values(this.ledgerState.transactions)
    ).filter((tx) => tx.splits.some((s) => s.payeeId === activeId));

    return html`
      <div class="head-row">
        <h1 class="head-title">Payees & Autofill Rules</h1>
      </div>

      <div class="split-master">
        <div class="card">
          <form
            class="form-bar"
            @submit=${(e: Event) => {
              e.preventDefault();
              if (!this.newName.trim()) return;
              this.emitCommand({
                type: 'upsert-payee',
                payee: { name: this.newName.trim() },
              });
              this.newName = '';
            }}
          >
            <input
              type="text"
              class="te-input"
              style="flex:1"
              placeholder="New payee…"
              .value=${this.newName}
              @input=${(e: Event) => {
                this.newName = (e.currentTarget as HTMLInputElement).value;
              }}
            />
            <button type="submit" class="te-btn te-btn-primary">Add</button>
          </form>
          <table>
            <tbody>
              ${payees.map(
                (p) => html`
                  <tr
                    class=${p.id === activeId ? 'selected' : ''}
                    style="cursor:pointer"
                    @click=${() => {
                      this.selectedPayeeId = p.id;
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

        <div class="card">
          ${activePayee
            ? html`
                <div class="form-bar">
                  <label>
                    Default Category:
                    <select
                      class="te-select"
                      .value=${activePayee.defaultAccountId ?? ''}
                      @change=${(e: Event) => {
                        const val = (e.currentTarget as HTMLSelectElement).value;
                        this.emitCommand({
                          type: 'upsert-payee',
                          payee: {
                            ...activePayee,
                            defaultAccountId: val || undefined,
                          },
                        });
                      }}
                    >
                      <option value="">Use last transaction</option>
                      ${categories.map(
                        (c) => html`<option value=${c.id}>${c.name}</option>`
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
                      <option value="">Select target payee…</option>
                      ${payees
                        .filter((p) => p.id !== activePayee.id)
                        .map((p) => html`<option value=${p.id}>${p.name}</option>`)}
                    </select>
                  </label>
                  <button
                    type="button"
                    class="te-btn te-btn-sm"
                    ?disabled=${!this.mergeTargetPayeeId}
                    @click=${() => {
                      if (!this.mergeTargetPayeeId) return;
                      const target = this.mergeTargetPayeeId;
                      this.emitCommand({
                        type: 'merge-payees',
                        targetPayeeId: target,
                        sourcePayeeIds: [activePayee.id],
                      });
                      this.selectedPayeeId = target;
                      this.mergeTargetPayeeId = '';
                    }}
                  >
                    Merge Duplicate
                  </button>
                </div>

                <table>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Account</th>
                      <th>Memo</th>
                      <th class="te-num">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${matchingTxs.map((tx) => {
                      const sp = tx.splits[0];
                      return html`
                        <tr>
                          <td>${tx.postDate}</td>
                          <td>${this.ledgerState.accounts[sp.accountId]?.name ?? sp.accountId}</td>
                          <td>${sp.memo || tx.memo || '—'}</td>
                          <td class="te-num">${formatMoney(sp.value, tx.commodity)}</td>
                        </tr>
                      `;
                    })}
                  </tbody>
                </table>
              `
            : html`<div style="padding:18px">Select a payee.</div>`}
        </div>
      </div>
    `;
  }

  private renderTagsView() {
    const tags = Object.values(this.ledgerState.tags);
    const activeId = this.selectedTagId || tags[0]?.id || '';
    const matchingTxs = sortTransactionsChronologically(
      Object.values(this.ledgerState.transactions)
    ).filter((tx) => tx.splits.some((s) => s.tagIds.includes(activeId)));

    return html`
      <div class="head-row">
        <h1 class="head-title">Tags</h1>
      </div>
      <div class="split-master">
        <div class="card">
          <form
            class="form-bar"
            @submit=${(e: Event) => {
              e.preventDefault();
              if (!this.newName.trim()) return;
              this.emitCommand({
                type: 'upsert-tag',
                tag: { name: this.newName.trim(), color: this.newTagColor },
              });
              this.newName = '';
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
              placeholder="New tag name…"
              .value=${this.newName}
              @input=${(e: Event) => {
                this.newName = (e.currentTarget as HTMLInputElement).value;
              }}
            />
            <button type="submit" class="te-btn te-btn-primary">Add Tag</button>
          </form>
          <table>
            <tbody>
              ${tags.map(
                (t) => html`
                  <tr
                    class=${t.id === activeId ? 'selected' : ''}
                    style="cursor:pointer"
                    @click=${() => {
                      this.selectedTagId = t.id;
                    }}
                  >
                    <td>
                      <span
                        class="swatch"
                        style="background:${t.color ?? '#64748b'}"
                      ></span>
                      <strong>${t.name}</strong>
                    </td>
                  </tr>
                `
              )}
            </tbody>
          </table>
        </div>

        <div class="card">
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Account</th>
                <th>Memo</th>
                <th class="te-num">Amount</th>
              </tr>
            </thead>
            <tbody>
              ${matchingTxs.map((tx) => {
                const sp = tx.splits[0];
                return html`
                  <tr>
                    <td>${tx.postDate}</td>
                    <td>${this.ledgerState.accounts[sp.accountId]?.name ?? sp.accountId}</td>
                    <td>${sp.memo || tx.memo || '—'}</td>
                    <td class="te-num">${formatMoney(sp.value, tx.commodity)}</td>
                  </tr>
                `;
              })}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  protected render() {
    if (!this.ledgerState) return nothing;
    return html`
      <div class="wrap">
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
