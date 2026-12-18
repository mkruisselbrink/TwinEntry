// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Account Balances report view (`<te-account-balances-report>`) matching KMyMoney's
 * `QueryTable::constructAccountTable` (`rowtype="accounttype"` and `rowtype="institution"`),
 * with 1-click account register navigation, group subtotals, and Net Worth grand total.
 */

import {
  computeAccountBalancesReport,
  formatCommodityMoney,
  type AccountBalanceGroupBy,
  type IsoDate,
  type LedgerState,
  type TransactionFilterSpec,
} from '@twinentry/core';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';

/** Point-in-time Account Balances report view (`<te-account-balances-report>`) grouped by Account Type or Institution. */
@customElement('te-account-balances-report')
export class TeAccountBalancesReport extends LitElement {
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
      }

      .group-sub {
        font-variant-numeric: tabular-nums;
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
        font-size: 11px;
        font-weight: 700;
        color: var(--_te-text-muted);
        background: var(--_te-bg-subtle);
      }

      th.num,
      td.num {
        text-align: right;
        font-variant-numeric: tabular-nums;
      }

      tr.drill-row {
        cursor: pointer;
      }

      tr.drill-row:hover td {
        background: var(--_te-bg-hover);
      }

      tr.drill-row:focus-visible {
        outline: 2px solid var(--_te-accent);
        outline-offset: -2px;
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

      .muted-text {
        color: var(--_te-text-muted);
      }

      .group-count {
        font-weight: 400;
        color: var(--_te-text-muted);
      }

      .acct-num-hint {
        color: var(--_te-text-muted);
        font-size: 11px;
      }

      .bal-strong {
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

  @property({ type: String })
  public asOfDate: IsoDate = '';

  @property({ type: String })
  public groupBy: AccountBalanceGroupBy = 'type';

  @property({ type: Boolean })
  public convertCurrency = true;

  @property({ type: Boolean })
  public includeUnused = false;

  @property({ type: Boolean })
  public skipZero = false;

  @property({ type: Boolean })
  public showColumnTotals = true;

  @property({ attribute: false })
  public filter?: TransactionFilterSpec;

  private openAccount(accountId: string): void {
    this.dispatchEvent(
      new CustomEvent<{ accountId: string }>('open-account-ledger', {
        detail: { accountId },
        bubbles: true,
        composed: true,
      }),
    );
  }

  protected render() {
    if (!this.ledgerState) return nothing;
    const report = computeAccountBalancesReport(this.ledgerState, this.asOfDate, {
      groupBy: this.groupBy,
      convertCurrency: this.convertCurrency,
      includeUnused: this.includeUnused,
      skipZero: this.skipZero,
      showColumnTotals: this.showColumnTotals,
      filter: this.filter,
    });
    const baseCcy = report.baseCurrencyId;
    const hasForeignAccount = report.groups.some((g) =>
      g.rows.some((r) => r.commodityId !== baseCcy),
    );

    return html`
      <div class="toolbar">
        <div class="toolbar-group">
          <label class="group-by-label">
            <span class="muted-text">Group by:</span>
            <select
              class="te-input"
              data-testid="acct-balances-group-by"
              .value=${this.groupBy}
              @change=${(e: Event) => {
                this.dispatchEvent(
                  new CustomEvent('account-balance-group-change', {
                    detail: {
                      groupBy: (e.currentTarget as HTMLSelectElement)
                        .value as AccountBalanceGroupBy,
                    },
                    bubbles: true,
                    composed: true,
                  }),
                );
              }}
            >
              <option value="type">Account Type</option>
              <option value="institution">Institution</option>
            </select>
          </label>
        </div>
        <div class="toolbar-group muted-text">
          <span>
            Balances as of <strong>${report.asOfDate}</strong> ·
            <strong>${report.totalAccountCount}</strong>
            ${report.totalAccountCount === 1 ? 'account' : 'accounts'}
          </span>
        </div>
      </div>

      ${
        report.groups.length === 0
          ? html`<div class="empty-card">
              No matching accounts have balances as of ${report.asOfDate}.
            </div>`
          : report.groups.map(
              (group) => html`
                <section class="group-card" data-testid="acct-balances-group-${group.groupKey}">
                  <header class="group-head">
                    <span class="group-title">
                      ${group.groupLabel}
                      <span class="group-count"> (${group.rows.length}) </span>
                    </span>
                    ${
                      group.displaySubtotalBase !== null
                        ? html`
                            <span class="group-sub">
                              ${
                                group.isLiabilityGroup
                                  ? 'Subtotal Owed:'
                                  : group.hasMixedAssetAndLiability
                                    ? 'Net:'
                                    : 'Subtotal:'
                              }
                              <strong
                                class=${
                                  group.isLiabilityGroup
                                    ? group.displaySubtotalBase.num < 0n
                                      ? 'te-pos'
                                      : ''
                                    : group.displaySubtotalBase.num < 0n
                                      ? 'te-neg'
                                      : group.displaySubtotalBase.num > 0n
                                        ? 'te-pos'
                                        : ''
                                }
                              >
                                ${formatCommodityMoney(
                                  this.ledgerState,
                                  group.commodityId,
                                  group.displaySubtotalBase,
                                )}
                              </strong>
                            </span>
                          `
                        : nothing
                    }
                  </header>
                  <table>
                    <thead>
                      <tr>
                        <th scope="col">Account</th>
                        <th scope="col">
                          ${this.groupBy === 'type' ? 'Institution' : 'Account Type'}
                        </th>
                        ${hasForeignAccount ? html`<th scope="col" class="num">Native</th>` : nothing}
                        <th scope="col" class="num">
                          ${group.isLiabilityGroup ? 'Balance Owed' : 'Balance'}
                          ${report.convertCurrency ? `(${baseCcy})` : ''}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      ${group.rows.map((row) => {
                        const shownBal = report.convertCurrency
                          ? row.displayBaseBalance
                          : row.displayNativeBalance;
                        const shownCcy = report.convertCurrency ? baseCcy : row.commodityId;
                        const amtCls = row.isLiability
                          ? shownBal.num < 0n
                            ? 'te-pos'
                            : ''
                          : shownBal.num < 0n
                            ? 'te-neg'
                            : shownBal.num > 0n
                              ? 'te-pos'
                              : '';
                        return html`
                          <tr
                            class="drill-row"
                            tabindex="0"
                            data-testid="acct-balances-row-${row.accountId}"
                            title="Click to open ${row.accountName} ledger"
                            @click=${() => this.openAccount(row.accountId)}
                            @keydown=${(e: KeyboardEvent) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                this.openAccount(row.accountId);
                              }
                            }}
                          >
                            <td>
                              <strong>${row.accountPath}</strong>
                              ${
                                row.accountNumber
                                  ? html`<span class="acct-num-hint">
                                      (${row.accountNumber})
                                    </span>`
                                  : nothing
                              }
                            </td>
                            <td class="muted-text">
                              ${
                                this.groupBy === 'type'
                                  ? row.institutionName
                                  : row.isLiability
                                    ? `${row.accountTypeLabel} (owed)`
                                    : row.accountTypeLabel
                              }
                            </td>
                            ${
                              hasForeignAccount
                                ? html`<td class="num muted-text">
                                    ${
                                      row.commodityId !== baseCcy
                                        ? formatCommodityMoney(
                                            this.ledgerState,
                                            row.commodityId,
                                            row.displayNativeBalance,
                                          )
                                        : '—'
                                    }
                                  </td>`
                                : nothing
                            }
                            <td class="num ${amtCls} bal-strong">
                              ${formatCommodityMoney(this.ledgerState, shownCcy, shownBal)}${
                                row.unpriced ? ' *' : ''
                              }
                            </td>
                          </tr>
                        `;
                      })}
                    </tbody>
                  </table>
                </section>
              `,
            )
      }
      ${
        report.showColumnTotals && report.grandTotalBase !== null
          ? html`
              <div class="grand-total-bar" data-testid="acct-balances-grand-total">
                <span>Net Worth (${report.totalAccountCount} accounts)</span>
                <span
                  class=${
                    report.grandTotalBase.num < 0n
                      ? 'te-neg'
                      : report.grandTotalBase.num > 0n
                        ? 'te-pos'
                        : ''
                  }
                >
                  ${formatCommodityMoney(
                    this.ledgerState,
                    report.grandTotalCommodityId,
                    report.grandTotalBase,
                  )}
                </span>
              </div>
            `
          : nothing
      }
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-account-balances-report': TeAccountBalancesReport;
  }
}
