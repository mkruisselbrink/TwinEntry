// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Master-detail Payees & Autofill Rules workspace (`<te-payees-view>`) with
 * independent left/right scroll panes, instant payee search, keyboard stepping,
 * rename/default-category/duplicate-merge controls, and `<te-entity-transactions-table>`.
 */

import { getLedgerIndex, resolvePayeeMatchConfig, type LedgerState } from '@twinentry/core';
import '@twinentry/ui/define/te-account-picker';
import '@twinentry/ui/define/te-payee-picker';
import { buildAccountPickerOptions, buildPayeePickerOptions, teTokensCss } from '@twinentry/ui';
import { LitElement, html, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { emitLedgerCommand, requestActionConfirmation } from '../../state/command-event.js';
import { teEntitiesSharedCss } from './entities-shared.css.js';
import './te-entity-transactions-table.js';
import './te-payee-matching-editor.js';

/**
 * Payees directory workspace view (`<te-payees-view>`) with default categories, matching rules, and merge tools.
 *
 * @fires open-account-ledger - Bubbled from `<te-entity-transactions-table>` when opening a transaction's account ledger.
 */
@customElement('te-payees-view')
export class TePayeesView extends LitElement {
  static styles = [teTokensCss, teEntitiesSharedCss];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ type: String })
  public initialPayeeId = '';

  @state()
  private newName = '';

  @state()
  private selectedPayeeId = '';

  @state()
  private payeeFilterQuery = '';

  @state()
  private mergeTargetPayeeId = '';

  protected willUpdate(changed: PropertyValues): void {
    if (changed.has('initialPayeeId') && this.initialPayeeId) {
      this.selectedPayeeId = this.initialPayeeId;
      this.payeeFilterQuery = '';
    }
  }

  protected updated(changed: PropertyValues): void {
    super.updated(changed);
    if (changed.has('initialPayeeId') && this.initialPayeeId) {
      queueMicrotask(() => {
        const selectedRow = this.renderRoot.querySelector<HTMLElement>(
          '[data-testid="payee-master-scroll"] tr.selected',
        );
        selectedRow?.scrollIntoView({ block: 'nearest' });
      });
    }
  }

  private selectPayee(payeeId: string): void {
    this.selectedPayeeId = payeeId;
    const txScroll = this.renderRoot.querySelector<HTMLElement>('#detail-tx-scroll');
    if (txScroll) txScroll.scrollTop = 0;
  }

  protected render() {
    if (!this.ledgerState) return nothing;

    const allPayees = Object.values(this.ledgerState.payees).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    const filterNeedle = this.payeeFilterQuery.trim().toLowerCase();
    const filteredPayees = filterNeedle
      ? allPayees.filter(
          (p) =>
            p.name.toLowerCase().includes(filterNeedle) ||
            (p.matchKeys ?? []).some((k) => k.toLowerCase().includes(filterNeedle)),
        )
      : allPayees;

    const activeId =
      this.selectedPayeeId && this.ledgerState.payees[this.selectedPayeeId]
        ? this.selectedPayeeId
        : (filteredPayees[0]?.id ?? allPayees[0]?.id ?? '');
    const activePayee = this.ledgerState.payees[activeId];

    const { sortedTransactions } = getLedgerIndex(this.ledgerState);
    const matchingTxs = sortedTransactions
      .filter((tx) => tx.splits.some((s) => s.payeeId === activeId))
      .reverse();

    return html`
      <div class="wrap wrap-fill">
        <div class="head-row">
          <h1 class="head-title">Payees & Autofill Rules</h1>
          <span class="head-meta">
            ${
              filteredPayees.length === allPayees.length
                ? `${allPayees.length} payees`
                : `${filteredPayees.length} of ${allPayees.length} payees`
            }
          </span>
        </div>

        <div class="split-master">
          <div class="card split-pane-card">
            <div class="form-bar form-bar-compact">
              <input
                type="search"
                class="te-input input-full"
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
                class="te-input input-flex"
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
                  ${
                    filteredPayees.length === 0
                      ? html`<tr>
                          <td class="muted-cell">No matching payees.</td>
                        </tr>`
                      : filteredPayees.map(
                          (p, idx) => html`
                            <tr
                              tabindex="0"
                              class="selectable-row ${p.id === activeId ? 'selected' : ''}"
                              @click=${() => this.selectPayee(p.id)}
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
                                  const nextRow = (e.currentTarget as HTMLElement)
                                    .nextElementSibling as HTMLElement | null;
                                  nextRow?.focus();
                                  nextRow?.scrollIntoView({ block: 'nearest' });
                                } else if (e.key === 'ArrowUp' && idx > 0) {
                                  e.preventDefault();
                                  this.selectPayee(filteredPayees[idx - 1].id);
                                  const prevRow = (e.currentTarget as HTMLElement)
                                    .previousElementSibling as HTMLElement | null;
                                  prevRow?.focus();
                                  prevRow?.scrollIntoView({ block: 'nearest' });
                                }
                              }}
                            >
                              <td>
                                <strong>${p.name}</strong>
                                ${(() => {
                                  const mCfg = resolvePayeeMatchConfig(p);
                                  if (mCfg.matchType === 'disabled') return nothing;
                                  const badgeText =
                                    mCfg.matchType === 'keys'
                                      ? `Keys (${mCfg.matchKeys.length})`
                                      : mCfg.matchType === 'name-exact'
                                        ? 'Exact'
                                        : 'Name';
                                  return html`<span class="te-badge match-badge">
                                    ${badgeText}
                                  </span>`;
                                })()}
                                ${
                                  p.linkRule
                                    ? html`<span
                                        class="te-badge match-badge"
                                        title="Memo link rule active"
                                      >
                                        Link
                                      </span>`
                                    : nothing
                                }
                              </td>
                              <td class="muted-right">
                                ${
                                  p.defaultAccountId
                                    ? (this.ledgerState.accounts[p.defaultAccountId]?.name ?? '')
                                    : ''
                                }
                              </td>
                            </tr>
                          `,
                        )
                  }
                </tbody>
              </table>
            </div>
          </div>

          <div class="card split-pane-card">
            ${
              activePayee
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
                            const nextName = (e.currentTarget as HTMLInputElement).value.trim();
                            if (nextName && nextName !== activePayee.name) {
                              emitLedgerCommand(this, {
                                type: 'upsert-payee',
                                payee: { ...activePayee, name: nextName },
                              });
                            }
                          }}
                        />
                      </label>

                      <label class="inline-field">
                        Default Category:
                        <te-account-picker
                          class="picker-cat"
                          .options=${buildAccountPickerOptions(this.ledgerState, {
                            mode: 'categories-only',
                            selectedAccountId: activePayee.defaultAccountId,
                            allowEmpty: true,
                            emptyLabel: 'Use last transaction',
                          })}
                          .value=${activePayee.defaultAccountId ?? ''}
                          ariaLabel="Default category"
                          inputTestId="payee-default-category-picker"
                          placeholder="Use last transaction"
                          @account-pick=${(e: CustomEvent<{ value: string }>) => {
                            emitLedgerCommand(this, {
                              type: 'upsert-payee',
                              payee: {
                                ...activePayee,
                                defaultAccountId: e.detail.value,
                              },
                            });
                          }}
                        ></te-account-picker>
                      </label>

                      <label class="inline-field">
                        Merge into:
                        <te-payee-picker
                          class="picker-payee"
                          .options=${buildPayeePickerOptions(this.ledgerState, {
                            allowEmpty: true,
                            emptyLabel: 'Select target payee…',
                            excludePayeeId: activePayee.id,
                          })}
                          .value=${this.mergeTargetPayeeId}
                          ariaLabel="Merge target payee"
                          inputTestId="payee-merge-target-picker"
                          placeholder="Select target payee…"
                          @payee-pick=${(e: CustomEvent<{ payeeId: string }>) => {
                            this.mergeTargetPayeeId = e.detail.payeeId;
                          }}
                        ></te-payee-picker>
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

                    <te-payee-matching-editor
                      .ledgerState=${this.ledgerState}
                      .payee=${activePayee}
                    ></te-payee-matching-editor>

                    <div
                      id="detail-tx-scroll"
                      class="pane-scroll"
                      data-testid="payee-detail-scroll"
                      role="region"
                      aria-label="Transactions for ${activePayee.name}"
                    >
                      <te-entity-transactions-table
                        .ledgerState=${this.ledgerState}
                        .transactions=${matchingTxs}
                        .filter=${{ payeeId: activePayee.id }}
                      ></te-entity-transactions-table>
                    </div>
                  `
                : html`<div class="empty-pane">Select a payee.</div>`
            }
          </div>
        </div>
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-payees-view': TePayeesView;
  }
}
