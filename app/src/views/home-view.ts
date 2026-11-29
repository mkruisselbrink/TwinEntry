// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * KMyMoney-inspired Home Dashboard (`<te-home-view>`):
 * 1. Assets & Liabilities + Net Worth summary in base currency,
 * 2. Preferred Accounts (`★`) quick-access table,
 * 3. Upcoming & Overdue Scheduled Payments (`<te-upcoming-occurrences>`).
 */

import {
  STANDARD_ACCOUNT_IDS,
  buildAccountHierarchyRows,
  computeAccountBalances,
  currencySpecForCommodity,
  formatMoney,
  getUpcomingScheduleOccurrences,
  isNegativeRational,
  isStandardRootAccountId,
  smallestFractionForCommodity,
  type Account,
  type IsoDate,
  type LedgerState,
} from '@twinentry/core';
import { teDataTableCss, teSurfaceCss, teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import '../components/te-upcoming-occurrences.js';

@customElement('te-home-view')
export class TeHomeView extends LitElement {
  static styles = [
    teTokensCss,
    teSurfaceCss,
    teDataTableCss,
    css`
      :host {
        display: block;
        height: 100%;
        overflow-y: auto;
        padding: 16px 20px 28px;
      }

      .dash-grid {
        display: flex;
        flex-direction: column;
        gap: 16px;
        max-width: 1320px;
        margin: 0 auto;
      }

      .kpi-strip {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
        gap: 12px;
      }

      .kpi-card {
        background: var(--_te-bg-surface);
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-md);
        padding: 12px 14px;
      }

      .kpi-label {
        font-size: 11px;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: var(--_te-text-muted);
      }

      .kpi-value {
        margin-top: 4px;
        font-size: 20px;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
      }

      .kpi-sub {
        margin-top: 2px;
        font-size: 11px;
        color: var(--_te-text-muted);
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
        gap: 12px;
        padding: 10px 14px;
        background: var(--_te-bg-subtle);
        border-bottom: 1px solid var(--_te-border);
      }

      .card-title {
        margin: 0;
        font-size: 13px;
        font-weight: 700;
      }

      table {
        width: 100%;
        border-collapse: collapse;
        font-size: 12px;
      }

      th {
        padding: 7px 12px;
        text-align: left;
        font-weight: 600;
        color: var(--_te-text-muted);
        border-bottom: 1px solid var(--_te-border);
        background: var(--_te-bg-surface);
      }

      th.te-num {
        text-align: right;
      }

      td {
        padding: 7px 12px;
        border-bottom: 1px solid var(--_te-border);
      }

      tr:last-child td {
        border-bottom: none;
      }

      tr.clickable-row {
        cursor: pointer;
      }

      tr.clickable-row:hover td {
        background: var(--_te-bg-hover);
      }

      .acct-link {
        border: none;
        background: none;
        padding: 0;
        color: var(--_te-accent);
        font-weight: 600;
        cursor: pointer;
        text-align: left;
      }

      .acct-link:hover {
        text-decoration: underline;
      }

      .acct-link:focus-visible {
        outline: 2px solid var(--_te-accent);
        outline-offset: 2px;
        border-radius: 2px;
      }

      .nw-columns {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(340px, 1fr));
        gap: 0;
      }

      .nw-col {
        border-inline-end: 1px solid var(--_te-border);
      }

      .nw-col:last-child {
        border-inline-end: none;
      }

      .nw-col-head {
        padding: 8px 12px;
        font-size: 12px;
        font-weight: 700;
        background: color-mix(in srgb, var(--_te-bg-subtle) 55%, var(--_te-bg-surface));
        border-bottom: 1px solid var(--_te-border);
      }

      .nw-footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 10px 14px;
        background: var(--_te-bg-subtle);
        border-top: 1px solid var(--_te-border-strong);
        font-size: 13px;
        font-weight: 700;
      }
    `,
  ];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ type: String })
  public referenceDate: IsoDate = '';

  private activateAccount(acct: Account): void {
    if (acct.type === 'investment') {
      this.emitNavigate('investments');
    } else {
      this.dispatchEvent(
        new CustomEvent('open-account-ledger', {
          detail: { accountId: acct.id },
          bubbles: true,
          composed: true,
        }),
      );
    }
  }

  private emitNavigate(view: string): void {
    this.dispatchEvent(
      new CustomEvent('navigate-view', {
        detail: { view },
        bubbles: true,
        composed: true,
      }),
    );
  }

  protected render() {
    if (!this.ledgerState) return nothing;

    const summary = computeAccountBalances(this.ledgerState, this.referenceDate);
    const baseCcy = summary.baseCurrencyId;
    const baseSpec = currencySpecForCommodity(this.ledgerState, baseCcy);
    const baseSf = smallestFractionForCommodity(this.ledgerState, baseCcy);

    const upcoming = getUpcomingScheduleOccurrences(this.ledgerState, this.referenceDate, 30);
    const overdueCount = upcoming.filter((u) => u.isOverdue).length;

    const allAccounts = Object.values(this.ledgerState.accounts).filter(
      (a) => !isStandardRootAccountId(a.id) && !a.closed,
    );

    const preferredAccounts: Account[] = allAccounts
      .filter((a) => a.type !== 'stock' && a.favorite)
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));

    const assetTreeNodes = buildAccountHierarchyRows(this.ledgerState, {
      rootIds: [STANDARD_ACCOUNT_IDS.asset],
      includeRootNodes: false,
      includeClosed: false,
      filterAccount: (a) => a.type !== 'stock',
    });
    const liabilityTreeNodes = buildAccountHierarchyRows(this.ledgerState, {
      rootIds: [STANDARD_ACCOUNT_IDS.liability],
      includeRootNodes: false,
      includeClosed: false,
    });
    const assetAccounts = assetTreeNodes.map((n) => n.account);
    const liabilityAccounts = liabilityTreeNodes.map((n) => n.account);

    return html`
      <div class="dash-grid" data-doc-region="home-dashboard">
        <div class="kpi-strip" data-doc-region="home-kpis">
          <div class="kpi-card">
            <div class="kpi-label">Net Worth (${baseCcy})</div>
            <div class="kpi-value ${isNegativeRational(summary.netWorth) ? 'te-neg' : 'te-pos'}">
              ${formatMoney(summary.netWorth, baseSpec, baseSf)}
            </div>
            <div class="kpi-sub">
              As of ${this.referenceDate}
              ${
                summary.unpricedAccountIds.length > 0
                  ? html` ·
                      <span class="te-badge te-badge-warn">
                        ${summary.unpricedAccountIds.length} unpriced
                      </span>`
                  : nothing
              }
            </div>
          </div>

          <div class="kpi-card">
            <div class="kpi-label">Total Assets</div>
            <div class="kpi-value te-pos">
              ${formatMoney(summary.totalAssets, baseSpec, baseSf)}
            </div>
            <div class="kpi-sub">${assetAccounts.length} active asset accounts</div>
          </div>

          <div class="kpi-card">
            <div class="kpi-label">Total Liabilities</div>
            <div class="kpi-value te-neg">
              ${formatMoney(summary.totalLiabilities, baseSpec, baseSf)}
            </div>
            <div class="kpi-sub">${liabilityAccounts.length} active credit & loan accounts</div>
          </div>

          <div class="kpi-card">
            <div class="kpi-label">Scheduled (Next 30d)</div>
            <div class="kpi-value">
              ${upcoming.length}
              ${
                overdueCount > 0
                  ? html`<span class="te-badge te-badge-danger" style="vertical-align:middle">
                      ${overdueCount} overdue
                    </span>`
                  : html`<span class="te-badge te-badge-ok" style="vertical-align:middle">
                      On track
                    </span>`
              }
            </div>
            <div class="kpi-sub">Bills, deposits & loan payments</div>
          </div>
        </div>

        <section class="card" data-doc-region="home-net-worth">
          <div class="card-head">
            <h2 class="card-title">Assets & Liabilities Summary</h2>
            <button
              type="button"
              class="te-btn te-btn-sm"
              @click=${() => this.emitNavigate('reports')}
            >
              Net Worth Report
            </button>
          </div>
          <div class="nw-columns">
            <div class="nw-col">
              <div class="nw-col-head">
                Assets (${formatMoney(summary.totalAssets, baseSpec, baseSf)})
              </div>
              <table>
                <tbody>
                  ${assetTreeNodes.map((node) => {
                    const acct = node.account;
                    const bal = summary.byAccount[acct.id];
                    const val =
                      node.hasVisibleChildren || acct.type === 'investment'
                        ? bal.rollupBaseTotal
                        : bal.nativeTotal;
                    const ccy =
                      node.hasVisibleChildren || acct.type === 'investment'
                        ? baseCcy
                        : acct.currencyId;
                    const ccySpec = currencySpecForCommodity(this.ledgerState, ccy);
                    const ccySf = smallestFractionForCommodity(this.ledgerState, ccy);
                    return html`
                      <tr class="clickable-row" @click=${() => this.activateAccount(acct)}>
                        <td style="padding-inline-start:${12 + node.depth * 16}px">
                          ${
                            node.depth > 0
                              ? html`<span style="color:var(--_te-text-muted);margin-right:4px"
                                  >└</span
                                >`
                              : nothing
                          }
                          <button
                            type="button"
                            class="acct-link"
                            style="color:inherit;font-weight:${
                              node.hasVisibleChildren ? '600' : '500'
                            }"
                            @click=${(e: Event) => {
                              e.stopPropagation();
                              this.activateAccount(acct);
                            }}
                          >
                            ${acct.name}
                          </button>
                        </td>
                        <td class="te-num">
                          ${formatMoney(val, ccySpec, ccySf)}
                          ${
                            ccy !== baseCcy
                              ? html`<span style="color:var(--_te-text-muted);font-size:11px">
                                  (${
                                    bal.unpriced
                                      ? 'unpriced'
                                      : formatMoney(bal.baseTotal, baseSpec, baseSf)
                                  })
                                </span>`
                              : nothing
                          }
                        </td>
                      </tr>
                    `;
                  })}
                </tbody>
              </table>
            </div>

            <div class="nw-col">
              <div class="nw-col-head">
                Liabilities (${formatMoney(summary.totalLiabilities, baseSpec, baseSf)})
              </div>
              <table>
                <tbody>
                  ${liabilityTreeNodes.map((node) => {
                    const acct = node.account;
                    const bal = summary.byAccount[acct.id];
                    const ccySpec = currencySpecForCommodity(this.ledgerState, acct.currencyId);
                    const ccySf = smallestFractionForCommodity(this.ledgerState, acct.currencyId);
                    return html`
                      <tr class="clickable-row" @click=${() => this.activateAccount(acct)}>
                        <td style="padding-inline-start:${12 + node.depth * 16}px">
                          ${
                            node.depth > 0
                              ? html`<span style="color:var(--_te-text-muted);margin-right:4px"
                                  >└</span
                                >`
                              : nothing
                          }
                          <button
                            type="button"
                            class="acct-link"
                            style="color:inherit;font-weight:${
                              node.hasVisibleChildren ? '600' : '500'
                            }"
                            @click=${(e: Event) => {
                              e.stopPropagation();
                              this.activateAccount(acct);
                            }}
                          >
                            ${acct.name}
                          </button>
                        </td>
                        <td class="te-num te-neg">
                          ${formatMoney(bal.nativeTotal, ccySpec, ccySf)}
                          ${
                            acct.currencyId !== baseCcy
                              ? html`<span style="color:var(--_te-text-muted);font-size:11px">
                                  (${
                                    bal.unpriced
                                      ? 'unpriced'
                                      : formatMoney(bal.baseTotal, baseSpec, baseSf)
                                  })
                                </span>`
                              : nothing
                          }
                        </td>
                      </tr>
                    `;
                  })}
                </tbody>
              </table>
            </div>
          </div>
          <div class="nw-footer">
            <span>Total Net Worth (${baseCcy})</span>
            <span class="te-num ${isNegativeRational(summary.netWorth) ? 'te-neg' : 'te-pos'}">
              ${formatMoney(summary.netWorth, baseSpec, baseSf)}
            </span>
          </div>
        </section>

        <section class="card" data-doc-region="home-accounts">
          <div class="card-head">
            <h2 class="card-title">Preferred Accounts</h2>
            <button
              type="button"
              class="te-btn te-btn-sm"
              @click=${() => this.emitNavigate('accounts')}
            >
              All Accounts
            </button>
          </div>
          <table>
            <thead>
              <tr>
                <th scope="col">Account</th>
                <th scope="col">Institution</th>
                <th scope="col">Last Reconciled</th>
                <th scope="col" class="te-num">Cleared</th>
                <th scope="col" class="te-num">Current Balance</th>
              </tr>
            </thead>
            <tbody>
              ${
                preferredAccounts.length === 0
                  ? html`<tr>
                      <td colspan="5" style="color:var(--_te-text-muted)">
                        No preferred accounts starred yet. Star (★) accounts in All Accounts to pin
                        them here.
                      </td>
                    </tr>`
                  : preferredAccounts.map((acct) => {
                      const bal = summary.byAccount[acct.id];
                      const acctSpec = currencySpecForCommodity(this.ledgerState, acct.currencyId);
                      const sf = smallestFractionForCommodity(this.ledgerState, acct.currencyId);
                      const displayVal =
                        acct.type === 'investment' ? bal.rollupBaseTotal : bal.nativeTotal;
                      const displaySpec = acct.type === 'investment' ? baseSpec : acctSpec;
                      const displaySf = acct.type === 'investment' ? baseSf : sf;
                      const instName = acct.institutionId
                        ? (this.ledgerState.institutions[acct.institutionId]?.name ?? '')
                        : '';

                      return html`
                        <tr class="clickable-row" @click=${() => this.activateAccount(acct)}>
                          <td>
                            <button
                              type="button"
                              class="acct-link"
                              @click=${(e: Event) => {
                                e.stopPropagation();
                                this.activateAccount(acct);
                              }}
                            >
                              ★ ${acct.name}
                            </button>
                            ${
                              bal.unpriced
                                ? html`<span class="te-badge te-badge-warn">Unpriced</span>`
                                : nothing
                            }
                          </td>
                          <td style="color:var(--_te-text-muted)">${instName || '—'}</td>
                          <td style="color:var(--_te-text-muted)">
                            ${acct.lastReconciledDate || 'Never'}
                          </td>
                          <td class="te-num">
                            ${
                              acct.type === 'investment'
                                ? '—'
                                : formatMoney(bal.nativeCleared, acctSpec, sf)
                            }
                          </td>
                          <td
                            class="te-num ${isNegativeRational(displayVal) ? 'te-neg' : ''}"
                            style="font-weight:600"
                          >
                            ${formatMoney(displayVal, displaySpec, displaySf)}
                          </td>
                        </tr>
                      `;
                    })
              }
            </tbody>
          </table>
        </section>

        <section class="card" data-doc-region="home-schedules">
          <div class="card-head">
            <h2 class="card-title">Upcoming & Overdue Scheduled Payments</h2>
            <button
              type="button"
              class="te-btn te-btn-sm"
              @click=${() => this.emitNavigate('scheduled')}
            >
              Manage Schedules
            </button>
          </div>
          <te-upcoming-occurrences
            .ledgerState=${this.ledgerState}
            .occurrences=${upcoming}
            enterButtonLabel="Enter"
            enterTestIdPrefix="home-enter-schedule-"
            emptyMessage="No scheduled transactions due in the next 30 days."
          ></te-upcoming-occurrences>
        </section>
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-home-view': TeHomeView;
  }
}
