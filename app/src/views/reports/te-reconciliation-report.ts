// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Interactive & Print-Ready Bank / Account Reconciliation Statement Report
 * (`<te-reconciliation-report>`).
 *
 * Presents a classic two-column reconciliation summary proof (Statement Beginning ->
 * Cleared Activity -> Cleared Balance, and Statement Ending -> Uncleared Activity ->
 * Register Ending Balance as of Statement Date) followed by itemized Cleared and
 * Uncleared disbursement/deposit schedules with 1-click ledger drilldown and `@media print`.
 */

import {
  STANDARD_ACCOUNT_IDS,
  absRational,
  accountGroupForType,
  buildAccountHierarchyRows,
  computeAccountReconciliationEntries,
  computeReconciliationReport,
  currencySpecForCommodity,
  formatMoney,
  isCategoryAccountType,
  isNegativeRational,
  quantizeRational,
  smallestFractionForCommodity,
  type CurrencyFormatSpec,
  type IsoDate,
  type LedgerState,
  type ReconciliationReportLineItem,
} from '@twinentry/core';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';

export interface OpenReconciliationReportDetail {
  readonly accountId: string;
  readonly statementDate: IsoDate;
}

@customElement('te-reconciliation-report')
export class TeReconciliationReport extends LitElement {
  static styles = [
    teTokensCss,
    css`
      :host {
        display: flex;
        flex-direction: column;
        gap: 12px;
      }

      .rec-report-toolbar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 8px 12px;
        padding: 10px 12px;
        background: var(--_te-bg-surface);
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-md);
        font-size: 12px;
      }

      .toolbar-group {
        display: inline-flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
      }

      .toolbar-group label {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        color: var(--_te-text-muted);
        font-weight: 600;
      }

      .statement-sheet {
        background: var(--_te-bg-surface);
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-md);
        padding: 20px 24px 24px;
        display: flex;
        flex-direction: column;
        gap: 18px;
      }

      .sheet-header {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-start;
        justify-content: space-between;
        gap: 12px;
        padding-bottom: 12px;
        border-bottom: 2px solid var(--_te-border-strong);
      }

      .inst-name {
        font-size: 12px;
        font-weight: 600;
        color: var(--_te-text-muted);
        margin-bottom: 2px;
      }

      .acct-title {
        margin: 0;
        font-size: 18px;
        font-weight: 700;
      }

      .doc-meta {
        text-align: right;
      }

      .doc-title {
        font-size: 16px;
        font-weight: 700;
      }

      .doc-sub {
        font-size: 12px;
        color: var(--_te-text-muted);
        margin-top: 2px;
      }

      .summary-box {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 18px 28px;
        padding: 14px 18px;
        border: 1px solid var(--_te-border-strong);
        border-radius: var(--_te-radius-sm);
        background: color-mix(in srgb, var(--_te-bg-subtle) 45%, var(--_te-bg-surface));
        break-inside: avoid;
      }

      @media (max-width: 760px) {
        .summary-box {
          grid-template-columns: 1fr;
        }
      }

      .summary-col {
        display: flex;
        flex-direction: column;
        gap: 6px;
        font-size: 12.5px;
      }

      .sum-row {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: 12px;
      }

      .sum-row.indent {
        padding-inline-start: 14px;
        color: var(--_te-text-muted);
        font-size: 12px;
      }

      .sum-row.section-lbl {
        margin-top: 6px;
        font-weight: 700;
      }

      .sum-row.subtotal {
        padding-top: 4px;
        border-top: 1px solid var(--_te-border);
        font-weight: 600;
      }

      .sum-row.grand {
        margin-top: 4px;
        padding-top: 6px;
        padding-bottom: 3px;
        border-top: 1px solid var(--_te-border-strong);
        border-bottom: 3px double var(--_te-border-strong);
        font-weight: 700;
        font-size: 13px;
      }

      .section-block {
        display: flex;
        flex-direction: column;
        gap: 6px;
      }

      .section-heading {
        margin: 0;
        font-size: 13px;
        font-weight: 700;
        display: flex;
        align-items: center;
        justify-content: space-between;
      }

      .table-wrap {
        overflow-x: auto;
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-sm);
      }

      table {
        width: 100%;
        border-collapse: collapse;
        font-size: 12px;
      }

      thead th {
        padding: 6px 10px;
        text-align: left;
        font-weight: 600;
        color: var(--_te-text-muted);
        background: var(--_te-bg-subtle);
        border-bottom: 1px solid var(--_te-border-strong);
        white-space: nowrap;
      }

      thead th.te-num,
      tbody td.te-num,
      tfoot td.te-num {
        text-align: right;
      }

      tbody td {
        padding: 6px 10px;
        border-bottom: 1px solid var(--_te-border);
        vertical-align: middle;
      }

      tbody tr.drill-row {
        cursor: pointer;
      }

      tbody tr.drill-row:hover td {
        background: var(--_te-bg-hover);
      }

      tbody tr.drill-row:focus-visible {
        outline: 2px solid var(--_te-accent);
        outline-offset: -2px;
      }

      tfoot td {
        padding: 7px 10px;
        font-weight: 700;
        background: color-mix(in srgb, var(--_te-bg-subtle) 50%, var(--_te-bg-surface));
        border-top: 1px solid var(--_te-border-strong);
      }

      .empty-sec {
        padding: 8px 12px;
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-sm);
        font-size: 12px;
        color: var(--_te-text-muted);
        display: flex;
        justify-content: space-between;
      }

      .empty-card {
        padding: 28px 18px;
        text-align: center;
        color: var(--_te-text-muted);
        background: var(--_te-bg-surface);
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-md);
        font-size: 13px;
      }

      @media print {
        :host,
        .statement-sheet,
        .section-block {
          display: block !important;
          color-scheme: light;
          color: #0f172a;
          background: #ffffff;
        }
        .rec-report-toolbar {
          display: none !important;
        }
        .statement-sheet {
          border: none;
          padding: 0;
        }
        .sheet-header,
        .summary-box,
        .section-block,
        .empty-sec {
          margin-bottom: 14px;
        }
        .section-heading {
          break-after: avoid;
          margin-bottom: 6px;
        }
        .table-wrap {
          overflow: visible !important;
        }
        thead {
          display: table-header-group;
        }
        tfoot {
          display: table-row-group;
        }
        tr {
          break-inside: avoid;
        }
      }
    `,
  ];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ type: String })
  public initialAccountId = '';

  @property({ type: String })
  public initialStatementDate: IsoDate = '';

  @property({ type: Number })
  public targetSeq = 0;

  @state()
  private selectedAccountId = '';

  @state()
  private selectedStatementDate: IsoDate = '';

  protected willUpdate(changed: PropertyValues): void {
    if (!this.ledgerState) return;

    if (
      (changed.has('targetSeq') ||
        changed.has('initialAccountId') ||
        changed.has('initialStatementDate')) &&
      this.initialAccountId &&
      this.ledgerState.accounts[this.initialAccountId]
    ) {
      this.selectedAccountId = this.initialAccountId;
      if (this.initialStatementDate) {
        this.selectedStatementDate = this.initialStatementDate;
      } else {
        this.pickDefaultStatementForAccount(this.initialAccountId);
      }
      return;
    }

    if (!this.selectedAccountId || !this.ledgerState.accounts[this.selectedAccountId]) {
      const reconcilable = this.getReconcilableAccounts();
      const withHistory = reconcilable.find(
        (a) => this.getDatedStatementsForAccount(a.id).length > 0
      );
      const picked = withHistory?.id ?? reconcilable[0]?.id ?? '';
      this.selectedAccountId = picked;
      this.pickDefaultStatementForAccount(picked);
      return;
    }

    if (changed.has('ledgerState') && this.selectedAccountId) {
      const validDates = this.getDatedStatementsForAccount(this.selectedAccountId);
      if (!validDates.includes(this.selectedStatementDate)) {
        this.selectedStatementDate = validDates[0] ?? '';
      }
    }
  }

  private getReconcilableAccounts() {
    return buildAccountHierarchyRows(this.ledgerState, {
      rootIds: [
        STANDARD_ACCOUNT_IDS.asset,
        STANDARD_ACCOUNT_IDS.liability,
        STANDARD_ACCOUNT_IDS.equity,
      ],
      includeRootNodes: false,
      includeClosed: true,
      filterAccount: (a) =>
        !isCategoryAccountType(a.type) && a.type !== 'investment' && a.type !== 'stock',
    }).map((n) => n.account);
  }

  private getDatedStatementsForAccount(accountId: string): IsoDate[] {
    if (!accountId) return [];
    return computeAccountReconciliationEntries(this.ledgerState, accountId)
      .map((e) => e.statementDate)
      .filter((d): d is IsoDate => Boolean(d));
  }

  private pickDefaultStatementForAccount(accountId: string): void {
    const dates = this.getDatedStatementsForAccount(accountId);
    this.selectedStatementDate = dates[0] ?? '';
  }

  private stepStatement(delta: -1 | 1): void {
    // dates are newest-first: delta = -1 -> older (index + 1), delta = +1 -> newer (index - 1)
    const dates = this.getDatedStatementsForAccount(this.selectedAccountId);
    const curIdx = dates.indexOf(this.selectedStatementDate);
    if (curIdx < 0) return;
    const nextIdx = curIdx - delta;
    if (nextIdx >= 0 && nextIdx < dates.length) {
      this.selectedStatementDate = dates[nextIdx];
    }
  }

  private emitOpenTransaction(accountId: string, item: ReconciliationReportLineItem): void {
    this.dispatchEvent(
      new CustomEvent('open-account-ledger', {
        detail: {
          accountId,
          transactionId: item.transactionId,
          splitId: item.splitId,
        },
        bubbles: true,
        composed: true,
      })
    );
  }

  private emitViewSplitsInLedger(accountId: string, statementDate: IsoDate): void {
    this.dispatchEvent(
      new CustomEvent('filter-account-reconciliation', {
        detail: {
          accountId,
          filterToken: statementDate,
        },
        bubbles: true,
        composed: true,
      })
    );
  }

  private renderLineItemsSection(params: {
    title: string;
    accountId: string;
    items: readonly ReconciliationReportLineItem[];
    totalMagnitude: string;
    ccySpec: CurrencyFormatSpec;
    sf: number;
    testId: string;
    collapseWhenEmpty?: boolean;
  }) {
    const { title, accountId, items, totalMagnitude, ccySpec, sf, testId } = params;

    if (items.length === 0 && params.collapseWhenEmpty) {
      return html`
        <div class="empty-sec" data-testid=${testId}>
          <strong>${title}</strong>
          <span class="te-num">Total: <strong>${totalMagnitude}</strong></span>
        </div>
      `;
    }

    return html`
      <div class="section-block" data-testid=${testId}>
        <h3 class="section-heading">
          <span>${title} (${items.length})</span>
        </h3>
        ${items.length === 0
          ? html`
              <div class="empty-sec">
                <span>None</span>
                <span class="te-num">Total: <strong>${totalMagnitude}</strong></span>
              </div>
            `
          : html`
              <div class="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th scope="col" style="width:105px">Date</th>
                      <th scope="col" style="width:80px">Number</th>
                      <th scope="col" style="width:26%">Payee</th>
                      <th scope="col">Category / Description</th>
                      <th scope="col" class="te-num" style="width:125px">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${items.map(
                      (item) => html`
                        <tr
                          tabindex="0"
                          class="drill-row"
                          @click=${() => this.emitOpenTransaction(accountId, item)}
                          @keydown=${(e: KeyboardEvent) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              this.emitOpenTransaction(accountId, item);
                            }
                          }}
                        >
                          <td class="te-num">${item.postDate}</td>
                          <td>${item.number || '—'}</td>
                          <td>${item.payeeName || '—'}</td>
                          <td>
                            <span>${item.categoryOrTransferLabel}</span>
                            ${item.memo
                              ? html`<span style="color:var(--_te-text-muted)">
                                  · ${item.memo}
                                </span>`
                              : nothing}
                            ${item.laterReconciledDate
                              ? html`<span
                                  class="te-badge"
                                  style="margin-inline-start:6px"
                                  title="Cleared on a subsequent statement"
                                >
                                  Cleared ${item.laterReconciledDate}
                                </span>`
                              : nothing}
                          </td>
                          <td class="te-num">
                            ${formatMoney(absRational(item.amount), ccySpec, sf)}
                          </td>
                        </tr>
                      `
                    )}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colspan="4">Total ${title}</td>
                      <td class="te-num">${totalMagnitude}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            `}
      </div>
    `;
  }

  protected render() {
    if (!this.ledgerState) return nothing;
    const reconcilableAccounts = this.getReconcilableAccounts();
    const dates = this.getDatedStatementsForAccount(this.selectedAccountId);
    const curDateIdx = dates.indexOf(this.selectedStatementDate);
    const hasOlder = curDateIdx >= 0 && curDateIdx < dates.length - 1;
    const hasNewer = curDateIdx > 0;

    const report =
      this.selectedAccountId && this.selectedStatementDate
        ? computeReconciliationReport(
            this.ledgerState,
            this.selectedAccountId,
            this.selectedStatementDate
          )
        : null;

    const acct = this.ledgerState.accounts[this.selectedAccountId];
    const isLiability = acct ? accountGroupForType(acct.type) === 'liability' : false;
    const outflowLabel = isLiability
      ? 'Charges & Debits'
      : 'Payments & Disbursements';
    const inflowLabel = isLiability ? 'Payments & Credits' : 'Deposits & Receipts';

    return html`
      <div class="rec-report-toolbar">
        <div class="toolbar-group">
          <label>
            Account:
            <select
              class="te-select"
              data-testid="rec-report-account-select"
              .value=${this.selectedAccountId}
              @change=${(e: Event) => {
                const nextId = (e.currentTarget as HTMLSelectElement).value;
                this.selectedAccountId = nextId;
                this.pickDefaultStatementForAccount(nextId);
              }}
            >
              ${reconcilableAccounts.map((a) => {
                const count = this.getDatedStatementsForAccount(a.id).length;
                return html`
                  <option value=${a.id} ?selected=${a.id === this.selectedAccountId}>
                    ${a.name} (${a.currencyId})${count > 0 ? ` · ${count}` : ''}
                  </option>
                `;
              })}
            </select>
          </label>

          <label>
            Statement:
            <button
              type="button"
              class="te-btn te-btn-sm"
              aria-label="Older statement"
              title="Older statement"
              ?disabled=${!hasOlder}
              @click=${() => this.stepStatement(-1)}
            >
              ‹
            </button>
            <select
              class="te-select"
              aria-label="Statement date"
              data-testid="rec-report-statement-select"
              ?disabled=${dates.length === 0}
              .value=${this.selectedStatementDate}
              @change=${(e: Event) => {
                this.selectedStatementDate = (
                  e.currentTarget as HTMLSelectElement
                ).value;
              }}
            >
              ${dates.length === 0
                ? html`<option value="">No statements reconciled</option>`
                : dates.map(
                    (d) => html`
                      <option value=${d} ?selected=${d === this.selectedStatementDate}>
                        ${d}
                      </option>
                    `
                  )}
            </select>
            <button
              type="button"
              class="te-btn te-btn-sm"
              aria-label="Newer statement"
              title="Newer statement"
              ?disabled=${!hasNewer}
              @click=${() => this.stepStatement(1)}
            >
              ›
            </button>
          </label>
        </div>

        <div class="toolbar-group">
          ${report
            ? html`
                <button
                  type="button"
                  class="te-btn te-btn-sm"
                  data-testid="rec-report-view-ledger-btn"
                  @click=${() =>
                    this.emitViewSplitsInLedger(report.accountId, report.statementDate)}
                >
                  View Splits in Ledger
                </button>
                <button
                  type="button"
                  class="te-btn te-btn-primary te-btn-sm"
                  data-testid="rec-report-print-btn"
                  @click=${() => window.print()}
                >
                  Print / Save PDF
                </button>
              `
            : nothing}
        </div>
      </div>

      ${!report
        ? html`
            <div class="empty-card" data-testid="rec-report-empty">
              No completed statement reconciliations found for
              <strong>${acct?.name ?? 'this account'}</strong>. Reconcile a statement in
              <strong>Ledgers → Reconcile…</strong> to generate a statement reconciliation
              report.
            </div>
          `
        : this.renderSheet(report, outflowLabel, inflowLabel)}
    `;
  }

  private renderSheet(
    report: NonNullable<ReturnType<typeof computeReconciliationReport>>,
    outflowLabel: string,
    inflowLabel: string
  ) {
    const ccySpec = currencySpecForCommodity(this.ledgerState, report.currencyId);
    const sf = smallestFractionForCommodity(this.ledgerState, report.currencyId);
    const isBalanced = quantizeRational(report.discrepancy, sf).num === 0n;

    return html`
      <article class="statement-sheet" data-testid="reconciliation-report-sheet">
        <header class="sheet-header">
          <div>
            ${report.institutionName
              ? html`<div class="inst-name">${report.institutionName}</div>`
              : nothing}
            <h2 class="acct-title">
              ${report.accountName}${report.accountNumber
                ? ` · ${report.accountNumber}`
                : ''}
            </h2>
          </div>

          <div class="doc-meta">
            <div class="doc-title">Account Reconciliation</div>
            <div class="doc-sub">
              Statement Date: <strong>${report.statementDate}</strong>
              ·
              <span class="te-badge ${isBalanced ? 'te-badge-ok' : 'te-badge-danger'}">
                ${isBalanced
                  ? 'Balanced ✓'
                  : `Discrepancy: ${formatMoney(report.discrepancy, ccySpec, sf)}`}
              </span>
            </div>
          </div>
        </header>

        <section class="summary-box" aria-label="Reconciliation summary">
          <div class="summary-col">
            <div class="sum-row" style="font-weight:700">
              <span>
                Statement Beginning Balance${report.previousStatementDate
                  ? ` (${report.previousStatementDate})`
                  : ''}
              </span>
              <span class="te-num" data-testid="rec-report-beginning-bal">
                ${formatMoney(report.statementBeginningBalance, ccySpec, sf)}
              </span>
            </div>

            <div class="sum-row section-lbl">
              <span>Cleared Transactions</span>
            </div>
            <div class="sum-row indent">
              <span>${outflowLabel} (${report.clearedDisbursements.length})</span>
              <span class="te-num">
                ${formatMoney(report.totalClearedDisbursements, ccySpec, sf)}
              </span>
            </div>
            <div class="sum-row indent">
              <span>${inflowLabel} (${report.clearedDeposits.length})</span>
              <span class="te-num">
                ${formatMoney(report.totalClearedDeposits, ccySpec, sf)}
              </span>
            </div>

            <div class="sum-row subtotal">
              <span>Total Cleared Transactions</span>
              <span class="te-num">
                ${formatMoney(report.netClearedChange, ccySpec, sf)}
              </span>
            </div>

            <div class="sum-row grand">
              <span>Cleared Balance</span>
              <span class="te-num" data-testid="rec-report-cleared-bal">
                ${formatMoney(report.computedClearedBalance, ccySpec, sf)}
              </span>
            </div>
          </div>

          <div class="summary-col">
            <div class="sum-row" style="font-weight:700">
              <span>Statement Ending Balance</span>
              <span class="te-num" data-testid="rec-report-ending-bal">
                ${formatMoney(report.statementEndingBalance, ccySpec, sf)}
              </span>
            </div>

            <div class="sum-row section-lbl">
              <span>Uncleared Transactions (as of ${report.statementDate})</span>
            </div>
            <div class="sum-row indent">
              <span>${outflowLabel} (${report.unclearedDisbursements.length})</span>
              <span class="te-num">
                ${formatMoney(report.totalUnclearedDisbursements, ccySpec, sf)}
              </span>
            </div>
            <div class="sum-row indent">
              <span>${inflowLabel} (${report.unclearedDeposits.length})</span>
              <span class="te-num">
                ${formatMoney(report.totalUnclearedDeposits, ccySpec, sf)}
              </span>
            </div>

            <div class="sum-row subtotal">
              <span>Total Uncleared Transactions</span>
              <span class="te-num">
                ${formatMoney(report.totalUncleared, ccySpec, sf)}
              </span>
            </div>

            <div class="sum-row grand">
              <span>Register Ending Balance</span>
              <span
                class="te-num ${isNegativeRational(report.registerEndingBalance)
                  ? 'te-neg'
                  : ''}"
                data-testid="rec-report-register-bal"
              >
                ${formatMoney(report.registerEndingBalance, ccySpec, sf)}
              </span>
            </div>
          </div>
        </section>

        ${this.renderLineItemsSection({
          title: `Cleared ${outflowLabel}`,
          accountId: report.accountId,
          items: report.clearedDisbursements,
          totalMagnitude: formatMoney(
            absRational(report.totalClearedDisbursements),
            ccySpec,
            sf
          ),
          ccySpec,
          sf,
          testId: 'rec-report-cleared-disbursements',
        })}

        ${this.renderLineItemsSection({
          title: `Cleared ${inflowLabel}`,
          accountId: report.accountId,
          items: report.clearedDeposits,
          totalMagnitude: formatMoney(
            absRational(report.totalClearedDeposits),
            ccySpec,
            sf
          ),
          ccySpec,
          sf,
          testId: 'rec-report-cleared-deposits',
        })}

        ${this.renderLineItemsSection({
          title: `Uncleared ${outflowLabel}`,
          accountId: report.accountId,
          items: report.unclearedDisbursements,
          totalMagnitude: formatMoney(
            absRational(report.totalUnclearedDisbursements),
            ccySpec,
            sf
          ),
          ccySpec,
          sf,
          testId: 'rec-report-uncleared-disbursements',
          collapseWhenEmpty: true,
        })}

        ${this.renderLineItemsSection({
          title: `Uncleared ${inflowLabel}`,
          accountId: report.accountId,
          items: report.unclearedDeposits,
          totalMagnitude: formatMoney(
            absRational(report.totalUnclearedDeposits),
            ccySpec,
            sf
          ),
          ccySpec,
          sf,
          testId: 'rec-report-uncleared-deposits',
          collapseWhenEmpty: true,
        })}
      </article>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-reconciliation-report': TeReconciliationReport;
  }
}
