// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Root TwinEntry application shell (`<te-app>`) coordinating:
 * - `FilePersistenceController` (IndexedDB hydration, `FileSystemFileHandle` save-in-place,
 *   Google Drive cloud sync, `?demoDate` memory isolation, `BroadcastChannel` tab sync),
 * - `WorkspaceRouterController` (URL routing, layout prefs, drilldown & report targets),
 * - `AppCommandController` (global shortcuts, command dispatch, milestone backups), and
 * - `<te-topbar>`, `<te-nav-rail>`, `<te-workspace-outlet>`, and `<te-global-dialogs>`.
 */

import {
  createEmptyLedgerState,
  getOverdueAutoEnterOccurrences,
  type Account,
  type ConsistencyNavigationTarget,
  type HolidayCalendarRegion,
  type LedgerState,
  type ScheduledCalendarOccurrence,
  type TransactionFilterSpec,
  type UpcomingScheduleOccurrence,
} from '@twinentry/core';
import type {
  BookDurabilityStatus,
  ConflictPromptState,
  DraftSummary,
  LedgerDocMeta,
  ReadOnlyReason,
} from '@twinentry/state';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, html, nothing } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import {
  observeServiceWorkerUpdate,
  observeWindowControlsOverlay,
  registerOfflineServiceWorker,
} from 'stagebus/pwa/client';
import { ShellWindowController, ToastController } from 'stagebus/ui/controllers';
import type { SessionConflictResolveDetail } from 'stagebus/ui/session-conflict-dialog';
import '../routing/te-workspace-outlet.js';
import type { TeWorkspaceOutlet } from '../routing/te-workspace-outlet.js';
import { WorkspaceRouterController } from '../routing/workspace-router-controller.js';
import type { SettingsSavedDetail } from '../shared/te-settings-dialog.js';
import { loadAppSettings, subscribeAppSettings } from '../state/app-settings.js';
import { isGoogleDriveConfigured } from '../state/google-drive-auth.js';
import type { ReconciliationDraftMap } from '../state/reconciliation-drafts.js';
import type { LedgerFilterSpec, NavSection } from '../state/workspace-state.js';
import { AppCommandController } from './app-command-controller.js';
import {
  FilePersistenceController,
  type MilestoneBackupPrompt,
} from './file-persistence-controller.js';
import { teAppCss } from './te-app.css.js';
import './te-global-dialogs.js';
import type { TeGlobalDialogs } from './te-global-dialogs.js';
import './te-nav-rail.js';
import './te-overdue-autoenter-banner.js';
import './te-read-only-banner.js';
import './te-sw-update-banner.js';
import './te-topbar.js';
import { ThemePreferenceController } from './theme-preference-controller.js';

/** Root TwinEntry application shell (`<te-app>`) coordinating persistence, routing, dialogs, and global shortcuts. */
@customElement('te-app')
export class TeApp extends LitElement {
  static styles = [teTokensCss, teAppCss];

  private readonly persistence: FilePersistenceController;
  private readonly router: WorkspaceRouterController;
  private readonly commands: AppCommandController;
  private readonly shellWindow: ShellWindowController;
  private readonly theme = new ThemePreferenceController(this);
  private readonly toast = new ToastController(this, {
    defaultDurationMs: 3400,
    errorDurationMs: 3400,
  });

  @state() private ledgerState: LedgerState;
  @state() private isHydrated = false;
  @state() private hasActiveBook = false;
  @state() private bookName = 'Maple Household.kmy';
  @state() private hasUnsavedChanges = false;
  @state() private supportsDirectSave = false;
  @state() private isMemoryFallback = false;
  @state() private readOnly = false;
  @state() private readOnlyReason: ReadOnlyReason = null;
  @state() private sessionConflict: ConflictPromptState<LedgerState, Uint8Array> | null = null;
  @state() private recentDrafts: readonly DraftSummary<LedgerDocMeta>[] = [];
  @state() private durabilityStatus?: BookDurabilityStatus;
  @state() private milestoneBackupPrompt: MilestoneBackupPrompt | null = null;
  @state() private canUndo = false;
  @state() private canRedo = false;
  @state() private reconciliationDraftsSnapshot: ReconciliationDraftMap;
  @state() private autoEnterBannerDismissedForBook = '';
  @state() private holidayRegion: HolidayCalendarRegion = loadAppSettings().holidayRegion;
  @state() private driveConfigured = isGoogleDriveConfigured();
  private unsubSettings?: () => void;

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
        onActiveDocChanged: (docId) => this.router.setActiveDocId(docId),
        onToast: (msg, tone) => this.showToast(msg, tone),
      },
    });
    this.commands = new AppCommandController(this, {
      persistence: this.persistence,
      router: this.router,
      getLedgerState: () => this.ledgerState,
      getGlobalDialogs: () => this.globalDialogs,
      getWorkspaceOutlet: () => this.workspaceOutlet,
      showToast: (msg, tone) => this.showToast(msg, tone),
    });

    this.ledgerState = this.persistence.sessionStore.state;
    this.reconciliationDraftsSnapshot = this.persistence.reconciliationDrafts.snapshot;
    this.bookName = this.persistence.sessionStore.bookName;
    this.isHydrated = this.persistence.isHydrated;
    this.hasActiveBook = this.persistence.hasActiveBook;
    this.durabilityStatus = this.persistence.durabilityStatus;
    this.milestoneBackupPrompt = this.persistence.milestoneBackupPrompt;
    this.shellWindow = new ShellWindowController(this, {
      onKeyDown: this.commands.handleGlobalKeyDown,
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
    // Register Service Worker strictly in production builds
    const env = (import.meta as unknown as { env?: { PROD?: boolean; BASE_URL?: string } }).env;
    if (env?.PROD) {
      void registerOfflineServiceWorker(navigator.serviceWorker, {
        baseUrl: env.BASE_URL,
      });
    }
    this.holidayRegion = loadAppSettings().holidayRegion;
    this.driveConfigured = isGoogleDriveConfigured();
    this.unsubSettings = subscribeAppSettings((next) => {
      this.holidayRegion = next.holidayRegion;
      this.driveConfigured = isGoogleDriveConfigured();
    });
    void this.persistence.connect();
  }

  public disconnectedCallback(): void {
    super.disconnectedCallback();
    this.unsubSettings?.();
    this.unsubSettings = undefined;
    this.persistence.disconnect();
  }

  private syncStoreSnapshot(): void {
    const store = this.persistence.sessionStore;
    this.ledgerState = store.state;
    this.bookName = this.persistence.bookName;
    this.isHydrated = this.persistence.isHydrated;
    this.hasActiveBook = this.persistence.hasActiveBook;
    this.hasUnsavedChanges = store.hasUnsavedFileChanges;
    this.supportsDirectSave = this.persistence.supportsDirectSave;
    this.isMemoryFallback = this.persistence.isUsingMemoryFallback;
    this.readOnly = this.persistence.isReadOnly;
    this.readOnlyReason = this.persistence.readOnlyReason;
    this.sessionConflict = this.persistence.activeConflict;
    this.recentDrafts = this.persistence.recentDrafts;
    this.durabilityStatus = this.persistence.durabilityStatus;
    this.milestoneBackupPrompt = this.persistence.milestoneBackupPrompt;
    this.canUndo = !this.readOnly && store.canUndo;
    this.canRedo = !this.readOnly && store.canRedo;
    this.reconciliationDraftsSnapshot = this.persistence.reconciliationDrafts.snapshot;
    this.router.syncActiveAccount(this.ledgerState.accounts);
  }

  private showToast(message: string, tone: 'info' | 'error' = 'info'): void {
    this.toast.show(message, tone);
  }

  protected render() {
    const { prefs, activeView, referenceDate } = this.router;
    const overdueAuto = getOverdueAutoEnterOccurrences(
      this.ledgerState,
      referenceDate,
      120,
      this.holidayRegion,
    );
    const showAutoBanner =
      this.isHydrated &&
      this.hasActiveBook &&
      overdueAuto.length > 0 &&
      this.autoEnterBannerDismissedForBook !== this.bookName;
    const updateBannerMessage = this.shellWindow.updateOrOfflineMessage;
    const showSwUpdateActions =
      this.shellWindow.swUpdateReady && !this.shellWindow.swUpdateDismissed;

    return html`
      <te-topbar
        .wcoVisible=${this.shellWindow.wcoVisible}
        .wcoInsets=${this.shellWindow.wcoInsets}
        .bookName=${this.bookName}
        .hasUnsavedChanges=${this.hasUnsavedChanges}
        .supportsDirectSave=${this.supportsDirectSave}
        .isMemoryFallback=${this.isMemoryFallback}
        .readOnly=${this.readOnly}
        .durabilityStatus=${this.durabilityStatus}
        .milestoneBackupPrompt=${this.milestoneBackupPrompt}
        .accounts=${this.ledgerState.accounts}
        .openAccountTabs=${prefs.openAccountTabs}
        .activeAccountId=${prefs.activeAccountId}
        .isLedgerViewActive=${activeView === 'ledgers'}
        .splitActive=${Boolean(prefs.splitAccountId)}
        .canUndo=${this.canUndo}
        .canRedo=${this.canRedo}
        .themePref=${this.theme.current}
        .hasActiveBook=${this.hasActiveBook}
        .driveConfigured=${this.driveConfigured || isGoogleDriveConfigured()}
        .isDriveBacked=${Boolean(this.persistence.activeDriveBinding)}
        @toggle-nav=${() => this.router.updatePrefs({ navCollapsed: !prefs.navCollapsed })}
        @open-start-picker=${() => void this.persistence.returnToStartPicker()}
        @open-kmy=${() => void this.persistence.openLocalKmyFile()}
        @open-from-drive=${() => this.handleOpenFromGoogleDrive()}
        @save-to-drive=${(e: CustomEvent<{ chooseFolder?: boolean }>) =>
          this.handleSaveToGoogleDrive(Boolean(e.detail?.chooseFolder))}
        @open-drive-settings=${() => void this.globalDialogs?.openSettings('cloud')}
        @import-kmy-file=${(e: CustomEvent<{ file: File }>) =>
          void this.persistence.importFallbackFile(e.detail.file)}
        @save-kmy=${() => void this.persistence.saveOrExportBook()}
        @download-milestone-backup=${() => void this.persistence.downloadMilestoneBackup()}
        @select-account-tab=${(e: CustomEvent<{ accountId: string }>) =>
          this.router.navigateTo('ledgers', e.detail.accountId)}
        @close-account-tab=${(e: CustomEvent<{ accountId: string }>) =>
          this.router.closeAccountTab(e.detail.accountId)}
        @toggle-split-pane=${() => this.router.toggleSplitLedger(this.ledgerState.accounts)}
        @open-find-transactions=${() => this.globalDialogs?.openFindTransactions()}
        @open-consistency-check=${() => this.globalDialogs?.openConsistencyCheck()}
        @open-quick-switch=${() => this.globalDialogs?.openQuickSwitcher()}
        @open-settings=${() => void this.globalDialogs?.openSettings()}
        @undo=${() => this.persistence.undo()}
        @redo=${() => this.persistence.redo()}
        @cycle-theme=${() => this.theme.cycle()}
      ></te-topbar>

      <te-sw-update-banner
        .message=${updateBannerMessage ?? ''}
        .showUpdateActions=${showSwUpdateActions}
        .offline=${this.shellWindow.preloadErrorOffline}
        @apply-sw-update=${() => this.shellWindow.applyServiceWorkerUpdate()}
        @dismiss-sw-update=${() => this.shellWindow.dismissServiceWorkerUpdate()}
      ></te-sw-update-banner>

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
            this.commands.handleEnterScheduleOccurrence(e.detail, false);
          }}
          @enter-schedule-edit=${(
            e: CustomEvent<UpcomingScheduleOccurrence | ScheduledCalendarOccurrence>,
          ) => {
            e.stopPropagation();
            this.commands.handleEnterScheduleOccurrence(e.detail, true);
          }}
          @skip-schedule=${(
            e: CustomEvent<UpcomingScheduleOccurrence | ScheduledCalendarOccurrence>,
          ) => {
            e.stopPropagation();
            this.commands.executeCommand({
              type: 'skip-schedule-occurrence',
              scheduleId: e.detail.scheduleId,
              rawDueDate: e.detail.rawDueDate,
            });
          }}
        >
          ${
            this.isHydrated && this.hasActiveBook && this.readOnly
              ? html`
                  <te-read-only-banner
                    .reason=${this.readOnlyReason}
                    @take-over-ledger=${() => void this.persistence.takeOverActiveLedger()}
                    @open-as-copy=${() => void this.persistence.openActiveAsCopy()}
                    @open-start-picker=${() => void this.persistence.returnToStartPicker()}
                  ></te-read-only-banner>
                `
              : nothing
          }
          ${
            showAutoBanner
              ? html`
                  <te-overdue-autoenter-banner
                    .count=${overdueAuto.length}
                    .referenceDate=${referenceDate}
                    @enter-all=${() =>
                      this.commands.handleBatchEnterOverdueAutoSchedules(overdueAuto)}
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
            .recentDrafts=${this.recentDrafts}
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
            .forecastReportTarget=${this.router.forecastReportTarget}
            .savedReportTarget=${this.router.savedReportTarget}
            @open-kmy=${() => void this.persistence.openLocalKmyFile()}
            @open-from-drive=${() => this.handleOpenFromGoogleDrive()}
            @create-new-book=${() => void this.persistence.createNewBlankBook()}
            @load-demo-book=${() => void this.persistence.loadDemoBook()}
            @open-draft=${(e: CustomEvent<{ docId: string }>) =>
              void this.persistence.openDraftById(e.detail.docId)}
            @delete-draft=${(e: CustomEvent<{ docId: string; title: string }>) =>
              this.globalDialogs?.openConfirm({
                title: 'Remove Recent Ledger',
                message: `Remove "${e.detail.title}" from local browser storage? Any backing .kmy file on disk will not be deleted.`,
                confirmLabel: 'Remove',
                onConfirm: () => void this.persistence.deleteDraftById(e.detail.docId),
              })}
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
            @open-forecast-report=${() => this.router.openForecastReport()}
            @open-saved-report=${(e: CustomEvent<{ reportId: string }>) =>
              this.router.openSavedReport(e.detail.reportId)}
          ></te-workspace-outlet>
        </main>
      </div>

      <te-global-dialogs
        .ledgerState=${this.ledgerState}
        .referenceDate=${referenceDate}
        .hasActiveBook=${this.hasActiveBook}
        .activeAccountId=${prefs.activeAccountId}
        .sessionConflict=${this.sessionConflict}
        .toastMessage=${this.toast.message}
        .toastTone=${this.toast.variant === 'error' ? 'error' : 'info'}
        .toastSeq=${this.toast.seq}
        @dialog-load-error=${(e: CustomEvent<{ message: string }>) =>
          this.showToast(e.detail.message, 'error')}
        @dismiss-toast=${() => this.toast.clear()}
        @open-start-picker=${() => void this.persistence.returnToStartPicker()}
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
        @statement-imported=${this.commands.handleStatementImported}
        @session-conflict-resolve=${(e: CustomEvent<SessionConflictResolveDetail>) =>
          void this.persistence.handleConflictResolve(e.detail.action)}
        @merge-conflict=${() => void this.persistence.replayLocalOntoDiskFile()}
        @settings-saved=${(e: CustomEvent<SettingsSavedDetail>) => this.handleSettingsSaved(e.detail)}
      ></te-global-dialogs>
    `;
  }

  private handleOpenFromGoogleDrive(): void {
    if (!isGoogleDriveConfigured()) {
      void this.globalDialogs?.openSettings('cloud', { showOpenDriveAction: true });
      return;
    }
    void this.persistence.openFromGoogleDrive();
  }

  private handleSaveToGoogleDrive(chooseFolder: boolean): void {
    if (!isGoogleDriveConfigured()) {
      void this.globalDialogs?.openSettings('cloud', { showOpenDriveAction: true });
      return;
    }
    void this.persistence.saveCurrentBookToGoogleDrive({ chooseFolder });
  }

  private handleSettingsSaved(detail: SettingsSavedDetail): void {
    this.driveConfigured = isGoogleDriveConfigured();
    this.showToast('Saved settings');
    if (detail.openGoogleDriveNow) {
      void this.persistence.openFromGoogleDrive();
    }
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-app': TeApp;
  }
}
