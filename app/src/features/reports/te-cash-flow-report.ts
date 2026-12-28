// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Liquidity-Only Cash Flow Report view (`<te-cash-flow-report>`) summarizing external
 * inflows, outflows, and net cash flow across liquid accounts (`checking`, `savings`,
 * `cash`, `money-market`, `credit-card`) while excluding internal liquid-account transfers.
 */

import {
  computeLiquidityCashFlowReport,
  formatCommodityMoney,
  type CashFlowGroup,
  type CashFlowRow,
  type IsoDate,
  type LedgerState,
  type ReconcileState,
  type TransactionFilterSpec,
} from '@twinentry/core';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, html, nothing, type TemplateResult } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { teQueryReportCss } from './te-query-report.css.js';

function reconcileBadge(state: ReconcileState): string {
  if (state === 'reconciled') return 'R';
  if (state === 'cleared') return 'C';
  if (state === 'frozen') return 'F';
  return '';
}

/**
 * Liquidity-Only Cash Flow report panel (`<te-cash-flow-report>`).
 *
 * @fires open-account-ledger - Emitted with `{ accountId, transactionId, splitId }` when clicking a row.
 */
@customElement('te-cash-flow-report')
export class TeCashFlowReport extends LitElement {
  static styles = [teTokensCss, ...teQueryReportCss];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ type: String })
  public startDate: IsoDate = '';

  @property({ type: String })
  public endDate: IsoDate = '';

  @property({ attribute: false })
  public filter?: TransactionFilterSpec;

  private openRowLedger(row: CashFlowRow): void {
    const targetAccountId = row.liquidAccountId;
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

  private renderGroupCard(grp: CashFlowGroup, baseCcy: string): TemplateResult {
    const amtClass = grp.direction === 'inflow' ? 'te-pos' : 'te-neg';
    return html`
      <section class="group-card" data-testid="cash-flow-group-${grp.groupKey}">
        <header class="group-head">
          <span class="group-title">
            ${grp.groupLabel}
            <span class="group-count">(${grp.rows.length})</span>
          </span>
          <span class="group-sub">
            Subtotal:
            <strong class=${amtClass}>
              ${formatCommodityMoney(this.ledgerState, baseCcy, grp.signedTotalBase)}
            </strong>
          </span>
        </header>
        <div class="table-scroll" tabindex="0" role="region" aria-label=${grp.groupLabel}>
          <table>
            <thead>
              <tr>
                <th scope="col">Date</th>
                <th scope="col">Num</th>
                <th scope="col">Liquid Account</th>
                <th scope="col">Payee</th>
                <th scope="col">Memo</th>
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
                    data-testid="cash-flow-row"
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
                    <td class="ellipsis-col" title=${row.liquidAccountPath}>
                      ${row.liquidAccountPath}
                    </td>
                    <td>${row.payeeName || '—'}</td>
                    <td class="ellipsis-col" title=${row.memo}>${row.memo}</td>
                    <td>${reconcileBadge(row.reconcileState)}</td>
                    <td class="te-num ${amtClass}">
                      ${formatCommodityMoney(this.ledgerState, baseCcy, row.signedBaseAmount)}
                    </td>
                  </tr>
                `,
              )}
            </tbody>
          </table>
        </div>
      </section>
    `;
  }

  protected render() {
    if (!this.ledgerState) return nothing;
    const report = computeLiquidityCashFlowReport(
      this.ledgerState,
      this.startDate,
      this.endDate,
      this.filter,
    );
    const baseCcy = report.baseCurrencyId;
    const netCls =
      report.netCashFlow.num > 0n ? 'te-pos' : report.netCashFlow.num < 0n ? 'te-neg' : '';

    return html`
      <div class="kpi-row" data-testid="cash-flow-kpis">
        <div class="kpi-card">
          <div class="kpi-label">Total Inflows (${baseCcy})</div>
          <div class="kpi-value te-pos" data-testid="cash-flow-kpi-inflows">
            ${formatCommodityMoney(this.ledgerState, baseCcy, report.inflows)}
          </div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Total Outflows (${baseCcy})</div>
          <div class="kpi-value te-neg" data-testid="cash-flow-kpi-outflows">
            ${formatCommodityMoney(this.ledgerState, baseCcy, report.outflows)}
          </div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Net Cash Flow (${baseCcy})</div>
          <div class="kpi-value ${netCls}" data-testid="cash-flow-kpi-net">
            ${formatCommodityMoney(this.ledgerState, baseCcy, report.netCashFlow)}
          </div>
        </div>
      </div>

      <div class="toolbar">
        <div class="toolbar-group muted-label">
          <span>
            <strong>${report.startDate} → ${report.endDate}</strong> ·
            <strong>${report.transactionCount}</strong>
            external liquidity ${report.transactionCount === 1 ? 'transaction' : 'transactions'}
          </span>
        </div>
        <div class="toolbar-group muted-label" data-testid="cash-flow-excluded-count">
          <span>
            Excluded <strong>${report.excludedInternalTransferCount}</strong> internal
            liquid-account ${report.excludedInternalTransferCount === 1 ? 'transfer' : 'transfers'}
          </span>
        </div>
      </div>

      ${
        report.liquidAccountIds.length === 0
          ? html`
              <div class="empty-card" data-testid="cash-flow-empty">
                No liquid accounts (checking, savings, cash, money market, or credit card) exist in
                this ledger.
              </div>
            `
          : report.rows.length === 0
            ? html`
                <div class="empty-card" data-testid="cash-flow-empty">
                  No external inflows or outflows match the selected date range and filter criteria.
                </div>
              `
            : html`
                ${
                  report.inflowGroups.length > 0
                    ? html`
                        <h2 class="section-heading" data-testid="cash-flow-inflows-section">
                          Inflows
                          (${formatCommodityMoney(this.ledgerState, baseCcy, report.inflows)})
                        </h2>
                        ${report.inflowGroups.map((grp) => this.renderGroupCard(grp, baseCcy))}
                      `
                    : nothing
                }
                ${
                  report.outflowGroups.length > 0
                    ? html`
                        <h2 class="section-heading" data-testid="cash-flow-outflows-section">
                          Outflows
                          (${formatCommodityMoney(this.ledgerState, baseCcy, report.outflows)})
                        </h2>
                        ${report.outflowGroups.map((grp) => this.renderGroupCard(grp, baseCcy))}
                      `
                    : nothing
                }
              `
      }
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-cash-flow-report': TeCashFlowReport;
  }
}
