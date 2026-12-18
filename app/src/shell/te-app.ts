// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Root TwinEntry application shell (`<te-app>`) coordinating:
 * - `FilePersistenceController` (IndexedDB hydration, `FileSystemFileHandle` save-in-place,
 *   `?demoDate` memory isolation, `BroadcastChannel` tab sync, `beforeunload` guard),
 * - `WorkspaceRouterController` (URL routing, layout prefs, drilldown & report targets),
 * - `<te-topbar>`, `<te-nav-rail>`, `<te-workspace-outlet>`, and `<te-global-dialogs>`.
 */

import {
  createEmptyLedgerState,
  getOverdueAutoEnterOccurrences,
  type Account,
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
import './te-global-dialogs.js';
import type { TeGlobalDialogs } from './te-global-dialogs.js';
import './te-nav-rail.js';
import './te-overdue-autoenter-banner.js';
import './te-topbar.js';
import type { TeTopbar } from './te-topbar.js';
import { FilePersistenceController } from './file-persistence-controller.js';
import '../routing/te-workspace-outlet.js';
import type { TeWorkspaceOutlet } from '../routing/te-workspace-outlet.js';
import { WorkspaceRouterController } from '../routing/workspace-router-controller.js';
import {
  isLedgerCommandEnvelope,
  type ConfirmActionRequest,
  type LedgerCommandEnvelope,
} from '../state/command-event.js';
import type { LedgerFilterSpec, NavSection } from '../state/workspace-state.js';
import type { ReconciliationDraftMap } from '../state/reconciliation-drafts.js';

/** Root TwinEntry application shell (`<te-app>`) coordinating persistence, routing, dialogs, and global shortcuts. */
@customElement('te-app')
export class TeApp extends LitElement {
  static styles = [teTokensCss, teAppCss];

  private readonly persistence: FilePersistenceController;
  private readonly router: WorkspaceRouterController;
  private readonly shellWindow: ShellWindowController;
  private readonly toast = new ToastController(this, {
    defaultDurationMs: 3400,
    errorDurationMs: 3400,
  });

  @state() private ledgerState: LedgerState;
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
  @state() private reconciliationDraftsSnapshot: ReconciliationDraftMap;
  @state() private autoEnterBannerDismissedForBook = '';

  constructor() {
    super();
    this.router = new WorkspaceRouterController(this);
    const isExplicitDemo = this.router.isExplicitDemo;
    const initialState = createEmptyLedgerState('USD', this.router.referenceDate);
    this.persistence = new FilePersistenceController(initialState, {
      isDemoSession: isExplicitDemo,
      defaultBookName: isExplicitDemo ? 'Maple Household.kmy' : 'Untitled.kmy',
      host: {
        onStateOrMetaChanged: () => this.syncStoreSnapshot(),
        onToast: (msg, tone) => this.showToast(msg, tone),
        onConflictDetected: (msg) => this.globalDialogs?.openConflict(msg),
        onConflictResolved: () => this.globalDialogs?.closeConflict(),
        triggerFallbackFileInput: () => {
          this.renderRoot.querySelector<TeTopbar>('te-topbar')?.clickFallbackFileInput();
        },
      },
    });

    this.ledgerState = this.persistence.sessionStore.state;
    this.reconciliationDraftsSnapshot = this.persistence.reconciliationDrafts.snapshot;
    this.bookName = this.persistence.sessionStore.bookName;
    this.isHydrated = this.persistence.isHydrated;
    this.hasActiveBook = this.persistence.hasActiveBook;
    this.durabilityStatus = this.persistence.durabilityStatus;
    this.themePref = readThemePreference();
    this.shellWindow = new ShellWindowController(this, {
      onKeyDown: this.handleGlobalKeyDown,
      onPopState: this.router.handlePopState,
      onFlushPersistence: () => void this.persistence.flushPendingPersist(),
      observeWco: observeWindowControlsOverlay,
      observeSwUpdate: observeServiceWorkerUpdate,
    });
  }

  private get workspaceOutlet(): TeWorkspaceOutlet | null {
    return this.renderRoot.querySelector<TeWorkspaceOutlet>('te-workspace-outlet');
  }

  private get globalDialogs(): TeGlobalDialogs | null {
    return this.renderRoot.querySelector<TeGlobalDialogs>('te-global-dialogs');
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
    this.reconciliationDraftsSnapshot = this.persistence.reconciliationDrafts.snapshot;
    this.router.syncActiveAccount(this.ledgerState.accounts);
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
    this.globalDialogs?.openConfirm(ev.detail);
  };

  private handleOpenReconciliationReport = (
    ev: CustomEvent<{ accountId: string; statementDate: IsoDate }>,
  ): void => {
    ev.stopPropagation();
    this.router.openReconciliationReport(ev.detail.accountId, ev.detail.statementDate);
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
      onQuickSwitch: () => this.globalDialogs?.toggleQuickSwitcher(),
      onFindTransactions: () => this.globalDialogs?.toggleFindTransactions(),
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
      onEscape: () => this.globalDialogs?.closeQuickSwitcherIfOpen() ?? false,
      bindings: {
        n: () => {
          if (this.hasActiveBook && this.router.activeView === 'ledgers') {
            this.workspaceOutlet?.openNewTransactionModal();
          }
        },
      },
    });
  };

  private handleEnterScheduleOccurrence(
    occ: Pick<
      UpcomingScheduleOccurrence | ScheduledCalendarOccurrence,
      'scheduleId' | 'name' | 'rawDueDate' | 'adjustedDueDate'
    >,
    forceEditDialog: boolean = false,
  ): void {
    const sch = this.ledgerState.schedules[occ.scheduleId];
    if (forceEditDialog || (sch && !sch.fixed)) {
      void this.globalDialogs?.openEnterScheduleOccurrence({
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

  private handleStatementImported = (
    e: CustomEvent<{ count: number; accountId: string }>,
  ): void => {
    const { count, accountId } = e.detail;
    this.showToast(
      `Imported ${count} statement ${count === 1 ? 'transaction' : 'transactions'} (Undo available)`,
    );
    if (accountId && this.router.activeView !== 'ledgers') {
      this.router.navigateTo('ledgers', accountId);
    }
  };

  protected render() {
    const { prefs, activeView, referenceDate } = this.router;
    const overdueAuto = getOverdueAutoEnterOccurrences(this.ledgerState, referenceDate);
    const showAutoBanner =
      this.isHydrated &&
      this.hasActiveBook &&
      overdueAuto.length > 0 &&
      this.autoEnterBannerDismissedForBook !== this.bookName;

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
        .openAccountTabs=${prefs.openAccountTabs}
        .activeAccountId=${prefs.activeAccountId}
        .isLedgerViewActive=${activeView === 'ledgers'}
        .splitActive=${Boolean(prefs.splitAccountId)}
        .canUndo=${this.canUndo}
        .canRedo=${this.canRedo}
        .themePref=${this.themePref}
        .hasActiveBook=${this.hasActiveBook}
        .swUpdateReady=${this.shellWindow.swUpdateReady}
        @toggle-nav=${() => this.router.updatePrefs({ navCollapsed: !prefs.navCollapsed })}
        @open-kmy=${() => void this.persistence.openLocalKmyFile()}
        @import-kmy-file=${(e: CustomEvent<{ file: File }>) =>
          void this.persistence.importFallbackFile(e.detail.file)}
        @save-kmy=${() => void this.persistence.saveOrExportBook()}
        @select-account-tab=${(e: CustomEvent<{ accountId: string }>) =>
          this.router.navigateTo('ledgers', e.detail.accountId)}
        @close-account-tab=${(e: CustomEvent<{ accountId: string }>) =>
          this.router.closeAccountTab(e.detail.accountId)}
        @toggle-split-pane=${() => this.router.toggleSplitLedger(this.ledgerState.accounts)}
        @open-find-transactions=${() => this.globalDialogs?.openFindTransactions()}
        @open-consistency-check=${() => this.globalDialogs?.openConsistencyCheck()}
        @open-quick-switch=${() => this.globalDialogs?.openQuickSwitcher()}
        @undo=${() => {
          if (this.persistence.sessionStore.undo()) this.showToast('Undid last change');
        }}
        @redo=${() => {
          if (this.persistence.sessionStore.redo()) this.showToast('Redid change');
        }}
        @cycle-theme=${() => this.cycleTheme()}
        @apply-sw-update=${() => this.shellWindow.applyServiceWorkerUpdate()}
      ></te-topbar>

      <div class="body-shell">
        ${
          this.isHydrated && this.hasActiveBook
            ? html`
                <te-nav-rail
                  .activeView=${activeView}
                  .collapsed=${prefs.navCollapsed}
                  @select-view=${(e: CustomEvent<{ view: NavSection }>) =>
                    this.router.navigateTo(e.detail.view)}
                  @prefetch-view=${(e: CustomEvent<{ view: NavSection }>) =>
                    this.workspaceOutlet?.prefetchView(e.detail.view)}
                ></te-nav-rail>
              `
            : nothing
        }

        <main
          class="workspace"
          @enter-schedule=${(
            e: CustomEvent<UpcomingScheduleOccurrence | ScheduledCalendarOccurrence>,
          ) => {
            e.stopPropagation();
            this.handleEnterScheduleOccurrence(e.detail, false);
          }}
          @enter-schedule-edit=${(
            e: CustomEvent<UpcomingScheduleOccurrence | ScheduledCalendarOccurrence>,
          ) => {
            e.stopPropagation();
            this.handleEnterScheduleOccurrence(e.detail, true);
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
                    .referenceDate=${referenceDate}
                    @enter-all=${() => this.handleBatchEnterOverdueAutoSchedules(overdueAuto)}
                    @review-schedules=${() => this.router.navigateTo('scheduled')}
                    @dismiss-banner=${() => {
                      this.autoEnterBannerDismissedForBook = this.bookName;
                    }}
                  ></te-overdue-autoenter-banner>
                `
              : nothing
          }
          <te-workspace-outlet
            class="workspace-content"
            .hydrated=${this.isHydrated}
            .hasActiveBook=${this.hasActiveBook}
            .isDemoSession=${this.persistence.isDemoSession}
            .activeView=${activeView}
            .ledgerState=${this.ledgerState}
            .referenceDate=${referenceDate}
            .activeAccountId=${prefs.activeAccountId}
            .splitAccountId=${prefs.splitAccountId}
            .showReconciliationDividers=${prefs.showReconciliationDividers}
            .drilldownFilter=${this.router.drilldownFilter}
            .focusedPayeeId=${this.router.focusedPayeeId}
            .reconciliationDrafts=${this.persistence.reconciliationDrafts}
            .reconciliationDraftsSnapshot=${this.reconciliationDraftsSnapshot}
            .lastEnteredDates=${this.persistence.lastEnteredDates}
            .reconciliationReportTarget=${this.router.reconciliationReportTarget}
            .budgetReportTarget=${this.router.budgetReportTarget}
            .pendingReportFilter=${this.router.pendingReportFilter}
            @open-kmy=${() => void this.persistence.openLocalKmyFile()}
            @create-new-book=${() => void this.persistence.createNewBlankBook()}
            @load-demo-book=${() => void this.persistence.loadDemoBook()}
            @navigate-view=${(e: CustomEvent<{ view: NavSection }>) =>
              this.router.navigateTo(e.detail.view)}
            @open-account-ledger=${(
              e: CustomEvent<{ accountId: string; transactionId?: string; splitId?: string }>,
            ) =>
              this.router.openAccountLedgerAt(
                e.detail.accountId,
                e.detail.transactionId,
                e.detail.splitId,
              )}
            @select-ledger-account=${(e: CustomEvent<{ accountId: string }>) =>
              this.router.navigateTo('ledgers', e.detail.accountId)}
            @split-account-change=${(e: CustomEvent<{ accountId: string }>) =>
              this.router.updatePrefs({ splitAccountId: e.detail.accountId })}
            @apply-drilldown=${(e: CustomEvent<{ filter: LedgerFilterSpec; accountId: string }>) =>
              this.router.applyDrilldown(e.detail.filter, e.detail.accountId)}
            @clear-drilldown-filter=${() => this.router.clearDrilldown()}
            @toggle-reconciliation-dividers=${(e: CustomEvent<{ checked: boolean }>) =>
              this.router.updatePrefs({ showReconciliationDividers: e.detail.checked })}
            @open-payee=${(e: CustomEvent<{ payeeId: string }>) =>
              this.router.focusPayee(e.detail.payeeId)}
            @open-statement-import=${(e: CustomEvent<{ accountId?: string }>) =>
              this.globalDialogs?.openStatementImport(e.detail?.accountId)}
            @open-budget-vs-actual=${(e: CustomEvent<{ budgetId: string }>) =>
              this.router.openBudgetVsActual(e.detail.budgetId)}
          ></te-workspace-outlet>
        </main>
      </div>

      <te-global-dialogs
        .ledgerState=${this.ledgerState}
        .referenceDate=${referenceDate}
        .hasActiveBook=${this.hasActiveBook}
        .activeAccountId=${prefs.activeAccountId}
        .toastMessage=${this.toast.message}
        .toastTone=${this.toast.variant === 'error' ? 'error' : 'info'}
        .toastSeq=${this.toast.seq}
        @dialog-load-error=${(e: CustomEvent<{ message: string }>) =>
          this.showToast(e.detail.message, 'error')}
        @dismiss-toast=${() => this.toast.clear()}
        @quick-select-account=${(e: CustomEvent<{ account: Account }>) =>
          this.router.selectQuickAccount(e.detail.account)}
        @jump-to-transaction=${(
          e: CustomEvent<{ accountId: string; transactionId: string; splitId?: string }>,
        ) =>
          this.router.openAccountLedgerAt(
            e.detail.accountId,
            e.detail.transactionId,
            e.detail.splitId,
          )}
        @save-filter-as-report=${(e: CustomEvent<{ filter: TransactionFilterSpec }>) =>
          this.router.saveFilterAsReport(e.detail.filter)}
        @open-consistency-target=${(e: CustomEvent<{ target: ConsistencyNavigationTarget }>) =>
          this.router.openConsistencyTarget(e.detail.target, this.ledgerState.accounts)}
        @consistency-repaired=${(e: CustomEvent<{ count: number }>) =>
          this.showToast(
            `Repaired ${e.detail.count} consistency ${e.detail.count === 1 ? 'issue' : 'issues'} (Undo available)`,
          )}
        @statement-imported=${this.handleStatementImported}
        @merge-conflict=${() => void this.persistence.replayLocalOntoDiskFile()}
        @overwrite-conflict=${() => void this.persistence.saveOrExportBook(true)}
      ></te-global-dialogs>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-app': TeApp;
  }
}
