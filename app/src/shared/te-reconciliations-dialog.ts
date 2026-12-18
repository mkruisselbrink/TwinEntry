// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Per-Account Statement Reconciliations History Modal (`<te-reconciliations-dialog>`).
 *
 * Displays all completed statement reconciliations newest-first (including fallback
 * entries for legacy `.kmy` reconciled splits), links each statement to its printable
 * Reconciliation Report and filtered Ledger view, and places `Delete Latest` in the
 * modal footer so row action columns align cleanly without horizontal overflow.
 */

import {
  computeAccountReconciliationEntries,
  formatCommodityMoney,
  isLiabilityAccountType,
  toDisplayAccountBalance,
  type Account,
  type AccountReconciliationEntry,
  type LedgerState,
  type ReconcileStatementFilterTarget,
} from '@twinentry/core';
import '@twinentry/ui/define/te-modal';
import { TeDialogBase, teDataTableCss, teTokensCss } from '@twinentry/ui';
import { css, html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { emitLedgerCommand, requestActionConfirmation } from '../state/command-event.js';
import { teModalFormCss } from './styles/modal-form.css.js';

export interface FilterReconciliationStatementDetail {
  readonly accountId: string;
  readonly filterToken: ReconcileStatementFilterTarget;
}

/** Reconciliation history modal (`<te-reconciliations-dialog>`) with statement report links and LIFO delete. */
@customElement('te-reconciliations-dialog')
export class TeReconciliationsDialog extends TeDialogBase {
  static styles = [
    teTokensCss,
    teDataTableCss,
    teModalFormCss,
    css`
      .hint-box {
        font-size: 12px;
        color: var(--_te-text-muted);
        line-height: 1.45;
      }

      .table-wrap {
        max-block-size: min(390px, 60vh);
        overflow-y: auto;
        overflow-x: auto;
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-sm);
      }

      table {
        width: 100%;
        border-collapse: separate;
        border-spacing: 0;
        font-size: 12px;
      }

      thead th {
        position: sticky;
        inset-block-start: 0;
        z-index: 1;
        padding: 7px 12px;
        background: var(--_te-bg-subtle);
        border-bottom: 1px solid var(--_te-border-strong);
        color: var(--_te-text-muted);
        font-weight: 600;
        text-align: left;
        white-space: nowrap;
      }

      thead th.te-num,
      tbody td.te-num {
        text-align: right;
      }

      tbody td {
        padding: 7px 12px;
        border-bottom: 1px solid var(--_te-border);
        vertical-align: middle;
        white-space: nowrap;
      }

      tbody tr:hover td {
        background: var(--_te-bg-hover);
      }

      tbody tr:last-child td {
        border-bottom: none;
      }

      .date-cell {
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }

      .stmt-link {
        padding: 0;
        border: none;
        background: transparent;
        font: inherit;
        font-variant-numeric: tabular-nums;
        font-weight: 600;
        color: var(--_te-accent);
        cursor: pointer;
      }

      .stmt-link:hover:not(:disabled) {
        text-decoration: underline;
        text-underline-offset: 2px;
      }

      .stmt-link:disabled {
        color: var(--_te-text);
        cursor: default;
      }

      .row-actions {
        display: inline-flex;
        align-items: center;
        justify-content: flex-end;
        gap: 6px;
      }

      .actions-col {
        width: 168px;
      }

      .empty-state {
        padding: 22px 14px;
        text-align: center;
        color: var(--_te-text-muted);
        font-size: 12px;
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-sm);
        background: var(--_te-bg-subtle);
      }
    `,
  ];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ attribute: false })
  public account?: Account;

  @state()
  private targetAccountId = '';

  public openForAccount(accountId?: string): void {
    if (accountId) {
      this.targetAccountId = accountId;
    } else if (this.account) {
      this.targetAccountId = this.account.id;
    }
    this.openWithFocus();
  }

  private get resolvedAccount(): Account | undefined {
    if (this.targetAccountId && this.ledgerState?.accounts[this.targetAccountId]) {
      return this.ledgerState.accounts[this.targetAccountId];
    }
    return this.account;
  }

  private handleViewSplits(acct: Account, entry: AccountReconciliationEntry): void {
    this.closeModal();
    this.dispatchEvent(
      new CustomEvent<FilterReconciliationStatementDetail>('filter-account-reconciliation', {
        detail: {
          accountId: acct.id,
          filterToken: entry.filterToken,
        },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private handleOpenReport(acct: Account, statementDate: string): void {
    this.closeModal();
    this.dispatchEvent(
      new CustomEvent('open-reconciliation-report', {
        detail: {
          accountId: acct.id,
          statementDate,
        },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private handleDeleteLatest(acct: Account, entry: AccountReconciliationEntry): void {
    const displayBal =
      entry.endingBalance !== null ? toDisplayAccountBalance(acct.type, entry.endingBalance) : null;
    const label = entry.statementDate
      ? `statement ${entry.statementDate}${
          displayBal !== null
            ? ` (${formatCommodityMoney(this.ledgerState, acct.currencyId, displayBal)})`
            : ''
        }`
      : 'legacy reconciled splits';
    const splitWord = entry.reconciledSplitCount === 1 ? 'split' : 'splits';

    requestActionConfirmation(this, {
      title: 'Delete Latest Reconciliation',
      message: `Delete ${label} on "${acct.name}"? ${entry.reconciledSplitCount} reconciled ${splitWord} will revert from Reconciled (R) back to Cleared (C).`,
      confirmLabel: 'Delete Reconciliation',
      onConfirm: () => {
        emitLedgerCommand(this, {
          type: 'delete-latest-reconciliation',
          accountId: acct.id,
        });
      },
    });
  }

  protected render() {
    const acct = this.resolvedAccount;
    if (!this.ledgerState || !acct || !this.open) {
      return html`<te-modal
        .open=${false}
        modalTitle="Reconciliations"
        maxWidth="640px"
        dialogTestId="reconciliations-modal"
      ></te-modal>`;
    }

    const ccy = acct.currencyId;
    const isLiability = isLiabilityAccountType(acct.type);
    const entries = computeAccountReconciliationEntries(this.ledgerState, acct.id);
    const latestEntry = entries[0];

    return html`
      <te-modal
        .open=${this.open}
        .modalTitle=${`Reconciliations — ${acct.name}`}
        maxWidth="640px"
        dialogTestId="reconciliations-modal"
        @close-modal=${() => this.closeModal()}
      >
        <div class="dlg-form">
          <div class="hint-box">
            Click a statement date (or <strong>Report</strong>) to open its full Reconciliation
            Statement Report, or <strong>View Splits</strong> to filter the ledger. Reconciliations
            can be reverted newest-first back to <strong>Cleared (C)</strong>.
          </div>

          ${
            entries.length === 0
              ? html`
                  <div class="empty-state" data-testid="reconciliations-empty-state">
                    No completed statement reconciliations for ${acct.name} yet.
                  </div>
                `
              : html`
                  <div
                    class="table-wrap"
                    tabindex="0"
                    role="region"
                    aria-label="${acct.name} reconciliation history"
                  >
                    <table>
                      <thead>
                        <tr>
                          <th scope="col">Statement Date</th>
                          <th scope="col" class="te-num">
                            ${isLiability ? `Ending Balance Owed (${ccy})` : `Ending Balance (${ccy})`}
                          </th>
                          <th scope="col" class="te-num">Splits</th>
                          <th scope="col" class="te-num actions-col">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        ${entries.map((entry, idx) => {
                          const isLatest = idx === 0;
                          const dateLabel = entry.statementDate ?? 'Legacy Reconciled Splits';
                          return html`
                            <tr data-testid="reconciliation-row-${entry.filterToken}">
                              <td>
                                <span class="date-cell">
                                  <button
                                    type="button"
                                    class="stmt-link"
                                    data-testid="reconciliation-date-link-${entry.filterToken}"
                                    ?disabled=${
                                      !entry.statementDate && entry.reconciledSplitCount === 0
                                    }
                                    @click=${() => {
                                      if (entry.statementDate) {
                                        this.handleOpenReport(acct, entry.statementDate);
                                      } else {
                                        this.handleViewSplits(acct, entry);
                                      }
                                    }}
                                  >
                                    ${dateLabel}
                                  </button>
                                  ${
                                    isLatest
                                      ? html`<span class="te-badge te-badge-ok"> Latest </span>`
                                      : nothing
                                  }
                                  ${
                                    entry.source === 'inferred-date'
                                      ? html`<span
                                          class="te-badge"
                                          title="Derived from split reconcile dates"
                                        >
                                          Imported
                                        </span>`
                                      : nothing
                                  }
                                </span>
                              </td>
                              <td class="te-num">
                                ${
                                  entry.endingBalance !== null
                                    ? formatCommodityMoney(
                                        this.ledgerState,
                                        ccy,
                                        toDisplayAccountBalance(acct.type, entry.endingBalance),
                                      )
                                    : '—'
                                }
                              </td>
                              <td class="te-num">${entry.reconciledSplitCount}</td>
                              <td class="te-num">
                                <div class="row-actions">
                                  ${
                                    entry.statementDate
                                      ? html`
                                          <button
                                            type="button"
                                            class="te-btn te-btn-sm"
                                            data-testid="open-reconciliation-report-btn-${entry.statementDate}"
                                            @click=${() =>
                                              this.handleOpenReport(acct, entry.statementDate!)}
                                          >
                                            Report
                                          </button>
                                        `
                                      : nothing
                                  }
                                  <button
                                    type="button"
                                    class="te-btn te-btn-sm"
                                    data-testid="filter-reconciliation-btn-${entry.filterToken}"
                                    ?disabled=${entry.reconciledSplitCount === 0}
                                    @click=${() => this.handleViewSplits(acct, entry)}
                                  >
                                    View Splits
                                  </button>
                                </div>
                              </td>
                            </tr>
                          `;
                        })}
                      </tbody>
                    </table>
                  </div>
                `
          }
          ${
            latestEntry
              ? html`
                  <div class="modal-footer">
                    <div class="footer-group">
                      <button
                        type="button"
                        class="te-btn te-btn-danger"
                        data-testid="delete-latest-reconciliation-btn"
                        @click=${() => this.handleDeleteLatest(acct, latestEntry)}
                      >
                        Delete
                        Latest${latestEntry.statementDate ? ` (${latestEntry.statementDate})` : ''}
                      </button>
                    </div>
                  </div>
                `
              : nothing
          }
        </div>
      </te-modal>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-reconciliations-dialog': TeReconciliationsDialog;
  }
}
