// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Multi-tab file I/O, IndexedDB crash-recovery autosave, Google Drive cloud sync,
 * Web Locks / `BroadcastChannel` presence & takeover, `launchQueue` handling, and
 * external `.kmy` conflict merge controller for `<te-app>`, powered by `stagebus/session`.
 */

import {
  createEmptyLedgerState,
  todayIsoDate,
  type IsoDate,
  type LedgerState,
} from '@twinentry/core';
import {
  InMemorySnapshotRepository,
  LedgerSessionStore,
  computeBookDurabilityStatus,
  createTwinEntrySessionRepository,
  type BookDurabilityStatus,
  type BrowserStoragePersistenceState,
  type ConflictPromptState,
  type DocumentCodec,
  type DraftSummary,
  type FilePickerDriverLike,
  type IdbDraftStoreLike,
  type LedgerDocMeta,
  type LedgerDraftExtras,
  type PersistedDriveBinding,
  type ReadOnlyReason,
  type SnapshotRepository,
} from '@twinentry/state';
import type { SessionConflictAction } from 'stagebus/ui/session-conflict-dialog';
import { LastEnteredDateStore } from '../state/last-entered-date.js';
import { ReconciliationDraftStore } from '../state/reconciliation-drafts.js';
import { DriveSyncController, type DriveSyncSessionDeps } from './drive-sync-controller.js';
import {
  attachBrowserLifecycleHooks,
  bootRealLedgerSession,
  createKmyFilePickerDriver,
  createKmySessionCodec,
  createLedgerSessionManager,
  createResilientLedgerDraftStore,
  dispatchGuardedLedgerCommand,
  finalizeLocalSaveSnapshot,
  importExternalKmyFile,
  notifyReplayOutcome,
  openLocalLedgerFile,
  replayLocalSessionOntoDiskFile,
  resolveLocalSessionConflictAction,
  shouldWarnBeforeUnload,
  syncStoreOnDocumentReplaced,
  type FilePersistenceHost,
  type LedgerSessionManager,
  type LedgerSessionSnapshot,
} from './kmy-session-config.js';
import {
  downloadPendingMilestoneBackup,
  finishReconciliationBackup,
  type MilestoneBackupPrompt,
} from './milestone-backup.js';

export type { FilePersistenceHost } from './kmy-session-config.js';
export type { MilestoneBackupPrompt } from './milestone-backup.js';

/** Reactive controller coordinating `DocumentSessionManager`, `LedgerSessionStore`, Google Drive sync, and conflict merges. */
export class FilePersistenceController {
  public readonly sessionStore: LedgerSessionStore;
  public readonly reconciliationDrafts = new ReconciliationDraftStore();
  public readonly lastEnteredDates = new LastEnteredDateStore();
  public readonly isDemoSession: boolean;

  private readonly host: FilePersistenceHost;
  private readonly repository: SnapshotRepository;
  private readonly draftStore: IdbDraftStoreLike<LedgerState, LedgerDraftExtras, Uint8Array>;
  private readonly driveSync: DriveSyncController;
  private readonly codec: DocumentCodec<LedgerState, LedgerDocMeta, Uint8Array>;
  private readonly filePicker: FilePickerDriverLike<Uint8Array>;
  private readonly sessionManager: LedgerSessionManager;
  private readonly initialEmptyState: LedgerState;

  private hydrated = false;
  private syncingFromSession = false;
  private pendingBookTitle: string | null = null;
  private lastSurfacedError: string | null = null;
  private storagePersistenceState: BrowserStoragePersistenceState = 'unsupported';
  private hydrationPromise: Promise<void> | null = null;
  private unsubs: Array<() => void> = [];

  constructor(
    initialDemoState: LedgerState,
    options: {
      readonly isDemoSession: boolean;
      readonly defaultBookName?: string;
      readonly host: FilePersistenceHost;
    },
  ) {
    this.isDemoSession = options.isDemoSession;
    this.host = options.host;
    this.initialEmptyState = initialDemoState;
    const bookName = options.defaultBookName ?? 'Maple Household.kmy';

    this.sessionStore = new LedgerSessionStore(initialDemoState, {
      bookName,
      repository: new InMemorySnapshotRepository(),
    });
    this.repository = createTwinEntrySessionRepository({ isDemoSession: options.isDemoSession });
    this.driveSync = new DriveSyncController(this.repository);
    this.draftStore = createResilientLedgerDraftStore(this.repository, {
      driveBindings: this.driveSync.bindings,
    });
    this.codec = createKmySessionCodec({
      getBookName: () => this.bookName,
      getTitle: () => this.pendingBookTitle ?? this.sessionStore.bookName,
      hasUnsavedChanges: () => this.sessionStore.hasUnsavedFileChanges,
    });
    this.filePicker = createKmyFilePickerDriver();

    this.sessionManager = createLedgerSessionManager({
      codec: this.codec,
      draftStore: this.draftStore,
      filePicker: this.filePicker,
      isDemoSession: options.isDemoSession,
      onDocumentReplaced: (doc, reason) =>
        syncStoreOnDocumentReplaced({
          doc,
          reason,
          snapshot: this.sessionManager.getSnapshot(),
          pendingBookTitle: this.pendingBookTitle,
          initialEmptyState: this.initialEmptyState,
          sessionStore: this.sessionStore,
          onResetSidecars: () => {
            this.pendingBookTitle = null;
            this.driveSync.clearConflict();
            this.driveSync.setMilestoneBackupPrompt(null);
            this.reconciliationDrafts.clearAll();
            this.lastEnteredDates.clearAll();
          },
          setSyncing: (syncing) => {
            this.syncingFromSession = syncing;
          },
        }),
    });
  }

  private get driveDeps(): DriveSyncSessionDeps {
    return {
      sessionStore: this.sessionStore,
      draftStore: this.draftStore,
      codec: this.codec,
      filePicker: this.filePicker,
      sessionManager: this.sessionManager,
      host: this.host,
      setSyncingFromSession: (syncing) => {
        this.syncingFromSession = syncing;
      },
      saveOverwrite: () => this.saveOrExportBook(true),
      saveAsCopy: () => this.saveAsCopy(),
    };
  }

  public get sessionSnapshot(): LedgerSessionSnapshot {
    return this.sessionManager.getSnapshot();
  }
  public get isHydrated(): boolean {
    return this.hydrated;
  }
  public get hasActiveBook(): boolean {
    return this.sessionSnapshot.status !== 'start_picker' && this.sessionSnapshot.document !== null;
  }
  public get bookName(): string {
    const snap = this.sessionSnapshot;
    return snap.fileName ?? snap.appState?.bookName ?? this.sessionStore.bookName;
  }
  public get activeDriveBinding(): PersistedDriveBinding | null {
    return this.driveSync.getBindingForDoc(this.sessionSnapshot.docId);
  }
  public get milestoneBackupPrompt(): MilestoneBackupPrompt | null {
    return this.driveSync.milestoneBackupPrompt;
  }
  public get supportsDirectSave(): boolean {
    return Boolean(this.sessionSnapshot.fileHandle || this.activeDriveBinding);
  }
  public get isReadOnly(): boolean {
    return this.sessionSnapshot.readOnly;
  }
  public get readOnlyReason(): ReadOnlyReason {
    return this.sessionSnapshot.readOnlyReason ?? null;
  }
  public get activeConflict(): ConflictPromptState<LedgerState, Uint8Array> | null {
    return this.driveSync.activeConflict ?? this.sessionSnapshot.conflict;
  }
  public get recentDrafts(): readonly DraftSummary<LedgerDocMeta>[] {
    return this.driveSync.enrichRecentDrafts(this.sessionSnapshot.recentDrafts);
  }
  public get isUsingMemoryFallback(): boolean {
    return !this.isDemoSession && this.repository.isUsingMemoryFallback;
  }
  public get storagePersistence(): BrowserStoragePersistenceState {
    return this.storagePersistenceState;
  }

  public get durabilityStatus(): BookDurabilityStatus {
    const snap = this.sessionSnapshot;
    const hasHandle = Boolean(snap.fileHandle);
    const hasDrive = Boolean(this.activeDriveBinding);
    return computeBookDurabilityStatus({
      isDemoSession: this.isDemoSession,
      backendKind: hasDrive ? 'cloud-file' : hasHandle ? 'local-file-handle' : 'manual-file',
      supportsDirectSave: hasHandle || hasDrive,
      hasUnsavedFileChanges: this.sessionStore.hasUnsavedFileChanges,
      hasFileRevision: Boolean(
        hasDrive || snap.lastSavedDiskHash || this.sessionStore.lastSyncedRevision,
      ),
      storagePersistence: this.storagePersistenceState,
    });
  }

  public connect(): Promise<void> {
    this.clearSubscriptions();
    this.unsubs.push(
      this.sessionStore.subscribe(() => {
        this.reconciliationDrafts.pruneStale(this.sessionStore.state);
        if (
          !this.syncingFromSession &&
          this.hydrated &&
          this.sessionSnapshot.status === 'ready' &&
          !this.sessionSnapshot.readOnly
        ) {
          this.sessionManager.updateDocument(
            this.sessionStore.state,
            this.sessionStore.exportDraftExtras(),
          );
        }
        this.host.onStateOrMetaChanged();
      }),
      this.sessionStore.subscribeMeta(() => this.host.onStateOrMetaChanged()),
      this.reconciliationDrafts.subscribe(() => this.host.onStateOrMetaChanged()),
      this.sessionManager.subscribe((snap) => {
        this.host.onActiveDocChanged(this.isDemoSession ? null : snap.docId);
        if (snap.error && snap.error !== this.lastSurfacedError) {
          this.lastSurfacedError = snap.error;
          this.host.onToast(snap.error, 'error');
        } else if (!snap.error) {
          this.lastSurfacedError = null;
        }
        this.host.onStateOrMetaChanged();
      }),
      attachBrowserLifecycleHooks({
        isDemoSession: this.isDemoSession,
        onFocus: this.handleWindowFocus,
        onBeforeUnload: this.handleBeforeUnload,
        onStoragePersistence: (state) => {
          this.storagePersistenceState = state;
          this.host.onStateOrMetaChanged();
        },
      }),
    );

    if (!this.hydrationPromise) {
      this.hydrationPromise = this.isDemoSession ? this.bootDemoSession() : this.bootRealSession();
    }
    return this.hydrationPromise;
  }

  private clearSubscriptions(): void {
    for (const unsub of this.unsubs.splice(0)) unsub();
  }

  public disconnect(): void {
    void this.flushPendingPersist();
    this.clearSubscriptions();
    void this.sessionManager.dispose();
  }

  public async flushPendingPersist(): Promise<void> {
    if (!this.hydrated || this.isDemoSession) return;
    await this.sessionManager.flushNow().catch(() => {});
  }

  private async bootDemoSession(): Promise<void> {
    try {
      await this.sessionManager.boot();
      const { createHouseholdDemoLedger } = await import('@twinentry/kmy/fixtures');
      this.pendingBookTitle = 'Maple Household.kmy';
      await this.sessionManager.openFromTemplate(createHouseholdDemoLedger());
    } catch (err) {
      this.host.onToast(
        `Could not load demo book: ${err instanceof Error ? err.message : String(err)}`,
        'error',
      );
    } finally {
      this.pendingBookTitle = null;
      this.hydrated = true;
      this.host.onStateOrMetaChanged();
    }
  }

  private async bootRealSession(): Promise<void> {
    try {
      await bootRealLedgerSession({
        repository: this.repository,
        draftStore: this.draftStore,
        sessionManager: this.sessionManager,
        refreshDriveCache: () => this.driveSync.refreshCache(),
        hasActiveDriveBinding: () => Boolean(this.activeDriveBinding),
        checkDriveRemoteRevision: () => this.checkDriveRemoteRevision(),
        host: this.host,
      });
    } finally {
      this.hydrated = true;
      this.host.onStateOrMetaChanged();
    }
  }

  private handleWindowFocus = (): void => {
    void this.checkDriveRemoteRevision();
  };

  private handleBeforeUnload = (ev: BeforeUnloadEvent): void => {
    void this.flushPendingPersist();
    if (
      shouldWarnBeforeUnload({
        hasActiveBook: this.hasActiveBook,
        isDemoSession: this.isDemoSession,
        isUsingMemoryFallback: this.repository.isUsingMemoryFallback,
        lastSyncedRevision: this.sessionStore.lastSyncedRevision,
        hasUnsavedFileChanges: this.sessionStore.hasUnsavedFileChanges,
      })
    ) {
      ev.preventDefault();
      ev.returnValue = '';
    }
  };

  /** Passively checks remote Drive metadata for external updates when a Drive book is active. */
  public async checkDriveRemoteRevision(): Promise<void> {
    const docId = this.sessionSnapshot.docId;
    if (!this.hydrated || !this.hasActiveBook || this.isReadOnly || !docId) return;
    if (await this.driveSync.checkRemoteRevision(docId, { silent: true })) {
      this.host.onStateOrMetaChanged();
    }
  }

  public dispatchCommand(
    command: Parameters<LedgerSessionStore['dispatch']>[0],
    txKey?: string,
  ):
    | { readonly ok: true; readonly result: ReturnType<LedgerSessionStore['dispatch']> }
    | { readonly ok: false; readonly error: string } {
    return dispatchGuardedLedgerCommand({
      sessionStore: this.sessionStore,
      isReadOnly: this.isReadOnly,
      host: this.host,
      command,
      txKey,
    });
  }

  public undo(): void {
    if (!this.hasActiveBook || this.isReadOnly) return;
    if (this.sessionStore.undo()) this.host.onToast('Undid last change');
  }

  public redo(): void {
    if (!this.hasActiveBook || this.isReadOnly) return;
    if (this.sessionStore.redo()) this.host.onToast('Redid change');
  }

  private async openTemplateWithTitle(
    state: LedgerState,
    title: string,
    toast: string,
  ): Promise<void> {
    this.pendingBookTitle = title;
    try {
      await this.sessionManager.openFromTemplate(state);
      this.host.onToast(toast);
    } finally {
      this.pendingBookTitle = null;
    }
  }

  public async createNewBlankBook(currencyId: string = 'USD'): Promise<void> {
    await this.openTemplateWithTitle(
      createEmptyLedgerState(currencyId, todayIsoDate()),
      'My Finances.kmy',
      'Created My Finances.kmy',
    );
  }

  public async loadDemoBook(): Promise<void> {
    const { createHouseholdDemoLedger } = await import('@twinentry/kmy/fixtures');
    await this.openTemplateWithTitle(
      createHouseholdDemoLedger(),
      'Maple Household.kmy',
      'Loaded demo book (Maple Household.kmy)',
    );
  }

  public async openDraftById(docId: string): Promise<void> {
    const snap = await this.sessionManager.openDoc(docId);
    if (snap.status === 'ready' && this.activeDriveBinding) void this.checkDriveRemoteRevision();
  }

  public async deleteDraftById(docId: string): Promise<void> {
    await this.sessionManager.deleteDraft(docId);
    await this.driveSync.refreshCache();
    if (!this.sessionSnapshot.error && !this.recentDrafts.some((d) => d.docId === docId)) {
      this.host.onToast('Removed recent ledger');
    }
  }

  public async returnToStartPicker(): Promise<void> {
    this.driveSync.clearConflict();
    this.driveSync.setMilestoneBackupPrompt(null);
    await this.sessionManager.returnToPicker();
    await this.driveSync.refreshCache();
  }

  public openLocalKmyFile(): Promise<void> {
    return openLocalLedgerFile(this.sessionManager, this.host);
  }

  /** Opens a `.kmy`/`.xml` ledger via Google Picker + OAuth and persists its Drive binding. */
  public openFromGoogleDrive(): Promise<void> {
    return this.driveSync.openFromGoogleDrive(this.driveDeps);
  }

  /** Uploads the active ledger as a new `.kmy` file in Google Drive and binds this session to it. */
  public saveCurrentBookToGoogleDrive(
    options: { readonly chooseFolder?: boolean } = {},
  ): Promise<void> {
    return this.driveSync.saveCurrentBookToGoogleDrive(this.driveDeps, options);
  }

  public importFallbackFile(file: File): Promise<void> {
    return importExternalKmyFile(file, this.sessionManager, this.host);
  }

  private finalizeSavedSnapshot(markSynced: boolean, directVerb: string): void {
    finalizeLocalSaveSnapshot({
      snapshot: this.sessionSnapshot,
      bookName: this.bookName,
      sessionStore: this.sessionStore,
      host: this.host,
      markSynced,
      directVerb,
    });
  }

  public async saveOrExportBook(forceOverwrite: boolean = false): Promise<void> {
    if (this.isReadOnly) return this.saveAsCopy();
    if (this.activeDriveBinding) {
      return this.driveSync.saveToGoogleDrive(
        this.driveDeps,
        this.activeDriveBinding,
        forceOverwrite,
      );
    }
    const ok = forceOverwrite
      ? await this.sessionManager.overwriteDisk()
      : await this.sessionManager.saveToDisk();
    if (ok) this.finalizeSavedSnapshot(true, 'Saved directly to');
  }

  public async saveAsCopy(): Promise<void> {
    const ok = await this.sessionManager.saveAsToDisk();
    if (!ok) return;
    if (!this.isReadOnly && this.sessionSnapshot.fileHandle && this.sessionSnapshot.docId) {
      await this.driveSync.deleteBinding(this.sessionSnapshot.docId);
    }
    this.driveSync.clearConflict();
    this.finalizeSavedSnapshot(true, 'Saved to');
  }

  public async takeOverActiveLedger(): Promise<void> {
    const snap = await this.sessionManager.takeOver();
    if (snap.status === 'ready' && !snap.readOnly) {
      this.host.onToast(`Took over editing ${this.bookName}`);
    }
  }

  public async openActiveAsCopy(): Promise<void> {
    const snap = await this.sessionManager.openAsCopy();
    if (snap.status === 'ready') this.host.onToast(`Opened a copy of ${this.bookName}`);
  }

  public async handleConflictResolve(action: SessionConflictAction): Promise<void> {
    const handled = await this.driveSync.resolveDriveConflictAction(
      this.driveDeps,
      this.activeDriveBinding,
      action,
    );
    if (handled) return;
    await resolveLocalSessionConflictAction(action, {
      sessionManager: this.sessionManager,
      bookName: this.bookName,
      host: this.host,
      saveOverwrite: () => this.saveOrExportBook(true),
      saveAsCopy: () => this.saveAsCopy(),
      takeOver: () => this.takeOverActiveLedger(),
      openAsCopy: () => this.openActiveAsCopy(),
    });
  }

  public async replayLocalOntoDiskFile(): Promise<void> {
    try {
      const { activeConflict: driveConflict } = this.driveSync;
      const driveBinding = this.activeDriveBinding;
      if (driveConflict && driveBinding) {
        const merged = await this.driveSync.mergeRemoteConflict(
          this.driveDeps,
          this.sessionSnapshot,
          driveBinding,
          driveConflict,
        );
        notifyReplayOutcome(this.host, merged.appliedCount, merged.failedCommands, merged.fileName);
        return;
      }
      await replayLocalSessionOntoDiskFile({
        snapshot: this.sessionSnapshot,
        codec: this.codec,
        filePicker: this.filePicker,
        sessionStore: this.sessionStore,
        sessionManager: this.sessionManager,
        host: this.host,
      });
    } catch (err) {
      this.host.onToast(err instanceof Error ? err.message : String(err), 'error');
    }
  }

  /** Archives a Drive milestone snapshot into `backups/` or prompts 1-click download for local books. */
  public handleReconciliationFinished(statementDate: IsoDate): Promise<void> {
    return finishReconciliationBackup({
      state: this.sessionStore.state,
      bookName: this.bookName,
      statementDate,
      driveBinding: this.activeDriveBinding,
      createBackend: (binding) => this.driveSync.createBackend(binding),
      setPrompt: (prompt) => this.driveSync.setMilestoneBackupPrompt(prompt),
      host: this.host,
    });
  }

  /** Downloads the pending local/manual reconciliation milestone backup and clears the prompt. */
  public downloadMilestoneBackup(): Promise<void> {
    return downloadPendingMilestoneBackup({
      prompt: this.milestoneBackupPrompt,
      state: this.sessionStore.state,
      setPrompt: (prompt) => this.driveSync.setMilestoneBackupPrompt(prompt),
      host: this.host,
    });
  }
}
