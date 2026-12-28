// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Tax Transactions Report view (`<te-tax-transactions-report>`) displaying splits
 * touching `taxRelated === true` categories/accounts grouped by Category or Payee
 * with exact `Rational` subtotals, Income/Expense/Net totals in `baseCurrencyId`,
 * empty-state guidance, and click-to-drilldown into Ledgers.
 */

import {
  computeTaxTransactionsReport,
  formatCommodityMoney,
  type IsoDate,
  type LedgerState,
  type ReconcileState,
  type TaxReportGroupBy,
  type TaxTransactionRow,
  type TransactionFilterSpec,
  type TransactionReportGroupBy,
} from '@twinentry/core';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, html, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { teQueryReportCss } from './te-query-report.css.js';

function reconcileBadge(state: ReconcileState): string {
  if (state === 'reconciled') return 'R';
  if (state === 'cleared') return 'C';
  if (state === 'frozen') return 'F';
  return '';
}

function amountColorClass(num: bigint): string {
  if (num > 0n) return 'te-pos';
  if (num < 0n) return 'te-neg';
  return '';
}

/**
 * Tax Transactions report panel (`<te-tax-transactions-report>`).
 *
 * @fires group-by-change - Emitted with `{ groupBy }` when toggling between Category and Payee.
 * @fires open-account-ledger - Emitted with `{ accountId, transactionId, splitId }` when clicking a row.
 */
@customElement('te-tax-transactions-report')
export class TeTaxTransactionsReport extends LitElement {
  static styles = [teTokensCss, ...teQueryReportCss];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ type: String })
  public startDate: IsoDate = '';

  @property({ type: String })
  public endDate: IsoDate = '';

  @property({ type: String })
  public groupBy: TaxReportGroupBy | TransactionReportGroupBy = 'category';

  @property({ attribute: false })
  public filter?: TransactionFilterSpec;

  private setGroupBy(next: TaxReportGroupBy): void {
    this.dispatchEvent(
      new CustomEvent<{ groupBy: TaxReportGroupBy }>('group-by-change', {
        detail: { groupBy: next },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private openRowLedger(row: TaxTransactionRow): void {
    const targetAccountId = row.counterAccountId || row.accountId;
    const tx = this.ledgerState.transactions[row.transactionId];
    const targetSplitId =
      tx?.splits.find((s) => s.accountId === targetAccountId)?.id ?? row.splitId;
    this.dispatchEvent(
      new CustomEvent<{ accountId: string; transactionId: string; splitId: string }>(
        'open-account-ledger',
        {
          detail: {
            accountId: targetAccountId,
            transactionId: row.transactionId,
            splitId: targetSplitId,
          },
          bubbles: true,
          composed: true,
        },
      ),
    );
  }

  protected render() {
    if (!this.ledgerState) return nothing;
    const activeGroupBy: TaxReportGroupBy = this.groupBy === 'payee' ? 'payee' : 'category';
    const report = computeTaxTransactionsReport(this.ledgerState, this.startDate, this.endDate, {
      groupBy: activeGroupBy,
      filter: this.filter,
    });
    const baseCcy = report.baseCurrencyId;

    return html`
      <div class="toolbar">
        <div class="toolbar-group">
          <span class="muted-label">Group by:</span>
          <div class="toggle-group" role="group" aria-label="Group tax transactions by">
            <button
              type="button"
              class="te-btn te-btn-sm ${activeGroupBy === 'category' ? 'te-btn-primary' : ''}"
              data-testid="tax-report-group-category"
              aria-pressed=${activeGroupBy === 'category' ? 'true' : 'false'}
              @click=${() => this.setGroupBy('category')}
            >
              Category
            </button>
            <button
              type="button"
              class="te-btn te-btn-sm ${activeGroupBy === 'payee' ? 'te-btn-primary' : ''}"
              data-testid="tax-report-group-payee"
              aria-pressed=${activeGroupBy === 'payee' ? 'true' : 'false'}
              @click=${() => this.setGroupBy('payee')}
            >
              Payee
            </button>
          </div>
        </div>
        <div class="toolbar-group muted-label">
          <span>
            <strong>${report.transactionCount}</strong>
            ${report.transactionCount === 1 ? 'transaction' : 'transactions'} ·
            <strong>${report.taxAccountIds.length}</strong>
            tax-flagged ${report.taxAccountIds.length === 1 ? 'category' : 'categories'} · Base:
            <strong>${baseCcy}</strong>
          </span>
        </div>
      </div>

      ${
        report.taxAccountIds.length === 0
          ? html`
              <div class="empty-card" data-testid="tax-report-empty-no-categories">
                <strong>No categories are flagged as Tax-related yet.</strong>
                <p>
                  Open <strong>Categories</strong>, edit an income or expense category, and check
                  <strong>Tax-related (Tax=Yes)</strong> to include its transactions in this report.
                </p>
              </div>
            `
          : report.groups.length === 0
            ? html`
                <div class="empty-card" data-testid="tax-report-empty">
                  No tax-related transactions match the current date range and filter criteria.
                </div>
              `
            : html`
                <div class="kpi-row" data-testid="tax-report-kpis">
                  <div class="kpi-card">
                    <div class="kpi-label">Taxable Income (${baseCcy})</div>
                    <div class="kpi-value te-pos" data-testid="tax-report-kpi-income">
                      ${formatCommodityMoney(this.ledgerState, baseCcy, report.totalIncomeBase)}
                    </div>
                  </div>
                  <div class="kpi-card">
                    <div class="kpi-label">Tax Expenses (${baseCcy})</div>
                    <div class="kpi-value te-neg" data-testid="tax-report-kpi-expense">
                      ${formatCommodityMoney(this.ledgerState, baseCcy, report.totalExpenseBase)}
                    </div>
                  </div>
                  <div class="kpi-card">
                    <div class="kpi-label">Net Tax Total (${baseCcy})</div>
                    <div
                      class="kpi-value ${amountColorClass(report.grandTotalBase.num)}"
                      data-testid="tax-report-kpi-net"
                    >
                      ${formatCommodityMoney(this.ledgerState, baseCcy, report.grandTotalBase)}
                    </div>
                  </div>
                </div>

                ${report.groups.map(
                  (grp) => html`
                    <section class="group-card" data-testid="tax-report-group-${grp.groupKey}">
                      <header class="group-head">
                        <span class="group-title">
                          ${grp.groupLabel}
                          <span class="group-count">(${grp.rows.length})</span>
                        </span>
                        <span class="group-sub">
                          Subtotal:
                          <strong class=${amountColorClass(grp.subtotalBase.num)}>
                            ${formatCommodityMoney(this.ledgerState, baseCcy, grp.subtotalBase)}
                          </strong>
                        </span>
                      </header>
                      <div
                        class="table-scroll"
                        tabindex="0"
                        role="region"
                        aria-label=${grp.groupLabel}
                      >
                        <table>
                          <thead>
                            <tr>
                              <th scope="col">Date</th>
                              <th scope="col">Num</th>
                              <th scope="col">Tax Category</th>
                              <th scope="col">Payee</th>
                              <th scope="col">Account / Offset</th>
                              <th scope="col">Memo</th>
                              <th scope="col">Tags</th>
                              <th scope="col">State</th>
                              <th scope="col" class="te-num">Amount (${baseCcy})</th>
                            </tr>
                          </thead>
                          <tbody>
                            ${grp.rows.map(
                              (row) => html`
                                <tr
                                  class="drill-row"
                                  tabindex="0"
                                  data-testid="tax-report-row"
                                  title="Click to open transaction in Ledgers"
                                  @click=${() => this.openRowLedger(row)}
                                  @keydown=${(e: KeyboardEvent) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                      e.preventDefault();
                                      this.openRowLedger(row);
                                    }
                                  }}
                                >
                                  <td class="te-num">${row.postDate}</td>
                                  <td class="te-num">${row.number}</td>
                                  <td class="ellipsis-col" title=${row.accountPath}>
                                    ${row.accountPath}
                                  </td>
                                  <td>${row.payeeName || '—'}</td>
                                  <td class="ellipsis-col" title=${row.counterLabel}>
                                    ${row.counterLabel}
                                  </td>
                                  <td class="ellipsis-col" title=${row.memo}>${row.memo}</td>
                                  <td class="ellipsis-col">${row.tagNames.join(', ')}</td>
                                  <td>${reconcileBadge(row.reconcileState)}</td>
                                  <td class="te-num ${amountColorClass(row.baseAmount.num)}">
                                    ${formatCommodityMoney(this.ledgerState, baseCcy, row.baseAmount)}
                                  </td>
                                </tr>
                              `,
                            )}
                          </tbody>
                        </table>
                      </div>
                    </section>
                  `,
                )}

                <div class="grand-total-bar" data-testid="tax-report-grand-total">
                  <span>Net Tax Total (${report.totalRowCount} items)</span>
                  <div class="grand-total-metrics">
                    <span class="te-pos">
                      Income:
                      ${formatCommodityMoney(this.ledgerState, baseCcy, report.totalIncomeBase)}
                    </span>
                    <span class="te-neg">
                      Expense:
                      ${formatCommodityMoney(this.ledgerState, baseCcy, report.totalExpenseBase)}
                    </span>
                    <span class=${amountColorClass(report.grandTotalBase.num)}>
                      Net: ${formatCommodityMoney(this.ledgerState, baseCcy, report.grandTotalBase)}
                    </span>
                  </div>
                </div>
              `
      }
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-tax-transactions-report': TeTaxTransactionsReport;
  }
}
