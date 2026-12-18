// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Itemized Transaction Report view (`<te-transaction-report>`) supporting 7 grouping
 * dimensions (`account`, `category`, `payee`, `tag`, `month`, `reconcile-state`, `none`),
 * exact `Rational` per-group subtotals and grand total, automatic Running Balance
 * (with prior opening balance) when grouped by Account or filtered to 1 account,
 * 1-click ledger drilldown, CSV export, and print-friendly layout.
 */

import {
  computeItemizedTransactionReport,
  exportItemizedTransactionReportCsv,
  formatCommodityMoney,
  type FilteredTransactionHit,
  type LedgerState,
  type ReportDetailLevel,
  type TransactionFilterSpec,
  type TransactionReportGroupBy,
} from '@twinentry/core';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';

/** Grouped or flat Itemized Transactions report view (`<te-transaction-report>`) with running balances and drilldown. */
@customElement('te-transaction-report')
export class TeTransactionReport extends LitElement {
  static styles = [
    teTokensCss,
    css`
      :host {
        display: flex;
        flex-direction: column;
        gap: 12px;
      }

      .toolbar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 8px 12px;
        padding: 8px 12px;
        background: var(--_te-bg-surface);
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-md);
        font-size: 12px;
      }

      .toolbar-group {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
      }

      .group-card {
        background: var(--_te-bg-surface);
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-md);
        overflow: hidden;
      }

      .group-head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 8px 12px;
        background: var(--_te-bg-subtle);
        border-bottom: 1px solid var(--_te-border-strong);
        font-size: 12px;
      }

      .group-title {
        font-weight: 700;
        color: var(--_te-text);
      }

      .group-meta {
        display: flex;
        align-items: center;
        gap: 12px;
        font-variant-numeric: tabular-nums;
      }

      .table-scroll {
        overflow-x: auto;
      }

      table {
        width: 100%;
        border-collapse: collapse;
        font-size: 12px;
      }

      th,
      td {
        padding: 6px 10px;
        border-bottom: 1px solid var(--_te-border);
        text-align: left;
        white-space: nowrap;
      }

      th {
        color: var(--_te-text-muted);
        font-size: 11px;
        font-weight: 700;
        background: var(--_te-bg-subtle);
      }

      th.num,
      td.num {
        text-align: right;
        font-variant-numeric: tabular-nums;
      }

      td.counter-col {
        max-width: 220px;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      td.memo-col {
        max-width: 200px;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      tbody tr.drill-row {
        cursor: pointer;
      }

      tbody tr.drill-row:hover td {
        background: var(--_te-bg-hover);
      }

      tbody tr:last-child td {
        border-bottom: none;
      }

      .grand-total-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 10px 14px;
        background: var(--_te-bg-subtle);
        border: 1px solid var(--_te-border-strong);
        border-radius: var(--_te-radius-md);
        font-size: 13px;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
      }

      .empty-card {
        padding: 28px 16px;
        text-align: center;
        color: var(--_te-text-muted);
        background: var(--_te-bg-surface);
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-md);
        font-size: 13px;
      }

      .group-by-label {
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }

      .muted-label,
      .toolbar-summary {
        color: var(--_te-text-muted);
      }

      .group-count {
        font-weight: 400;
        color: var(--_te-text-muted);
      }

      .running-bal-cell {
        font-weight: 600;
      }

      @media print {
        .toolbar {
          display: none !important;
        }
        .group-card {
          break-inside: avoid;
        }
      }
    `,
  ];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ attribute: false })
  public filter: TransactionFilterSpec = {};

  @property({ type: String })
  public groupBy: TransactionReportGroupBy = 'account';

  @property({ type: String })
  public detailLevel: ReportDetailLevel = 'all';

  @property({ type: Boolean })
  public hideTransactions = false;

  public buildCsv(): string {
    const report = computeItemizedTransactionReport(this.ledgerState, this.filter, {
      groupBy: this.groupBy,
    });
    return exportItemizedTransactionReportCsv(report, this.ledgerState);
  }

  private emitJump(row: FilteredTransactionHit): void {
    this.dispatchEvent(
      new CustomEvent('jump-to-transaction', {
        detail: {
          accountId: row.primaryAccountId,
          transactionId: row.transactionId,
          splitId: row.primarySplitId,
        },
        bubbles: true,
        composed: true,
      }),
    );
  }

  protected render() {
    if (!this.ledgerState) return nothing;
    const report = computeItemizedTransactionReport(this.ledgerState, this.filter, {
      groupBy: this.groupBy,
    });
    const baseCcy = report.baseCurrencyId;
    const showRows =
      !this.hideTransactions && this.detailLevel !== 'groups' && this.detailLevel !== 'total';

    return html`
      <div class="toolbar">
        <div class="toolbar-group">
          <label class="group-by-label">
            <span class="muted-label">Group by:</span>
            <select
              class="te-input"
              data-testid="tx-report-group-by"
              .value=${this.groupBy}
              @change=${(e: Event) => {
                this.dispatchEvent(
                  new CustomEvent('group-by-change', {
                    detail: {
                      groupBy: (e.currentTarget as HTMLSelectElement)
                        .value as TransactionReportGroupBy,
                    },
                    bubbles: true,
                    composed: true,
                  }),
                );
              }}
            >
              <option value="account">Account</option>
              <option value="category">Category</option>
              <option value="payee">Payee</option>
              <option value="tag">Tag</option>
              <option value="month">Month</option>
              <option value="reconcile-state">Reconcile State</option>
              <option value="none">None (Flat)</option>
            </select>
          </label>
          ${
            report.showRunningBalance
              ? html`<span class="te-badge te-badge-ok" data-testid="tx-report-running-bal-badge">
                  Running Balance
                </span>`
              : nothing
          }
        </div>
        <div class="toolbar-group">
          <span class="toolbar-summary">
            <strong>${report.totalRowCount}</strong>
            ${report.totalRowCount === 1 ? 'transaction' : 'transactions'} across
            <strong>${report.groups.length}</strong>
            ${report.groups.length === 1 ? 'group' : 'groups'}
          </span>
        </div>
      </div>

      ${
        report.groups.length === 0
          ? html`<div class="empty-card">
              No transactions match the current date range and filter criteria.
            </div>`
          : report.groups.map(
              (group) => html`
                <section class="group-card" data-testid="tx-report-group">
                  <header class="group-head">
                    <span class="group-title">
                      ${group.groupLabel}
                      <span class="group-count"> (${group.rows.length}) </span>
                    </span>
                    <div class="group-meta">
                      <span>
                        Subtotal:
                        <strong
                          class=${
                            group.subtotalBase.num < 0n
                              ? 'te-neg'
                              : group.subtotalBase.num > 0n
                                ? 'te-pos'
                                : ''
                          }
                        >
                          ${formatCommodityMoney(this.ledgerState, baseCcy, group.subtotalBase)}
                        </strong>
                      </span>
                    </div>
                  </header>

                  ${
                    showRows
                      ? html`
                          <div class="table-scroll">
                            <table>
                              <thead>
                                <tr>
                                  <th>Date</th>
                                  <th>Num</th>
                                  ${this.groupBy !== 'account' ? html`<th>Account</th>` : nothing}
                                  <th>Payee</th>
                                  <th>Category / Transfer</th>
                                  <th>Memo</th>
                                  <th>State</th>
                                  <th class="num">Amount</th>
                                  ${
                                    report.showRunningBalance
                                      ? html`<th class="num">Balance</th>`
                                      : nothing
                                  }
                                </tr>
                              </thead>
                              <tbody>
                                ${group.rows.map((row) => {
                                  const stateBadge =
                                    row.reconcileState === 'reconciled'
                                      ? 'R'
                                      : row.reconcileState === 'cleared'
                                        ? 'C'
                                        : row.reconcileState === 'frozen'
                                          ? 'F'
                                          : '';
                                  const amtClass =
                                    row.baseAmount.num > 0n
                                      ? 'te-pos'
                                      : row.baseAmount.num < 0n
                                        ? 'te-neg'
                                        : '';
                                  return html`
                                    <tr
                                      class="drill-row"
                                      data-testid="tx-report-row"
                                      title="Click to jump to this transaction in its ledger"
                                      @click=${() => this.emitJump(row)}
                                    >
                                      <td class="te-num">${row.postDate}</td>
                                      <td class="te-num">${row.number}</td>
                                      ${
                                        this.groupBy !== 'account'
                                          ? html`<td>${row.primaryAccountPath}</td>`
                                          : nothing
                                      }
                                      <td>${row.payeeName || '—'}</td>
                                      <td class="counter-col" title=${row.counterLabel}>
                                        ${row.counterLabel}
                                      </td>
                                      <td class="memo-col" title=${row.memo}>${row.memo}</td>
                                      <td>${stateBadge}</td>
                                      <td class="num ${amtClass}">
                                        ${formatCommodityMoney(this.ledgerState, baseCcy, row.baseAmount)}
                                      </td>
                                      ${
                                        report.showRunningBalance
                                          ? html`<td class="num running-bal-cell">
                                              ${
                                                row.runningBalance !== undefined
                                                  ? formatCommodityMoney(
                                                      this.ledgerState,
                                                      row.currencyId,
                                                      row.runningBalance,
                                                    )
                                                  : '—'
                                              }
                                            </td>`
                                          : nothing
                                      }
                                    </tr>
                                  `;
                                })}
                              </tbody>
                            </table>
                          </div>
                        `
                      : nothing
                  }
                </section>
              `,
            )
      }

      <div class="grand-total-bar" data-testid="tx-report-grand-total">
        <span>Grand Total (${report.totalRowCount} transactions)</span>
        <span
          class=${
            report.grandTotalBase.num < 0n
              ? 'te-neg'
              : report.grandTotalBase.num > 0n
                ? 'te-pos'
                : ''
          }
        >
          ${formatCommodityMoney(this.ledgerState, baseCcy, report.grandTotalBase)}
        </span>
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-transaction-report': TeTransactionReport;
  }
}
