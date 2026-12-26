// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Multi-tab file I/O, IndexedDB crash-recovery autosave, Web Locks / `BroadcastChannel`
 * presence & takeover, `launchQueue` handling, and external `.kmy` conflict merge
 * controller for `<te-app>`, powered by `stagebus/session`.
 */

import { createEmptyLedgerState, todayIsoDate, type LedgerState } from '@twinentry/core';
import {
  DEFAULT_AUTOSAVE_DELAY_MS,
  DocumentSessionManager,
  IdbDraftStore,
  InMemorySnapshotRepository,
  LedgerSessionStore,
  computeBookDurabilityStatus,
  createOpaqueEtagRevisionStrategy,
  createTwinEntrySessionRepository,
  migrateLegacyV1SessionToDraftStore,
  requestPersistentBrowserStorage,
  resolveConflictRemoteDocument,
  type BookDurabilityStatus,
  type BrowserStoragePersistenceState,
  type ConflictPromptState,
  type DocumentCodec,
  type DraftSummary,
  type FilePickerDriverLike,
  type LedgerDocMeta,
  type LedgerDraftExtras,
  type ReadOnlyReason,
  type SessionStateSnapshot,
  type SnapshotRepository,
  type StorageRevision,
} from '@twinentry/state';
import type { SessionConflictAction } from 'stagebus/ui/session-conflict-dialog';
import {
  SESSION_BROADCAST_CHANNEL,
  createKmyBrowserSessionEnv,
  createKmyFilePickerDriver,
  createKmySessionCodec,
} from './kmy-session-config.js';
import { LastEnteredDateStore } from '../state/last-entered-date.js';
import { ReconciliationDraftStore } from '../state/reconciliation-drafts.js';

export interface FilePersistenceHost {
  onStateOrMetaChanged(): void;
  onActiveDocChanged(docId: string | null): void;
  onToast(message: string, tone?: 'info' | 'error'): void;
}

/** Reactive controller coordinating `DocumentSessionManager`, `LedgerSessionStore`, and conflict merges. */
export class FilePersistenceController {
  public readonly sessionStore: LedgerSessionStore;
  public readonly reconciliationDrafts = new ReconciliationDraftStore();
  public readonly lastEnteredDates = new LastEnteredDateStore();
  public readonly isDemoSession: boolean;

  private readonly host: FilePersistenceHost;
  private readonly repository: SnapshotRepository;
  private readonly draftStore: IdbDraftStore<LedgerState, LedgerDraftExtras, Uint8Array>;
  private readonly codec: DocumentCodec<LedgerState, LedgerDocMeta, Uint8Array>;
  private readonly filePicker: FilePickerDriverLike<Uint8Array>;
  private readonly sessionManager: DocumentSessionManager<
    LedgerState,
    LedgerDocMeta,
    Uint8Array,
    LedgerDraftExtras
  >;
  private readonly initialEmptyState: LedgerState;

  private hydrated = false;
  private syncingFromSession = false;
  private pendingBookTitle: string | null = null;
  private lastSurfacedError: string | null = null;
  private storagePersistenceState: BrowserStoragePersistenceState = 'unsupported';
  private hydrationPromise: Promise<void> | null = null;
  private unsubStore?: () => void;
  private unsubMeta?: () => void;
  private unsubDrafts?: () => void;
  private unsubSession?: () => void;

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

    this.repository = createTwinEntrySessionRepository({
      isDemoSession: options.isDemoSession,
    });
    this.draftStore = new IdbDraftStore<LedgerState, LedgerDraftExtras, Uint8Array>(
      this.repository,
    );

    this.codec = createKmySessionCodec({
      getBookName: () => this.bookName,
      getTitle: () => this.pendingBookTitle ?? this.sessionStore.bookName,
      hasUnsavedChanges: () => this.sessionStore.hasUnsavedFileChanges,
    });
    this.filePicker = createKmyFilePickerDriver();
    const env = createKmyBrowserSessionEnv(options.isDemoSession);

    this.sessionManager = new DocumentSessionManager({
      codec: this.codec,
      draftStore: this.draftStore,
      env,
      filePicker: this.filePicker,
      revisionStrategy: createOpaqueEtagRevisionStrategy(),
      channelName: SESSION_BROADCAST_CHANNEL,
      autosaveDelayMs: DEFAULT_AUTOSAVE_DELAY_MS,
      fileExtension: '.kmy',
      onDocumentReplaced: (doc, reason) => {
        const snap = this.sessionManager.getSnapshot();
        const resolvedName =
          snap.fileName ?? snap.appState?.bookName ?? this.pendingBookTitle ?? snap.title;
        const revision: StorageRevision | null = snap.lastSavedDiskHash
          ? { etag: snap.lastSavedDiskHash }
          : null;
        this.pendingBookTitle = null;
        this.reconciliationDrafts.clearAll();
        this.lastEnteredDates.clearAll();
        this.syncingFromSession = true;
        try {
          this.sessionStore.syncFromSessionDocument(doc, {
            bookName: resolvedName || 'My Finances.kmy',
            revision,
            extras: snap.appState,
            reason,
            emptyFallbackState: this.initialEmptyState,
          });
        } finally {
          this.syncingFromSession = false;
        }
      },
    });
  }

  public get sessionSnapshot(): SessionStateSnapshot<
    LedgerState,
    LedgerDocMeta,
    Uint8Array,
    LedgerDraftExtras
  > {
    return this.sessionManager.getSnapshot();
  }

  public get isHydrated(): boolean {
    return this.hydrated;
  }

  public get hasActiveBook(): boolean {
    const status = this.sessionSnapshot.status;
    return status !== 'start_picker' && this.sessionSnapshot.document !== null;
  }

  public get bookName(): string {
    const snap = this.sessionSnapshot;
    return snap.fileName ?? snap.appState?.bookName ?? this.sessionStore.bookName;
  }

  public get supportsDirectSave(): boolean {
    return Boolean(this.sessionSnapshot.fileHandle);
  }

  public get isReadOnly(): boolean {
    return this.sessionSnapshot.readOnly;
  }

  public get readOnlyReason(): ReadOnlyReason {
    return this.sessionSnapshot.readOnlyReason ?? null;
  }

  public get activeConflict(): ConflictPromptState<LedgerState, Uint8Array> | null {
    return this.sessionSnapshot.conflict;
  }

  public get recentDrafts(): readonly DraftSummary<LedgerDocMeta>[] {
    return this.sessionSnapshot.recentDrafts;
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
    return computeBookDurabilityStatus({
      isDemoSession: this.isDemoSession,
      backendKind: hasHandle ? 'local-file-handle' : 'manual-file',
      supportsDirectSave: hasHandle,
      hasUnsavedFileChanges: this.sessionStore.hasUnsavedFileChanges,
      hasFileRevision: Boolean(snap.lastSavedDiskHash || this.sessionStore.lastSyncedRevision),
      storagePersistence: this.storagePersistenceState,
    });
  }

  public connect(): Promise<void> {
    this.unsubStore?.();
    this.unsubMeta?.();
    this.unsubDrafts?.();
    this.unsubSession?.();

    this.unsubStore = this.sessionStore.subscribe(() => {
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
    });

    this.unsubMeta = this.sessionStore.subscribeMeta(() => {
      this.host.onStateOrMetaChanged();
    });

    this.unsubDrafts = this.reconciliationDrafts.subscribe(() => {
      this.host.onStateOrMetaChanged();
    });

    this.unsubSession = this.sessionManager.subscribe((snap) => {
      this.host.onActiveDocChanged(this.isDemoSession ? null : snap.docId);
      if (snap.error && snap.error !== this.lastSurfacedError) {
        this.lastSurfacedError = snap.error;
        this.host.onToast(snap.error, 'error');
      } else if (!snap.error) {
        this.lastSurfacedError = null;
      }
      this.host.onStateOrMetaChanged();
    });

    if (typeof window !== 'undefined' && !this.isDemoSession) {
      window.addEventListener('beforeunload', this.handleBeforeUnload);
      if (typeof navigator !== 'undefined') {
        void requestPersistentBrowserStorage(navigator.storage).then((state) => {
          this.storagePersistenceState = state;
          this.host.onStateOrMetaChanged();
        });
      }
    }

    if (!this.hydrationPromise) {
      this.hydrationPromise = this.isDemoSession ? this.bootDemoSession() : this.bootRealSession();
    }
    return this.hydrationPromise;
  }

  public disconnect(): void {
    void this.flushPendingPersist();
    this.unsubStore?.();
    this.unsubStore = undefined;
    this.unsubMeta?.();
    this.unsubMeta = undefined;
    this.unsubDrafts?.();
    this.unsubDrafts = undefined;
    this.unsubSession?.();
    this.unsubSession = undefined;
    if (typeof window !== 'undefined' && !this.isDemoSession) {
      window.removeEventListener('beforeunload', this.handleBeforeUnload);
    }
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
      this.hydrated = true;
      this.host.onStateOrMetaChanged();
    }
  }

  private async bootRealSession(): Promise<void> {
    try {
      await migrateLegacyV1SessionToDraftStore(this.repository, this.draftStore);
      const snap = await this.sessionManager.boot();
      // On bare `/`, auto-reopen when exactly one draft exists; show Start Picker for 0 or 2+
      if (snap.status === 'start_picker' && snap.recentDrafts.length === 1) {
        await this.sessionManager.openDoc(snap.recentDrafts[0].docId);
      }
    } catch (err) {
      this.host.onToast(
        `Could not restore local working snapshot: ${err instanceof Error ? err.message : String(err)}`,
        'error',
      );
    } finally {
      this.hydrated = true;
      this.host.onStateOrMetaChanged();
    }
  }

  private handleBeforeUnload = (ev: BeforeUnloadEvent): void => {
    void this.flushPendingPersist();
    const unbackedInMemory =
      this.hasActiveBook &&
      !this.isDemoSession &&
      this.repository.isUsingMemoryFallback &&
      this.sessionStore.lastSyncedRevision === null;
    if (this.sessionStore.hasUnsavedFileChanges || unbackedInMemory) {
      ev.preventDefault();
      ev.returnValue = '';
    }
  };

  public dispatchCommand(
    command: Parameters<LedgerSessionStore['dispatch']>[0],
    txKey?: string,
  ):
    | { readonly ok: true; readonly result: ReturnType<LedgerSessionStore['dispatch']> }
    | { readonly ok: false; readonly error: string } {
    if (this.isReadOnly) {
      const error =
        'This ledger is open in Read-Only mode. Click Take Over or Open as Copy to edit.';
      this.host.onToast(error, 'error');
      return { ok: false, error };
    }
    try {
      return { ok: true, result: this.sessionStore.dispatch(command, txKey) };
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      this.host.onToast(error, 'error');
      return { ok: false, error };
    }
  }

  public undo(): void {
    if (!this.hasActiveBook || this.isReadOnly) return;
    if (this.sessionStore.undo()) {
      this.host.onToast('Undid last change');
    }
  }

  public redo(): void {
    if (!this.hasActiveBook || this.isReadOnly) return;
    if (this.sessionStore.redo()) {
      this.host.onToast('Redid change');
    }
  }

  public async createNewBlankBook(currencyId: string = 'USD'): Promise<void> {
    const empty = createEmptyLedgerState(currencyId, todayIsoDate());
    this.pendingBookTitle = 'My Finances.kmy';
    await this.sessionManager.openFromTemplate(empty);
    this.host.onToast('Created My Finances.kmy');
  }

  public async loadDemoBook(): Promise<void> {
    const { createHouseholdDemoLedger } = await import('@twinentry/kmy/fixtures');
    this.pendingBookTitle = 'Maple Household.kmy';
    await this.sessionManager.openFromTemplate(createHouseholdDemoLedger());
    this.host.onToast('Loaded demo book (Maple Household.kmy)');
  }

  public async openDraftById(docId: string): Promise<void> {
    await this.sessionManager.openDoc(docId);
  }

  public async deleteDraftById(docId: string): Promise<void> {
    await this.sessionManager.deleteDraft(docId);
    this.host.onToast('Removed recent ledger');
  }

  public async returnToStartPicker(): Promise<void> {
    await this.sessionManager.returnToPicker();
  }

  public async openLocalKmyFile(): Promise<void> {
    const beforeDocId = this.sessionSnapshot.docId;
    const beforeUpdated = this.sessionSnapshot.updatedAt;
    const snap = await this.sessionManager.openFileFromPicker();
    if (
      snap.status === 'ready' &&
      snap.fileName &&
      (snap.docId !== beforeDocId || snap.updatedAt !== beforeUpdated)
    ) {
      this.host.onToast(`Opened ${snap.fileName}`);
    }
  }

  public async importFallbackFile(file: File): Promise<void> {
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const snap = await this.sessionManager.openExternalFile({
        name: file.name,
        content: bytes,
        handle: null,
        fileMeta: {
          name: file.name,
          lastModified: file.lastModified,
          size: file.size,
        },
      });
      if (snap.status === 'ready') {
        this.host.onToast(`Imported ${file.name}`);
      }
    } catch (err) {
      this.host.onToast(
        `Failed to parse KMyMoney file: ${err instanceof Error ? err.message : String(err)}`,
        'error',
      );
    }
  }

  public async saveOrExportBook(forceOverwrite: boolean = false): Promise<void> {
    if (this.isReadOnly) {
      await this.saveAsCopy();
      return;
    }
    const ok = forceOverwrite
      ? await this.sessionManager.overwriteDisk()
      : await this.sessionManager.saveToDisk();
    if (!ok) return;

    const snap = this.sessionSnapshot;
    const rev: StorageRevision | null = snap.lastSavedDiskHash
      ? { etag: snap.lastSavedDiskHash }
      : { etag: `saved:${Date.now()}` };
    const savedName = snap.fileName ?? this.bookName;
    this.sessionStore.markSynced(rev, savedName);
    this.host.onStateOrMetaChanged();
    this.host.onToast(
      snap.fileHandle ? `Saved directly to ${savedName}` : `Downloaded export of ${savedName}`,
    );
  }

  public async saveAsCopy(): Promise<void> {
    const ok = await this.sessionManager.saveAsToDisk();
    if (!ok) return;
    const snap = this.sessionSnapshot;
    const rev: StorageRevision | null = snap.lastSavedDiskHash
      ? { etag: snap.lastSavedDiskHash }
      : { etag: `saved:${Date.now()}` };
    const savedName = snap.fileName ?? this.bookName;
    if (!snap.readOnly) {
      this.sessionStore.markSynced(rev, savedName);
    }
    this.host.onStateOrMetaChanged();
    this.host.onToast(
      snap.fileHandle ? `Saved to ${savedName}` : `Downloaded export of ${savedName}`,
    );
  }

  public async takeOverActiveLedger(): Promise<void> {
    const snap = await this.sessionManager.takeOver();
    if (snap.status === 'ready' && !snap.readOnly) {
      this.host.onToast(`Took over editing ${this.bookName}`);
    }
  }

  public async openActiveAsCopy(): Promise<void> {
    const snap = await this.sessionManager.openAsCopy();
    if (snap.status === 'ready') {
      this.host.onToast(`Opened a copy of ${this.bookName}`);
    }
  }

  public async handleConflictResolve(action: SessionConflictAction): Promise<void> {
    switch (action) {
      case 'reload_from_disk': {
        const snap = await this.sessionManager.reloadFromDisk();
        if (snap.status === 'ready') {
          this.host.onToast(`Reloaded ${this.bookName} from disk`);
        }
        return;
      }
      case 'overwrite_disk':
        await this.saveOrExportBook(true);
        return;
      case 'save_as_copy':
        await this.saveAsCopy();
        return;
      case 'open_as_copy':
        await this.openActiveAsCopy();
        return;
      case 'view_read_only':
        await this.sessionManager.viewReadOnly();
        return;
      case 'take_over':
        await this.takeOverActiveLedger();
        return;
      case 'back_to_start':
        await this.sessionManager.returnToPicker();
        return;
      case 'dismiss':
        await this.sessionManager.dismissConflict();
        return;
    }
  }

  public async replayLocalOntoDiskFile(): Promise<void> {
    try {
      const remote = await resolveConflictRemoteDocument(this.sessionSnapshot, {
        codec: this.codec,
        filePicker: this.filePicker,
      });
      const replay = this.sessionStore.replayPendingOntoRemote(remote.state, remote.revision);
      await this.sessionManager.resolveExternalConflictWithDocument(this.sessionStore.state, {
        appState: this.sessionStore.exportDraftExtras(),
        appliedCount: replay.appliedCount,
        failedItems: replay.failedCommands,
      });
      this.host.onStateOrMetaChanged();

      if (replay.failedCommands.length > 0) {
        this.host.onToast(
          `Merged ${replay.appliedCount} edit(s); ${replay.failedCommands.length} conflicted (${replay.failedCommands[0].error})`,
          'error',
        );
      } else {
        this.host.onToast(
          `Merged ${replay.appliedCount} local edit(s) onto updated ${remote.fileName}`,
        );
      }
    } catch (err) {
      this.host.onToast(err instanceof Error ? err.message : String(err), 'error');
    }
  }
}
