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
  type Account,
  type IsoDate,
  type LedgerCommand,
  type LedgerState,
  type ScheduledCalendarOccurrence,
  type TransactionFilterSpec,
  type UpcomingScheduleOccurrence,
} from '@twinentry/core';
import { createHouseholdDemoLedger } from '@twinentry/kmy';
import { observeWindowControlsOverlay, registerOfflineServiceWorker } from '@twinentry/pwa/client';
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
import './components/te-conflict-dialog.js';
import './components/te-find-transactions-dialog.js';
import './components/te-nav-rail.js';
import './components/te-quick-switcher.js';
import './components/te-topbar.js';
import type { TeTopbar } from './components/te-topbar.js';
import './components/te-welcome-screen.js';
import { FilePersistenceController } from './controllers/file-persistence-controller.js';
import {
  isLedgerCommandEnvelope,
  type ConfirmActionRequest,
  type LedgerCommandEnvelope,
} from './state/command-event.js';
import { syncBrowserQueryString } from './state/url-search-sync.js';
import {
  loadWorkspacePrefs,
  parseUrlViewState,
  resolveReferenceDate,
  saveWorkspacePrefs,
  serializeUrlViewState,
  type LedgerFilterSpec,
  type NavSection,
  type WorkspaceLayoutPrefs,
} from './state/workspace-state.js';
import './views/budgets-view.js';
import './views/entities/te-accounts-view.js';
import './views/entities/te-categories-view.js';
import './views/entities/te-institutions-view.js';
import './views/entities/te-payees-view.js';
import './views/entities/te-tags-view.js';
import './views/home-view.js';
import './views/investments-view.js';
import './views/ledger-pane.js';
import type { TeLedgerPane } from './views/ledger-pane.js';
import './views/prices-view.js';
import './views/reports-view.js';
import type { BudgetReportTarget, ReconciliationReportTarget } from './views/reports-view.js';
import './views/schedules-view.js';
import './views/schedules/te-enter-schedule-dialog.js';
import type { TeEnterScheduleDialog } from './views/schedules/te-enter-schedule-dialog.js';

@customElement('te-app')
export class TeApp extends LitElement {
  static styles = [teTokensCss, teAppCss];

  private readonly persistence: FilePersistenceController;
  private unsubWco?: () => void;
  private toastTimer?: ReturnType<typeof setTimeout>;
  private waitingServiceWorker?: ServiceWorker;

  @state()
  private ledgerState: LedgerState;

  @state()
  private activeView: NavSection = 'home';

  @state()
  private prefs: WorkspaceLayoutPrefs;

  @state()
  private referenceDate: IsoDate;

  @state()
  private demoDateParam?: IsoDate;

  @state()
  private demoFlagParam?: boolean;

  @state()
  private isHydrated = false;

  @state()
  private hasActiveBook = false;

  @state()
  private themePref: ThemePreference = 'system';

  @state()
  private bookName = 'Maple Household.kmy';

  @state()
  private hasUnsavedChanges = false;

  @state()
  private supportsDirectSave = false;

  @state()
  private isMemoryFallback = false;

  @state()
  private canUndo = false;

  @state()
  private canRedo = false;

  @state()
  private wcoInsetLeft = 0;

  @state()
  private quickSwitchOpen = false;

  @state()
  private findTransactionsOpen = false;

  @state()
  private pendingReportFilter?: { readonly filter: TransactionFilterSpec; readonly seq: number };
  private reportFilterSeq = 0;

  @state()
  private conflictModalOpen = false;

  @state()
  private conflictMessage = '';

  @state()
  private confirmRequest: ConfirmActionRequest | null = null;

  @state()
  private drilldownFilter: LedgerFilterSpec = {};

  @state()
  private focusedPayeeId = '';

  @state()
  private budgetReportTarget?: BudgetReportTarget;
  private budgetReportSeq = 0;

  @state()
  private reconciliationReportTarget?: ReconciliationReportTarget;

  private recReportSeq = 0;

  @state()
  private swUpdateReady = false;

  @state()
  private toastMessage = '';

  @state()
  private toastTone: 'info' | 'error' = 'info';

  @state()
  private autoEnterBannerDismissedForBook = '';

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
    const initialState = isExplicitDemo
      ? createHouseholdDemoLedger()
      : createEmptyLedgerState('USD', this.referenceDate);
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
    this.themePref = readThemePreference();
  }

  public connectedCallback(): void {
    super.connectedCallback();
    applyThemePreferenceToDocument(this.themePref);

    // Register Service Worker strictly in production builds
    const env = (import.meta as unknown as { env?: { PROD?: boolean } }).env;
    if (env?.PROD) {
      void registerOfflineServiceWorker(navigator.serviceWorker, {
        onUpdateWaiting: (sw) => {
          this.waitingServiceWorker = sw as unknown as ServiceWorker;
          this.swUpdateReady = true;
        },
      });
    }

    void this.persistence.connect();

    this.unsubWco = observeWindowControlsOverlay((snap) => {
      this.wcoInsetLeft = snap.visible ? snap.x : 0;
    });

    window.addEventListener('keydown', this.handleGlobalKeyDown);
    window.addEventListener('popstate', this.handlePopState);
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
    this.unsubWco?.();
    if (this.toastTimer) clearTimeout(this.toastTimer);
    window.removeEventListener('keydown', this.handleGlobalKeyDown);
    window.removeEventListener('popstate', this.handlePopState);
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
    this.toastMessage = message;
    this.toastTone = tone;
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      this.toastMessage = '';
    }, 3400);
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

  private handleEnterScheduleOccurrence(
    occ: Pick<
      UpcomingScheduleOccurrence | ScheduledCalendarOccurrence,
      'scheduleId' | 'name' | 'rawDueDate' | 'adjustedDueDate'
    >,
    forceEditDialog: boolean = false,
  ): void {
    const sch = this.ledgerState.schedules[occ.scheduleId];
    if (forceEditDialog || (sch && !sch.fixed)) {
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
    if (!this.waitingServiceWorker) return;
    navigator.serviceWorker?.addEventListener(
      'controllerchange',
      () => {
        window.location.reload();
      },
      { once: true },
    );
    this.waitingServiceWorker.postMessage({ type: 'SKIP_WAITING' });
  }

  private renderMainView() {
    switch (this.activeView) {
      case 'home':
        return html`
          <te-home-view
            .ledgerState=${this.ledgerState}
            .referenceDate=${this.referenceDate}
            @open-account-ledger=${(
              e: CustomEvent<{ accountId: string; transactionId?: string; splitId?: string }>,
            ) =>
              this.openAccountLedgerAt(
                e.detail.accountId,
                e.detail.transactionId,
                e.detail.splitId,
              )}
            @navigate-view=${(e: CustomEvent<{ view: NavSection }>) =>
              this.navigateTo(e.detail.view)}
          ></te-home-view>
        `;

      case 'ledgers':
        return this.prefs.splitAccountId
          ? html`
              <div class="split-ledgers">
                <te-ledger-pane
                  .ledgerState=${this.ledgerState}
                  .accountId=${this.prefs.activeAccountId}
                  .referenceDate=${this.referenceDate}
                  .externalFilter=${this.drilldownFilter}
                  .showReconciliationDividers=${this.prefs.showReconciliationDividers}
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
                    this.drilldownFilter = {};
                  }}
                  @account-change=${(e: CustomEvent<{ accountId: string }>) =>
                    this.navigateTo('ledgers', e.detail.accountId)}
                  @open-account-ledger=${(
                    e: CustomEvent<{ accountId: string; transactionId?: string; splitId?: string }>,
                  ) =>
                    this.openAccountLedgerAt(
                      e.detail.accountId,
                      e.detail.transactionId,
                      e.detail.splitId,
                    )}
                  @open-payee=${(e: CustomEvent<{ payeeId: string }>) => {
                    this.focusedPayeeId = e.detail.payeeId;
                    this.navigateTo('payees');
                  }}
                ></te-ledger-pane>
                <te-ledger-pane
                  .ledgerState=${this.ledgerState}
                  .accountId=${this.prefs.splitAccountId}
                  .referenceDate=${this.referenceDate}
                  .showReconciliationDividers=${this.prefs.showReconciliationDividers}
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
                  @account-change=${(e: CustomEvent<{ accountId: string }>) =>
                    this.updatePrefs({ splitAccountId: e.detail.accountId })}
                  @open-account-ledger=${(
                    e: CustomEvent<{ accountId: string; transactionId?: string; splitId?: string }>,
                  ) => {
                    this.updatePrefs({ splitAccountId: e.detail.accountId });
                  }}
                  @open-payee=${(e: CustomEvent<{ payeeId: string }>) => {
                    this.focusedPayeeId = e.detail.payeeId;
                    this.navigateTo('payees');
                  }}
                ></te-ledger-pane>
              </div>
            `
          : html`
              <te-ledger-pane
                .ledgerState=${this.ledgerState}
                .accountId=${this.prefs.activeAccountId}
                .referenceDate=${this.referenceDate}
                .externalFilter=${this.drilldownFilter}
                .showReconciliationDividers=${this.prefs.showReconciliationDividers}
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
                  this.drilldownFilter = {};
                }}
                @account-change=${(e: CustomEvent<{ accountId: string }>) =>
                  this.navigateTo('ledgers', e.detail.accountId)}
                @open-account-ledger=${(
                  e: CustomEvent<{ accountId: string; transactionId?: string; splitId?: string }>,
                ) =>
                  this.openAccountLedgerAt(
                    e.detail.accountId,
                    e.detail.transactionId,
                    e.detail.splitId,
                  )}
                @open-payee=${(e: CustomEvent<{ payeeId: string }>) => {
                  this.focusedPayeeId = e.detail.payeeId;
                  this.navigateTo('payees');
                }}
              ></te-ledger-pane>
            `;

      case 'accounts':
        return html`
          <te-accounts-view
            .ledgerState=${this.ledgerState}
            .referenceDate=${this.referenceDate}
            @open-account-ledger=${(
              e: CustomEvent<{ accountId: string; transactionId?: string; splitId?: string }>,
            ) =>
              this.openAccountLedgerAt(
                e.detail.accountId,
                e.detail.transactionId,
                e.detail.splitId,
              )}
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
          ></te-accounts-view>
        `;

      case 'institutions':
        return html`
          <te-institutions-view .ledgerState=${this.ledgerState}></te-institutions-view>
        `;

      case 'categories':
        return html`
          <te-categories-view
            .ledgerState=${this.ledgerState}
            .referenceDate=${this.referenceDate}
            @open-account-ledger=${(
              e: CustomEvent<{ accountId: string; transactionId?: string; splitId?: string }>,
            ) =>
              this.openAccountLedgerAt(
                e.detail.accountId,
                e.detail.transactionId,
                e.detail.splitId,
              )}
          ></te-categories-view>
        `;

      case 'payees':
        return html`
          <te-payees-view
            .ledgerState=${this.ledgerState}
            .initialPayeeId=${this.focusedPayeeId}
            @open-account-ledger=${(
              e: CustomEvent<{ accountId: string; transactionId?: string; splitId?: string }>,
            ) =>
              this.openAccountLedgerAt(
                e.detail.accountId,
                e.detail.transactionId,
                e.detail.splitId,
              )}
          ></te-payees-view>
        `;

      case 'tags':
        return html`
          <te-tags-view
            .ledgerState=${this.ledgerState}
            @open-account-ledger=${(
              e: CustomEvent<{ accountId: string; transactionId?: string; splitId?: string }>,
            ) =>
              this.openAccountLedgerAt(
                e.detail.accountId,
                e.detail.transactionId,
                e.detail.splitId,
              )}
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
              this.budgetReportTarget = {
                budgetId: e.detail.budgetId,
                seq: ++this.budgetReportSeq,
              };
              this.navigateTo('reports');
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
            @report-drilldown=${(e: CustomEvent<LedgerFilterSpec>) => {
              this.drilldownFilter = e.detail;
              this.navigateTo('ledgers', this.prefs.activeAccountId, false);
            }}
            @jump-to-transaction=${(
              e: CustomEvent<{ accountId: string; transactionId: string; splitId?: string }>,
            ) => {
              this.openAccountLedgerAt(
                e.detail.accountId,
                e.detail.transactionId,
                e.detail.splitId,
              );
            }}
            @open-account-ledger=${(
              e: CustomEvent<{ accountId: string; transactionId?: string; splitId?: string }>,
            ) =>
              this.openAccountLedgerAt(
                e.detail.accountId,
                e.detail.transactionId,
                e.detail.splitId,
              )}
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
          ></te-reports-view>
        `;
    }
  }

  protected render() {
    const overdueAuto = getOverdueAutoEnterOccurrences(this.ledgerState, this.referenceDate);
    const showAutoBanner =
      overdueAuto.length > 0 && this.autoEnterBannerDismissedForBook !== this.bookName;

    return html`
      <te-topbar
        .wcoInsetLeft=${this.wcoInsetLeft}
        .bookName=${this.bookName}
        .hasUnsavedChanges=${this.hasUnsavedChanges}
        .supportsDirectSave=${this.supportsDirectSave}
        .isMemoryFallback=${this.isMemoryFallback}
        .accounts=${this.ledgerState.accounts}
        .openAccountTabs=${this.prefs.openAccountTabs}
        .activeAccountId=${this.prefs.activeAccountId}
        .isLedgerViewActive=${this.activeView === 'ledgers'}
        .splitActive=${Boolean(this.prefs.splitAccountId)}
        .canUndo=${this.canUndo}
        .canRedo=${this.canRedo}
        .themePref=${this.themePref}
        .swUpdateReady=${this.swUpdateReady}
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
                  <main class="workspace">
                    <te-welcome-screen
                      @open-kmy=${() => void this.persistence.openLocalKmyFile()}
                      @create-new-book=${() => void this.persistence.createNewBlankBook()}
                      @load-demo-book=${() => void this.persistence.loadDemoBook()}
                    ></te-welcome-screen>
                  </main>
                `
              : html`
                  <te-nav-rail
                    .activeView=${this.activeView}
                    .collapsed=${this.prefs.navCollapsed}
                    @select-view=${(e: CustomEvent<{ view: NavSection }>) =>
                      this.navigateTo(e.detail.view)}
                  ></te-nav-rail>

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
                            <div class="auto-enter-banner" data-testid="overdue-autoenter-banner">
                              <span>
                                <strong>${overdueAuto.length}</strong>
                                overdue auto-enter
                                ${overdueAuto.length === 1 ? 'schedule is' : 'schedules are'} ready
                                to post as of ${this.referenceDate}.
                              </span>
                              <div class="auto-enter-actions">
                                <button
                                  type="button"
                                  class="te-btn te-btn-primary te-btn-sm"
                                  data-testid="enter-overdue-autoenter-btn"
                                  @click=${() =>
                                    this.handleBatchEnterOverdueAutoSchedules(overdueAuto)}
                                >
                                  Enter ${overdueAuto.length} Overdue
                                </button>
                                <button
                                  type="button"
                                  class="te-btn te-btn-sm"
                                  @click=${() => this.navigateTo('scheduled')}
                                >
                                  Review in Scheduled
                                </button>
                                <button
                                  type="button"
                                  class="te-btn te-btn-sm"
                                  @click=${() => {
                                    this.autoEnterBannerDismissedForBook = this.bookName;
                                  }}
                                >
                                  Dismiss
                                </button>
                              </div>
                            </div>
                          `
                        : nothing
                    }
                    <div class="workspace-content">${this.renderMainView()}</div>
                  </main>
                `
        }
      </div>

      <te-quick-switcher
        .open=${this.quickSwitchOpen}
        .accounts=${this.ledgerState.accounts}
        @close-quick-switch=${() => {
          this.quickSwitchOpen = false;
        }}
        @open-find-transactions=${() => {
          this.quickSwitchOpen = false;
          if (this.hasActiveBook) {
            this.findTransactionsOpen = true;
          }
        }}
        @quick-select-account=${(e: CustomEvent<{ account: Account }>) => {
          this.quickSwitchOpen = false;
          const a = e.detail.account;
          if (isCategoryAccountType(a.type)) {
            this.drilldownFilter = { categoryId: a.id, globalAllAccounts: true };
            this.navigateTo('ledgers', this.prefs.activeAccountId, false);
          } else if (a.type === 'investment' || a.type === 'stock') {
            this.navigateTo('investments');
          } else {
            this.navigateTo('ledgers', a.id);
          }
        }}
      ></te-quick-switcher>

      <te-find-transactions-dialog
        .open=${this.findTransactionsOpen}
        .ledgerState=${this.ledgerState}
        .referenceDate=${this.referenceDate}
        @close-find-transactions=${() => {
          this.findTransactionsOpen = false;
        }}
        @jump-to-transaction=${(
          e: CustomEvent<{ accountId: string; transactionId: string; splitId?: string }>,
        ) => {
          this.openAccountLedgerAt(e.detail.accountId, e.detail.transactionId, e.detail.splitId);
        }}
        @save-filter-as-report=${(e: CustomEvent<{ filter: TransactionFilterSpec }>) => {
          this.pendingReportFilter = {
            filter: e.detail.filter,
            seq: ++this.reportFilterSeq,
          };
          this.navigateTo('reports');
        }}
      ></te-find-transactions-dialog>

      <te-conflict-dialog
        .open=${this.conflictModalOpen}
        .message=${this.conflictMessage}
        @close-conflict=${() => {
          this.conflictModalOpen = false;
        }}
        @merge-conflict=${() => void this.persistence.replayLocalOntoDiskFile()}
        @overwrite-conflict=${() => void this.persistence.saveOrExportBook(true)}
      ></te-conflict-dialog>

      <te-confirm-dialog
        .open=${this.confirmRequest !== null}
        .modalTitle=${this.confirmRequest?.title ?? 'Confirm Action'}
        .message=${this.confirmRequest?.message ?? ''}
        .confirmLabel=${this.confirmRequest?.confirmLabel ?? 'Confirm'}
        @cancel-confirm=${() => {
          this.confirmRequest = null;
        }}
        @accept-confirm=${() => {
          const fn = this.confirmRequest?.onConfirm;
          this.confirmRequest = null;
          fn?.();
        }}
      ></te-confirm-dialog>

      <te-enter-schedule-dialog .ledgerState=${this.ledgerState}></te-enter-schedule-dialog>

      <te-toast .message=${this.toastMessage} .tone=${this.toastTone}></te-toast>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-app': TeApp;
  }
}
