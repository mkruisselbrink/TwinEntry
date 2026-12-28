// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Shared transaction detail table (`<te-entity-transactions-table>`) used by Payees
 * and Tags master-detail panes, separating real Account links from Category / Transfer
 * links with one-click jumps into the target register row.
 */

import {
  formatCommodityMoney,
  isNegativeRational,
  summarizeTransactionForEntityView,
  type LedgerState,
  type Transaction,
} from '@twinentry/core';
import { renderMemoWithPayeeLinks, teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { emitOpenAccountLedger, teEntitiesSharedCss } from './entities-shared.css.js';

/** Reusable transaction history table (`<te-entity-transactions-table>`) for payees, tags, and institutions. */
@customElement('te-entity-transactions-table')
export class TeEntityTransactionsTable extends LitElement {
  static styles = [
    teTokensCss,
    teEntitiesSharedCss,
    css`
      :host {
        display: block;
        height: auto;
        overflow: visible;
        padding: 0;
      }

      thead th {
        position: sticky;
        inset-block-start: 0;
        z-index: 1;
      }

      .memo-link {
        color: var(--te-accent, light-dark(#1d4ed8, #60a5fa));
        text-decoration: underline;
        text-underline-offset: 2px;
      }

      .memo-link:hover {
        color: var(--te-accent-strong, light-dark(#1e40af, #93c5fd));
      }

      .memo-link:focus-visible {
        outline: 2px solid var(--_te-accent);
        outline-offset: 1px;
        border-radius: 2px;
      }
    `,
  ];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ attribute: false })
  public transactions: readonly Transaction[] = [];

  @property({ attribute: false })
  public filter: { readonly payeeId?: string; readonly tagId?: string } = {};

  protected render() {
    if (!this.ledgerState) return nothing;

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
          ${
            this.transactions.length === 0
              ? html`<tr>
                  <td colspan="5" class="muted-cell">No matching transactions.</td>
                </tr>`
              : this.transactions.map((tx) => {
                  const summary = summarizeTransactionForEntityView(
                    this.ledgerState,
                    tx,
                    this.filter,
                  );
                  const payeeId =
                    this.filter?.payeeId ||
                    tx.splits.find(
                      (sp) =>
                        sp.payeeId &&
                        (!this.filter?.tagId || sp.tagIds.includes(this.filter.tagId)),
                    )?.payeeId ||
                    tx.splits.find((sp) => Boolean(sp.payeeId))?.payeeId ||
                    '';
                  const payee = payeeId ? this.ledgerState.payees[payeeId] : undefined;
                  const defaultTarget =
                    summary.accountLinks[0] ?? summary.categoryOrTransferLinks[0];

                  return html`
                    <tr>
                      <td class="nowrap">
                        ${
                          defaultTarget
                            ? html`<button
                                type="button"
                                class="ledger-link"
                                title="View transaction in ${defaultTarget.label} ledger"
                                @click=${() =>
                                  emitOpenAccountLedger(
                                    this,
                                    defaultTarget.accountId,
                                    summary.transactionId,
                                    defaultTarget.splitId,
                                  )}
                              >
                                ${summary.postDate}
                              </button>`
                            : summary.postDate
                        }
                      </td>
                      <td>
                        ${
                          summary.accountLinks.length > 0
                            ? html`<div class="link-stack">
                                ${summary.accountLinks.map(
                                  (link) => html`
                                    <button
                                      type="button"
                                      class="ledger-link"
                                      data-testid="entity-tx-acct-link-${summary.transactionId}-${link.accountId}"
                                      title="Open ${link.label} ledger at this transaction"
                                      @click=${() =>
                                        emitOpenAccountLedger(
                                          this,
                                          link.accountId,
                                          summary.transactionId,
                                          link.splitId,
                                        )}
                                    >
                                      ${link.label}
                                    </button>
                                  `,
                                )}
                              </div>`
                            : '—'
                        }
                      </td>
                      <td>
                        ${
                          summary.categoryOrTransferLinks.length > 0
                            ? html`<div class="link-stack">
                                ${summary.categoryOrTransferLinks.map(
                                  (link) => html`
                                    <button
                                      type="button"
                                      class="ledger-link"
                                      data-testid="entity-tx-cat-link-${summary.transactionId}-${link.accountId}"
                                      title="Open ${link.label} ledger at this transaction"
                                      @click=${() =>
                                        emitOpenAccountLedger(
                                          this,
                                          link.accountId,
                                          summary.transactionId,
                                          link.splitId,
                                        )}
                                    >
                                      ${
                                        link.isTransfer
                                          ? html`<span class="transfer-prefix">Transfer:</span>`
                                          : nothing
                                      }
                                      ${link.label}
                                    </button>
                                  `,
                                )}
                              </div>`
                            : '—'
                        }
                      </td>
                      <td>${summary.memo ? renderMemoWithPayeeLinks(summary.memo, payee) : '—'}</td>
                      <td
                        class="te-num nowrap ${isNegativeRational(summary.amount) ? 'te-neg' : ''}"
                      >
                        ${formatCommodityMoney(
                          this.ledgerState,
                          summary.amountCommodity,
                          summary.amount,
                        )}
                      </td>
                    </tr>
                  `;
                })
          }
        </tbody>
      </table>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-entity-transactions-table': TeEntityTransactionsTable;
  }
}
