// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Lit `ReactiveController` managing privacy-safe URL routing (`?view=...&acct=...`),
 * workspace layout preferences (`localStorage`), split-pane state, ledger drilldown
 * filters, and report navigation targets for `<te-app>`.
 */

import {
  isCategoryAccountType,
  isStandardRootAccountId,
  type Account,
  type ConsistencyNavigationTarget,
  type IsoDate,
  type TransactionFilterSpec,
} from '@twinentry/core';
import type { ReactiveController, ReactiveControllerHost } from 'lit';
import { syncBrowserQueryString } from 'stagebus/state';
import type {
  BudgetReportTarget,
  ForecastReportTarget,
  PendingReportFilterTarget,
  ReconciliationReportTarget,
  SavedReportTarget,
} from '../features/reports/te-reports-view.js';
import {
  loadWorkspacePrefs,
  parseUrlViewState,
  resolveReferenceDate,
  saveWorkspacePrefs,
  serializeUrlViewState,
  type LedgerFilterSpec,
  type NavSection,
  type WorkspaceLayoutPrefs,
} from '../state/workspace-state.js';

/**
 * Reactive router & layout-preference controller for `<te-app>`.
 */
export class WorkspaceRouterController implements ReactiveController {
  private readonly host: ReactiveControllerHost;
  private readonly demoDateParam?: IsoDate;
  private readonly demoFlagParam?: boolean;

  public activeDocId: string | null = null;
  public activeView: NavSection = 'home';
  public prefs: WorkspaceLayoutPrefs;
  public readonly referenceDate: IsoDate;
  public drilldownFilter: LedgerFilterSpec = {};
  public focusedPayeeId = '';
  public budgetReportTarget?: BudgetReportTarget;
  public reconciliationReportTarget?: ReconciliationReportTarget;
  public pendingReportFilter?: PendingReportFilterTarget;
  public forecastReportTarget?: ForecastReportTarget;
  public savedReportTarget?: SavedReportTarget;

  private reportFilterSeq = 0;
  private budgetReportSeq = 0;
  private recReportSeq = 0;
  private forecastReportSeq = 0;
  private savedReportSeq = 0;

  constructor(host: ReactiveControllerHost, initialSearch?: string) {
    this.host = host;
    const initialUrl = parseUrlViewState(
      initialSearch ?? (typeof window !== 'undefined' ? window.location.search : ''),
    );
    this.activeView = initialUrl.view;
    this.activeDocId = initialUrl.docId ?? null;
    this.demoDateParam = initialUrl.demoDate;
    this.demoFlagParam = initialUrl.demo;
    // Use real wall-clock civil date unless ?demoDate=YYYY-MM-DD is explicitly requested
    this.referenceDate = resolveReferenceDate(initialUrl);
    this.prefs = loadWorkspacePrefs();
    const docScoped = this.activeDocId ? this.prefs.perDoc?.[this.activeDocId] : undefined;
    if (docScoped) {
      this.prefs = {
        ...this.prefs,
        openAccountTabs: docScoped.openAccountTabs,
        activeAccountId: docScoped.activeAccountId,
        splitAccountId: docScoped.splitAccountId,
        registerSorts: docScoped.registerSorts,
      };
    }
    if (initialUrl.accountId) {
      this.prefs = { ...this.prefs, activeAccountId: initialUrl.accountId };
    }
    this.host.addController(this);
  }

  public hostConnected(): void {}

  public hostDisconnected(): void {}

  /** Returns `true` when `?demoDate` or `?demo` isolated session flags are active. */
  public get isExplicitDemo(): boolean {
    return Boolean(this.demoDateParam || this.demoFlagParam);
  }

  /** Updates the active `?doc=<uuid>` identifier and restores any doc-scoped tab layout prefs. */
  public setActiveDocId(docId: string | null): void {
    if (this.activeDocId === docId) return;
    this.activeDocId = docId;
    if (docId) {
      const latest = loadWorkspacePrefs();
      const scoped = latest.perDoc?.[docId] ?? this.prefs.perDoc?.[docId];
      if (scoped) {
        this.prefs = {
          ...this.prefs,
          ...(latest.perDoc ? { perDoc: latest.perDoc } : {}),
          openAccountTabs: scoped.openAccountTabs,
          activeAccountId: scoped.activeAccountId,
          splitAccountId: scoped.splitAccountId,
          registerSorts: scoped.registerSorts,
        };
      } else {
        this.prefs = {
          ...this.prefs,
          registerSorts: undefined,
        };
      }
    }
    this.host.requestUpdate();
  }

  /** Synchronizes route and active account state from browser history `popstate`. */
  public handlePopState = (): void => {
    const parsed = parseUrlViewState(window.location.search);
    if (parsed.view !== 'reports') {
      this.reconciliationReportTarget = undefined;
      this.budgetReportTarget = undefined;
      this.pendingReportFilter = undefined;
      this.forecastReportTarget = undefined;
      this.savedReportTarget = undefined;
    }
    this.activeView = parsed.view;
    this.activeDocId = parsed.docId ?? null;
    if (parsed.accountId) {
      this.updatePrefs({ activeAccountId: parsed.accountId });
    } else {
      this.host.requestUpdate();
    }
  };

  /** Navigates to `view`, optionally focusing `accountId` and clearing drilldowns. */
  public navigateTo(view: NavSection, accountId?: string, clearDrilldown: boolean = true): void {
    this.activeView = view;
    if (view !== 'reports') {
      this.pendingReportFilter = undefined;
      this.budgetReportTarget = undefined;
      this.reconciliationReportTarget = undefined;
      this.forecastReportTarget = undefined;
      this.savedReportTarget = undefined;
    }
    if (clearDrilldown) {
      this.drilldownFilter = {};
    }
    if (accountId) {
      const openTabs = this.prefs.openAccountTabs.includes(accountId)
        ? this.prefs.openAccountTabs
        : [...this.prefs.openAccountTabs, accountId];
      this.applyPrefsPatch({ activeAccountId: accountId, openAccountTabs: openTabs });
    }
    syncBrowserQueryString(
      serializeUrlViewState({
        view,
        docId: this.isExplicitDemo ? undefined : (this.activeDocId ?? undefined),
        accountId: view === 'ledgers' ? (accountId ?? this.prefs.activeAccountId) : undefined,
        demoDate: this.demoDateParam,
        demo: this.demoFlagParam,
      }),
      'push',
    );
    this.host.requestUpdate();
  }

  /** Opens an account register, optionally focusing a specific transaction/split. */
  public openAccountLedgerAt(accountId: string, transactionId?: string, splitId?: string): void {
    if (transactionId) {
      this.drilldownFilter = {
        focusTransactionId: transactionId,
        focusSplitId: splitId,
      };
      this.navigateTo('ledgers', accountId, false);
    } else {
      this.navigateTo('ledgers', accountId, true);
    }
  }

  /** Applies a ledger drilldown filter and navigates to `accountId` (or active account). */
  public applyDrilldown(filter: LedgerFilterSpec, accountId?: string): void {
    this.drilldownFilter = filter;
    this.navigateTo('ledgers', accountId ?? this.prefs.activeAccountId, false);
  }

  /** Clears the active ledger drilldown filter. */
  public clearDrilldown(): void {
    this.drilldownFilter = {};
    this.host.requestUpdate();
  }

  /** Focuses `payeeId` and navigates to the Payees view. */
  public focusPayee(payeeId: string): void {
    this.focusedPayeeId = payeeId;
    this.navigateTo('payees');
  }

  /** Opens the Reconciliation Report view for an account and statement date. */
  public openReconciliationReport(accountId: string, statementDate: IsoDate): void {
    this.budgetReportTarget = undefined;
    this.pendingReportFilter = undefined;
    this.forecastReportTarget = undefined;
    this.savedReportTarget = undefined;
    this.reconciliationReportTarget = {
      accountId,
      statementDate,
      seq: ++this.recReportSeq,
    };
    this.navigateTo('reports');
  }

  /** Opens the Budget vs Actual report for `budgetId`. */
  public openBudgetVsActual(budgetId: string): void {
    this.reconciliationReportTarget = undefined;
    this.pendingReportFilter = undefined;
    this.forecastReportTarget = undefined;
    this.savedReportTarget = undefined;
    this.budgetReportTarget = {
      budgetId,
      seq: ++this.budgetReportSeq,
    };
    this.navigateTo('reports');
  }

  /** Saves a Find Transactions filter as a custom report and navigates to Reports. */
  public saveFilterAsReport(filter: TransactionFilterSpec): void {
    this.reconciliationReportTarget = undefined;
    this.budgetReportTarget = undefined;
    this.forecastReportTarget = undefined;
    this.savedReportTarget = undefined;
    this.pendingReportFilter = { filter, seq: ++this.reportFilterSeq };
    this.navigateTo('reports');
  }

  /** Opens the 5-tab Cash Flow Forecast report (`Reports -> Forecast`). */
  public openForecastReport(): void {
    this.reconciliationReportTarget = undefined;
    this.budgetReportTarget = undefined;
    this.pendingReportFilter = undefined;
    this.savedReportTarget = undefined;
    this.forecastReportTarget = { seq: ++this.forecastReportSeq };
    this.navigateTo('reports');
  }

  /** Opens a specific saved report in the Reports Hub (e.g. from Home Favorites). */
  public openSavedReport(reportId: string): void {
    this.reconciliationReportTarget = undefined;
    this.budgetReportTarget = undefined;
    this.pendingReportFilter = undefined;
    this.forecastReportTarget = undefined;
    this.savedReportTarget = { reportId, seq: ++this.savedReportSeq };
    this.navigateTo('reports');
  }

  /** Routes a Quick Switcher account/category selection to the appropriate view. */
  public selectQuickAccount(account: Account): void {
    if (isCategoryAccountType(account.type)) {
      this.drilldownFilter = { categoryId: account.id, globalAllAccounts: true };
      this.navigateTo('ledgers', this.prefs.activeAccountId, false);
    } else if (account.type === 'investment' || account.type === 'stock') {
      this.navigateTo('investments');
    } else {
      this.navigateTo('ledgers', account.id);
    }
  }

  /** Navigates to the entity/transaction referenced by a consistency-check issue. */
  public openConsistencyTarget(
    target: ConsistencyNavigationTarget,
    accounts: Readonly<Record<string, Account>>,
  ): void {
    switch (target.kind) {
      case 'transaction':
        this.openAccountLedgerAt(target.accountId, target.transactionId, target.splitId);
        return;
      case 'account': {
        const acct = accounts[target.accountId];
        this.navigateTo(acct && isCategoryAccountType(acct.type) ? 'categories' : 'accounts');
        return;
      }
      case 'schedule':
        this.navigateTo('scheduled');
        return;
      case 'payee':
        this.focusPayee(target.payeeId);
        return;
      case 'budgets':
      case 'reports':
      case 'prices':
        this.navigateTo(target.kind);
        return;
    }
  }

  /** Closes an open account tab if at least one tab remains. */
  public closeAccountTab(tabId: string): void {
    const remaining = this.prefs.openAccountTabs.filter((id) => id !== tabId);
    if (remaining.length === 0) return;
    const nextActive =
      this.prefs.activeAccountId === tabId ? remaining[0] : this.prefs.activeAccountId;
    this.updatePrefs({
      openAccountTabs: remaining,
      activeAccountId: nextActive,
      splitAccountId: this.prefs.splitAccountId === tabId ? null : this.prefs.splitAccountId,
    });
  }

  /** Toggles the 2-pane split ledger view and navigates to Ledgers when enabling. */
  public toggleSplitLedger(accounts: Readonly<Record<string, Account>>): void {
    if (this.prefs.splitAccountId) {
      this.updatePrefs({ splitAccountId: null });
      return;
    }
    const candidate =
      this.prefs.openAccountTabs.find((id) => id !== this.prefs.activeAccountId) ??
      Object.keys(accounts).find(
        (id) =>
          !isStandardRootAccountId(id) &&
          !isCategoryAccountType(accounts[id].type) &&
          id !== this.prefs.activeAccountId,
      ) ??
      this.prefs.activeAccountId;
    this.updatePrefs({ splitAccountId: candidate });
    if (this.activeView !== 'ledgers') {
      this.navigateTo('ledgers');
    }
  }

  /** Ensures `activeAccountId` points to a valid open register account in `accounts`. */
  public syncActiveAccount(accounts: Readonly<Record<string, Account>>): void {
    if (accounts[this.prefs.activeAccountId]) return;
    const fallbackAcct = Object.values(accounts).find(
      (a) => !isStandardRootAccountId(a.id) && !isCategoryAccountType(a.type) && !a.closed,
    );
    if (!fallbackAcct) return;
    const validTabs = this.prefs.openAccountTabs.filter((id) => Boolean(accounts[id]));
    this.updatePrefs({
      activeAccountId: fallbackAcct.id,
      openAccountTabs: validTabs.length > 0 ? validTabs : [fallbackAcct.id],
    });
  }

  private applyPrefsPatch(patch: Partial<WorkspaceLayoutPrefs>): void {
    // Re-read storage so per-account registerSorts written by <te-ledger-pane> are never clobbered
    const stored = loadWorkspacePrefs();
    const nextBase: WorkspaceLayoutPrefs = {
      ...this.prefs,
      ...patch,
      ...(patch.registerSorts === undefined && stored.registerSorts !== undefined
        ? { registerSorts: stored.registerSorts }
        : {}),
    };
    const perDocSource = stored.perDoc ?? nextBase.perDoc;
    const existingDoc = this.activeDocId ? perDocSource?.[this.activeDocId] : undefined;
    const nextDocRegisterSorts =
      patch.registerSorts !== undefined ? patch.registerSorts : existingDoc?.registerSorts;
    const perDoc =
      this.activeDocId && !this.isExplicitDemo
        ? {
            ...perDocSource,
            [this.activeDocId]: {
              openAccountTabs: nextBase.openAccountTabs,
              activeAccountId: nextBase.activeAccountId,
              splitAccountId: nextBase.splitAccountId,
              ...(nextDocRegisterSorts ? { registerSorts: nextDocRegisterSorts } : {}),
            },
          }
        : perDocSource;
    this.prefs = perDoc ? { ...nextBase, perDoc } : nextBase;
    saveWorkspacePrefs(this.prefs);
  }

  /** Merges `patch` into layout preferences, persists to `localStorage`, and updates host. */
  public updatePrefs(patch: Partial<WorkspaceLayoutPrefs>): void {
    this.applyPrefsPatch(patch);
    this.host.requestUpdate();
  }
}
