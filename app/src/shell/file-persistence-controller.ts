// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * File I/O, IndexedDB working-copy hydration & debounced autosave, `FileSystemFileHandle`
 * restoration, `showSaveFilePicker` upgrade, `beforeunload` protection, and cross-tab
 * `BroadcastChannel` synchronization for `<te-app>`.
 */

import { createEmptyLedgerState, todayIsoDate, type LedgerState } from '@twinentry/core';
import { decodeKmyBytes, encodeKmyBytes } from '@twinentry/kmy';
import {
  InMemorySnapshotRepository,
  LedgerSessionStore,
  LocalFileHandleBackend,
  ManualFileBackend,
  computeBookDurabilityStatus,
  requestPersistentBrowserStorage,
  supportsFileSystemAccessApi,
  supportsSaveFilePickerApi,
  type BookDurabilityStatus,
  type BrowserStoragePersistenceState,
  type FileSystemFileHandleLike,
  type StorageBackend,
} from '@twinentry/state';
import { downloadBinaryFile } from 'stagebus/utils';
import { LastEnteredDateStore } from '../state/last-entered-date.js';
import { ReconciliationDraftStore } from '../state/reconciliation-drafts.js';

export interface FilePersistenceHost {
  onStateOrMetaChanged(): void;
  onToast(message: string, tone?: 'info' | 'error'): void;
  onConflictDetected(message: string): void;
  onConflictResolved(): void;
  triggerFallbackFileInput(): void;
}

const SESSION_BROADCAST_CHANNEL = 'twin-entry:session-sync';
const PERSIST_DEBOUNCE_MS = 250;

/** Reactive Lit controller coordinating `StorageBackend` I/O, autosave, conflict detection, and reconciliation drafts. */
export class FilePersistenceController {
  public readonly sessionStore: LedgerSessionStore;
  public readonly reconciliationDrafts = new ReconciliationDraftStore();
  public readonly lastEnteredDates = new LastEnteredDateStore();
  public readonly isDemoSession: boolean;
  public storageBackend: StorageBackend;

  private readonly host: FilePersistenceHost;
  private readonly tabId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  private hydrated = false;
  private hasBook = false;
  private storagePersistenceState: BrowserStoragePersistenceState = 'unsupported';
  private hydrationPromise: Promise<void> | null = null;
  private persistTimer?: ReturnType<typeof setTimeout>;
  private dirtyForIdb = false;
  private broadcastChannel?: BroadcastChannel;
  private unsubState?: () => void;
  private unsubMeta?: () => void;
  private unsubDrafts?: () => void;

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
    const bookName = options.defaultBookName ?? 'Maple Household.kmy';

    // Isolate ?demoDate tutorial/E2E launches completely from the user's IndexedDB session
    this.sessionStore = new LedgerSessionStore(initialDemoState, {
      bookName,
      sessionKey: options.isDemoSession ? 'demo-session' : 'active-session',
      repository: options.isDemoSession ? new InMemorySnapshotRepository() : undefined,
    });
    this.storageBackend = new ManualFileBackend(bookName);
  }

  public get isHydrated(): boolean {
    return this.hydrated;
  }

  public get hasActiveBook(): boolean {
    return this.hasBook;
  }

  public get storagePersistence(): BrowserStoragePersistenceState {
    return this.storagePersistenceState;
  }

  public get durabilityStatus(): BookDurabilityStatus {
    return computeBookDurabilityStatus({
      isDemoSession: this.isDemoSession,
      backendKind: this.storageBackend.kind,
      supportsDirectSave: this.storageBackend.supportsDirectSave,
      hasUnsavedFileChanges: this.sessionStore.hasUnsavedFileChanges,
      hasFileRevision: this.sessionStore.lastSyncedRevision !== null,
      storagePersistence: this.storagePersistenceState,
    });
  }

  public async createNewBlankBook(currencyId: string = 'USD'): Promise<void> {
    const empty = createEmptyLedgerState(currencyId, todayIsoDate());
    const name = 'My Finances.kmy';
    this.storageBackend = new ManualFileBackend(name);
    this.reconciliationDrafts.clearAll();
    this.lastEnteredDates.clearAll();
    this.sessionStore.loadBook(empty, name, null);
    this.hasBook = true;
    if (!this.isDemoSession) {
      await this.sessionStore.clearPersistedFileHandle().catch(() => {});
      this.dirtyForIdb = true;
      await this.flushPendingPersist();
    }
    this.host.onStateOrMetaChanged();
    this.host.onToast(`Created ${name}`);
  }

  public async loadDemoBook(): Promise<void> {
    const { createHouseholdDemoLedger } = await import('@twinentry/kmy/fixtures');
    const demo = createHouseholdDemoLedger();
    const name = 'Maple Household.kmy';
    this.storageBackend = new ManualFileBackend(name);
    this.reconciliationDrafts.clearAll();
    this.lastEnteredDates.clearAll();
    this.sessionStore.loadBook(demo, name, null);
    this.hasBook = true;
    if (!this.isDemoSession) {
      await this.sessionStore.clearPersistedFileHandle().catch(() => {});
      this.dirtyForIdb = true;
      await this.flushPendingPersist();
    }
    this.host.onStateOrMetaChanged();
    this.host.onToast(`Loaded demo book (${name})`);
  }

  public connect(): Promise<void> {
    this.unsubState?.();
    this.unsubMeta?.();
    this.unsubDrafts?.();
    this.unsubState = this.sessionStore.subscribe(() => {
      this.host.onStateOrMetaChanged();
      this.reconciliationDrafts.pruneStale(this.sessionStore.state);
      if (this.hydrated && !this.isDemoSession) {
        this.schedulePersist();
      }
    });
    this.unsubMeta = this.sessionStore.subscribeMeta(() => {
      this.host.onStateOrMetaChanged();
    });
    this.unsubDrafts = this.reconciliationDrafts.subscribe(() => {
      this.host.onStateOrMetaChanged();
    });

    if (typeof window !== 'undefined' && !this.isDemoSession) {
      window.addEventListener('visibilitychange', this.handleVisibilityChange);
      window.addEventListener('pagehide', this.handlePageHide);
      window.addEventListener('beforeunload', this.handleBeforeUnload);

      if (typeof navigator !== 'undefined') {
        void requestPersistentBrowserStorage(navigator.storage).then((state) => {
          this.storagePersistenceState = state;
          this.host.onStateOrMetaChanged();
        });
      }

      if (typeof BroadcastChannel !== 'undefined') {
        try {
          this.broadcastChannel = new BroadcastChannel(SESSION_BROADCAST_CHANNEL);
          this.broadcastChannel.onmessage = (ev: MessageEvent<{ senderId?: string }>) => {
            if (ev.data?.senderId && ev.data.senderId !== this.tabId) {
              void this.reloadFromIdbFromSiblingTab();
            }
          };
        } catch {
          // Ignore BroadcastChannel unavailability
        }
      }
    }

    if (this.isDemoSession) {
      if (!this.hydrationPromise) {
        this.hydrationPromise = this.hydrateDemoBook();
      }
      return this.hydrationPromise;
    }

    if (!this.hydrationPromise) {
      this.hydrationPromise = this.hydrateFromIndexedDb();
    }
    return this.hydrationPromise;
  }

  public disconnect(): void {
    void this.flushPendingPersist();
    this.unsubState?.();
    this.unsubState = undefined;
    this.unsubMeta?.();
    this.unsubMeta = undefined;
    this.unsubDrafts?.();
    this.unsubDrafts = undefined;
    if (typeof window !== 'undefined' && !this.isDemoSession) {
      window.removeEventListener('visibilitychange', this.handleVisibilityChange);
      window.removeEventListener('pagehide', this.handlePageHide);
      window.removeEventListener('beforeunload', this.handleBeforeUnload);
    }
    this.broadcastChannel?.close();
    this.broadcastChannel = undefined;
  }

  private async hydrateDemoBook(): Promise<void> {
    try {
      const { createHouseholdDemoLedger } = await import('@twinentry/kmy/fixtures');
      this.hasBook = true;
      this.hydrated = true;
      this.sessionStore.loadBook(createHouseholdDemoLedger(), this.sessionStore.bookName, null);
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

  private async hydrateFromIndexedDb(): Promise<void> {
    try {
      const [restored, savedHandle] = await Promise.all([
        this.sessionStore.restoreWorkingSnapshot(),
        this.sessionStore.loadPersistedFileHandle().catch(() => undefined),
      ]);
      if (restored) {
        this.hasBook = true;
      }
      if (savedHandle) {
        this.storageBackend = new LocalFileHandleBackend(savedHandle);
      } else if (restored) {
        this.storageBackend = new ManualFileBackend(this.sessionStore.bookName);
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

  private async reloadFromIdbFromSiblingTab(): Promise<void> {
    if (!this.hydrated || this.dirtyForIdb) return;
    try {
      const restored = await this.sessionStore.restoreWorkingSnapshot();
      if (restored) {
        this.host.onStateOrMetaChanged();
      }
    } catch {
      // Ignore background cross-tab refresh failures
    }
  }

  private schedulePersist(): void {
    this.dirtyForIdb = true;
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
    }
    this.persistTimer = setTimeout(() => {
      void this.flushPendingPersist();
    }, PERSIST_DEBOUNCE_MS);
  }

  public async flushPendingPersist(): Promise<void> {
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = undefined;
    }
    if (!this.dirtyForIdb || this.isDemoSession || !this.hydrated) return;
    this.dirtyForIdb = false;
    try {
      await this.sessionStore.persistWorkingSnapshot();
      this.broadcastChannel?.postMessage({ senderId: this.tabId });
    } catch (err) {
      this.host.onToast(
        `Local autosave warning: ${err instanceof Error ? err.message : String(err)}`,
        'error',
      );
    }
  }

  private handleVisibilityChange = (): void => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      void this.flushPendingPersist();
    }
  };

  private handlePageHide = (): void => {
    void this.flushPendingPersist();
  };

  private handleBeforeUnload = (ev: BeforeUnloadEvent): void => {
    void this.flushPendingPersist();
    const unbackedInMemory =
      this.hasBook &&
      !this.isDemoSession &&
      this.sessionStore.isUsingMemoryFallback &&
      this.sessionStore.lastSyncedRevision === null;
    if (this.sessionStore.hasUnsavedFileChanges || unbackedInMemory) {
      ev.preventDefault();
      ev.returnValue = '';
    }
  };

  public async openLocalKmyFile(): Promise<void> {
    if (typeof window !== 'undefined' && supportsFileSystemAccessApi(window)) {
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
        this.reconciliationDrafts.clearAll();
        this.lastEnteredDates.clearAll();
        this.sessionStore.loadBook(decoded.state, loaded.fileName, loaded.revision);
        this.hasBook = true;
        if (!this.isDemoSession) {
          await this.sessionStore.savePersistedFileHandle(handle).catch(() => {});
          this.dirtyForIdb = true;
          await this.flushPendingPersist();
        }
        this.host.onStateOrMetaChanged();
        this.host.onToast(`Opened ${loaded.fileName}`);
        return;
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        this.host.onToast(
          `Failed to open file: ${err instanceof Error ? err.message : String(err)}`,
          'error',
        );
        return;
      }
    }

    this.host.triggerFallbackFileInput();
  }

  public async importFallbackFile(file: File): Promise<void> {
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const decoded = await decodeKmyBytes(bytes);
      this.storageBackend = new ManualFileBackend(file.name, bytes);
      this.reconciliationDrafts.clearAll();
      this.lastEnteredDates.clearAll();
      this.sessionStore.loadBook(decoded.state, file.name, {
        etag: `import:${file.lastModified}:${file.size}`,
      });
      this.hasBook = true;
      if (!this.isDemoSession) {
        await this.sessionStore.clearPersistedFileHandle().catch(() => {});
        this.dirtyForIdb = true;
        await this.flushPendingPersist();
      }
      this.host.onStateOrMetaChanged();
      this.host.onToast(`Imported ${file.name}`);
    } catch (err) {
      this.host.onToast(
        `Failed to parse KMyMoney file: ${err instanceof Error ? err.message : String(err)}`,
        'error',
      );
    }
  }

  public async saveOrExportBook(forceOverwrite: boolean = false): Promise<void> {
    const currentState = this.sessionStore.state;
    const stateToEncode: LedgerState = this.sessionStore.hasUnsavedFileChanges
      ? {
          ...currentState,
          fileMeta: {
            ...currentState.fileMeta,
            lastModifiedDate: todayIsoDate(),
          },
        }
      : currentState;

    const bookName = this.sessionStore.bookName;
    const compress = !bookName.toLowerCase().endsWith('.xml');
    const bytes = await encodeKmyBytes(stateToEncode, { compress });

    if (this.storageBackend.supportsDirectSave) {
      const outcome = await this.storageBackend.save(bytes, {
        expectedRevision: this.sessionStore.lastSyncedRevision ?? undefined,
        forceOverwrite,
      });
      if (outcome.ok) {
        this.sessionStore.markSynced(outcome.revision);
        this.dirtyForIdb = true;
        await this.flushPendingPersist();
        this.host.onConflictResolved();
        this.host.onStateOrMetaChanged();
        this.host.onToast(`Saved directly to ${this.storageBackend.displayName}`);
        return;
      }
      if (outcome.reason === 'conflict') {
        this.host.onConflictDetected(outcome.message);
        return;
      }
      this.host.onToast(outcome.message, 'error');
      return;
    }

    // Upgrade to a direct-save FileSystemFileHandle when showSaveFilePicker is supported
    if (typeof window !== 'undefined' && supportsSaveFilePickerApi(window)) {
      try {
        const savePicker = (
          window as unknown as {
            showSaveFilePicker: (opts: unknown) => Promise<FileSystemFileHandleLike>;
          }
        ).showSaveFilePicker;
        const pickedHandle = await savePicker({
          suggestedName: bookName,
          types: [
            {
              description: 'KMyMoney File (.kmy, .xml)',
              accept: {
                'application/x-kmymoney': ['.kmy'],
                'application/xml': ['.xml'],
              },
            },
          ],
        });
        const nextBackend = new LocalFileHandleBackend(pickedHandle);
        const pickedCompress = !pickedHandle.name.toLowerCase().endsWith('.xml');
        const pickedBytes =
          pickedCompress === compress
            ? bytes
            : await encodeKmyBytes(stateToEncode, { compress: pickedCompress });
        const saveOutcome = await nextBackend.save(pickedBytes, { forceOverwrite: true });
        if (!saveOutcome.ok) {
          this.host.onToast(saveOutcome.message, 'error');
          return;
        }
        this.storageBackend = nextBackend;
        this.sessionStore.markSynced(saveOutcome.revision, pickedHandle.name);
        if (!this.isDemoSession) {
          await this.sessionStore.savePersistedFileHandle(pickedHandle).catch(() => {});
          this.dirtyForIdb = true;
          await this.flushPendingPersist();
        }
        this.host.onStateOrMetaChanged();
        this.host.onToast(`Saved to ${pickedHandle.name}`);
        return;
      } catch (err) {
        // User cancelled save picker: keep Unexported badge intact!
        if ((err as { name?: string })?.name === 'AbortError') return;
        this.host.onToast(
          `Save failed: ${err instanceof Error ? err.message : String(err)}`,
          'error',
        );
        return;
      }
    }

    // Browser download fallback (Safari / Firefox)
    downloadBinaryFile(bytes, bookName, compress ? 'application/gzip' : 'application/xml');

    const saved = await this.storageBackend.save(bytes);
    if (saved.ok) {
      this.sessionStore.markSynced(saved.revision);
      this.dirtyForIdb = true;
      await this.flushPendingPersist();
    }
    this.host.onStateOrMetaChanged();
    this.host.onToast(`Downloaded export of ${bookName}`);
  }

  public async replayLocalOntoDiskFile(): Promise<void> {
    try {
      const loaded = await this.storageBackend.load();
      const decoded = await decodeKmyBytes(loaded.bytes);
      const replay = this.sessionStore.replayPendingOntoRemote(decoded.state, loaded.revision);
      this.dirtyForIdb = true;
      await this.flushPendingPersist();
      this.host.onConflictResolved();
      this.host.onStateOrMetaChanged();

      if (replay.failedCommands.length > 0) {
        this.host.onToast(
          `Merged ${replay.appliedCount} edit(s); ${replay.failedCommands.length} conflicted (${replay.failedCommands[0].error})`,
          'error',
        );
      } else {
        this.host.onToast(
          `Merged ${replay.appliedCount} local edit(s) onto updated ${loaded.fileName}`,
        );
      }
    } catch (err) {
      this.host.onToast(err instanceof Error ? err.message : String(err), 'error');
    }
  }
}
