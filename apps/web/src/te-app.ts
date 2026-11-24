// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Root TwinEntry application shell (`<te-app>`):
 * - 40px top workspace bar (`window-controls-overlay` desktop PWA ready),
 * - Collapsible KMyMoney-style navigation rail,
 * - Open account tab strip & 2-pane side-by-side split ledger mode,
 * - `Cmd/Ctrl+S` direct `.kmy` save (`LocalFileHandleBackend`) + Import/Export fallback,
 * - External `.kmy` conflict resolution modal (`replayPendingOntoRemote`),
 * - `Cmd/Ctrl+K` Quick Switcher modal & Undo/Redo keyboard routing.
 */

import {
  computeAccountBalances,
  computeLoanAmortizationBreakdown,
  formatAccountPath,
  isCategoryAccountType,
  isStandardRootAccountId,
  negRational,
  parseRational,
  type IsoDate,
  type LedgerCommand,
  type LedgerState,
  type Split,
  type UpcomingScheduleOccurrence,
} from '@twinentry/core';
import {
  DEMO_REFERENCE_DATE,
  createHouseholdDemoLedger,
  decodeKmyBytes,
  encodeKmyBytes,
} from '@twinentry/kmy';
import {
  observeWindowControlsOverlay,
  registerOfflineServiceWorker,
} from '@twinentry/pwa/client';
import {
  LedgerSessionStore,
  LocalFileHandleBackend,
  ManualFileBackend,
  supportsFileSystemAccessApi,
  syncBrowserQueryString,
  type FileSystemFileHandleLike,
  type StorageBackend,
} from '@twinentry/state';
import {
  applyThemePreferenceToDocument,
  dispatchKeyboardShortcut,
  readThemePreference,
  teTokensCss,
  type ThemePreference,
} from '@twinentry/ui';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import {
  loadWorkspacePrefs,
  parseUrlViewState,
  resolveReferenceDate,
  saveWorkspacePrefs,
  serializeUrlViewState,
  type NavSection,
  type WorkspaceLayoutPrefs,
} from './state/workspace-state.js';
import './views/entities-view.js';
import './views/home-view.js';
import './views/investments-view.js';
import './views/ledger-pane.js';
import './views/prices-view.js';
import './views/reports-view.js';
import type { ReportDrilldownEventDetail } from './views/reports-view.js';
import './views/schedules-view.js';

interface NavItemSpec {
  readonly id: NavSection;
  readonly label: string;
  readonly short: string;
}

const NAV_ITEMS: readonly NavItemSpec[] = [
  { id: 'home', label: 'Home', short: 'HM' },
  { id: 'ledgers', label: 'Ledgers', short: 'LG' },
  { id: 'accounts', label: 'Accounts', short: 'AC' },
  { id: 'institutions', label: 'Institutions', short: 'IN' },
  { id: 'scheduled', label: 'Scheduled', short: 'SC' },
  { id: 'categories', label: 'Categories', short: 'CT' },
  { id: 'payees', label: 'Payees', short: 'PY' },
  { id: 'tags', label: 'Tags', short: 'TG' },
  { id: 'investments', label: 'Investments', short: 'IV' },
  { id: 'prices', label: 'Prices / FX', short: 'FX' },
  { id: 'reports', label: 'Reports', short: 'RP' },
];

@customElement('te-app')
export class TeApp extends LitElement {
  static styles = [
    teTokensCss,
    css`
      :host {
        display: flex;
        flex-direction: column;
        width: 100vw;
        height: 100vh;
        height: 100dvh;
        background: var(--_te-bg-app);
        overflow: hidden;
      }

      .topbar {
        display: flex;
        align-items: center;
        gap: 8px;
        height: 40px;
        min-height: 40px;
        padding: 0 12px;
        background: var(--_te-bg-subtle);
        border-bottom: 1px solid var(--_te-border-strong);
        user-select: none;
        -webkit-app-region: drag;
      }

      .topbar button,
      .topbar select,
      .topbar input,
      .topbar label {
        -webkit-app-region: no-drag;
      }

      .brand {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        font-size: 13px;
        font-weight: 800;
        letter-spacing: -0.01em;
      }

      .book-pill {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 2px 8px;
        border-radius: var(--_te-radius-sm);
        background: var(--_te-bg-surface);
        border: 1px solid var(--_te-border);
        font-size: 12px;
      }

      .tab-strip {
        display: flex;
        align-items: center;
        gap: 4px;
        overflow-x: auto;
        flex: 1;
        min-width: 0;
      }

      .acct-tab {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        height: 26px;
        padding: 0 9px;
        border-radius: var(--_te-radius-sm);
        border: 1px solid transparent;
        background: transparent;
        font-size: 12px;
        color: var(--_te-text-muted);
        cursor: pointer;
        white-space: nowrap;
      }

      .acct-tab:hover {
        background: var(--_te-bg-hover);
        color: var(--_te-text);
      }

      .acct-tab.active {
        background: var(--_te-bg-surface);
        border-color: var(--_te-border-strong);
        color: var(--_te-text);
        font-weight: 600;
      }

      .body-shell {
        display: flex;
        flex: 1;
        min-height: 0;
      }

      nav.rail {
        display: flex;
        flex-direction: column;
        width: 176px;
        background: var(--_te-bg-subtle);
        border-inline-end: 1px solid var(--_te-border);
        padding: 8px 6px;
        gap: 2px;
        overflow-y: auto;
      }

      nav.rail.collapsed {
        width: 54px;
      }

      .nav-btn {
        display: flex;
        align-items: center;
        gap: 9px;
        height: 32px;
        padding: 0 10px;
        border-radius: var(--_te-radius-sm);
        border: none;
        background: transparent;
        font-size: 12px;
        font-weight: 500;
        color: var(--_te-text-muted);
        cursor: pointer;
        text-align: left;
      }

      .nav-btn:hover {
        background: var(--_te-bg-hover);
        color: var(--_te-text);
      }

      .nav-btn.active {
        background: var(--_te-bg-selected);
        color: var(--_te-accent);
        font-weight: 700;
      }

      .nav-short {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 24px;
        height: 20px;
        border-radius: 4px;
        font-size: 10px;
        font-weight: 700;
        background: var(--_te-bg-surface);
        border: 1px solid var(--_te-border);
        flex-shrink: 0;
      }

      main.workspace {
        flex: 1;
        min-width: 0;
        min-height: 0;
        overflow: hidden;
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

      .quick-list {
        display: flex;
        flex-direction: column;
        gap: 4px;
        margin-top: 10px;
        max-height: 320px;
        overflow-y: auto;
      }

      .quick-item {
        display: flex;
        justify-content: space-between;
        align-items: center;
        padding: 7px 10px;
        border-radius: var(--_te-radius-sm);
        border: 1px solid var(--_te-border);
        background: var(--_te-bg-surface);
        cursor: pointer;
        text-align: left;
      }

      .quick-item:hover {
        background: var(--_te-bg-hover);
      }
    `,
  ];

  private readonly sessionStore: LedgerSessionStore;
  private storageBackend: StorageBackend;
  private unsubUndo?: () => void;
  private unsubMeta?: () => void;
  private unsubWco?: () => void;
  private toastTimer?: ReturnType<typeof setTimeout>;

  @state()
  private ledgerState: LedgerState;

  @state()
  private activeView: NavSection = 'home';

  @state()
  private prefs: WorkspaceLayoutPrefs;

  @state()
  private referenceDate: IsoDate = DEMO_REFERENCE_DATE;

  @state()
  private demoDateParam?: IsoDate;

  @state()
  private themePref: ThemePreference = 'system';

  @state()
  private bookName = 'Maple Household.kmy';

  @state()
  private hasUnsavedChanges = false;

  @state()
  private canUndo = false;

  @state()
  private canRedo = false;

  @state()
  private wcoInsetLeft = 0;

  @state()
  private quickSwitchOpen = false;

  @state()
  private quickQuery = '';

  @state()
  private conflictModalOpen = false;

  @state()
  private conflictMessage = '';

  @state()
  private drilldownCategoryFilter = '';

  @state()
  private drilldownQueryFilter = '';

  @state()
  private drilldownStartDate = '';

  @state()
  private drilldownEndDate = '';

  @state()
  private drilldownAllAccounts = false;

  @state()
  private toastMessage = '';

  @state()
  private toastTone: 'info' | 'error' = 'info';

  constructor() {
    super();
    const initialUrl = parseUrlViewState(
      typeof window !== 'undefined' ? window.location.search : ''
    );
    this.activeView = initialUrl.view;
    this.demoDateParam = initialUrl.demoDate;
    this.referenceDate = resolveReferenceDate(initialUrl, DEMO_REFERENCE_DATE);
    this.prefs = loadWorkspacePrefs();
    if (initialUrl.accountId) {
      this.prefs = { ...this.prefs, activeAccountId: initialUrl.accountId };
    }

    const demoState = createHouseholdDemoLedger();
    this.sessionStore = new LedgerSessionStore(demoState, {
      bookName: 'Maple Household.kmy',
    });
    this.ledgerState = this.sessionStore.state;
    this.storageBackend = new ManualFileBackend('Maple Household.kmy');
    this.themePref = readThemePreference();
  }

  public connectedCallback(): void {
    super.connectedCallback();
    applyThemePreferenceToDocument(this.themePref);
    void registerOfflineServiceWorker();

    this.unsubUndo = this.sessionStore.undoStore.subscribe((next) => {
      this.ledgerState = next;
      this.syncStoreFlags();
      void this.sessionStore.persistWorkingSnapshot();
    });
    this.unsubMeta = this.sessionStore.subscribeMeta(() => {
      this.syncStoreFlags();
    });

    this.unsubWco = observeWindowControlsOverlay((snap) => {
      this.wcoInsetLeft = snap.visible ? snap.x : 0;
    });

    window.addEventListener('keydown', this.handleGlobalKeyDown);
    window.addEventListener('popstate', this.handlePopState);
    window.addEventListener('storage', this.handleCrossTabStorage);

    // Restore saved IndexedDB working ledger unless launched in explicit ?demoDate mode
    if (!this.demoDateParam) {
      void this.sessionStore.restoreWorkingSnapshot().then((restored) => {
        if (restored) {
          this.ledgerState = this.sessionStore.state;
          this.bookName = this.sessionStore.bookName;
          this.syncStoreFlags();
        }
      });
    }
  }

  public disconnectedCallback(): void {
    super.disconnectedCallback();
    this.unsubUndo?.();
    this.unsubMeta?.();
    this.unsubWco?.();
    window.removeEventListener('keydown', this.handleGlobalKeyDown);
    window.removeEventListener('popstate', this.handlePopState);
    window.removeEventListener('storage', this.handleCrossTabStorage);
  }

  private syncStoreFlags(): void {
    this.bookName = this.sessionStore.bookName;
    this.hasUnsavedChanges = this.sessionStore.hasUnsavedFileChanges;
    this.canUndo = this.sessionStore.undoStore.canUndo;
    this.canRedo = this.sessionStore.undoStore.canRedo;
  }

  private showToast(message: string, tone: 'info' | 'error' = 'info'): void {
    this.toastMessage = message;
    this.toastTone = tone;
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      this.toastMessage = '';
    }, 3200);
  }

  private handlePopState = (): void => {
    const parsed = parseUrlViewState(window.location.search);
    this.activeView = parsed.view;
    if (parsed.accountId) {
      this.updatePrefs({ activeAccountId: parsed.accountId });
    }
  };

  private handleCrossTabStorage = (ev: StorageEvent): void => {
    if (ev.key === 'color-scheme') {
      this.themePref = readThemePreference();
      applyThemePreferenceToDocument(this.themePref);
    }
  };

  private handleGlobalKeyDown = (ev: KeyboardEvent): void => {
    dispatchKeyboardShortcut(ev, {
      onSave: () => {
        void this.saveOrExportBook();
      },
      onQuickSwitch: () => {
        this.quickSwitchOpen = !this.quickSwitchOpen;
        this.quickQuery = '';
      },
      onUndo: () => {
        if (this.sessionStore.undoStore.undo()) {
          this.showToast('Undid last change');
        }
      },
      onRedo: () => {
        if (this.sessionStore.undoStore.redo()) {
          this.showToast('Redid change');
        }
      },
      onEscape: () => {
        if (this.quickSwitchOpen) this.quickSwitchOpen = false;
      },
    });
  };

  private navigateTo(
    view: NavSection,
    accountId?: string,
    clearDrilldown: boolean = true
  ): void {
    this.activeView = view;
    if (clearDrilldown) {
      this.drilldownCategoryFilter = '';
      this.drilldownQueryFilter = '';
      this.drilldownStartDate = '';
      this.drilldownEndDate = '';
      this.drilldownAllAccounts = false;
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
      }),
      'push'
    );
  }

  private updatePrefs(patch: Partial<WorkspaceLayoutPrefs>): void {
    this.prefs = { ...this.prefs, ...patch };
    saveWorkspacePrefs(this.prefs);
  }

  private dispatchCommand(command: LedgerCommand): void {
    try {
      this.sessionStore.dispatch(command);
    } catch (err) {
      this.showToast(err instanceof Error ? err.message : String(err), 'error');
    }
  }

  private handleEnterScheduleOccurrence(occ: UpcomingScheduleOccurrence): void {
    const sch = this.ledgerState.schedules[occ.scheduleId];
    if (!sch) return;

    // Dynamically recompute principal vs. interest split for amortized loan payments
    let overrideSplits: Array<Omit<Split, 'id'> & { id?: string }> | undefined;
    if (sch.type === 'loan-payment') {
      const loanSplit = sch.templateTransaction.splits.find((s) => {
        const a = this.ledgerState.accounts[s.accountId];
        return a?.type === 'loan' || a?.type === 'asset-loan';
      });
      const loanAcct = loanSplit ? this.ledgerState.accounts[loanSplit.accountId] : undefined;
      if (loanAcct?.loan) {
        const summary = computeAccountBalances(this.ledgerState, occ.adjustedDueDate);
        const currentPrincipal = summary.byAccount[loanAcct.id]?.nativeTotal;
        if (currentPrincipal) {
          const breakdown = computeLoanAmortizationBreakdown(
            currentPrincipal,
            loanAcct.loan.interestRatePercent,
            loanAcct.loan.periodicPayment,
            loanAcct.loan.compoundingFrequency ?? 12
          );
          const paySplit = sch.templateTransaction.splits.find(
            (s) => s.accountId !== loanAcct.id && s.accountId !== loanAcct.loan?.interestCategoryId
          );
          if (paySplit && loanAcct.loan.interestCategoryId) {
            overrideSplits = [
              {
                ...paySplit,
                value: negRational(breakdown.totalPayment),
                shares: negRational(breakdown.totalPayment),
              },
              {
                ...loanSplit!,
                action: 'amortization',
                value: breakdown.principalPortion,
                shares: breakdown.principalPortion,
              },
              {
                accountId: loanAcct.loan.interestCategoryId,
                payeeId: paySplit.payeeId,
                action: 'interest',
                tagIds: paySplit.tagIds,
                reconcileState: 'not-reconciled',
                value: breakdown.interestPortion,
                shares: breakdown.interestPortion,
              },
            ];
          }
        }
      }
    }

    this.dispatchCommand({
      type: 'enter-schedule-occurrence',
      scheduleId: occ.scheduleId,
      rawDueDate: occ.rawDueDate,
      postDate: occ.adjustedDueDate,
      overrideSplits,
    });
    this.showToast(`Entered scheduled transaction "${occ.name}"`);
  }

  private async openLocalKmyFile(): Promise<void> {
    if (supportsFileSystemAccessApi(window)) {
      try {
        const picker = (
          window as unknown as {
            showOpenFilePicker: (opts: unknown) => Promise<FileSystemFileHandleLike[]>;
          }
        ).showOpenFilePicker;
        const [handle] = await picker({
          multiple: false,
          types: [
            {
              description: 'KMyMoney Files (.kmy, .xml)',
              accept: {
                'application/x-kmymoney': ['.kmy'],
                'application/xml': ['.xml'],
              },
            },
          ],
        });
        if (!handle) return;
        const backend = new LocalFileHandleBackend(handle);
        const loaded = await backend.load();
        const decoded = await decodeKmyBytes(loaded.bytes);
        this.storageBackend = backend;
        this.sessionStore.loadBook(decoded.state, loaded.fileName, loaded.revision);
        await this.sessionStore.persistWorkingSnapshot();
        this.showToast(`Opened ${loaded.fileName}`);
        return;
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
      }
    }

    // Fallback hidden file input
    const input = this.renderRoot.querySelector<HTMLInputElement>('#hidden-kmy-input');
    input?.click();
  }

  private async handleHiddenFileInput(ev: Event): Promise<void> {
    const input = ev.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;

    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const decoded = await decodeKmyBytes(bytes);
      this.storageBackend = new ManualFileBackend(file.name, bytes);
      this.sessionStore.loadBook(decoded.state, file.name, {
        etag: `import:${file.lastModified}:${file.size}`,
      });
      await this.sessionStore.persistWorkingSnapshot();
      this.showToast(`Imported ${file.name}`);
    } catch (err) {
      this.showToast(
        `Failed to parse KMyMoney file: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    }
  }

  private async saveOrExportBook(forceOverwrite: boolean = false): Promise<void> {
    const compress = !this.bookName.toLowerCase().endsWith('.xml');
    const bytes = await encodeKmyBytes(this.ledgerState, { compress });

    if (this.storageBackend.supportsDirectSave) {
      const outcome = await this.storageBackend.save(bytes, {
        expectedRevision: this.sessionStore.lastSyncedRevision ?? undefined,
        forceOverwrite,
      });
      if (outcome.ok) {
        this.sessionStore.markSynced(outcome.revision);
        await this.sessionStore.persistWorkingSnapshot();
        this.conflictModalOpen = false;
        this.showToast(`Saved directly to ${this.storageBackend.displayName}`);
        return;
      }
      if (outcome.reason === 'conflict') {
        this.conflictMessage = outcome.message;
        this.conflictModalOpen = true;
        return;
      }
      this.showToast(outcome.message, 'error');
      return;
    }

    // Download .kmy / .xml blob
    const blob = new Blob([bytes.slice().buffer], {
      type: compress ? 'application/gzip' : 'application/xml',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = this.bookName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);

    const saved = await this.storageBackend.save(bytes);
    if (saved.ok) {
      this.sessionStore.markSynced(saved.revision);
      await this.sessionStore.persistWorkingSnapshot();
    }
    this.showToast(`Exported ${this.bookName}`);
  }

  private async replayLocalOntoDiskFile(): Promise<void> {
    try {
      const loaded = await this.storageBackend.load();
      const decoded = await decodeKmyBytes(loaded.bytes);
      const replay = this.sessionStore.replayPendingOntoRemote(
        decoded.state,
        loaded.revision
      );
      this.conflictModalOpen = false;
      this.showToast(
        `Merged ${replay.appliedCount} local edit(s) onto updated ${loaded.fileName}`
      );
    } catch (err) {
      this.showToast(err instanceof Error ? err.message : String(err), 'error');
    }
  }

  private cycleTheme(): void {
    const next: ThemePreference =
      this.themePref === 'system'
        ? 'light'
        : this.themePref === 'light'
          ? 'dark'
          : 'system';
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
          id !== this.prefs.activeAccountId
      ) ??
      this.prefs.activeAccountId;
    this.updatePrefs({ splitAccountId: candidate });
    if (this.activeView !== 'ledgers') {
      this.navigateTo('ledgers');
    }
  }

  private renderMainView() {
    switch (this.activeView) {
      case 'home':
        return html`
          <te-home-view
            .ledgerState=${this.ledgerState}
            .referenceDate=${this.referenceDate}
            @open-account-ledger=${(e: CustomEvent<{ accountId: string }>) =>
              this.navigateTo('ledgers', e.detail.accountId)}
            @navigate-view=${(e: CustomEvent<{ view: NavSection }>) =>
              this.navigateTo(e.detail.view)}
            @enter-schedule=${(e: CustomEvent<UpcomingScheduleOccurrence>) =>
              this.handleEnterScheduleOccurrence(e.detail)}
            @skip-schedule=${(e: CustomEvent<UpcomingScheduleOccurrence>) =>
              this.dispatchCommand({
                type: 'skip-schedule-occurrence',
                scheduleId: e.detail.scheduleId,
                rawDueDate: e.detail.rawDueDate,
              })}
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
                  @account-change=${(e: CustomEvent<{ accountId: string }>) =>
                    this.navigateTo('ledgers', e.detail.accountId)}
                  @ledger-command=${(e: CustomEvent<LedgerCommand>) =>
                    this.dispatchCommand(e.detail)}
                ></te-ledger-pane>
                <te-ledger-pane
                  .ledgerState=${this.ledgerState}
                  .accountId=${this.prefs.splitAccountId}
                  .referenceDate=${this.referenceDate}
                  @account-change=${(e: CustomEvent<{ accountId: string }>) =>
                    this.updatePrefs({ splitAccountId: e.detail.accountId })}
                  @ledger-command=${(e: CustomEvent<LedgerCommand>) =>
                    this.dispatchCommand(e.detail)}
                ></te-ledger-pane>
              </div>
            `
          : html`
              <te-ledger-pane
                .ledgerState=${this.ledgerState}
                .accountId=${this.prefs.activeAccountId}
                .referenceDate=${this.referenceDate}
                .externalSearchQuery=${this.drilldownQueryFilter}
                .externalCategoryFilter=${this.drilldownCategoryFilter}
                .externalStartDate=${this.drilldownStartDate}
                .externalEndDate=${this.drilldownEndDate}
                .externalAllAccounts=${this.drilldownAllAccounts}
                @account-change=${(e: CustomEvent<{ accountId: string }>) =>
                  this.navigateTo('ledgers', e.detail.accountId)}
                @ledger-command=${(e: CustomEvent<LedgerCommand>) =>
                  this.dispatchCommand(e.detail)}
              ></te-ledger-pane>
            `;

      case 'accounts':
      case 'institutions':
      case 'categories':
      case 'payees':
      case 'tags':
        return html`
          <te-entities-view
            .ledgerState=${this.ledgerState}
            .mode=${this.activeView}
            .referenceDate=${this.referenceDate}
            @open-account-ledger=${(e: CustomEvent<{ accountId: string }>) =>
              this.navigateTo('ledgers', e.detail.accountId)}
            @ledger-command=${(e: CustomEvent<LedgerCommand>) =>
              this.dispatchCommand(e.detail)}
          ></te-entities-view>
        `;

      case 'scheduled':
        return html`
          <te-schedules-view
            .ledgerState=${this.ledgerState}
            .referenceDate=${this.referenceDate}
            @enter-schedule=${(e: CustomEvent<UpcomingScheduleOccurrence>) =>
              this.handleEnterScheduleOccurrence(e.detail)}
            @ledger-command=${(e: CustomEvent<LedgerCommand>) =>
              this.dispatchCommand(e.detail)}
          ></te-schedules-view>
        `;

      case 'investments':
        return html`
          <te-investments-view
            .ledgerState=${this.ledgerState}
            .referenceDate=${this.referenceDate}
            @ledger-command=${(e: CustomEvent<LedgerCommand>) =>
              this.dispatchCommand(e.detail)}
          ></te-investments-view>
        `;

      case 'prices':
        return html`
          <te-prices-view
            .ledgerState=${this.ledgerState}
            .referenceDate=${this.referenceDate}
            @ledger-command=${(e: CustomEvent<LedgerCommand>) =>
              this.dispatchCommand(e.detail)}
          ></te-prices-view>
        `;

      case 'reports':
        return html`
          <te-reports-view
            .ledgerState=${this.ledgerState}
            .referenceDate=${this.referenceDate}
            @report-drilldown=${(e: CustomEvent<ReportDrilldownEventDetail>) => {
              this.drilldownCategoryFilter = e.detail.categoryId ?? '';
              this.drilldownQueryFilter = e.detail.query ?? '';
              this.drilldownStartDate = e.detail.startDate ?? '';
              this.drilldownEndDate = e.detail.endDate ?? '';
              this.drilldownAllAccounts = true;
              this.navigateTo('ledgers', this.prefs.activeAccountId, false);
            }}
          ></te-reports-view>
        `;

      default:
        return html`
          <div style="padding:24px;color:var(--_te-text-muted)">
            Loading ${this.activeView} workspace…
          </div>
        `;
    }
  }

  protected render() {
    const quickMatches = Object.values(this.ledgerState.accounts)
      .filter((a) => !isStandardRootAccountId(a.id))
      .filter((a) =>
        !this.quickQuery.trim()
          ? true
          : formatAccountPath(this.ledgerState.accounts, a.id)
              .toLowerCase()
              .includes(this.quickQuery.trim().toLowerCase())
      )
      .slice(0, 14);

    return html`
      <header
        class="topbar"
        data-doc-region="topbar"
        style="padding-inline-start:${Math.max(12, this.wcoInsetLeft + 12)}px"
      >
        <button
          type="button"
          class="te-btn te-btn-sm"
          title="Toggle navigation sidebar"
          @click=${() => this.updatePrefs({ navCollapsed: !this.prefs.navCollapsed })}
        >
          ☰
        </button>

        <span class="brand">TwinEntry</span>

        <span class="book-pill">
          <strong>${this.bookName}</strong>
          ${this.hasUnsavedChanges
            ? html`<span class="te-badge te-badge-warn" data-testid="unsaved-badge">
                ${this.storageBackend.supportsDirectSave ? 'Unsaved' : 'Unexported'}
              </span>`
            : html`<span class="te-badge te-badge-ok">Synced</span>`}
        </span>

        <input
          id="hidden-kmy-input"
          type="file"
          accept=".kmy,.xml"
          hidden
          @change=${(e: Event) => void this.handleHiddenFileInput(e)}
        />

        <button
          type="button"
          class="te-btn te-btn-sm"
          data-testid="open-kmy-btn"
          @click=${() => void this.openLocalKmyFile()}
        >
          Open .kmy
        </button>

        <button
          type="button"
          class="te-btn te-btn-primary te-btn-sm"
          data-testid="save-kmy-btn"
          @click=${() => void this.saveOrExportBook()}
        >
          ${this.storageBackend.supportsDirectSave ? 'Save' : 'Export .kmy'}
        </button>

        <div class="tab-strip" role="tablist" aria-label="Open ledger accounts">
          ${this.prefs.openAccountTabs.map((tabId) => {
            const acct = this.ledgerState.accounts[tabId];
            if (!acct) return nothing;
            const active =
              this.activeView === 'ledgers' && this.prefs.activeAccountId === tabId;
            return html`
              <button
                type="button"
                role="tab"
                aria-selected=${active ? 'true' : 'false'}
                class="acct-tab ${active ? 'active' : ''}"
                @click=${() => this.navigateTo('ledgers', tabId)}
              >
                <span>${acct.name}</span>
              </button>
            `;
          })}
        </div>

        <button
          type="button"
          class="te-btn te-btn-sm"
          title="Toggle side-by-side 2-pane ledger view"
          data-testid="split-pane-btn"
          @click=${() => this.toggleSplitLedger()}
        >
          ${this.prefs.splitAccountId ? '1-Pane' : '2-Pane'}
        </button>

        <button
          type="button"
          class="te-btn te-btn-sm"
          title="Quick Switcher (Cmd/Ctrl+K)"
          data-testid="quick-switch-btn"
          @click=${() => {
            this.quickSwitchOpen = true;
            this.quickQuery = '';
          }}
        >
          Jump ⌘K
        </button>

        <button
          type="button"
          class="te-btn te-btn-sm"
          title="Undo (Cmd/Ctrl+Z)"
          ?disabled=${!this.canUndo}
          @click=${() => this.sessionStore.undoStore.undo()}
        >
          Undo
        </button>
        <button
          type="button"
          class="te-btn te-btn-sm"
          title="Redo (Cmd/Ctrl+Shift+Z)"
          ?disabled=${!this.canRedo}
          @click=${() => this.sessionStore.undoStore.redo()}
        >
          Redo
        </button>

        <button
          type="button"
          class="te-btn te-btn-sm"
          title="Cycle theme (System / Light / Dark)"
          data-testid="theme-toggle-btn"
          @click=${() => this.cycleTheme()}
        >
          Theme: ${this.themePref}
        </button>
      </header>

      <div class="body-shell">
        <nav
          class="rail ${this.prefs.navCollapsed ? 'collapsed' : ''}"
          aria-label="Primary workspaces"
          data-doc-region="nav-rail"
        >
          ${NAV_ITEMS.map(
            (item) => html`
              <button
                type="button"
                class="nav-btn ${this.activeView === item.id ? 'active' : ''}"
                data-testid="nav-${item.id}"
                title=${item.label}
                @click=${() => this.navigateTo(item.id)}
              >
                <span class="nav-short">${item.short}</span>
                ${!this.prefs.navCollapsed ? html`<span>${item.label}</span>` : nothing}
              </button>
            `
          )}
        </nav>

        <main class="workspace">${this.renderMainView()}</main>
      </div>

      <te-modal
        .open=${this.quickSwitchOpen}
        modalTitle="Jump to Account or Category"
        dialogTestId="quick-switch-modal"
        @close-modal=${() => {
          this.quickSwitchOpen = false;
        }}
      >
        <input
          type="search"
          class="te-input"
          style="width:100%"
          autofocus
          placeholder="Type account or category name…"
          .value=${this.quickQuery}
          @input=${(e: Event) => {
            this.quickQuery = (e.currentTarget as HTMLInputElement).value;
          }}
        />
        <div class="quick-list">
          ${quickMatches.map(
            (a) => html`
              <button
                type="button"
                class="quick-item"
                @click=${() => {
                  this.quickSwitchOpen = false;
                  if (isCategoryAccountType(a.type)) {
                    this.drilldownCategoryFilter = a.id;
                    this.navigateTo('ledgers', this.prefs.activeAccountId, false);
                  } else if (a.type === 'investment' || a.type === 'stock') {
                    this.navigateTo('investments');
                  } else {
                    this.navigateTo('ledgers', a.id);
                  }
                }}
              >
                <strong>${formatAccountPath(this.ledgerState.accounts, a.id)}</strong>
                <span class="te-badge">${a.type} · ${a.currencyId}</span>
              </button>
            `
          )}
        </div>
      </te-modal>

      <te-modal
        .open=${this.conflictModalOpen}
        modalTitle="External File Change Detected"
        @close-modal=${() => {
          this.conflictModalOpen = false;
        }}
      >
        <p style="margin-top:0">${this.conflictMessage}</p>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:14px">
          <button
            type="button"
            class="te-btn te-btn-primary"
            @click=${() => void this.replayLocalOntoDiskFile()}
          >
            Merge Local Edits onto Disk File
          </button>
          <button
            type="button"
            class="te-btn te-btn-danger"
            @click=${() => void this.saveOrExportBook(true)}
          >
            Overwrite Disk File
          </button>
        </div>
      </te-modal>

      <te-toast .message=${this.toastMessage} .tone=${this.toastTone}></te-toast>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-app': TeApp;
  }
}
