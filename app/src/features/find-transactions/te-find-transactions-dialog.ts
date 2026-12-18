// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Global Find Transactions modal (`<te-find-transactions-dialog>`, `Cmd/Ctrl+Shift+F`)
 * built on `<te-modal>` and the shared `<te-transaction-filter-panel>`. Shows live
 * matching transactions across the entire book with 1-click jump to ledger and a
 * "Save as Report…" bridge.
 */

import {
  formatCommodityMoney,
  queryFilteredTransactions,
  sumRationals,
  todayIsoDate,
  type FilteredTransactionHit,
  type IsoDate,
  type LedgerState,
  type TransactionFilterSpec,
} from '@twinentry/core';
import '@twinentry/ui/define/te-modal';
import '@twinentry/ui/define/te-transaction-filter-panel';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';

const MAX_RENDERED_HITS = 250;

/** Global cross-account transaction search dialog (`<te-find-transactions-dialog>`, `Ctrl+Shift+F`). */
@customElement('te-find-transactions-dialog')
export class TeFindTransactionsDialog extends LitElement {
  static styles = [
    teTokensCss,
    css`
      .results-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 8px;
        margin: 12px 0 8px;
        padding: 8px 10px;
        border-radius: var(--_te-radius-sm);
        background: var(--_te-bg-subtle);
        border: 1px solid var(--_te-border);
        font-size: 12px;
      }

      .results-stats {
        display: flex;
        align-items: center;
        gap: 12px;
        flex-wrap: wrap;
      }

      .results-actions {
        display: flex;
        align-items: center;
        gap: 6px;
      }

      .table-wrap {
        max-height: 300px;
        overflow: auto;
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-sm);
      }

      table {
        width: 100%;
        border-collapse: collapse;
        font-size: 12px;
      }

      th,
      td {
        padding: 6px 8px;
        border-bottom: 1px solid var(--_te-border);
        text-align: left;
        white-space: nowrap;
      }

      th {
        position: sticky;
        top: 0;
        background: var(--_te-bg-subtle);
        color: var(--_te-text-muted);
        font-size: 11px;
        font-weight: 700;
        z-index: 1;
      }

      td.memo-col {
        max-width: 190px;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      tbody tr {
        cursor: pointer;
      }

      tbody tr:hover {
        background: var(--_te-bg-selected);
      }

      .amt-col {
        text-align: right;
        font-variant-numeric: tabular-nums;
      }

      .amt-pos {
        color: var(--_te-positive);
      }

      .amt-neg {
        color: var(--_te-negative);
      }

      .empty-state {
        padding: 20px;
        text-align: center;
        color: var(--_te-text-muted);
        font-size: 12px;
      }

      .results-cap-note {
        color: var(--_te-text-muted);
      }
    `,
  ];

  @property({ type: Boolean })
  public open = false;

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ type: String })
  public referenceDate: IsoDate = todayIsoDate();

  @state()
  private filter: TransactionFilterSpec = {};

  protected updated(changed: PropertyValues<this>): void {
    super.updated(changed);
    if (changed.has('open') && this.open) {
      queueMicrotask(() => {
        const panel = this.renderRoot.querySelector('te-transaction-filter-panel');
        const input = panel?.shadowRoot?.querySelector<HTMLInputElement>(
          '[data-testid="filter-text-input"]',
        );
        input?.focus();
      });
    }
  }

  private close(): void {
    this.dispatchEvent(
      new CustomEvent('close-find-transactions', { bubbles: true, composed: true }),
    );
  }

  private jumpToHit(hit: FilteredTransactionHit): void {
    this.dispatchEvent(
      new CustomEvent('jump-to-transaction', {
        detail: {
          accountId: hit.primaryAccountId,
          transactionId: hit.transactionId,
          splitId: hit.primarySplitId,
        },
        bubbles: true,
        composed: true,
      }),
    );
    this.close();
  }

  private saveAsReport(): void {
    this.dispatchEvent(
      new CustomEvent('save-filter-as-report', {
        detail: { filter: this.filter },
        bubbles: true,
        composed: true,
      }),
    );
    this.close();
  }

  protected render() {
    if (!this.open || !this.ledgerState) {
      return html`<te-modal
        .open=${false}
        modalTitle="Find Transactions"
        maxWidth="920px"
        dialogTestId="find-transactions-modal"
      ></te-modal>`;
    }

    const hits = queryFilteredTransactions(this.ledgerState, this.filter);
    const total = sumRationals(hits.map((h) => h.baseAmount));
    const baseCcy = this.ledgerState.fileMeta.baseCurrencyId;
    const visibleHits = hits.slice(0, MAX_RENDERED_HITS);

    return html`
      <te-modal
        .open=${this.open}
        modalTitle="Find Transactions"
        maxWidth="920px"
        dialogTestId="find-transactions-modal"
        docRegion="find-transactions-modal"
        closedBy="any"
        @close-modal=${() => this.close()}
      >
        <te-transaction-filter-panel
          .ledgerState=${this.ledgerState}
          .filter=${this.filter}
          .referenceDate=${this.referenceDate}
          @filter-change=${(e: CustomEvent<{ filter: TransactionFilterSpec }>) => {
            this.filter = e.detail.filter;
          }}
        ></te-transaction-filter-panel>

        <div class="results-bar">
          <div class="results-stats">
            <span data-testid="find-results-count">
              <strong>${hits.length}</strong>
              ${hits.length === 1 ? 'transaction' : 'transactions'} found
            </span>
            <span class="te-num" data-testid="find-results-total">
              Net: <strong>${formatCommodityMoney(this.ledgerState, baseCcy, total)}</strong>
            </span>
            ${
              hits.length > MAX_RENDERED_HITS
                ? html`<span class="results-cap-note">
                    Showing first ${MAX_RENDERED_HITS} matches
                  </span>`
                : nothing
            }
          </div>
          <div class="results-actions">
            <button
              type="button"
              class="te-btn te-btn-primary te-btn-sm"
              data-testid="find-save-as-report-btn"
              @click=${() => this.saveAsReport()}
            >
              Save as Report…
            </button>
          </div>
        </div>

        <div class="table-wrap">
          ${
            visibleHits.length === 0
              ? html`<div class="empty-state">
                  No transactions match the current filter criteria.
                </div>`
              : html`
                  <table data-testid="find-results-table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Account</th>
                        <th>Payee</th>
                        <th>Category / Transfer</th>
                        <th>Memo</th>
                        <th>State</th>
                        <th class="amt-col">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${visibleHits.map((hit) => {
                        const amtClass =
                          hit.baseAmount.num > 0n
                            ? 'amt-pos'
                            : hit.baseAmount.num < 0n
                              ? 'amt-neg'
                              : '';
                        const stateBadge =
                          hit.reconcileState === 'reconciled'
                            ? 'R'
                            : hit.reconcileState === 'cleared'
                              ? 'C'
                              : hit.reconcileState === 'frozen'
                                ? 'F'
                                : '';
                        return html`
                          <tr
                            data-testid="find-result-row"
                            @click=${() => this.jumpToHit(hit)}
                            title="Click to jump to this transaction in its account ledger"
                          >
                            <td class="te-num">${hit.postDate}</td>
                            <td>${hit.primaryAccountPath}</td>
                            <td>${hit.payeeName || '—'}</td>
                            <td>${hit.counterLabel}</td>
                            <td class="memo-col">${hit.memo}</td>
                            <td>${stateBadge}</td>
                            <td class="amt-col ${amtClass}">
                              ${formatCommodityMoney(this.ledgerState, baseCcy, hit.baseAmount)}
                            </td>
                          </tr>
                        `;
                      })}
                    </tbody>
                  </table>
                `
          }
        </div>
      </te-modal>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-find-transactions-dialog': TeFindTransactionsDialog;
  }
}
