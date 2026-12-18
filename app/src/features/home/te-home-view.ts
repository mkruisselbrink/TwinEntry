// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * KMyMoney-inspired Home Dashboard (`<te-home-view>`):
 * 1. Assets & Liabilities + Net Worth summary in base currency (with parent own balances,
 *    `Total <Parent>` subtotals, and positive Liability Balance Owed presentation),
 * 2. Preferred Accounts (`★`) quick-access table,
 * 3. Upcoming & Overdue Scheduled Payments (`<te-upcoming-occurrences>`).
 */

import {
  STANDARD_ACCOUNT_IDS,
  buildHomeAccountSummaryRows,
  computeAccountBalances,
  computeAllAccountReconciliationStatuses,
  currencySpecForCommodity,
  formatMoney,
  getUpcomingScheduleOccurrences,
  isLiabilityAccountType,
  isNegativeRational,
  isStandardRootAccountId,
  smallestFractionForCommodity,
  toDisplayAccountBalance,
  type Account,
  type AccountReconciliationStatus,
  type HomeAccountSummaryRow,
  type IsoDate,
  type LedgerState,
} from '@twinentry/core';
import { teDataTableCss, teSurfaceCss, teTokensCss } from '@twinentry/ui';
import { LitElement, html, nothing, type TemplateResult } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import {
  renderReconciliationStatusBadge,
  renderReconciliationStatusDot,
} from '../../shared/reconciliation-status-badge.js';
import '../../shared/te-upcoming-occurrences.js';
import { teHomeViewCss } from './te-home-view.css.js';

/** Home Dashboard workspace view (`<te-home-view>`) with Net Worth summary, Preferred Accounts, and Upcoming Schedules. */
@customElement('te-home-view')
export class TeHomeView extends LitElement {
  static styles = [teTokensCss, teSurfaceCss, teDataTableCss, teHomeViewCss];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ type: String })
  public referenceDate: IsoDate = '';

  @property({ attribute: false })
  public inProgressReconciliationAccountIds: ReadonlySet<string> = new Set();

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

  private renderSummaryRow(
    row: HomeAccountSummaryRow,
    baseCcy: string,
    baseSpec: ReturnType<typeof currencySpecForCommodity>,
    baseSf: number,
    reconcileStatus?: AccountReconciliationStatus,
  ): TemplateResult {
    const indentPx = 12 + row.depth * 16;

    if (row.kind === 'subtotal') {
      const amt = row.displayAmount!;
      const ccySpec = currencySpecForCommodity(this.ledgerState, row.currencyId);
      const ccySf = smallestFractionForCommodity(this.ledgerState, row.currencyId);
      const isLiability = isLiabilityAccountType(row.account.type);
      const negCls = !isLiability && isNegativeRational(amt) ? 'te-neg' : '';
      return html`
        <tr class="subtotal-row" data-testid="home-subtotal-row-${row.account.id}">
          <td style="padding-inline-start:${indentPx}px">${row.label}</td>
          <td class="te-num ${negCls}">
            ${formatMoney(amt, ccySpec, ccySf)}
            ${
              row.unpriced
                ? html`<span style="color:var(--_te-text-muted);font-size:11px"> (unpriced)</span>`
                : nothing
            }
          </td>
        </tr>
      `;
    }

    const acct = row.account;
    const isLiability = isLiabilityAccountType(acct.type);
    const ccySpec = currencySpecForCommodity(this.ledgerState, row.currencyId);
    const ccySf = smallestFractionForCommodity(this.ledgerState, row.currencyId);
    const amtCls =
      row.displayAmount === null
        ? ''
        : isLiability
          ? row.displayAmount.num < 0n
            ? 'te-pos'
            : ''
          : isNegativeRational(row.displayAmount)
            ? 'te-neg'
            : '';

    return html`
      <tr class="clickable-row" @click=${() => this.activateAccount(acct)}>
        <td style="padding-inline-start:${indentPx}px">
          ${
            row.depth > 0
              ? html`<span style="color:var(--_te-text-muted);margin-right:4px">└</span>`
              : nothing
          }
          <button
            type="button"
            class="acct-link"
            style="color:inherit;font-weight:${row.kind === 'group-header' ? '600' : '500'}"
            @click=${(e: Event) => {
              e.stopPropagation();
              this.activateAccount(acct);
            }}
          >
            ${row.label}
          </button>
          ${renderReconciliationStatusDot(reconcileStatus, `home-summary-reconcile-dot-${acct.id}`)}
        </td>
        <td class="te-num ${amtCls}">
          ${
            row.displayAmount === null
              ? html`<span style="color:var(--_te-text-muted)">—</span>`
              : html`
                  ${formatMoney(row.displayAmount, ccySpec, ccySf)}
                  ${
                    row.currencyId !== baseCcy
                      ? html`<span style="color:var(--_te-text-muted);font-size:11px">
                          (${
                            row.unpriced
                              ? 'unpriced'
                              : formatMoney(row.displayBaseEquivalent, baseSpec, baseSf)
                          })
                        </span>`
                      : row.unpriced
                        ? html`<span style="color:var(--_te-text-muted);font-size:11px">
                            (unpriced)
                          </span>`
                        : nothing
                  }
                `
          }
        </td>
      </tr>
    `;
  }

  protected render() {
    if (!this.ledgerState) return nothing;

    const summary = computeAccountBalances(this.ledgerState, this.referenceDate);
    const reconcileStatuses = computeAllAccountReconciliationStatuses(
      this.ledgerState,
      this.referenceDate,
      { inProgressAccountIds: this.inProgressReconciliationAccountIds },
    );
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

    const assetSummaryRows = buildHomeAccountSummaryRows(this.ledgerState, summary, {
      rootId: STANDARD_ACCOUNT_IDS.asset,
      filterAccount: (a) => a.type !== 'stock',
    });
    const liabilitySummaryRows = buildHomeAccountSummaryRows(this.ledgerState, summary, {
      rootId: STANDARD_ACCOUNT_IDS.liability,
    });
    const assetAccountCount = assetSummaryRows.filter((r) => r.kind !== 'subtotal').length;
    const liabilityAccountCount = liabilitySummaryRows.filter((r) => r.kind !== 'subtotal').length;
    const displayTotalLiabilities = toDisplayAccountBalance('liability', summary.totalLiabilities);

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
            <div class="kpi-sub">${assetAccountCount} active asset accounts</div>
          </div>

          <div class="kpi-card">
            <div class="kpi-label">Total Liabilities Owed</div>
            <div class="kpi-value">${formatMoney(displayTotalLiabilities, baseSpec, baseSf)}</div>
            <div class="kpi-sub">${liabilityAccountCount} active credit & loan accounts</div>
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
                  ${assetSummaryRows.map((row) =>
                    this.renderSummaryRow(
                      row,
                      baseCcy,
                      baseSpec,
                      baseSf,
                      row.kind === 'subtotal' ? undefined : reconcileStatuses[row.account.id],
                    ),
                  )}
                </tbody>
              </table>
            </div>

            <div class="nw-col">
              <div class="nw-col-head">
                Liabilities Owed (${formatMoney(displayTotalLiabilities, baseSpec, baseSf)})
              </div>
              <table>
                <tbody>
                  ${liabilitySummaryRows.map((row) =>
                    this.renderSummaryRow(
                      row,
                      baseCcy,
                      baseSpec,
                      baseSf,
                      row.kind === 'subtotal' ? undefined : reconcileStatuses[row.account.id],
                    ),
                  )}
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
                      const isLiability = isLiabilityAccountType(acct.type);
                      const displayCleared = toDisplayAccountBalance(acct.type, bal.nativeCleared);
                      const displayVal =
                        acct.type === 'investment'
                          ? bal.rollupBaseTotal
                          : toDisplayAccountBalance(acct.type, bal.nativeTotal);
                      const displaySpec = acct.type === 'investment' ? baseSpec : acctSpec;
                      const displaySf = acct.type === 'investment' ? baseSf : sf;
                      const instName = acct.institutionId
                        ? (this.ledgerState.institutions[acct.institutionId]?.name ?? '')
                        : '';
                      const curBalCls = isLiability
                        ? displayVal.num < 0n
                          ? 'te-pos'
                          : ''
                        : isNegativeRational(displayVal)
                          ? 'te-neg'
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
                              isLiability
                                ? html`<span class="te-badge" style="margin-inline-start:4px">
                                    owed
                                  </span>`
                                : nothing
                            }
                            ${
                              bal.unpriced
                                ? html`<span class="te-badge te-badge-warn">Unpriced</span>`
                                : nothing
                            }
                          </td>
                          <td style="color:var(--_te-text-muted)">${instName || '—'}</td>
                          <td style="color:var(--_te-text-muted);white-space:nowrap">
                            <span style="display:inline-flex;align-items:center;gap:6px">
                              <span>${acct.lastReconciledDate || 'Never'}</span>
                              ${renderReconciliationStatusBadge(
                                reconcileStatuses[acct.id],
                                `home-preferred-reconcile-badge-${acct.id}`,
                              )}
                            </span>
                          </td>
                          <td class="te-num">
                            ${
                              acct.type === 'investment'
                                ? '—'
                                : formatMoney(displayCleared, acctSpec, sf)
                            }
                          </td>
                          <td class="te-num ${curBalCls}" style="font-weight:600">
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
