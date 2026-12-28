// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * KMyMoney-inspired Home Dashboard (`<te-home-view>`) rendering KPI metrics,
 * customizable/reorderable dashboard widgets (`net-worth-summary`, `preferred-accounts`,
 * `upcoming-schedules`, `favorite-reports`, `budget-overruns`, `cash-flow-summary`,
 * `net-worth-forecast`), and an inline widget customizer.
 */

import {
  STANDARD_ACCOUNT_IDS,
  buildHomeAccountSummaryRows,
  computeAccountBalances,
  computeAllAccountReconciliationStatuses,
  formatCommodityMoney,
  getUpcomingScheduleOccurrences,
  isLiabilityAccountType,
  isNegativeRational,
  isStandardRootAccountId,
  toDisplayAccountBalance,
  type Account,
  type AccountReconciliationStatus,
  type HomeAccountSummaryRow,
  type IsoDate,
  type LedgerState,
  type NetWorthSummary,
  type Rational,
  type UpcomingScheduleOccurrence,
} from '@twinentry/core';
import { teDataTableCss, teSurfaceCss, teTokensCss } from '@twinentry/ui';
import { LitElement, html, nothing, type TemplateResult } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import {
  renderReconciliationStatusBadge,
  renderReconciliationStatusDot,
} from '../../shared/reconciliation-status-badge.js';
import '../../shared/te-upcoming-occurrences.js';
import {
  loadAppSettings,
  subscribeAppSettings,
  type AppSettings,
} from '../../state/app-settings.js';
import {
  loadHomeWidgets,
  saveHomeWidgets,
  type HomeWidgetConfig,
} from '../../state/home-widgets.js';
import { teHomeViewCss } from './te-home-view.css.js';
import './te-home-widget-cards.js';
import './te-home-widget-customizer.js';

/**
 * Home Dashboard workspace view (`<te-home-view>`) with customizable widgets, Net Worth, Preferred Accounts, and Upcoming Schedules.
 *
 * @fires open-account-ledger - Emitted with `{ accountId }` when selecting an account row.
 * @fires navigate-view - Emitted or bubbled with `{ view }` when opening a section shortcut.
 * @fires open-forecast-report - Bubbled from `<te-home-widget-card>` to open `Reports -> Forecast`.
 * @fires open-saved-report - Bubbled from `<te-home-widget-card>` with `{ reportId }` to open a favorite saved report.
 */
@customElement('te-home-view')
export class TeHomeView extends LitElement {
  static styles = [teTokensCss, teSurfaceCss, teDataTableCss, teHomeViewCss];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ type: String })
  public referenceDate: IsoDate = '';

  @property({ attribute: false })
  public inProgressReconciliationAccountIds: ReadonlySet<string> = new Set();

  @state() private widgets: readonly HomeWidgetConfig[] = loadHomeWidgets();
  @state() private customizeOpen = false;
  @state() private appSettings: AppSettings = loadAppSettings();
  private unsubSettings?: () => void;

  public override connectedCallback(): void {
    super.connectedCallback();
    this.widgets = loadHomeWidgets();
    this.appSettings = loadAppSettings();
    this.unsubSettings = subscribeAppSettings((next) => {
      this.appSettings = next;
    });
  }

  public override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.unsubSettings?.();
    this.unsubSettings = undefined;
  }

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

  private balanceClass(isLiability: boolean, amount: Rational | null): string {
    if (amount === null) return '';
    if (isLiability) return amount.num < 0n ? 'te-pos' : '';
    return isNegativeRational(amount) ? 'te-neg' : '';
  }

  private renderSummaryRow(
    row: HomeAccountSummaryRow,
    baseCcy: string,
    reconcileStatus?: AccountReconciliationStatus,
  ): TemplateResult {
    const indentPx = 12 + row.depth * 16;
    const isLiability = isLiabilityAccountType(row.account.type);

    if (row.kind === 'subtotal') {
      const amt = row.displayAmount!;
      const negCls = !isLiability && isNegativeRational(amt) ? 'te-neg' : '';
      return html`
        <tr class="subtotal-row" data-testid="home-subtotal-row-${row.account.id}">
          <td style="padding-inline-start:${indentPx}px">${row.label}</td>
          <td class="te-num ${negCls}">
            ${formatCommodityMoney(this.ledgerState, row.currencyId, amt)}
            ${row.unpriced ? html`<span class="muted-note"> (unpriced)</span>` : nothing}
          </td>
        </tr>
      `;
    }

    const acct = row.account;
    const amtCls = this.balanceClass(isLiability, row.displayAmount);
    return html`
      <tr class="clickable-row" @click=${() => this.activateAccount(acct)}>
        <td style="padding-inline-start:${indentPx}px">
          ${row.depth > 0 ? html`<span class="tree-branch">└</span>` : nothing}
          <button
            type="button"
            class="acct-link ${row.kind === 'group-header' ? 'summary-link-group' : 'summary-link'}"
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
              ? html`<span class="muted-cell">—</span>`
              : html`${formatCommodityMoney(this.ledgerState, row.currencyId, row.displayAmount)}${
                  row.currencyId !== baseCcy
                    ? html`<span class="muted-note">
                        (${row.unpriced ? 'unpriced' : formatCommodityMoney(this.ledgerState, baseCcy, row.displayBaseEquivalent)})</span
                      >`
                    : row.unpriced
                      ? html`<span class="muted-note"> (unpriced)</span>`
                      : nothing
                }`
          }
        </td>
      </tr>
    `;
  }

  private renderWidgetSection(
    docRegion: string,
    widgetId: string,
    title: string,
    actionLabel: string,
    actionView: string,
    body: TemplateResult,
  ): TemplateResult {
    return html`
      <section class="card" data-doc-region=${docRegion} data-testid="home-widget-${widgetId}">
        <div class="card-head">
          <h2 class="card-title">${title}</h2>
          <button
            type="button"
            class="te-btn te-btn-sm"
            @click=${() => this.emitNavigate(actionView)}
          >
            ${actionLabel}
          </button>
        </div>
        ${body}
      </section>
    `;
  }

  private renderNetWorthWidget(
    summary: NetWorthSummary,
    assetSummaryRows: readonly HomeAccountSummaryRow[],
    liabilitySummaryRows: readonly HomeAccountSummaryRow[],
    reconcileStatuses: Readonly<Record<string, AccountReconciliationStatus>>,
  ): TemplateResult {
    const baseCcy = summary.baseCurrencyId;
    const displayTotalLiabilities = toDisplayAccountBalance('liability', summary.totalLiabilities);
    const renderNwCol = (title: string, rows: readonly HomeAccountSummaryRow[]) => html`
      <div class="nw-col">
        <div class="nw-col-head">${title}</div>
        <table>
          <tbody>
            ${rows.map((row) =>
              this.renderSummaryRow(
                row,
                baseCcy,
                row.kind === 'subtotal' ? undefined : reconcileStatuses[row.account.id],
              ),
            )}
          </tbody>
        </table>
      </div>
    `;
    return this.renderWidgetSection(
      'home-net-worth',
      'net-worth-summary',
      'Assets & Liabilities Summary',
      'Net Worth Report',
      'reports',
      html`
        <div class="nw-columns">
          ${renderNwCol(`Assets (${formatCommodityMoney(this.ledgerState, baseCcy, summary.totalAssets)})`, assetSummaryRows)}
          ${renderNwCol(`Liabilities Owed (${formatCommodityMoney(this.ledgerState, baseCcy, displayTotalLiabilities)})`, liabilitySummaryRows)}
        </div>
        <div class="nw-footer">
          <span>Total Net Worth (${baseCcy})</span>
          <span class="te-num ${isNegativeRational(summary.netWorth) ? 'te-neg' : 'te-pos'}">
            ${formatCommodityMoney(this.ledgerState, baseCcy, summary.netWorth)}
          </span>
        </div>
      `,
    );
  }

  private renderPreferredRow(
    acct: Account,
    summary: NetWorthSummary,
    reconcileStatus: AccountReconciliationStatus | undefined,
  ): TemplateResult {
    const bal = summary.byAccount[acct.id];
    const isLiability = isLiabilityAccountType(acct.type);
    const displayCleared = toDisplayAccountBalance(acct.type, bal.nativeCleared);
    const displayVal =
      acct.type === 'investment'
        ? bal.rollupBaseTotal
        : toDisplayAccountBalance(acct.type, bal.nativeTotal);
    const dispCcy = acct.type === 'investment' ? summary.baseCurrencyId : acct.currencyId;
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
          ${isLiability ? html`<span class="te-badge owed-badge">owed</span>` : nothing}
          ${bal.unpriced ? html`<span class="te-badge te-badge-warn">Unpriced</span>` : nothing}
        </td>
        <td class="muted-cell">${instName || '—'}</td>
        <td class="muted-cell nowrap">
          <span class="reconcile-cell">
            <span>${acct.lastReconciledDate || 'Never'}</span>
            ${renderReconciliationStatusBadge(reconcileStatus, `home-preferred-reconcile-badge-${acct.id}`)}
          </span>
        </td>
        <td class="te-num">
          ${acct.type === 'investment' ? '—' : formatCommodityMoney(this.ledgerState, acct.currencyId, displayCleared)}
        </td>
        <td class="te-num ${this.balanceClass(isLiability, displayVal)} bal-strong">
          ${formatCommodityMoney(this.ledgerState, dispCcy, displayVal)}
        </td>
      </tr>
    `;
  }

  private renderPreferredAccountsWidget(
    summary: NetWorthSummary,
    preferredAccounts: readonly Account[],
    reconcileStatuses: Readonly<Record<string, AccountReconciliationStatus>>,
  ): TemplateResult {
    return this.renderWidgetSection(
      'home-accounts',
      'preferred-accounts',
      'Preferred Accounts',
      'All Accounts',
      'accounts',
      html`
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
                    <td colspan="5" class="muted-cell">
                      No preferred accounts starred yet. Star (★) accounts in All Accounts to pin
                      them here.
                    </td>
                  </tr>`
                : preferredAccounts.map((acct) =>
                    this.renderPreferredRow(acct, summary, reconcileStatuses[acct.id]),
                  )
            }
          </tbody>
        </table>
      `,
    );
  }

  private renderUpcomingSchedulesWidget(
    upcoming: readonly UpcomingScheduleOccurrence[],
    previewDays: number,
  ): TemplateResult {
    return this.renderWidgetSection(
      'home-schedules',
      'upcoming-schedules',
      'Upcoming & Overdue Scheduled Payments',
      'Manage Schedules',
      'scheduled',
      html`
        <te-upcoming-occurrences
          .ledgerState=${this.ledgerState}
          .occurrences=${upcoming}
          enterButtonLabel="Enter"
          enterTestIdPrefix="home-enter-schedule-"
          emptyMessage=${`No scheduled transactions due in the next ${previewDays} days.`}
        ></te-upcoming-occurrences>
      `,
    );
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

    const previewDays = this.appSettings.schedulePreviewDays;
    const upcoming = getUpcomingScheduleOccurrences(
      this.ledgerState,
      this.referenceDate,
      previewDays,
      this.appSettings.holidayRegion,
    );
    const overdueCount = upcoming.filter((u) => u.isOverdue).length;

    const preferredAccounts = Object.values(this.ledgerState.accounts)
      .filter(
        (a) => !isStandardRootAccountId(a.id) && !a.closed && a.type !== 'stock' && a.favorite,
      )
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
        <div class="dash-head">
          <h1 class="dash-title">Home Dashboard</h1>
          <button
            type="button"
            class="te-btn te-btn-sm ${this.customizeOpen ? 'te-btn-primary' : ''}"
            data-testid="home-customize-widgets-btn"
            aria-expanded=${this.customizeOpen ? 'true' : 'false'}
            @click=${() => {
              this.customizeOpen = !this.customizeOpen;
            }}
          >
            ${this.customizeOpen ? 'Hide Customizer' : 'Customize Widgets'}
          </button>
        </div>

        ${
          this.customizeOpen
            ? html`<te-home-widget-customizer
                .widgets=${this.widgets}
                @widgets-change=${(e: CustomEvent<{ widgets: readonly HomeWidgetConfig[] }>) => {
                  this.widgets = saveHomeWidgets(e.detail.widgets);
                }}
                @close-customizer=${() => {
                  this.customizeOpen = false;
                }}
              ></te-home-widget-customizer>`
            : nothing
        }

        <div class="kpi-strip" data-doc-region="home-kpis">
          <div class="kpi-card">
            <div class="kpi-label">Net Worth (${baseCcy})</div>
            <div class="kpi-value ${isNegativeRational(summary.netWorth) ? 'te-neg' : 'te-pos'}">
              ${formatCommodityMoney(this.ledgerState, baseCcy, summary.netWorth)}
            </div>
            <div class="kpi-sub">
              As of
              ${this.referenceDate}${
                summary.unpricedAccountIds.length > 0
                  ? html` ·
                      <span class="te-badge te-badge-warn"
                        >${summary.unpricedAccountIds.length} unpriced</span
                      >`
                  : nothing
              }
            </div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Total Assets</div>
            <div class="kpi-value te-pos">
              ${formatCommodityMoney(this.ledgerState, baseCcy, summary.totalAssets)}
            </div>
            <div class="kpi-sub">${assetAccountCount} active asset accounts</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Total Liabilities Owed</div>
            <div class="kpi-value">
              ${formatCommodityMoney(this.ledgerState, baseCcy, displayTotalLiabilities)}
            </div>
            <div class="kpi-sub">${liabilityAccountCount} active credit & loan accounts</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Scheduled (Next ${previewDays}d)</div>
            <div class="kpi-value">
              ${upcoming.length}
              <span
                class="te-badge ${overdueCount > 0 ? 'te-badge-danger' : 'te-badge-ok'} kpi-badge"
              >
                ${overdueCount > 0 ? `${overdueCount} overdue` : 'On track'}
              </span>
            </div>
            <div class="kpi-sub">Bills, deposits & loan payments</div>
          </div>
        </div>

        ${this.widgets
          .filter((w) => w.enabled)
          .map((w) => {
            if (w.id === 'net-worth-summary') {
              return this.renderNetWorthWidget(
                summary,
                assetSummaryRows,
                liabilitySummaryRows,
                reconcileStatuses,
              );
            }
            if (w.id === 'preferred-accounts') {
              return this.renderPreferredAccountsWidget(
                summary,
                preferredAccounts,
                reconcileStatuses,
              );
            }
            if (w.id === 'upcoming-schedules') {
              return this.renderUpcomingSchedulesWidget(upcoming, previewDays);
            }
            return html`<te-home-widget-card
              .widgetId=${w.id}
              .ledgerState=${this.ledgerState}
              .referenceDate=${this.referenceDate}
            ></te-home-widget-card>`;
          })}
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-home-view': TeHomeView;
  }
}
