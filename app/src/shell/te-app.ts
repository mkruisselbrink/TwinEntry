// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Root TwinEntry application shell (`<te-app>`) coordinating:
 * - `FilePersistenceController` (IndexedDB hydration, `FileSystemFileHandle` save-in-place,
 *   `?demoDate` memory isolation, `BroadcastChannel` tab sync, `beforeunload` guard),
 * - `<te-topbar>`, `<te-nav-rail>`, `<te-quick-switcher>`, `<te-conflict-dialog>`,
 *   `<te-confirm-dialog>`, and `<te-toast>`,
 * - Privacy-safe URL routing (`?view=...&acct=A000001`) and `LedgerFilterSpec` drilldowns.
 */

import {
  createEmptyLedgerState,
  getOverdueAutoEnterOccurrences,
  isCategoryAccountType,
  isStandardRootAccountId,
  type ConsistencyNavigationTarget,
  type IsoDate,
  type LedgerCommand,
  type LedgerState,
  type ScheduledCalendarOccurrence,
  type TransactionFilterSpec,
  type UpcomingScheduleOccurrence,
} from '@twinentry/core';
import {
  observeServiceWorkerUpdate,
  observeWindowControlsOverlay,
  registerOfflineServiceWorker,
} from 'stagebus/pwa/client';
import { syncBrowserQueryString } from 'stagebus/state';
import { ShellWindowController, ToastController } from 'stagebus/ui/controllers';
import type { BookDurabilityStatus } from '@twinentry/state';
import {
  COLOR_SCHEME_STORAGE_KEY,
  applyThemePreferenceToDocument,
  dispatchKeyboardShortcut,
  readThemePreference,
  teTokensCss,
  type ThemePreference,
} from '@twinentry/ui';
import { LitElement, html, nothing } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { teAppCss } from './te-app.css.js';
import { renderGlobalAppDialogs, renderMainWorkspaceView } from '../routing/workspace-views.js';
import './te-nav-rail.js';
import './te-overdue-autoenter-banner.js';
import './te-topbar.js';
import type { TeTopbar } from './te-topbar.js';
import { FilePersistenceController } from './file-persistence-controller.js';
import { LazyViewController } from '../routing/lazy-view-controller.js';
import type { AppDialogId, AppRouteId } from '../routing/routes.js';
import {
  isLedgerCommandEnvelope,
  type ConfirmActionRequest,
  type LedgerCommandEnvelope,
} from '../state/command-event.js';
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
import type { TeLedgerPane } from '../features/ledger/te-ledger-pane.js';
import type {
  BudgetReportTarget,
  ReconciliationReportTarget,
} from '../features/reports/te-reports-view.js';
import type { TeEnterScheduleDialog } from '../features/schedules/te-enter-schedule-dialog.js';

/** Root TwinEntry application shell (`<te-app>`) coordinating persistence, routing, dialogs, and global shortcuts. */
@customElement('te-app')
export class TeApp extends LitElement {
  static styles = [teTokensCss, teAppCss];

  private readonly persistence: FilePersistenceController;
  private readonly shellWindow: ShellWindowController;
  private readonly lazyViews = new LazyViewController(this, undefined, {
    onDialogLoadError: (id, err) => this.handleDialogLoadError(id, err),
  });
  private readonly toast = new ToastController(this, {
    defaultDurationMs: 3400,
    errorDurationMs: 3400,
  });

  @state() private ledgerState: LedgerState;
  @state() private activeView: NavSection = 'home';
  @state() private prefs: WorkspaceLayoutPrefs;
  @state() private referenceDate: IsoDate;
  @state() private demoDateParam?: IsoDate;
  @state() private demoFlagParam?: boolean;
  @state() private isHydrated = false;
  @state() private hasActiveBook = false;
  @state() private themePref: ThemePreference = 'system';
  @state() private bookName = 'Maple Household.kmy';
  @state() private hasUnsavedChanges = false;
  @state() private supportsDirectSave = false;
  @state() private isMemoryFallback = false;
  @state() private durabilityStatus?: BookDurabilityStatus;
  @state() private canUndo = false;
  @state() private canRedo = false;
  @state() private quickSwitchOpen = false;
  @state() private findTransactionsOpen = false;
  @state() private consistencyCheckOpen = false;
  @state() private statementImportOpen = false;
  @state() private statementImportAccountId = '';

  @state()
  private pendingReportFilter?: { readonly filter: TransactionFilterSpec; readonly seq: number };
  private reportFilterSeq = 0;

  @state() private conflictModalOpen = false;
  @state() private conflictMessage = '';
  @state() private confirmRequest: ConfirmActionRequest | null = null;
  @state() private drilldownFilter: LedgerFilterSpec = {};
  @state() private focusedPayeeId = '';
  @state() private budgetReportTarget?: BudgetReportTarget;
  private budgetReportSeq = 0;

  @state() private reconciliationReportTarget?: ReconciliationReportTarget;
  private recReportSeq = 0;

  @state() private autoEnterBannerDismissedForBook = '';

  constructor() {
    super();
    const initialUrl = parseUrlViewState(
      typeof window !== 'undefined' ? window.location.search : '',
    );
    this.activeView = initialUrl.view;
    this.demoDateParam = initialUrl.demoDate;
    this.demoFlagParam = initialUrl.demo;
    // Use real wall-clock civil date unless ?demoDate=YYYY-MM-DD is explicitly requested
    this.referenceDate = resolveReferenceDate(initialUrl);
    this.prefs = loadWorkspacePrefs();
    if (initialUrl.accountId) {
      this.prefs = { ...this.prefs, activeAccountId: initialUrl.accountId };
    }

    const isExplicitDemo = Boolean(this.demoDateParam || this.demoFlagParam);
    const initialState = createEmptyLedgerState('USD', this.referenceDate);
    this.persistence = new FilePersistenceController(initialState, {
      isDemoSession: isExplicitDemo,
      defaultBookName: isExplicitDemo ? 'Maple Household.kmy' : 'Untitled.kmy',
      host: {
        onStateOrMetaChanged: () => this.syncStoreSnapshot(),
        onToast: (msg, tone) => this.showToast(msg, tone),
        onConflictDetected: (msg) => {
          this.conflictMessage = msg;
          this.conflictModalOpen = true;
        },
        onConflictResolved: () => {
          this.conflictModalOpen = false;
        },
        triggerFallbackFileInput: () => {
          this.renderRoot.querySelector<TeTopbar>('te-topbar')?.clickFallbackFileInput();
        },
      },
    });

    this.ledgerState = this.persistence.sessionStore.state;
    this.bookName = this.persistence.sessionStore.bookName;
    this.isHydrated = this.persistence.isHydrated;
    this.hasActiveBook = this.persistence.hasActiveBook;
    this.durabilityStatus = this.persistence.durabilityStatus;
    this.themePref = readThemePreference();
    this.shellWindow = new ShellWindowController(this, {
      onKeyDown: this.handleGlobalKeyDown,
      onPopState: this.handlePopState,
      onFlushPersistence: () => void this.persistence.flushPendingPersist(),
      observeWco: observeWindowControlsOverlay,
      observeSwUpdate: observeServiceWorkerUpdate,
    });
  }

  public connectedCallback(): void {
    super.connectedCallback();
    applyThemePreferenceToDocument(this.themePref);

    // Register Service Worker strictly in production builds
    const env = (import.meta as unknown as { env?: { PROD?: boolean; BASE_URL?: string } }).env;
    if (env?.PROD) {
      void registerOfflineServiceWorker(navigator.serviceWorker, {
        baseUrl: env.BASE_URL,
      });
    }

    void this.persistence.connect();
    if (this.persistence.isDemoSession) {
      this.lazyViews.ensureRoute(this.activeView);
    }

    window.addEventListener('storage', this.handleCrossTabStorage);
    this.addEventListener('ledger-command', this.handleChildLedgerCommand as EventListener);
    this.addEventListener('request-confirm', this.handleRequestConfirm as EventListener);
    this.addEventListener(
      'open-reconciliation-report',
      this.handleOpenReconciliationReport as EventListener,
    );
  }

  public disconnectedCallback(): void {
    super.disconnectedCallback();
    this.persistence.disconnect();
    window.removeEventListener('storage', this.handleCrossTabStorage);
    this.removeEventListener('ledger-command', this.handleChildLedgerCommand as EventListener);
    this.removeEventListener('request-confirm', this.handleRequestConfirm as EventListener);
    this.removeEventListener(
      'open-reconciliation-report',
      this.handleOpenReconciliationReport as EventListener,
    );
  }

  private syncStoreSnapshot(): void {
    const store = this.persistence.sessionStore;
    this.ledgerState = store.state;
    this.bookName = store.bookName;
    this.isHydrated = this.persistence.isHydrated;
    this.hasActiveBook = this.persistence.hasActiveBook;
    this.hasUnsavedChanges = store.hasUnsavedFileChanges;
    this.supportsDirectSave = this.persistence.storageBackend.supportsDirectSave;
    this.isMemoryFallback = !this.persistence.isDemoSession && store.isUsingMemoryFallback;
    this.durabilityStatus = this.persistence.durabilityStatus;
    this.canUndo = store.canUndo;
    this.canRedo = store.canRedo;

    // Ensure activeAccountId points to a valid payment/register account in the loaded book
    if (!this.ledgerState.accounts[this.prefs.activeAccountId]) {
      const fallbackAcct = Object.values(this.ledgerState.accounts).find(
        (a) => !isStandardRootAccountId(a.id) && !isCategoryAccountType(a.type) && !a.closed,
      );
      if (fallbackAcct) {
        const validTabs = this.prefs.openAccountTabs.filter((id) =>
          Boolean(this.ledgerState.accounts[id]),
        );
        this.updatePrefs({
          activeAccountId: fallbackAcct.id,
          openAccountTabs: validTabs.length > 0 ? validTabs : [fallbackAcct.id],
        });
      }
    }
  }

  private showToast(message: string, tone: 'info' | 'error' = 'info'): void {
    this.toast.show(message, tone);
  }

  private handleChildLedgerCommand = (
    ev: CustomEvent<LedgerCommandEnvelope | LedgerCommand>,
  ): void => {
    ev.stopPropagation();
    const detail = ev.detail;
    if (isLedgerCommandEnvelope(detail)) {
      try {
        const res = this.persistence.sessionStore.dispatch(detail.command, detail.txKey);
        detail.outcome = { ok: true, result: res };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        detail.outcome = { ok: false, error: message };
        this.showToast(message, 'error');
      }
      return;
    }
    this.executeCommand(detail);
  };

  private handleRequestConfirm = (ev: CustomEvent<ConfirmActionRequest>): void => {
    ev.stopPropagation();
    this.confirmRequest = ev.detail;
  };

  private handleOpenReconciliationReport = (
    ev: CustomEvent<{ accountId: string; statementDate: IsoDate }>,
  ): void => {
    ev.stopPropagation();
    this.budgetReportTarget = undefined;
    this.pendingReportFilter = undefined;
    this.reconciliationReportTarget = {
      accountId: ev.detail.accountId,
      statementDate: ev.detail.statementDate,
      seq: ++this.recReportSeq,
    };
    this.navigateTo('reports');
  };

  private executeCommand(command: LedgerCommand): boolean {
    try {
      this.persistence.sessionStore.dispatch(command);
      return true;
    } catch (err) {
      this.showToast(err instanceof Error ? err.message : String(err), 'error');
      return false;
    }
  }

  private handlePopState = (): void => {
    const parsed = parseUrlViewState(window.location.search);
    if (parsed.view !== 'reports') {
      this.reconciliationReportTarget = undefined;
      this.budgetReportTarget = undefined;
      this.pendingReportFilter = undefined;
    }
    this.activeView = parsed.view;
    if (parsed.accountId) {
      this.updatePrefs({ activeAccountId: parsed.accountId });
    }
  };

  private handleCrossTabStorage = (ev: StorageEvent): void => {
    if (ev.key === COLOR_SCHEME_STORAGE_KEY || ev.key === 'color-scheme') {
      this.themePref = readThemePreference();
      applyThemePreferenceToDocument(this.themePref);
    }
  };

  private handleGlobalKeyDown = (ev: KeyboardEvent): void => {
    dispatchKeyboardShortcut(ev, {
      onSave: () => {
        if (this.hasActiveBook) {
          void this.persistence.saveOrExportBook();
        }
      },
      onQuickSwitch: () => {
        if (this.hasActiveBook) {
          this.quickSwitchOpen = !this.quickSwitchOpen;
        }
      },
      onFindTransactions: () => {
        if (this.hasActiveBook) {
          this.findTransactionsOpen = !this.findTransactionsOpen;
        }
      },
      onUndo: () => {
        if (this.hasActiveBook && this.persistence.sessionStore.undo()) {
          this.showToast('Undid last change');
        }
      },
      onRedo: () => {
        if (this.hasActiveBook && this.persistence.sessionStore.redo()) {
          this.showToast('Redid change');
        }
      },
      onEscape: () => {
        if (this.quickSwitchOpen) {
          this.quickSwitchOpen = false;
          return true;
        }
        return false;
      },
      bindings: {
        n: () => {
          if (this.hasActiveBook && this.activeView === 'ledgers') {
            this.renderRoot
              .querySelector<TeLedgerPane>('te-ledger-pane')
              ?.openNewTransactionModal();
          }
        },
      },
    });
  };

  private navigateTo(view: NavSection, accountId?: string, clearDrilldown: boolean = true): void {
    this.activeView = view;
    if (view !== 'reports') {
      this.pendingReportFilter = undefined;
      this.budgetReportTarget = undefined;
      this.reconciliationReportTarget = undefined;
    }
    if (clearDrilldown) {
      this.drilldownFilter = {};
    }
    if (accountId) {
      const openTabs = this.prefs.openAccountTabs.includes(accountId)
        ? this.prefs.openAccountTabs
        : [...this.prefs.openAccountTabs, accountId];
      this.updatePrefs({ activeAccountId: accountId, openAccountTabs: openTabs });
    }
    syncBrowserQueryString(
      serializeUrlViewState({
        view,
        accountId: view === 'ledgers' ? (accountId ?? this.prefs.activeAccountId) : undefined,
        demoDate: this.demoDateParam,
        demo: this.demoFlagParam,
      }),
      'push',
    );
  }

  private openAccountLedgerAt(accountId: string, transactionId?: string, splitId?: string): void {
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

  private openConsistencyTarget(target: ConsistencyNavigationTarget): void {
    switch (target.kind) {
      case 'transaction':
        this.openAccountLedgerAt(target.accountId, target.transactionId, target.splitId);
        return;
      case 'account': {
        const acct = this.ledgerState.accounts[target.accountId];
        this.navigateTo(acct && isCategoryAccountType(acct.type) ? 'categories' : 'accounts');
        return;
      }
      case 'schedule':
        this.navigateTo('scheduled');
        return;
      case 'payee':
        this.focusedPayeeId = target.payeeId;
        this.navigateTo('payees');
        return;
      case 'budgets':
      case 'reports':
      case 'prices':
        this.navigateTo(target.kind);
        return;
    }
  }

  private closeAccountTab(tabId: string): void {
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

  private updatePrefs(patch: Partial<WorkspaceLayoutPrefs>): void {
    this.prefs = { ...this.prefs, ...patch };
    saveWorkspacePrefs(this.prefs);
  }

  protected willUpdate(): void {
    if (this.isHydrated) {
      const activeRoute: AppRouteId = this.hasActiveBook ? this.activeView : 'welcome';
      if (this.lazyViews.ensureRoute(activeRoute)) {
        this.lazyViews.scheduleIdlePrefetch(activeRoute);
      }
    }

    const requestedDialogs: AppDialogId[] = [];
    if (this.quickSwitchOpen) requestedDialogs.push('quick-switcher');
    if (this.findTransactionsOpen) requestedDialogs.push('find-transactions');
    if (this.consistencyCheckOpen) requestedDialogs.push('consistency-check');
    if (this.statementImportOpen) requestedDialogs.push('statement-import');
    if (this.conflictModalOpen) requestedDialogs.push('conflict');
    if (this.confirmRequest !== null) requestedDialogs.push('confirm');
    this.lazyViews.syncPendingDialogs(requestedDialogs);
  }

  private handleDialogLoadError(id: AppDialogId, err: unknown): void {
    if (id === 'quick-switcher') this.quickSwitchOpen = false;
    else if (id === 'find-transactions') this.findTransactionsOpen = false;
    else if (id === 'consistency-check') this.consistencyCheckOpen = false;
    else if (id === 'statement-import') this.statementImportOpen = false;
    else if (id === 'conflict') this.conflictModalOpen = false;
    else if (id === 'confirm') this.confirmRequest = null;
    this.showToast(
      `Failed to load dialog (${err instanceof Error ? err.message : String(err)}).`,
      'error',
    );
  }

  private async handleEnterScheduleOccurrence(
    occ: Pick<
      UpcomingScheduleOccurrence | ScheduledCalendarOccurrence,
      'scheduleId' | 'name' | 'rawDueDate' | 'adjustedDueDate'
    >,
    forceEditDialog: boolean = false,
  ): Promise<void> {
    const sch = this.ledgerState.schedules[occ.scheduleId];
    if (forceEditDialog || (sch && !sch.fixed)) {
      try {
        await this.lazyViews.ensureDialogLoaded('enter-schedule');
      } catch (err) {
        if (!this.isConnected) return;
        this.showToast(
          `Failed to load dialog (${err instanceof Error ? err.message : String(err)}).`,
          'error',
        );
        return;
      }
      await this.updateComplete;
      if (!this.isConnected) return;
      this.renderRoot
        .querySelector<TeEnterScheduleDialog>('te-enter-schedule-dialog')
        ?.openForOccurrence({
          scheduleId: occ.scheduleId,
          rawDueDate: occ.rawDueDate,
          adjustedDueDate: occ.adjustedDueDate,
        });
      return;
    }

    if (
      this.executeCommand({
        type: 'enter-schedule-occurrence',
        scheduleId: occ.scheduleId,
        rawDueDate: occ.rawDueDate,
        postDate: occ.adjustedDueDate,
      })
    ) {
      this.showToast(`Entered scheduled transaction "${occ.name}"`);
    }
  }

  private handleBatchEnterOverdueAutoSchedules(
    overdue: readonly ScheduledCalendarOccurrence[],
  ): void {
    if (overdue.length === 0) return;
    const ok = this.executeCommand({
      type: 'batch',
      label: `Auto-enter ${overdue.length} overdue scheduled transactions`,
      commands: overdue.map((occ) => ({
        type: 'enter-schedule-occurrence' as const,
        scheduleId: occ.scheduleId,
        rawDueDate: occ.rawDueDate,
        postDate: occ.adjustedDueDate,
      })),
    });
    if (ok) {
      const noun = overdue.length === 1 ? 'scheduled transaction' : 'scheduled transactions';
      this.showToast(`Entered ${overdue.length} overdue ${noun} (Undo available)`);
    }
  }

  private cycleTheme(): void {
    const next: ThemePreference =
      this.themePref === 'system' ? 'light' : this.themePref === 'light' ? 'dark' : 'system';
    this.themePref = next;
    applyThemePreferenceToDocument(next);
  }

  private toggleSplitLedger(): void {
    if (this.prefs.splitAccountId) {
      this.updatePrefs({ splitAccountId: null });
      return;
    }
    const candidate =
      this.prefs.openAccountTabs.find((id) => id !== this.prefs.activeAccountId) ??
      Object.keys(this.ledgerState.accounts).find(
        (id) =>
          !isStandardRootAccountId(id) &&
          !isCategoryAccountType(this.ledgerState.accounts[id].type) &&
          id !== this.prefs.activeAccountId,
      ) ??
      this.prefs.activeAccountId;
    this.updatePrefs({ splitAccountId: candidate });
    if (this.activeView !== 'ledgers') {
      this.navigateTo('ledgers');
    }
  }

  private applyServiceWorkerUpdate(): void {
    this.shellWindow.applyServiceWorkerUpdate();
  }

  private renderLedgerPane(accountId: string, isSplitPane: boolean) {
    return html`
      <te-ledger-pane
        .ledgerState=${this.ledgerState}
        .accountId=${accountId}
        .referenceDate=${this.referenceDate}
        .externalFilter=${isSplitPane ? {} : this.drilldownFilter}
        .showReconciliationDividers=${this.prefs.showReconciliationDividers}
        .reconciliationDrafts=${this.persistence.reconciliationDrafts}
        .lastEnteredDates=${this.persistence.lastEnteredDates}
        @toggle-reconciliation-dividers=${(e: CustomEvent<{ checked: boolean }>) => {
          this.updatePrefs({ showReconciliationDividers: e.detail.checked });
        }}
        @filter-account-reconciliation=${(
          e: CustomEvent<{
            accountId: string;
            filterToken: LedgerFilterSpec['reconcileStatementFilter'];
          }>,
        ) => {
          this.drilldownFilter = {
            reconcileStatementFilter: e.detail.filterToken,
          };
          this.navigateTo('ledgers', e.detail.accountId, false);
        }}
        @clear-drilldown-filter=${() => {
          if (!isSplitPane) this.drilldownFilter = {};
        }}
        @account-change=${(e: CustomEvent<{ accountId: string }>) => {
          if (isSplitPane) {
            this.updatePrefs({ splitAccountId: e.detail.accountId });
          } else {
            this.navigateTo('ledgers', e.detail.accountId);
          }
        }}
        @open-account-ledger=${(
          e: CustomEvent<{ accountId: string; transactionId?: string; splitId?: string }>,
        ) => {
          if (isSplitPane) {
            this.updatePrefs({ splitAccountId: e.detail.accountId });
          } else {
            this.openAccountLedgerAt(e.detail.accountId, e.detail.transactionId, e.detail.splitId);
          }
        }}
        @open-payee=${(e: CustomEvent<{ payeeId: string }>) => {
          this.focusedPayeeId = e.detail.payeeId;
          this.navigateTo('payees');
        }}
        @open-statement-import=${(e: CustomEvent<{ accountId?: string }>) => {
          this.statementImportAccountId = e.detail?.accountId ?? accountId;
          this.statementImportOpen = true;
        }}
      ></te-ledger-pane>
    `;
  }

  private renderMainView() {
    return renderMainWorkspaceView({
      activeView: this.activeView,
      routeLoaded: this.lazyViews.isRouteLoaded(this.activeView),
      ledgerState: this.ledgerState,
      referenceDate: this.referenceDate,
      activeAccountId: this.prefs.activeAccountId,
      splitAccountId: this.prefs.splitAccountId,
      focusedPayeeId: this.focusedPayeeId,
      inProgressReconciliationAccountIds: new Set(
        Object.keys(this.persistence.reconciliationDrafts.snapshot),
      ),
      reconciliationReportTarget: this.reconciliationReportTarget,
      budgetReportTarget: this.budgetReportTarget,
      pendingReportFilter: this.pendingReportFilter,
      renderLedgerPane: (accountId, isSplitPane) => this.renderLedgerPane(accountId, isSplitPane),
      onOpenAccountLedgerAt: (accountId, transactionId, splitId) =>
        this.openAccountLedgerAt(accountId, transactionId, splitId),
      onNavigateTo: (view, accountId, clearDrilldown) =>
        this.navigateTo(view, accountId, clearDrilldown),
      onApplyDrilldown: (filter, accountId) => {
        this.drilldownFilter = filter;
        this.navigateTo('ledgers', accountId, false);
      },
      onOpenBudgetVsActual: (budgetId) => {
        this.reconciliationReportTarget = undefined;
        this.pendingReportFilter = undefined;
        this.budgetReportTarget = {
          budgetId,
          seq: ++this.budgetReportSeq,
        };
        this.navigateTo('reports');
      },
    });
  }

  protected render() {
    const overdueAuto = getOverdueAutoEnterOccurrences(this.ledgerState, this.referenceDate);
    const showAutoBanner =
      overdueAuto.length > 0 && this.autoEnterBannerDismissedForBook !== this.bookName;
    const welcomeLoaded = this.lazyViews.isRouteLoaded('welcome');
    const routeLoaded = this.lazyViews.isRouteLoaded(this.activeView);

    return html`
      <te-topbar
        .wcoVisible=${this.shellWindow.wcoVisible}
        .wcoInsets=${this.shellWindow.wcoInsets}
        .bookName=${this.bookName}
        .hasUnsavedChanges=${this.hasUnsavedChanges}
        .supportsDirectSave=${this.supportsDirectSave}
        .isMemoryFallback=${this.isMemoryFallback}
        .durabilityStatus=${this.durabilityStatus}
        .accounts=${this.ledgerState.accounts}
        .openAccountTabs=${this.prefs.openAccountTabs}
        .activeAccountId=${this.prefs.activeAccountId}
        .isLedgerViewActive=${this.activeView === 'ledgers'}
        .splitActive=${Boolean(this.prefs.splitAccountId)}
        .canUndo=${this.canUndo}
        .canRedo=${this.canRedo}
        .themePref=${this.themePref}
        .hasActiveBook=${this.hasActiveBook}
        .swUpdateReady=${this.shellWindow.swUpdateReady}
        @toggle-nav=${() => this.updatePrefs({ navCollapsed: !this.prefs.navCollapsed })}
        @open-kmy=${() => void this.persistence.openLocalKmyFile()}
        @import-kmy-file=${(e: CustomEvent<{ file: File }>) =>
          void this.persistence.importFallbackFile(e.detail.file)}
        @save-kmy=${() => void this.persistence.saveOrExportBook()}
        @select-account-tab=${(e: CustomEvent<{ accountId: string }>) =>
          this.navigateTo('ledgers', e.detail.accountId)}
        @close-account-tab=${(e: CustomEvent<{ accountId: string }>) =>
          this.closeAccountTab(e.detail.accountId)}
        @toggle-split-pane=${() => this.toggleSplitLedger()}
        @open-find-transactions=${() => {
          if (this.hasActiveBook) {
            this.findTransactionsOpen = true;
          }
        }}
        @open-consistency-check=${() => {
          if (this.hasActiveBook) {
            this.consistencyCheckOpen = true;
          }
        }}
        @open-quick-switch=${() => {
          this.quickSwitchOpen = true;
        }}
        @undo=${() => {
          if (this.persistence.sessionStore.undo()) {
            this.showToast('Undid last change');
          }
        }}
        @redo=${() => {
          if (this.persistence.sessionStore.redo()) {
            this.showToast('Redid change');
          }
        }}
        @cycle-theme=${() => this.cycleTheme()}
        @apply-sw-update=${() => this.applyServiceWorkerUpdate()}
      ></te-topbar>

      <div class="body-shell">
        ${
          !this.isHydrated
            ? html`<main class="workspace" aria-busy="true"></main>`
            : !this.hasActiveBook
              ? html`
                  <main class="workspace" aria-busy=${welcomeLoaded ? nothing : 'true'}>
                    ${
                      welcomeLoaded
                        ? html`
                            <te-welcome-screen
                              @open-kmy=${() => void this.persistence.openLocalKmyFile()}
                              @create-new-book=${() => void this.persistence.createNewBlankBook()}
                              @load-demo-book=${() => void this.persistence.loadDemoBook()}
                            ></te-welcome-screen>
                          `
                        : nothing
                    }
                  </main>
                `
              : html`
                  <te-nav-rail
                    .activeView=${this.activeView}
                    .collapsed=${this.prefs.navCollapsed}
                    @select-view=${(e: CustomEvent<{ view: NavSection }>) =>
                      this.navigateTo(e.detail.view)}
                    @prefetch-view=${(e: CustomEvent<{ view: NavSection }>) =>
                      this.lazyViews.prefetch(e.detail.view)}
                  ></te-nav-rail>

                  <main
                    class="workspace"
                    aria-busy=${routeLoaded ? nothing : 'true'}
                    @enter-schedule=${(
                      e: CustomEvent<UpcomingScheduleOccurrence | ScheduledCalendarOccurrence>,
                    ) => {
                      e.stopPropagation();
                      void this.handleEnterScheduleOccurrence(e.detail, false);
                    }}
                    @enter-schedule-edit=${(
                      e: CustomEvent<UpcomingScheduleOccurrence | ScheduledCalendarOccurrence>,
                    ) => {
                      e.stopPropagation();
                      void this.handleEnterScheduleOccurrence(e.detail, true);
                    }}
                    @skip-schedule=${(
                      e: CustomEvent<UpcomingScheduleOccurrence | ScheduledCalendarOccurrence>,
                    ) => {
                      e.stopPropagation();
                      this.executeCommand({
                        type: 'skip-schedule-occurrence',
                        scheduleId: e.detail.scheduleId,
                        rawDueDate: e.detail.rawDueDate,
                      });
                    }}
                  >
                    ${
                      showAutoBanner
                        ? html`
                            <te-overdue-autoenter-banner
                              .count=${overdueAuto.length}
                              .referenceDate=${this.referenceDate}
                              @enter-all=${() =>
                                this.handleBatchEnterOverdueAutoSchedules(overdueAuto)}
                              @review-schedules=${() => this.navigateTo('scheduled')}
                              @dismiss-banner=${() => {
                                this.autoEnterBannerDismissedForBook = this.bookName;
                              }}
                            ></te-overdue-autoenter-banner>
                          `
                        : nothing
                    }
                    <div class="workspace-content">${this.renderMainView()}</div>
                  </main>
                `
        }
      </div>

      ${renderGlobalAppDialogs({
        ledgerState: this.ledgerState,
        referenceDate: this.referenceDate,
        hasActiveBook: this.hasActiveBook,
        isDialogLoaded: (id) => this.lazyViews.isDialogLoaded(id),
        dialogBusy: this.lazyViews.hasLoadingDialog,
        quickSwitchOpen: this.quickSwitchOpen,
        findTransactionsOpen: this.findTransactionsOpen,
        consistencyCheckOpen: this.consistencyCheckOpen,
        statementImportOpen: this.statementImportOpen,
        statementImportAccountId: this.statementImportAccountId || this.prefs.activeAccountId,
        conflictModalOpen: this.conflictModalOpen,
        conflictMessage: this.conflictMessage,
        confirmRequest: this.confirmRequest,
        toastMessage: this.toast.message,
        toastTone: this.toast.variant === 'error' ? 'error' : 'info',
        toastSeq: this.toast.seq,
        onDismissToast: () => this.toast.clear(),
        onCloseQuickSwitch: () => (this.quickSwitchOpen = false),
        onOpenFindTransactions: () => {
          this.quickSwitchOpen = false;
          if (this.hasActiveBook) this.findTransactionsOpen = true;
        },
        onCloseFindTransactions: () => (this.findTransactionsOpen = false),
        onOpenConsistencyCheck: () => {
          this.quickSwitchOpen = false;
          if (this.hasActiveBook) this.consistencyCheckOpen = true;
        },
        onCloseConsistencyCheck: () => (this.consistencyCheckOpen = false),
        onOpenStatementImport: (accountId) => {
          this.quickSwitchOpen = false;
          if (this.hasActiveBook) {
            this.statementImportAccountId = accountId ?? this.prefs.activeAccountId;
            this.statementImportOpen = true;
          }
        },
        onCloseStatementImport: () => {
          this.statementImportOpen = false;
        },
        onStatementImported: (count, accountId) => {
          this.showToast(
            `Imported ${count} statement ${count === 1 ? 'transaction' : 'transactions'} (Undo available)`,
          );
          if (accountId && this.activeView !== 'ledgers') {
            this.navigateTo('ledgers', accountId);
          }
        },
        onQuickSelectAccount: (a) => {
          this.quickSwitchOpen = false;
          if (isCategoryAccountType(a.type)) {
            this.drilldownFilter = { categoryId: a.id, globalAllAccounts: true };
            this.navigateTo('ledgers', this.prefs.activeAccountId, false);
          } else if (a.type === 'investment' || a.type === 'stock') {
            this.navigateTo('investments');
          } else {
            this.navigateTo('ledgers', a.id);
          }
        },
        onJumpToTransaction: (accountId, transactionId, splitId) =>
          this.openAccountLedgerAt(accountId, transactionId, splitId),
        onSaveFilterAsReport: (filter) => {
          this.reconciliationReportTarget = undefined;
          this.budgetReportTarget = undefined;
          this.pendingReportFilter = { filter, seq: ++this.reportFilterSeq };
          this.navigateTo('reports');
        },
        onOpenConsistencyTarget: (target) => this.openConsistencyTarget(target),
        onConsistencyRepaired: (n) =>
          this.showToast(
            `Repaired ${n} consistency ${n === 1 ? 'issue' : 'issues'} (Undo available)`,
          ),
        onCloseConflict: () => {
          this.conflictModalOpen = false;
        },
        onMergeConflict: () => void this.persistence.replayLocalOntoDiskFile(),
        onOverwriteConflict: () => void this.persistence.saveOrExportBook(true),
        onCancelConfirm: () => {
          this.confirmRequest = null;
        },
        onAcceptConfirm: () => {
          const fn = this.confirmRequest?.onConfirm;
          this.confirmRequest = null;
          fn?.();
        },
      })}
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-app': TeApp;
  }
}
