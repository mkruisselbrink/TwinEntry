// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * KMyMoney-inspired Home Dashboard (`<te-home-view>`):
 * 1. Upcoming & Overdue Scheduled Payments (with 1-click Enter / Skip),
 * 2. Payment & Favorite Accounts quick-access table,
 * 3. Assets & Liabilities + Net Worth summary in base currency.
 */

import {
  accountGroupForType,
  computeAccountBalances,
  formatMoney,
  getUpcomingScheduleOccurrences,
  isNegativeRational,
  isPaymentAccountType,
  isStandardRootAccountId,
  type Account,
  type IsoDate,
  type LedgerState,
  type UpcomingScheduleOccurrence,
} from '@twinentry/core';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';

@customElement('te-home-view')
export class TeHomeView extends LitElement {
  static styles = [
    teTokensCss,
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

      .actions-cell {
        display: flex;
        justify-content: flex-end;
        gap: 6px;
      }
    `,
  ];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ type: String })
  public referenceDate: IsoDate = '2026-04-15';

  private emitOpenAccount(accountId: string): void {
    this.dispatchEvent(
      new CustomEvent('open-account-ledger', {
        detail: { accountId },
        bubbles: true,
        composed: true,
      })
    );
  }

  private emitNavigate(view: string): void {
    this.dispatchEvent(
      new CustomEvent('navigate-view', {
        detail: { view },
        bubbles: true,
        composed: true,
      })
    );
  }

  private emitEnterSchedule(occ: UpcomingScheduleOccurrence): void {
    this.dispatchEvent(
      new CustomEvent('enter-schedule', {
        detail: occ,
        bubbles: true,
        composed: true,
      })
    );
  }

  private emitSkipSchedule(occ: UpcomingScheduleOccurrence): void {
    this.dispatchEvent(
      new CustomEvent('skip-schedule', {
        detail: occ,
        bubbles: true,
        composed: true,
      })
    );
  }

  private smallestFractionFor(commodityId: string): number {
    return (
      this.ledgerState.currencies[commodityId]?.smallestAccountFraction ??
      this.ledgerState.securities[commodityId]?.smallestAccountFraction ??
      100
    );
  }

  protected render() {
    if (!this.ledgerState) return nothing;

    const summary = computeAccountBalances(this.ledgerState, this.referenceDate);
    const baseCcy = summary.baseCurrencyId;
    const baseSf = this.smallestFractionFor(baseCcy);

    const upcoming = getUpcomingScheduleOccurrences(this.ledgerState, this.referenceDate, 30);
    const overdueCount = upcoming.filter((u) => u.isOverdue).length;

    const allAccounts = Object.values(this.ledgerState.accounts).filter(
      (a) => !isStandardRootAccountId(a.id) && !a.closed
    );

    const paymentAndFavorites: Account[] = allAccounts
      .filter((a) => a.type !== 'stock' && (a.favorite || isPaymentAccountType(a.type)))
      .sort((a, b) =>
        a.favorite !== b.favorite
          ? a.favorite
            ? -1
            : 1
          : a.name.localeCompare(b.name)
      );

    const assetAccounts = allAccounts
      .filter((a) => accountGroupForType(a.type) === 'asset' && a.type !== 'stock')
      .sort((a, b) => a.name.localeCompare(b.name));
    const liabilityAccounts = allAccounts
      .filter((a) => accountGroupForType(a.type) === 'liability')
      .sort((a, b) => a.name.localeCompare(b.name));

    return html`
      <div class="dash-grid" data-doc-region="home-dashboard">
        <div class="kpi-strip" data-doc-region="home-kpis">
          <div class="kpi-card">
            <div class="kpi-label">Net Worth (${baseCcy})</div>
            <div class="kpi-value ${isNegativeRational(summary.netWorth) ? 'te-neg' : 'te-pos'}">
              ${formatMoney(summary.netWorth, baseCcy, baseSf)}
            </div>
            <div class="kpi-sub">As of ${this.referenceDate}</div>
          </div>

          <div class="kpi-card">
            <div class="kpi-label">Total Assets</div>
            <div class="kpi-value te-pos">
              ${formatMoney(summary.totalAssets, baseCcy, baseSf)}
            </div>
            <div class="kpi-sub">${assetAccounts.length} active asset accounts</div>
          </div>

          <div class="kpi-card">
            <div class="kpi-label">Total Liabilities</div>
            <div class="kpi-value te-neg">
              ${formatMoney(summary.totalLiabilities, baseCcy, baseSf)}
            </div>
            <div class="kpi-sub">${liabilityAccounts.length} active credit & loan accounts</div>
          </div>

          <div class="kpi-card">
            <div class="kpi-label">Scheduled (Next 30d)</div>
            <div class="kpi-value">
              ${upcoming.length}
              ${overdueCount > 0
                ? html`<span class="te-badge te-badge-danger" style="vertical-align:middle">
                    ${overdueCount} overdue
                  </span>`
                : html`<span class="te-badge te-badge-ok" style="vertical-align:middle">
                    On track
                  </span>`}
            </div>
            <div class="kpi-sub">Bills, deposits & loan payments</div>
          </div>
        </div>

        <!-- 1. Upcoming & Overdue Scheduled Payments -->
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
          ${upcoming.length === 0
            ? html`<div style="padding:18px;color:var(--_te-text-muted);font-size:12px">
                No scheduled transactions due in the next 30 days.
              </div>`
            : html`
                <table>
                  <thead>
                    <tr>
                      <th>Due Date</th>
                      <th>Status</th>
                      <th>Schedule / Payee</th>
                      <th>Account</th>
                      <th class="te-num">Amount</th>
                      <th class="te-num">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${upcoming.map((occ) => {
                      const acctName =
                        this.ledgerState.accounts[occ.primaryAccountId]?.name ??
                        occ.primaryAccountId;
                      const sf = this.smallestFractionFor(occ.currencyId);
                      const statusBadge = occ.isOverdue
                        ? html`<span class="te-badge te-badge-danger">
                              Overdue ${Math.abs(occ.daysFromReference)}d
                            </span>
                            ${occ.overdueCount > 1
                              ? html`<span class="te-badge te-badge-warn">
                                  ${occ.overdueCount} transactions
                                </span>`
                              : nothing}`
                        : occ.daysFromReference === 0
                          ? html`<span class="te-badge te-badge-warn">Due today</span>`
                          : html`<span class="te-badge">In ${occ.daysFromReference}d</span>`;

                      return html`
                        <tr>
                          <td class="te-num" style="text-align:left">${occ.adjustedDueDate}</td>
                          <td>${statusBadge}</td>
                          <td>
                            <strong>${occ.name}</strong>
                            ${occ.payeeName
                              ? html`<span style="color:var(--_te-text-muted)">
                                  · ${occ.payeeName}
                                </span>`
                              : nothing}
                          </td>
                          <td>${acctName}</td>
                          <td
                            class="te-num ${isNegativeRational(occ.amount) ? 'te-neg' : 'te-pos'}"
                          >
                            ${formatMoney(occ.amount, occ.currencyId, sf)}
                          </td>
                          <td>
                            <div class="actions-cell">
                              <button
                                type="button"
                                class="te-btn te-btn-primary te-btn-sm"
                                data-testid="home-enter-schedule-${occ.scheduleId}"
                                @click=${() => this.emitEnterSchedule(occ)}
                              >
                                Enter
                              </button>
                              <button
                                type="button"
                                class="te-btn te-btn-sm"
                                @click=${() => this.emitSkipSchedule(occ)}
                              >
                                Skip
                              </button>
                            </div>
                          </td>
                        </tr>
                      `;
                    })}
                  </tbody>
                </table>
              `}
        </section>

        <!-- 2. Payment & Favorite Accounts -->
        <section class="card" data-doc-region="home-accounts">
          <div class="card-head">
            <h2 class="card-title">Payment & Preferred Accounts</h2>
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
                <th>Account</th>
                <th>Institution</th>
                <th>Last Reconciled</th>
                <th class="te-num">Cleared</th>
                <th class="te-num">Current Balance</th>
              </tr>
            </thead>
            <tbody>
              ${paymentAndFavorites.map((acct) => {
                const bal = summary.byAccount[acct.id];
                const sf = this.smallestFractionFor(acct.currencyId);
                const displayVal =
                  acct.type === 'investment' ? bal.rollupBaseTotal : bal.nativeTotal;
                const displayCcy = acct.type === 'investment' ? baseCcy : acct.currencyId;
                const instName = acct.institutionId
                  ? (this.ledgerState.institutions[acct.institutionId]?.name ?? '')
                  : '';

                return html`
                  <tr
                    class="clickable-row"
                    @click=${() =>
                      acct.type === 'investment'
                        ? this.emitNavigate('investments')
                        : this.emitOpenAccount(acct.id)}
                  >
                    <td>
                      <button type="button" class="acct-link">
                        ${acct.favorite ? '★ ' : ''}${acct.name}
                      </button>
                    </td>
                    <td style="color:var(--_te-text-muted)">${instName || '—'}</td>
                    <td style="color:var(--_te-text-muted)">
                      ${acct.lastReconciledDate || 'Never'}
                    </td>
                    <td class="te-num">
                      ${acct.type === 'investment'
                        ? '—'
                        : formatMoney(bal.nativeCleared, acct.currencyId, sf)}
                    </td>
                    <td
                      class="te-num ${isNegativeRational(displayVal) ? 'te-neg' : ''}"
                      style="font-weight:600"
                    >
                      ${formatMoney(displayVal, displayCcy, this.smallestFractionFor(displayCcy))}
                    </td>
                  </tr>
                `;
              })}
            </tbody>
          </table>
        </section>

        <!-- 3. Assets & Liabilities + Net Worth Summary -->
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
                Assets (${formatMoney(summary.totalAssets, baseCcy, baseSf)})
              </div>
              <table>
                <tbody>
                  ${assetAccounts.map((acct) => {
                    const bal = summary.byAccount[acct.id];
                    const val =
                      acct.type === 'investment' ? bal.rollupBaseTotal : bal.nativeTotal;
                    const ccy = acct.type === 'investment' ? baseCcy : acct.currencyId;
                    return html`
                      <tr
                        class="clickable-row"
                        @click=${() =>
                          acct.type === 'investment'
                            ? this.emitNavigate('investments')
                            : this.emitOpenAccount(acct.id)}
                      >
                        <td>${acct.name}</td>
                        <td class="te-num">
                          ${formatMoney(val, ccy, this.smallestFractionFor(ccy))}
                          ${ccy !== baseCcy
                            ? html`<span style="color:var(--_te-text-muted);font-size:11px">
                                (${formatMoney(bal.baseTotal, baseCcy, baseSf)})
                              </span>`
                            : nothing}
                        </td>
                      </tr>
                    `;
                  })}
                </tbody>
              </table>
            </div>

            <div class="nw-col">
              <div class="nw-col-head">
                Liabilities (${formatMoney(summary.totalLiabilities, baseCcy, baseSf)})
              </div>
              <table>
                <tbody>
                  ${liabilityAccounts.map((acct) => {
                    const bal = summary.byAccount[acct.id];
                    return html`
                      <tr class="clickable-row" @click=${() => this.emitOpenAccount(acct.id)}>
                        <td>${acct.name}</td>
                        <td class="te-num te-neg">
                          ${formatMoney(
                            bal.nativeTotal,
                            acct.currencyId,
                            this.smallestFractionFor(acct.currencyId)
                          )}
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
              ${formatMoney(summary.netWorth, baseCcy, baseSf)}
            </span>
          </div>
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
