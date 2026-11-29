// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Capital Gains & Lot Cost Basis Report (`<te-capital-gains-report>`) under
 * **Reports → Capital Gains**, supporting FIFO vs. Average Cost, Short-Term vs.
 * Long-Term realized totals, Form 8949-style CSV export, and `@media print` PDF output.
 */

import {
  computeInvestmentLots,
  currencySpecForCommodity,
  decimalsForSmallestFraction,
  formatDecimal,
  formatMoney,
  isNegativeRational,
  smallestFractionForCommodity,
  type CostBasisMethod,
  type IsoDate,
  type LedgerState,
} from '@twinentry/core';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';

@customElement('te-capital-gains-report')
export class TeCapitalGainsReport extends LitElement {
  static styles = [
    teTokensCss,
    css`
      :host {
        display: flex;
        flex-direction: column;
        gap: 14px;
      }

      .controls {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 10px 14px;
        background: var(--_te-bg-surface);
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-md);
        font-size: 12px;
      }

      .ctrl-group {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
      }

      .kpi-row {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
        gap: 10px;
      }

      .kpi-card {
        background: var(--_te-bg-surface);
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-md);
        padding: 10px 14px;
      }

      .kpi-lbl {
        font-size: 11px;
        font-weight: 600;
        text-transform: uppercase;
        color: var(--_te-text-muted);
      }

      .kpi-val {
        margin-top: 4px;
        font-size: 17px;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
      }

      .card {
        background: var(--_te-bg-surface);
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-md);
        overflow: hidden;
      }

      .card-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 9px 14px;
        background: var(--_te-bg-subtle);
        border-bottom: 1px solid var(--_te-border);
        font-size: 13px;
        font-weight: 700;
      }

      table {
        width: 100%;
        border-collapse: collapse;
        font-size: 12px;
      }

      th,
      td {
        padding: 7px 12px;
        border-bottom: 1px solid var(--_te-border);
        text-align: left;
      }

      th {
        font-weight: 600;
        color: var(--_te-text-muted);
        background: var(--_te-bg-subtle);
        border-bottom: 1px solid var(--_te-border-strong);
      }

      th.te-num,
      td.te-num {
        text-align: right;
      }

      tr:last-child td {
        border-bottom: none;
      }

      .empty {
        padding: 18px;
        color: var(--_te-text-muted);
        font-size: 12px;
      }

      @media print {
        :host {
          display: block !important;
        }
        .no-print {
          display: none !important;
        }
        .card {
          break-inside: auto;
          overflow: visible !important;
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
  public startDate: IsoDate = '';

  @property({ type: String })
  public endDate: IsoDate = '';

  @state()
  private method: CostBasisMethod = 'fifo';

  @state()
  private investmentAccountId = '';

  private exportCsv(): void {
    const report = computeInvestmentLots(this.ledgerState, {
      method: this.method,
      investmentAccountId: this.investmentAccountId || undefined,
      startDate: this.startDate || undefined,
      endDate: this.endDate || undefined,
      asOfDate: this.endDate || undefined,
    });
    const escapeCsv = (s: string) =>
      /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
    const header = [
      'Symbol',
      'Security',
      'Acquired',
      'Sold',
      'Term',
      'Shares',
      'Proceeds',
      'Cost Basis',
      'Gain/Loss',
      'Currency',
      'Event',
    ];
    const lines = [header.join(',')];
    for (const r of report.realizedGains) {
      const sec = this.ledgerState.securities[r.securityId];
      const shDec = decimalsForSmallestFraction(sec?.smallestAccountFraction ?? 10000);
      lines.push(
        [
          escapeCsv(r.symbol),
          escapeCsv(r.securityName),
          r.acquiredDate,
          r.soldDate,
          r.term,
          formatDecimal(r.sharesSold, shDec, { groupThousands: false }),
          formatDecimal(r.proceeds, 2, { groupThousands: false }),
          formatDecimal(r.costBasis, 2, { groupThousands: false }),
          formatDecimal(r.gainLoss, 2, { groupThousands: false }),
          r.tradingCurrency,
          r.eventKind,
        ].join(',')
      );
    }
    const blob = new Blob([lines.join('\n') + '\n'], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `capital-gains-${this.method}-${this.startDate || 'all'}-${this.endDate || 'now'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  protected render() {
    if (!this.ledgerState) return nothing;

    const invAccounts = Object.values(this.ledgerState.accounts)
      .filter((a) => a.type === 'investment' && !a.closed)
      .sort((a, b) => a.name.localeCompare(b.name));

    const report = computeInvestmentLots(this.ledgerState, {
      method: this.method,
      investmentAccountId: this.investmentAccountId || undefined,
      startDate: this.startDate || undefined,
      endDate: this.endDate || undefined,
      asOfDate: this.endDate || undefined,
    });

    const baseSpec = currencySpecForCommodity(this.ledgerState, report.baseCurrencyId);
    const baseSf = smallestFractionForCommodity(this.ledgerState, report.baseCurrencyId);

    return html`
      <div class="controls no-print" data-testid="capital-gains-controls">
        <div class="ctrl-group">
          <span style="font-weight:600;color:var(--_te-text-muted)">Cost Basis:</span>
          <button
            type="button"
            class="te-btn te-btn-sm ${this.method === 'fifo' ? 'te-btn-primary' : ''}"
            data-testid="cg-method-fifo"
            @click=${() => {
              this.method = 'fifo';
            }}
          >
            FIFO
          </button>
          <button
            type="button"
            class="te-btn te-btn-sm ${this.method === 'average-cost'
              ? 'te-btn-primary'
              : ''}"
            data-testid="cg-method-avg"
            @click=${() => {
              this.method = 'average-cost';
            }}
          >
            Average Cost
          </button>

          <select
            class="te-select"
            aria-label="Filter by investment account"
            .value=${this.investmentAccountId}
            @change=${(e: Event) => {
              this.investmentAccountId = (e.currentTarget as HTMLSelectElement).value;
            }}
          >
            <option value="">All Investment Accounts</option>
            ${invAccounts.map(
              (a) =>
                html`<option value=${a.id} ?selected=${a.id === this.investmentAccountId}>
                  ${a.name}
                </option>`
            )}
          </select>
        </div>

        <div class="ctrl-group">
          <button
            type="button"
            class="te-btn te-btn-sm"
            data-testid="cg-export-csv-btn"
            @click=${this.exportCsv}
          >
            Export CSV
          </button>
          <button
            type="button"
            class="te-btn te-btn-sm"
            @click=${() => window.print()}
          >
            Print / Save PDF
          </button>
        </div>
      </div>

      <div class="kpi-row">
        <div class="kpi-card">
          <div class="kpi-lbl">Short-Term Realized (≤ 1yr)</div>
          <div
            class="kpi-val ${isNegativeRational(report.shortTermGainBase)
              ? 'te-neg'
              : 'te-pos'}"
          >
            ${formatMoney(report.shortTermGainBase, baseSpec, baseSf)}
          </div>
        </div>
        <div class="kpi-card">
          <div class="kpi-lbl">Long-Term Realized (> 1yr)</div>
          <div
            class="kpi-val ${isNegativeRational(report.longTermGainBase)
              ? 'te-neg'
              : 'te-pos'}"
          >
            ${formatMoney(report.longTermGainBase, baseSpec, baseSf)}
          </div>
        </div>
        <div class="kpi-card">
          <div class="kpi-lbl">Total Realized (${report.method.toUpperCase()})</div>
          <div
            class="kpi-val ${isNegativeRational(report.totalRealizedGainBase)
              ? 'te-neg'
              : 'te-pos'}"
          >
            ${formatMoney(report.totalRealizedGainBase, baseSpec, baseSf)}
          </div>
        </div>
        <div class="kpi-card">
          <div class="kpi-lbl">Unrealized Open Lots</div>
          <div
            class="kpi-val ${isNegativeRational(report.totalUnrealizedGainBase)
              ? 'te-neg'
              : 'te-pos'}"
          >
            ${formatMoney(report.totalUnrealizedGainBase, baseSpec, baseSf)}
          </div>
        </div>
      </div>

      <section class="card" data-testid="capital-gains-table">
        <div class="card-head">
          <span>
            Realized Capital Gains & Losses (${report.realizedGains.length})
          </span>
          <span style="font-size:11px;font-weight:500;color:var(--_te-text-muted)">
            ${this.startDate || 'Start'} → ${this.endDate || report.asOfDate}
          </span>
        </div>
        ${report.realizedGains.length === 0
          ? html`<div class="empty">
              No realized sales or excess Return of Capital events in this date range.
            </div>`
          : html`
              <table>
                <thead>
                  <tr>
                    <th scope="col">Security</th>
                    <th scope="col">Acquired</th>
                    <th scope="col">Sold</th>
                    <th scope="col">Term</th>
                    <th scope="col" class="te-num">Shares</th>
                    <th scope="col" class="te-num">Proceeds</th>
                    <th scope="col" class="te-num">Cost Basis</th>
                    <th scope="col" class="te-num">Gain / (Loss)</th>
                  </tr>
                </thead>
                <tbody>
                  ${report.realizedGains.map((r) => {
                    const trSpec = currencySpecForCommodity(
                      this.ledgerState,
                      r.tradingCurrency
                    );
                    const trSf = smallestFractionForCommodity(
                      this.ledgerState,
                      r.tradingCurrency
                    );
                    const sec = this.ledgerState.securities[r.securityId];
                    const shDec = decimalsForSmallestFraction(
                      sec?.smallestAccountFraction ?? 10000
                    );
                    return html`
                      <tr>
                        <td>
                          <strong>${r.symbol}</strong>
                          ${r.eventKind === 'return-of-capital-excess'
                            ? html`<span class="te-badge" style="margin-left:6px">
                                ROC Excess
                              </span>`
                            : nothing}
                          ${r.isZeroBasis
                            ? html`<span
                                class="te-badge te-badge-warn"
                                style="margin-left:4px"
                              >
                                Zero Basis
                              </span>`
                            : nothing}
                        </td>
                        <td class="te-num" style="text-align:left">${r.acquiredDate}</td>
                        <td class="te-num" style="text-align:left">${r.soldDate}</td>
                        <td>
                          <span
                            class="te-badge ${r.term === 'long-term' ? 'te-badge-ok' : ''}"
                          >
                            ${r.term === 'long-term' ? 'Long-Term' : 'Short-Term'}
                          </span>
                        </td>
                        <td class="te-num">${formatDecimal(r.sharesSold, shDec)}</td>
                        <td class="te-num">${formatMoney(r.proceeds, trSpec, trSf)}</td>
                        <td class="te-num">${formatMoney(r.costBasis, trSpec, trSf)}</td>
                        <td
                          class="te-num ${isNegativeRational(r.gainLoss)
                            ? 'te-neg'
                            : 'te-pos'}"
                          style="font-weight:700"
                        >
                          ${formatMoney(r.gainLoss, trSpec, trSf)}
                        </td>
                      </tr>
                    `;
                  })}
                </tbody>
              </table>
            `}
      </section>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-capital-gains-report': TeCapitalGainsReport;
  }
}
