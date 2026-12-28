// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Investment Holdings & IRR Report view (`<te-investment-performance-report>`) grouped by
 * Investment Account or Security Type, displaying Shares, Starting Value, Net Invested,
 * Dividends/Income, Ending Value, Total Return, Return %, and Annualized IRR (XIRR) %,
 * plus group subtotals, portfolio totals, and click-to-drilldown into holding ledgers.
 */

import {
  computeInvestmentPerformanceReport,
  decimalsForSmallestFraction,
  formatCommodityMoney,
  formatDecimal,
  type InvestmentPerformanceGroupBy,
  type InvestmentPerformanceMetrics,
  type IsoDate,
  type LedgerState,
  type Rational,
  type TransactionFilterSpec,
} from '@twinentry/core';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing, type TemplateResult } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { teQueryReportCss } from './te-query-report.css.js';

function returnClass(val: Rational): string {
  if (val.num > 0n) return 'te-pos';
  if (val.num < 0n) return 'te-neg';
  return '';
}

function formatPctCell(val: Rational | null): string {
  if (val === null) return '—';
  return `${formatDecimal(val, 2)}%`;
}

/**
 * Investment Holdings & Annualized IRR/XIRR report panel (`<te-investment-performance-report>`).
 *
 * @fires investment-group-change - Emitted with `{ groupBy }` when switching between Account and Security Type.
 * @fires open-account-ledger - Emitted with `{ accountId }` when clicking a holding row.
 */
@customElement('te-investment-performance-report')
export class TeInvestmentPerformanceReport extends LitElement {
  static styles = [
    teTokensCss,
    ...teQueryReportCss,
    css`
      thead th {
        line-height: 1.25;
        vertical-align: bottom;
      }

      .th-sub {
        font-weight: 500;
        color: var(--_te-text-muted);
      }

      th,
      td {
        padding: 7px 9px;
      }
    `,
  ];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ type: String })
  public startDate: IsoDate = '';

  @property({ type: String })
  public endDate: IsoDate = '';

  @property({ type: String })
  public groupBy: InvestmentPerformanceGroupBy = 'account';

  @property({ attribute: false })
  public filter?: TransactionFilterSpec;

  private setGroupBy(next: InvestmentPerformanceGroupBy): void {
    this.dispatchEvent(
      new CustomEvent<{ groupBy: InvestmentPerformanceGroupBy }>('investment-group-change', {
        detail: { groupBy: next },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private openHoldingLedger(stockAccountId: string): void {
    this.dispatchEvent(
      new CustomEvent<{ accountId: string }>('open-account-ledger', {
        detail: { accountId: stockAccountId },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private renderMetricCells(m: InvestmentPerformanceMetrics, baseCcy: string): TemplateResult {
    const retCls = returnClass(m.totalReturnBase);
    const pctCls = m.returnPercent !== null ? returnClass(m.returnPercent) : '';
    const irrCls = m.xirrPercent !== null ? returnClass(m.xirrPercent) : '';
    return html`
      <td class="te-num">
        ${formatCommodityMoney(this.ledgerState, baseCcy, m.startingValueBase)}
      </td>
      <td class="te-num">${formatCommodityMoney(this.ledgerState, baseCcy, m.netInvestedBase)}</td>
      <td class="te-num te-pos">
        ${formatCommodityMoney(this.ledgerState, baseCcy, m.dividendsBase)}
      </td>
      <td class="te-num">${formatCommodityMoney(this.ledgerState, baseCcy, m.endingValueBase)}</td>
      <td class="te-num ${retCls}">
        ${formatCommodityMoney(this.ledgerState, baseCcy, m.totalReturnBase)}
      </td>
      <td class="te-num ${pctCls}">${formatPctCell(m.returnPercent)}</td>
      <td class="te-num ${irrCls}">${formatPctCell(m.xirrPercent)}</td>
    `;
  }

  protected render() {
    if (!this.ledgerState) return nothing;
    const activeGroupBy: InvestmentPerformanceGroupBy =
      this.groupBy === 'security-type' ? 'security-type' : 'account';
    const report = computeInvestmentPerformanceReport(
      this.ledgerState,
      this.startDate,
      this.endDate,
      { groupBy: activeGroupBy, filter: this.filter },
    );
    const baseCcy = report.baseCurrencyId;
    const hasUnpriced = report.groups.some((g) => g.rows.some((r) => r.unpriced));

    return html`
      <div class="toolbar">
        <div class="toolbar-group">
          <span class="muted-label">Group by:</span>
          <div class="toggle-group" role="group" aria-label="Group investment holdings by">
            <button
              type="button"
              class="te-btn te-btn-sm ${activeGroupBy === 'account' ? 'te-btn-primary' : ''}"
              data-testid="inv-perf-group-account"
              aria-pressed=${activeGroupBy === 'account' ? 'true' : 'false'}
              @click=${() => this.setGroupBy('account')}
            >
              Investment Account
            </button>
            <button
              type="button"
              class="te-btn te-btn-sm ${activeGroupBy === 'security-type' ? 'te-btn-primary' : ''}"
              data-testid="inv-perf-group-security-type"
              aria-pressed=${activeGroupBy === 'security-type' ? 'true' : 'false'}
              @click=${() => this.setGroupBy('security-type')}
            >
              Security Type
            </button>
          </div>
        </div>
        <div class="toolbar-group muted-label">
          <span>
            <strong>${report.startDate} → ${report.endDate}</strong> · Base Currency:
            <strong>${baseCcy}</strong>
          </span>
        </div>
      </div>

      ${
        report.groups.length === 0
          ? html`
              <div class="empty-card" data-testid="inv-perf-empty">
                No investment holdings or activity match the selected date range and filter
                criteria.
              </div>
            `
          : html`
              <div class="card">
                <div
                  class="table-scroll"
                  tabindex="0"
                  role="region"
                  aria-label="Investment holdings performance and IRR"
                >
                  <table>
                    <thead>
                      <tr>
                        <th scope="col">Security</th>
                        <th scope="col" class="te-num">Shares</th>
                        <th scope="col" class="te-num">
                          Starting Value<br /><span class="th-sub">(${baseCcy})</span>
                        </th>
                        <th scope="col" class="te-num">
                          Net Invested<br /><span class="th-sub">(${baseCcy})</span>
                        </th>
                        <th scope="col" class="te-num">
                          Dividends / Income<br /><span class="th-sub">(${baseCcy})</span>
                        </th>
                        <th scope="col" class="te-num">
                          Ending Value<br /><span class="th-sub">(${baseCcy})</span>
                        </th>
                        <th scope="col" class="te-num">
                          Total Return<br /><span class="th-sub">(${baseCcy})</span>
                        </th>
                        <th scope="col" class="te-num">Return %</th>
                        <th scope="col" class="te-num">
                          Annualized IRR<br /><span class="th-sub">(XIRR) %</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      ${report.groups.map(
                        (grp) => html`
                          <tr class="group-banner-row" data-testid="inv-perf-group-${grp.groupKey}">
                            <th scope="colgroup" colspan="9">
                              ${grp.groupLabel}
                              <span class="group-count">(${grp.rows.length})</span>
                            </th>
                          </tr>
                          ${grp.rows.map((row) => {
                            const sec = this.ledgerState.securities[row.securityId];
                            const shareDec = decimalsForSmallestFraction(
                              sec?.smallestAccountFraction ?? 10000,
                            );
                            return html`
                              <tr
                                class="drill-row"
                                tabindex="0"
                                data-testid="inv-perf-row-${row.stockAccountId}"
                                title="Click to open ${row.symbol} ledger"
                                @click=${() => this.openHoldingLedger(row.stockAccountId)}
                                @keydown=${(e: KeyboardEvent) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    this.openHoldingLedger(row.stockAccountId);
                                  }
                                }}
                              >
                                <td>
                                  <strong>${row.symbol}${row.unpriced ? ' *' : ''}</strong>
                                  <span class="sec-name">${row.name}</span>
                                </td>
                                <td class="te-num">${formatDecimal(row.endingShares, shareDec)}</td>
                                ${this.renderMetricCells(row, baseCcy)}
                              </tr>
                            `;
                          })}
                          <tr class="subtotal-row" data-testid="inv-perf-subtotal-${grp.groupKey}">
                            <th scope="row">Subtotal — ${grp.groupLabel}</th>
                            <td class="te-num">—</td>
                            ${this.renderMetricCells(grp, baseCcy)}
                          </tr>
                        `,
                      )}
                      <tr class="total-row" data-testid="inv-perf-portfolio-total">
                        <th scope="row">Total Portfolio</th>
                        <td class="te-num">—</td>
                        ${this.renderMetricCells(
                          {
                            startingValueBase: report.totalStartingValueBase,
                            netInvestedBase: report.totalNetInvestedBase,
                            dividendsBase: report.totalDividendsBase,
                            endingValueBase: report.totalEndingValueBase,
                            totalReturnBase: report.totalReturnBase,
                            returnPercent: report.totalReturnPercent,
                            xirrPercent: report.totalXirrPercent,
                          },
                          baseCcy,
                        )}
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
              ${
                hasUnpriced
                  ? html`<div class="footnote">
                      * One or more holdings lack a market price on the start or end date and are
                      valued at zero for that boundary.
                    </div>`
                  : nothing
              }
            `
      }
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-investment-performance-report': TeInvestmentPerformanceReport;
  }
}
