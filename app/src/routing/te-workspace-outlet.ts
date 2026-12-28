// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Lazy-loaded workspace view outlet (`<te-workspace-outlet>`) coordinating:
 * - Hydration & chunk loading `aria-busy="true"` boundaries,
 * - First-run `<te-welcome-screen>` when no book is active,
 * - All 12 `NavSection` workspace views (including 2-pane split ledgers), and
 * - Cross-shadow-DOM delegation for `openNewTransactionModal()` (`n` shortcut).
 */

import type { IsoDate, LedgerState } from '@twinentry/core';
import type { DraftSummary, LedgerDocMeta } from '@twinentry/state';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, type TemplateResult } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import type { TeLedgerPane } from '../features/ledger/te-ledger-pane.js';
import type {
  BudgetReportTarget,
  ForecastReportTarget,
  PendingReportFilterTarget,
  ReconciliationReportTarget,
  SavedReportTarget,
} from '../features/reports/te-reports-view.js';
import { LastEnteredDateStore } from '../state/last-entered-date.js';
import {
  ReconciliationDraftStore,
  type ReconciliationDraftMap,
} from '../state/reconciliation-drafts.js';
import type { LedgerFilterSpec, NavSection } from '../state/workspace-state.js';
import { LazyViewController } from './lazy-view-controller.js';
import type { AppRouteId } from './routes.js';

/**
 * Active workspace view router element (`<te-workspace-outlet>`) owning lazy route chunk
 * loading and rendering either `<te-welcome-screen>` or the active `NavSection` view.
 *
 * @fires open-kmy - Emitted when the welcome screen requests opening a `.kmy` file.
 * @fires open-from-drive - Emitted when the welcome screen requests opening a `.kmy` file from Google Drive.
 * @fires create-new-book - Emitted when the welcome screen requests creating a blank book.
 * @fires load-demo-book - Emitted when the welcome screen requests loading the demo book.
 * @fires navigate-view - Emitted with `{ view }` when a workspace view requests switching sections.
 * @fires open-account-ledger - Emitted with `{ accountId, transactionId?, splitId? }` to open an account register.
 * @fires select-ledger-account - Emitted with `{ accountId }` when the primary ledger switches accounts.
 * @fires split-account-change - Emitted with `{ accountId }` when the split ledger switches accounts.
 * @fires apply-drilldown - Emitted with `{ filter, accountId }` to apply a ledger drilldown filter.
 * @fires clear-drilldown-filter - Emitted when the primary ledger clears an active drilldown filter.
 * @fires toggle-reconciliation-dividers - Emitted with `{ checked }` when reconciliation dividers toggle.
 * @fires open-payee - Emitted with `{ payeeId }` to jump to a payee in the Payees view.
 * @fires open-statement-import - Emitted with `{ accountId }` to open statement import for an account.
 * @fires open-budget-vs-actual - Emitted with `{ budgetId }` to open the Budget vs Actual report.
 * @fires open-forecast-report - Emitted when Home Forecast Summary opens `Reports -> Forecast`.
 * @fires open-saved-report - Emitted with `{ reportId }` when Home Favorite Reports opens a saved report.
 */
@customElement('te-workspace-outlet')
export class TeWorkspaceOutlet extends LitElement {
  static styles = [
    teTokensCss,
    css`
      :host {
        display: block;
        height: 100%;
        min-height: 0;
      }

      .workspace-loading {
        width: 100%;
        height: 100%;
      }

      .split-ledgers {
        display: grid;
        grid-template-columns: 1fr 1fr;
        height: 100%;
        gap: 0;
      }

      .split-ledgers > *:first-child {
        border-inline-end: 1px solid var(--_te-border-strong);
      }
    `,
  ];

  private readonly lazyRoutes = new LazyViewController(this);

  @property({ type: Boolean })
  public hydrated = false;

  @property({ type: Boolean })
  public hasActiveBook = false;

  @property({ type: Boolean })
  public isDemoSession = false;

  @property({ attribute: false })
  public recentDrafts: readonly DraftSummary<LedgerDocMeta>[] = [];

  @property({ type: String })
  public activeView: NavSection = 'home';

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ type: String })
  public referenceDate: IsoDate = '';

  @property({ type: String })
  public activeAccountId = '';

  @property({ attribute: false })
  public splitAccountId: string | null = null;

  @property({ type: Boolean })
  public showReconciliationDividers = true;

  @property({ attribute: false })
  public drilldownFilter: LedgerFilterSpec = {};

  @property({ type: String })
  public focusedPayeeId = '';

  @property({ attribute: false })
  public reconciliationDrafts: ReconciliationDraftStore = new ReconciliationDraftStore();

  @property({ attribute: false })
  public reconciliationDraftsSnapshot?: ReconciliationDraftMap;

  @property({ attribute: false })
  public lastEnteredDates: LastEnteredDateStore = new LastEnteredDateStore();

  @property({ attribute: false })
  public reconciliationReportTarget?: ReconciliationReportTarget;

  @property({ attribute: false })
  public budgetReportTarget?: BudgetReportTarget;

  @property({ attribute: false })
  public pendingReportFilter?: PendingReportFilterTarget;

  @property({ attribute: false })
  public forecastReportTarget?: ForecastReportTarget;

  @property({ attribute: false })
  public savedReportTarget?: SavedReportTarget;

  /** Prefetches a workspace route chunk in the background without changing active state. */
  public prefetchView(route: AppRouteId): void {
    this.lazyRoutes.prefetch(route);
  }

  /** Delegates the `n` keyboard shortcut to the primary `<te-ledger-pane>` in shadow DOM. */
  public openNewTransactionModal(): void {
    this.renderRoot.querySelector<TeLedgerPane>('te-ledger-pane')?.openNewTransactionModal();
  }

  protected willUpdate(): void {
    if (this.hydrated) {
      const activeRoute: AppRouteId = this.hasActiveBook ? this.activeView : 'welcome';
      if (this.lazyRoutes.ensureRoute(activeRoute)) {
        this.lazyRoutes.scheduleIdlePrefetch(activeRoute);
      }
    } else if (this.isDemoSession) {
      this.lazyRoutes.ensureRoute(this.activeView);
    }
  }

  private emit<T>(name: string, detail?: T): void {
    this.dispatchEvent(new CustomEvent<T>(name, { detail, bubbles: true, composed: true }));
  }

  private handleOpenAccount = (
    e: CustomEvent<{ accountId: string; transactionId?: string; splitId?: string }>,
  ): void => {
    e.stopPropagation();
    this.emit('open-account-ledger', e.detail);
  };

  private renderLedgerPane(accountId: string, isSplitPane: boolean): TemplateResult {
    return html`
      <te-ledger-pane
        .ledgerState=${this.ledgerState}
        .accountId=${accountId}
        .referenceDate=${this.referenceDate}
        .externalFilter=${isSplitPane ? {} : this.drilldownFilter}
        .showReconciliationDividers=${this.showReconciliationDividers}
        .reconciliationDrafts=${this.reconciliationDrafts}
        .reconciliationDraftsSnapshot=${this.reconciliationDraftsSnapshot}
        .lastEnteredDates=${this.lastEnteredDates}
        @toggle-reconciliation-dividers=${(e: CustomEvent<{ checked: boolean }>) => {
          e.stopPropagation();
          this.emit('toggle-reconciliation-dividers', e.detail);
        }}
        @filter-account-reconciliation=${(
          e: CustomEvent<{
            accountId: string;
            filterToken: LedgerFilterSpec['reconcileStatementFilter'];
          }>,
        ) => {
          e.stopPropagation();
          this.emit('apply-drilldown', {
            filter: { reconcileStatementFilter: e.detail.filterToken },
            accountId: e.detail.accountId,
          });
        }}
        @clear-drilldown-filter=${(e: Event) => {
          e.stopPropagation();
          if (!isSplitPane) {
            this.emit('clear-drilldown-filter');
          }
        }}
        @account-change=${(e: CustomEvent<{ accountId: string }>) => {
          e.stopPropagation();
          this.emit(isSplitPane ? 'split-account-change' : 'select-ledger-account', e.detail);
        }}
        @open-account-ledger=${(
          e: CustomEvent<{ accountId: string; transactionId?: string; splitId?: string }>,
        ) => {
          e.stopPropagation();
          if (isSplitPane) {
            this.emit('split-account-change', { accountId: e.detail.accountId });
          } else {
            this.emit('open-account-ledger', e.detail);
          }
        }}
        @open-payee=${(e: CustomEvent<{ payeeId: string }>) => {
          e.stopPropagation();
          this.emit('open-payee', e.detail);
        }}
        @open-statement-import=${(e: CustomEvent<{ accountId?: string }>) => {
          e.stopPropagation();
          this.emit('open-statement-import', { accountId: e.detail?.accountId ?? accountId });
        }}
      ></te-ledger-pane>
    `;
  }

  private renderActiveWorkspaceView(inProgressReconciliationAccountIds: ReadonlySet<string>) {
    switch (this.activeView) {
      case 'home':
        return html`
          <te-home-view
            .ledgerState=${this.ledgerState}
            .referenceDate=${this.referenceDate}
            .inProgressReconciliationAccountIds=${inProgressReconciliationAccountIds}
            @open-account-ledger=${this.handleOpenAccount}
            @navigate-view=${(e: CustomEvent<{ view: NavSection }>) => {
              e.stopPropagation();
              this.emit('navigate-view', e.detail);
            }}
            @open-forecast-report=${(e: Event) => {
              e.stopPropagation();
              this.emit('open-forecast-report');
            }}
            @open-saved-report=${(e: CustomEvent<{ reportId: string }>) => {
              e.stopPropagation();
              this.emit('open-saved-report', e.detail);
            }}
          ></te-home-view>
        `;

      case 'ledgers':
        return this.splitAccountId
          ? html`
              <div class="split-ledgers">
                ${this.renderLedgerPane(this.activeAccountId, false)}
                ${this.renderLedgerPane(this.splitAccountId, true)}
              </div>
            `
          : this.renderLedgerPane(this.activeAccountId, false);

      case 'accounts':
        return html`
          <te-accounts-view
            .ledgerState=${this.ledgerState}
            .referenceDate=${this.referenceDate}
            .inProgressReconciliationAccountIds=${inProgressReconciliationAccountIds}
            @open-account-ledger=${this.handleOpenAccount}
            @filter-account-reconciliation=${(
              e: CustomEvent<{
                accountId: string;
                filterToken: LedgerFilterSpec['reconcileStatementFilter'];
              }>,
            ) => {
              e.stopPropagation();
              this.emit('apply-drilldown', {
                filter: { reconcileStatementFilter: e.detail.filterToken },
                accountId: e.detail.accountId,
              });
            }}
          ></te-accounts-view>
        `;

      case 'institutions':
        return html`<te-institutions-view .ledgerState=${this.ledgerState}></te-institutions-view>`;

      case 'categories':
        return html`
          <te-categories-view
            .ledgerState=${this.ledgerState}
            .referenceDate=${this.referenceDate}
            @open-account-ledger=${this.handleOpenAccount}
          ></te-categories-view>
        `;

      case 'payees':
        return html`
          <te-payees-view
            .ledgerState=${this.ledgerState}
            .initialPayeeId=${this.focusedPayeeId}
            @open-account-ledger=${this.handleOpenAccount}
          ></te-payees-view>
        `;

      case 'tags':
        return html`
          <te-tags-view
            .ledgerState=${this.ledgerState}
            @open-account-ledger=${this.handleOpenAccount}
          ></te-tags-view>
        `;

      case 'scheduled':
        return html`
          <te-schedules-view
            .ledgerState=${this.ledgerState}
            .referenceDate=${this.referenceDate}
          ></te-schedules-view>
        `;

      case 'investments':
        return html`
          <te-investments-view
            .ledgerState=${this.ledgerState}
            .referenceDate=${this.referenceDate}
          ></te-investments-view>
        `;

      case 'prices':
        return html`
          <te-prices-view
            .ledgerState=${this.ledgerState}
            .referenceDate=${this.referenceDate}
          ></te-prices-view>
        `;

      case 'budgets':
        return html`
          <te-budgets-view
            .ledgerState=${this.ledgerState}
            .referenceDate=${this.referenceDate}
            @open-budget-vs-actual=${(e: CustomEvent<{ budgetId: string }>) => {
              e.stopPropagation();
              this.emit('open-budget-vs-actual', e.detail);
            }}
          ></te-budgets-view>
        `;

      case 'reports':
        return html`
          <te-reports-view
            .ledgerState=${this.ledgerState}
            .referenceDate=${this.referenceDate}
            .reconciliationTarget=${this.reconciliationReportTarget}
            .budgetTarget=${this.budgetReportTarget}
            .pendingFilterTarget=${this.pendingReportFilter}
            .forecastTarget=${this.forecastReportTarget}
            .savedReportTarget=${this.savedReportTarget}
            @report-drilldown=${(e: CustomEvent<LedgerFilterSpec>) => {
              e.stopPropagation();
              this.emit('apply-drilldown', {
                filter: e.detail,
                accountId: this.activeAccountId,
              });
            }}
            @jump-to-transaction=${this.handleOpenAccount}
            @open-account-ledger=${this.handleOpenAccount}
            @filter-account-reconciliation=${(
              e: CustomEvent<{
                accountId: string;
                filterToken: LedgerFilterSpec['reconcileStatementFilter'];
              }>,
            ) => {
              e.stopPropagation();
              this.emit('apply-drilldown', {
                filter: { reconcileStatementFilter: e.detail.filterToken },
                accountId: e.detail.accountId,
              });
            }}
          ></te-reports-view>
        `;
    }
  }

  protected render() {
    if (!this.hydrated) {
      return html`<div class="workspace-loading" aria-busy="true"></div>`;
    }

    if (!this.hasActiveBook) {
      if (!this.lazyRoutes.isRouteLoaded('welcome')) {
        return html`<div class="workspace-loading" aria-busy="true"></div>`;
      }
      return html`
        <te-welcome-screen
          .recentDrafts=${this.recentDrafts}
          @open-kmy=${(e: Event) => {
            e.stopPropagation();
            this.emit('open-kmy');
          }}
          @open-from-drive=${(e: Event) => {
            e.stopPropagation();
            this.emit('open-from-drive');
          }}
          @create-new-book=${(e: Event) => {
            e.stopPropagation();
            this.emit('create-new-book');
          }}
          @load-demo-book=${(e: Event) => {
            e.stopPropagation();
            this.emit('load-demo-book');
          }}
          @open-draft=${(e: CustomEvent<{ docId: string }>) => {
            e.stopPropagation();
            this.emit('open-draft', e.detail);
          }}
          @delete-draft=${(e: CustomEvent<{ docId: string; title: string }>) => {
            e.stopPropagation();
            this.emit('delete-draft', e.detail);
          }}
        ></te-welcome-screen>
      `;
    }

    if (!this.lazyRoutes.isRouteLoaded(this.activeView)) {
      return html`<div class="workspace-loading" aria-busy="true"></div>`;
    }

    const inProgressIds = new Set(
      Object.keys(this.reconciliationDraftsSnapshot ?? this.reconciliationDrafts?.snapshot ?? {}),
    );
    return this.renderActiveWorkspaceView(inProgressIds);
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-workspace-outlet': TeWorkspaceOutlet;
  }
}
