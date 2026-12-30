// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Browser session environment, binary `.kmy` codec, and `FilePickerDriverLike` factories
 * wiring `@twinentry/kmy` into `stagebus/session` for `FilePersistenceController`.
 */

import { createEmptyLedgerState, todayIsoDate, type LedgerState } from '@twinentry/core';
import { decodeKmyBytes, encodeKmyBytes } from '@twinentry/kmy';
import {
  DocumentSessionManager,
  createLedgerDocumentCodec,
  createOpaqueEtagRevisionStrategy,
  createResilientLedgerDraftStore as createStateResilientLedgerDraftStore,
  migrateLegacyV1SessionToDraftStore,
  requestPersistentBrowserStorage,
  sanitizeDriveBoundDrafts,
  type BrowserStoragePersistenceState,
  type CreateResilientLedgerDraftStoreOptions,
  type DocLockLease,
  type DocumentCodec,
  type DocumentReplacedReason,
  type DriveBindingStore,
  type FilePickerDriverLike,
  type IdbDraftStoreLike,
  type LedgerDocMeta,
  type LedgerDraftExtras,
  type LedgerSessionStore,
  type SessionEnvLike,
  type SessionStateSnapshot,
  type SnapshotRepository,
} from '@twinentry/state';
import { BrowserSessionEnv, createBinaryFilePickerDriver } from 'stagebus/session/browser';
import type { FilePickerAcceptType } from 'stagebus/utils/file-picker';

/** Host callback interface notified by `FilePersistenceController`. */
export interface FilePersistenceHost {
  onStateOrMetaChanged(): void;
  onActiveDocChanged(docId: string | null): void;
  onToast(message: string, tone?: 'info' | 'error'): void;
}

/** Concrete `DocumentSessionManager` type parameterized for TwinEntry ledgers. */
export type LedgerSessionManager = DocumentSessionManager<
  LedgerState,
  LedgerDocMeta,
  Uint8Array,
  LedgerDraftExtras
>;

/** Concrete `SessionStateSnapshot` type parameterized for TwinEntry ledgers. */
export type LedgerSessionSnapshot = SessionStateSnapshot<
  LedgerState,
  LedgerDocMeta,
  Uint8Array,
  LedgerDraftExtras
>;

/**
 * Debounce delay (ms) before writing full `LedgerState` snapshots into IndexedDB.
 * Longer than `DEFAULT_AUTOSAVE_DELAY_MS` (400 ms) so rapid consecutive clicks during
 * statement reconciliation do not trigger main-thread IDB structured clones between clicks;
 * tab hides, `pagehide`, `beforeunload`, and ledger switches still flush immediately.
 */
export const LEDGER_AUTOSAVE_DELAY_MS = 1200;

/** Shared `BroadcastChannel` name for TwinEntry multi-tab session presence and lock handoff. */
export const SESSION_BROADCAST_CHANNEL = 'twin-entry-doc-sessions';

/** File picker accept filter for KMyMoney compressed (`.kmy`) and uncompressed (`.xml`) files. */
export const KMY_FILE_PICKER_TYPES: readonly FilePickerAcceptType[] = [
  {
    description: 'KMyMoney Files (.kmy, .xml)',
    accept: {
      'application/x-kmymoney': ['.kmy'],
      'application/xml': ['.xml'],
    },
  },
];

/** Returns an isolated no-op `SessionEnvLike` so `?demoDate` sessions never touch browser URL/locks/storage. */
export function createIsolatedDemoEnv(): SessionEnvLike<Uint8Array> {
  return {
    getDocIdFromUrl: () => null,
    replaceDocQueryParam: () => {},
    getTabDocId: () => null,
    setTabDocId: () => {},
    clearTabDocId: () => {},
    acquireDocLock: async (): Promise<DocLockLease> => ({ acquired: true, release: () => {} }),
    queryOpenDocIds: async () => new Set<string>(),
    openBroadcastChannel: () => null,
    onVisibilityHide: () => () => {},
    onPageHide: () => () => {},
  };
}

/** Creates the TwinEntry `BrowserSessionEnv` with binary `launchQueue` payload decoding. */
export function createKmyBrowserSessionEnv(isDemoSession: boolean): SessionEnvLike<Uint8Array> {
  if (isDemoSession) {
    return createIsolatedDemoEnv();
  }
  return new BrowserSessionEnv<Uint8Array>({
    tabStorageKey: 'twin-entry.tab.docId',
    lockPrefix: 'twin-entry-doc-',
    docQueryParam: 'doc',
    readLaunchPayload: async (file) => new Uint8Array(await file.arrayBuffer()),
  });
}

/** Creates the binary `.kmy`/`.xml` `FilePickerDriverLike` with FSAA + `<input>`/download fallback. */
export function createKmyFilePickerDriver(): FilePickerDriverLike<Uint8Array> {
  return createBinaryFilePickerDriver({
    openTypes: KMY_FILE_PICKER_TYPES,
    saveTypes: KMY_FILE_PICKER_TYPES,
    inputAccept: '.kmy,.xml',
    mimeType: 'application/gzip',
    fallbackOpenName: 'Ledger.kmy',
  });
}

/**
 * Wraps `IdbDraftStore` via `@twinentry/state`'s `createResilientLedgerDraftStore` so
 * non-cloneable file handles fall back to `fileHandle: null` and `deleteDraft(docId)`
 * cleans up any matching `'drive-bindings'` sidecar record.
 */
export function createResilientLedgerDraftStore(
  repo: SnapshotRepository,
  options?: CreateResilientLedgerDraftStoreOptions,
): IdbDraftStoreLike<LedgerState, LedgerDraftExtras, Uint8Array> {
  return createStateResilientLedgerDraftStore(repo, options);
}

/** Encodes `state` as a compressed `.kmy` archive suitable for milestone backups. */
export function encodeKmyBackupBytes(state: LedgerState): Promise<Uint8Array> {
  return encodeKmyBytes(state, { compress: true });
}

/** Creates the configured `DocumentSessionManager` wired for TwinEntry ledgers. */
export function createLedgerSessionManager(options: {
  readonly codec: DocumentCodec<LedgerState, LedgerDocMeta, Uint8Array>;
  readonly draftStore: IdbDraftStoreLike<LedgerState, LedgerDraftExtras, Uint8Array>;
  readonly filePicker: FilePickerDriverLike<Uint8Array>;
  readonly isDemoSession: boolean;
  readonly onDocumentReplaced: (doc: LedgerState | null, reason: DocumentReplacedReason) => void;
}): LedgerSessionManager {
  return new DocumentSessionManager({
    codec: options.codec,
    draftStore: options.draftStore,
    env: createKmyBrowserSessionEnv(options.isDemoSession),
    filePicker: options.filePicker,
    revisionStrategy: createOpaqueEtagRevisionStrategy(),
    channelName: SESSION_BROADCAST_CHANNEL,
    autosaveDelayMs: LEDGER_AUTOSAVE_DELAY_MS,
    fileExtension: '.kmy',
    onDocumentReplaced: options.onDocumentReplaced,
  });
}

/** Runs v1->v3 IDB migration, heals Drive drafts, refreshes Drive bindings, and boots session. */
export async function bootRealLedgerSession(deps: {
  readonly repository: SnapshotRepository;
  readonly draftStore: IdbDraftStoreLike<LedgerState, LedgerDraftExtras, Uint8Array>;
  readonly driveBindings: Pick<DriveBindingStore, 'listAll'>;
  readonly sessionManager: LedgerSessionManager;
  readonly refreshDriveCache: () => Promise<void>;
  readonly hasActiveDriveBinding: () => boolean;
  readonly checkDriveRemoteRevision: () => Promise<void>;
  readonly host: FilePersistenceHost;
}): Promise<void> {
  try {
    await migrateLegacyV1SessionToDraftStore(deps.repository, deps.draftStore);
    await sanitizeDriveBoundDrafts(deps.draftStore, deps.driveBindings);
    await deps.refreshDriveCache();
    const snap = await deps.sessionManager.boot();
    if (snap.status === 'start_picker' && snap.recentDrafts.length === 1) {
      await deps.sessionManager.openDoc(snap.recentDrafts[0].docId);
    }
    if (deps.sessionManager.getSnapshot().status === 'ready' && deps.hasActiveDriveBinding()) {
      void deps.checkDriveRemoteRevision();
    }
  } catch (err) {
    deps.host.onToast(
      `Could not restore local working snapshot: ${err instanceof Error ? err.message : String(err)}`,
      'error',
    );
  }
}

/** Dispatches a ledger command with Read-Only guard and error toast handling. */
export function dispatchGuardedLedgerCommand(params: {
  readonly sessionStore: LedgerSessionStore;
  readonly isReadOnly: boolean;
  readonly host: FilePersistenceHost;
  readonly command: Parameters<LedgerSessionStore['dispatch']>[0];
  readonly txKey?: string;
}):
  | { readonly ok: true; readonly result: ReturnType<LedgerSessionStore['dispatch']> }
  | { readonly ok: false; readonly error: string } {
  if (params.isReadOnly) {
    const error = 'This ledger is open in Read-Only mode. Click Take Over or Open as Copy to edit.';
    params.host.onToast(error, 'error');
    return { ok: false, error };
  }
  try {
    return { ok: true, result: params.sessionStore.dispatch(params.command, params.txKey) };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    params.host.onToast(error, 'error');
    return { ok: false, error };
  }
}

/** Synchronizes `LedgerSessionStore` and sidecar stores when `DocumentSessionManager` swaps documents. */
export function syncStoreOnDocumentReplaced(params: {
  readonly doc: LedgerState | null;
  readonly reason: DocumentReplacedReason;
  readonly snapshot: LedgerSessionSnapshot;
  readonly pendingBookTitle: string | null;
  readonly initialEmptyState: LedgerState;
  readonly sessionStore: LedgerSessionStore;
  readonly onResetSidecars: () => void;
  readonly setSyncing: (syncing: boolean) => void;
}): void {
  const { snapshot: snap } = params;
  const resolvedName =
    snap.fileName ?? snap.appState?.bookName ?? params.pendingBookTitle ?? snap.title;
  const revision = snap.lastSavedDiskHash ? { etag: snap.lastSavedDiskHash } : null;
  params.onResetSidecars();
  params.setSyncing(true);
  try {
    params.sessionStore.syncFromSessionDocument(params.doc, {
      bookName: resolvedName || 'My Finances.kmy',
      revision,
      extras: snap.appState,
      reason: params.reason,
      emptyFallbackState: params.initialEmptyState,
    });
  } finally {
    params.setSyncing(false);
  }
}

/** Handles `beforeunload` warning when unsaved file changes or memory-only edits exist. */
export function shouldWarnBeforeUnload(params: {
  readonly hasActiveBook: boolean;
  readonly isDemoSession: boolean;
  readonly isUsingMemoryFallback: boolean;
  readonly lastSyncedRevision: unknown;
  readonly hasUnsavedFileChanges: boolean;
}): boolean {
  const unbackedInMemory =
    params.hasActiveBook &&
    !params.isDemoSession &&
    params.isUsingMemoryFallback &&
    params.lastSyncedRevision === null;
  return params.hasUnsavedFileChanges || unbackedInMemory;
}

/** Attaches `focus`, `beforeunload`, and `navigator.storage.persist()` listeners; returns detach fn. */
export function attachBrowserLifecycleHooks(params: {
  readonly isDemoSession: boolean;
  readonly onFocus: () => void;
  readonly onBeforeUnload: (ev: BeforeUnloadEvent) => void;
  readonly onStoragePersistence: (state: BrowserStoragePersistenceState) => void;
}): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener('focus', params.onFocus);
  if (!params.isDemoSession) {
    window.addEventListener('beforeunload', params.onBeforeUnload);
    if (typeof navigator !== 'undefined') {
      void requestPersistentBrowserStorage(navigator.storage).then(params.onStoragePersistence);
    }
  }
  return () => {
    window.removeEventListener('focus', params.onFocus);
    if (!params.isDemoSession) {
      window.removeEventListener('beforeunload', params.onBeforeUnload);
    }
  };
}

/** Creates the binary `.kmy` `DocumentCodec` wired to `@twinentry/kmy`. */
export function createKmySessionCodec(options: {
  readonly getBookName: () => string;
  readonly getTitle: () => string;
  readonly hasUnsavedChanges: () => boolean;
}): DocumentCodec<LedgerState, LedgerDocMeta, Uint8Array> {
  return createLedgerDocumentCodec({
    codec: {
      decodeBytes: async (bytes) => (await decodeKmyBytes(bytes)).state,
      encodeBytes: async (state, encodeOpts) => {
        const stateToEncode: LedgerState = options.hasUnsavedChanges()
          ? {
              ...state,
              fileMeta: { ...state.fileMeta, lastModifiedDate: todayIsoDate() },
            }
          : state;
        return encodeKmyBytes(stateToEncode, encodeOpts);
      },
    },
    shouldCompress: () => !options.getBookName().toLowerCase().endsWith('.xml'),
    getTitle: () => options.getTitle().replace(/\.(kmy|xml)$/i, ''),
    createEmpty: () => createEmptyLedgerState('USD', todayIsoDate()),
  });
}
