// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Zero-DOM TwinEntry adapter for `stagebus/session` (`DocumentSessionManager`,
 * `IdbDraftStore`, `createSessionIdbRepository`, and `createOpaqueEtagRevisionStrategy`).
 *
 * Keeps `@twinentry/state` strictly decoupled from `@twinentry/kmy` (codec functions are
 * injected) and from browser DOM globals (`stagebus/session/browser` stays in `app/`).
 */

import {
  createEmptyLedgerState,
  deserializeWithRationals,
  generateEntityUuid,
  isCategoryAccountType,
  isResolvedLedgerCommand,
  isStandardRootAccountId,
  normalizeLedgerCommand,
  serializeWithRationals,
  todayIsoDate,
  type LedgerCommand,
  type LedgerState,
} from '@twinentry/core';
import {
  DEFAULT_ASSETS_STORE,
  DEFAULT_DRAFTS_STORE,
  IdbDraftStore,
  createSessionIdbRepository,
  type AppBinaryFileHandle,
  type ConflictPromptState,
  type DocumentCodec,
  type DraftRecord,
  type FilePickerDriverLike,
  type IdbDraftStoreLike,
  type SessionIdbRepositoryOptions,
  type SessionStateSnapshot,
} from 'stagebus/session';
import {
  InMemorySnapshotRepository,
  type IdbFactoryLike,
  type SnapshotRepository,
} from 'stagebus/state';
import { DRIVE_BINDINGS_STORE, DriveBindingStore } from './drive-bindings.js';
import { migrateRestoredLedgerState } from './ledger-session-store.js';
import type { PersistedLedgerSnapshot } from './session-types.js';
import type { StorageLoadResult, StorageRevision } from './storage-backend.js';

/** IndexedDB database name shared across TwinEntry local session versions. */
export const TWIN_ENTRY_IDB_NAME = 'twin-entry-db';

/** Current IndexedDB schema version (`v1` legacy stores + `v2` `stagebus/session` + `v3` `drive-bindings`). */
export const TWIN_ENTRY_IDB_VERSION = 3;

/** Legacy v1 object store holding single-session snapshots. */
export const LEGACY_SESSIONS_STORE = 'sessions';

/** Legacy v1 object store holding persisted `FileSystemFileHandle` records. */
export const LEGACY_FILE_HANDLES_STORE = 'file-handles';

/** Legacy v1 record key used prior to multi-document UUID drafts. */
export const LEGACY_ACTIVE_SESSION_KEY = 'active-session';

/** Lightweight summary metadata projected onto Start Picker `DraftSummary.metadata`. */
export interface LedgerDocMeta {
  readonly accountCount: number;
  readonly transactionCount: number;
  readonly baseCurrency: string;
  readonly lastModifiedDate: string;
  readonly storageKind?: 'local' | 'file' | 'google-drive';
}

/**
 * Extra per-draft application state persisted atomically inside `DraftRecord.appState`
 * so crash recovery never loses queued `pendingCommands` or disk revision metadata.
 */
export interface LedgerDraftExtras {
  readonly serializedPendingCommands: string;
  readonly baseRevision: StorageRevision | null;
  readonly bookName: string;
}

/** Injected binary `.kmy`/`.xml` byte codec contract (wired from `@twinentry/kmy` in `app/`). */
export interface KmyBytesCodecAdapter {
  decodeBytes(bytes: Uint8Array): Promise<LedgerState> | LedgerState;
  encodeBytes(
    state: LedgerState,
    options?: { readonly compress?: boolean },
  ): Promise<Uint8Array> | Uint8Array;
}

/** Options for {@link createLedgerDocumentCodec}. */
export interface CreateLedgerDocumentCodecOptions {
  readonly codec: KmyBytesCodecAdapter;
  readonly getTitle?: (state: LedgerState) => string;
  readonly shouldCompress?: () => boolean;
  readonly createEmpty?: (title?: string) => LedgerState;
}

/** Options for {@link createTwinEntrySessionRepository}. */
export interface CreateTwinEntrySessionRepositoryOptions {
  readonly isDemoSession?: boolean;
  readonly dbName?: string;
  readonly dbVersion?: number;
  readonly indexedDbFactory?: IdbFactoryLike | null;
  readonly strictErrors?: boolean;
  readonly onUpgrade?: SessionIdbRepositoryOptions['onUpgrade'];
}

interface LegacyFileHandleRecord {
  readonly id: string;
  readonly handle: AppBinaryFileHandle;
  readonly updatedAtMs: number;
}

/** Extracts lightweight summary metadata from `state` for the Start / Recent Ledgers picker. */
export function extractLedgerDocMeta(state: LedgerState): LedgerDocMeta {
  let accountCount = 0;
  for (const acct of Object.values(state.accounts)) {
    if (!isStandardRootAccountId(acct.id) && !isCategoryAccountType(acct.type)) {
      accountCount += 1;
    }
  }
  return {
    accountCount,
    transactionCount: Object.keys(state.transactions).length,
    baseCurrency: state.fileMeta.baseCurrencyId || 'USD',
    lastModifiedDate: state.fileMeta.lastModifiedDate || '',
  };
}

/**
 * Builds a `DocumentCodec<LedgerState, LedgerDocMeta, Uint8Array>` for `DocumentSessionManager`
 * without coupling `@twinentry/state` directly to `@twinentry/kmy`.
 */
export function createLedgerDocumentCodec(
  options: CreateLedgerDocumentCodecOptions,
): DocumentCodec<LedgerState, LedgerDocMeta, Uint8Array> {
  return {
    serialize(doc: LedgerState): Promise<Uint8Array> | Uint8Array {
      const compress = options.shouldCompress ? options.shouldCompress() : true;
      return options.codec.encodeBytes(doc, { compress });
    },
    deserialize(raw: Uint8Array): Promise<LedgerState> | LedgerState {
      return options.codec.decodeBytes(raw);
    },
    getTitle(doc: LedgerState): string {
      if (options.getTitle) return options.getTitle(doc);
      const userName = doc.fileMeta.userName?.trim();
      return userName ? `${userName}.kmy` : 'My Finances.kmy';
    },
    extractMetadata(doc: LedgerState): LedgerDocMeta {
      return extractLedgerDocMeta(doc);
    },
    createEmpty(title?: string): LedgerState {
      if (options.createEmpty) return options.createEmpty(title);
      return createEmptyLedgerState('USD', todayIsoDate());
    },
    prepareCopy(doc: LedgerState): LedgerState {
      return {
        ...doc,
        fileMeta: {
          ...doc.fileMeta,
          lastModifiedDate: todayIsoDate(),
        },
      };
    },
  };
}

/** Options for {@link createResilientLedgerDraftStore}. */
export interface CreateResilientLedgerDraftStoreOptions {
  readonly storeName?: string;
  readonly driveBindings?: DriveBindingStore;
}

function isDataCloneError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const candidate = err as { name?: string; message?: string; cause?: unknown };
  if (candidate.name === 'DataCloneError' || /could not be cloned/i.test(candidate.message ?? '')) {
    return true;
  }
  return candidate.cause ? isDataCloneError(candidate.cause) : false;
}

/**
 * Wraps `IdbDraftStore` so:
 * 1. Any Google Drive-bound draft (`drive-bindings` entry present) ALWAYS persists with
 *    `fileHandle: null` so a stale local disk handle can never trigger false disk conflicts
 *    against Drive revision IDs,
 * 2. Non-cloneable file handles (e.g. synthetic handles or browser-restricted handles) fall back
 *    to `fileHandle: null` on `DataCloneError` instead of aborting draft persistence, and
 * 3. `deleteDraft(docId)` automatically removes any matching `'drive-bindings'` sidecar record.
 */
export function createResilientLedgerDraftStore(
  repo: SnapshotRepository,
  options: CreateResilientLedgerDraftStoreOptions = {},
): IdbDraftStoreLike<LedgerState, LedgerDraftExtras, Uint8Array> {
  const inner = new IdbDraftStore<LedgerState, LedgerDraftExtras, Uint8Array>(
    repo,
    options.storeName,
  );
  const driveBindings = options.driveBindings ?? new DriveBindingStore(repo);

  return {
    getDraft: (docId) => inner.getDraft(docId),
    listDrafts: () => inner.listDrafts(),
    listDraftsByScope: (scope) => inner.listDraftsByScope(scope),
    async deleteDraft(docId: string): Promise<void> {
      await inner.deleteDraft(docId);
      await driveBindings.delete(docId);
    },
    async putDraft(record: DraftRecord<LedgerState, LedgerDraftExtras, Uint8Array>): Promise<void> {
      let recordToWrite = record;
      const binding = await driveBindings.get(record.docId);
      if (binding) {
        const baseEtag = record.appState?.baseRevision?.etag;
        const matchesCleanDriveSync =
          record.appState?.serializedPendingCommands === '[]' &&
          Boolean(baseEtag && binding.lastSyncedEtag && binding.lastSyncedEtag === baseEtag);
        if (record.fileHandle !== null || matchesCleanDriveSync) {
          recordToWrite = {
            ...record,
            fileHandle: null,
            ...(matchesCleanDriveSync
              ? {
                  dirty: false,
                  lastSavedDiskHash: binding.lastSyncedEtag,
                }
              : {}),
          };
        }
      }
      try {
        await inner.putDraft(recordToWrite);
      } catch (err) {
        if (recordToWrite.fileHandle && isDataCloneError(err)) {
          await inner.putDraft({ ...recordToWrite, fileHandle: null });
          return;
        }
        throw err;
      }
    },
  };
}

/**
 * Strips any stale local `FileSystemFileHandle` from IndexedDB drafts that are already bound
 * to Google Drive (`drive-bindings`). Must run before `DocumentSessionManager.boot()` so
 * `checkBackgroundDiskChange()` never compares a stale local disk handle against a Drive etag.
 */
export async function sanitizeDriveBoundDrafts(
  draftStore: Pick<
    IdbDraftStoreLike<LedgerState, LedgerDraftExtras, Uint8Array>,
    'getDraft' | 'putDraft'
  >,
  driveBindings: Pick<DriveBindingStore, 'listAll'>,
): Promise<number> {
  const bindings = await driveBindings.listAll();
  let healed = 0;
  for (const binding of bindings) {
    const draft = await draftStore.getDraft(binding.docId);
    if (!draft || draft.fileHandle === null) continue;
    await draftStore.putDraft({
      ...draft,
      fileHandle: null,
    });
    healed += 1;
  }
  return healed;
}

/**
 * Creates the backing `SnapshotRepository` for TwinEntry sessions:
 * - Demo sessions (`isDemoSession: true`) use a completely isolated `InMemorySnapshotRepository`.
 * - Real sessions open `twin-entry-db` v3 via `createSessionIdbRepository`, preserving the
 *   legacy v1 `'sessions'` and `'file-handles'` stores and provisioning `'drive-bindings'`
 *   (`keyPath: 'docId'`) for durable Google Drive sidecar metadata.
 */
export function createTwinEntrySessionRepository(
  options: CreateTwinEntrySessionRepositoryOptions = {},
): SnapshotRepository {
  if (options.isDemoSession) {
    return new InMemorySnapshotRepository({
      stores: [
        { name: DEFAULT_DRAFTS_STORE, keyPath: 'docId' },
        { name: DEFAULT_ASSETS_STORE, keyPath: 'assetId' },
        { name: DRIVE_BINDINGS_STORE, keyPath: 'docId' },
      ],
    });
  }

  return createSessionIdbRepository({
    dbName: options.dbName ?? TWIN_ENTRY_IDB_NAME,
    dbVersion: options.dbVersion ?? TWIN_ENTRY_IDB_VERSION,
    extraStores: [
      LEGACY_SESSIONS_STORE,
      LEGACY_FILE_HANDLES_STORE,
      { name: DRIVE_BINDINGS_STORE, keyPath: 'docId' },
    ],
    strictErrors: options.strictErrors ?? true,
    ...(Object.prototype.hasOwnProperty.call(options, 'indexedDbFactory')
      ? { indexedDbFactory: options.indexedDbFactory }
      : {}),
    onUpgrade: (db, oldVersion, tx) => {
      options.onUpgrade?.(db, oldVersion, tx);
    },
  });
}

/**
 * Normalizes legacy v1 `mtime:<ms>:size:<bytes>` etags to `stagebus/session`'s
 * `createOpaqueEtagRevisionStrategy()` format (`etag:<ms>:<bytes>`) so migrated
 * v1 sessions with a persisted `FileSystemFileHandle` never trigger spurious disk conflicts.
 */
export function normalizeLegacyOpaqueEtag(etag: string | null | undefined): string | null {
  if (!etag) return null;
  const legacyMatch = /^mtime:(\d+):size:(\d+)$/.exec(etag);
  if (legacyMatch) {
    return `etag:${legacyMatch[1]}:${legacyMatch[2]}`;
  }
  return etag;
}

/**
 * One-time idempotent post-open migration converting a legacy `twin-entry-db` v1
 * `'active-session'` record (and optional persisted file handle) into a UUID-keyed
 * `stagebus/session` `DraftRecord` inside `draftStore`.
 *
 * Returns the newly created `docId` if a legacy record was migrated, or `null` if none existed.
 */
export async function migrateLegacyV1SessionToDraftStore(
  repo: SnapshotRepository,
  draftStore: IdbDraftStoreLike<LedgerState, LedgerDraftExtras, Uint8Array>,
  options: {
    readonly sessionKey?: string;
    readonly now?: () => string;
  } = {},
): Promise<string | null> {
  const sessionKey = options.sessionKey ?? LEGACY_ACTIVE_SESSION_KEY;
  let saved: PersistedLedgerSnapshot | undefined;
  try {
    saved = await repo.get<PersistedLedgerSnapshot>(LEGACY_SESSIONS_STORE, sessionKey);
  } catch {
    return null;
  }
  if (!saved) return null;

  let handleRecord: LegacyFileHandleRecord | undefined;
  try {
    handleRecord = await repo.get<LegacyFileHandleRecord>(LEGACY_FILE_HANDLES_STORE, sessionKey);
  } catch {
    handleRecord = undefined;
  }

  const restoredState = migrateRestoredLedgerState(
    deserializeWithRationals<LedgerState>(saved.serializedState),
  );
  const rawCommands = deserializeWithRationals<LedgerCommand[]>(saved.serializedPendingCommands);
  const normalizedCommands = rawCommands.map((cmd) =>
    isResolvedLedgerCommand(cmd) ? cmd : normalizeLedgerCommand(restoredState, cmd),
  );

  const docId = generateEntityUuid();
  const handle = handleRecord?.handle ?? null;
  const bookName = handle?.name || saved.bookName || 'My Finances.kmy';
  const updatedAt =
    typeof saved.updatedAtMs === 'number' && Number.isFinite(saved.updatedAtMs)
      ? new Date(saved.updatedAtMs).toISOString()
      : (options.now?.() ?? new Date().toISOString());

  const normalizedEtag = normalizeLegacyOpaqueEtag(saved.baseRevision?.etag);
  const normalizedBaseRevision: StorageRevision | null = saved.baseRevision
    ? {
        ...saved.baseRevision,
        etag: normalizedEtag ?? saved.baseRevision.etag,
      }
    : null;

  const record: DraftRecord<LedgerState, LedgerDraftExtras, Uint8Array> = {
    docId,
    title: bookName,
    document: restoredState,
    appState: {
      serializedPendingCommands: serializeWithRationals(normalizedCommands),
      baseRevision: normalizedBaseRevision,
      bookName,
    },
    dirty: normalizedCommands.length > 0,
    fileName: handle ? handle.name : normalizedBaseRevision ? bookName : null,
    fileHandle: handle,
    lastSavedDiskHash: normalizedEtag,
    updatedAt,
    source: handle ? 'file' : 'local',
    scope: 'standalone',
  };

  await draftStore.putDraft(record);
  await repo.delete(LEGACY_SESSIONS_STORE, sessionKey).catch(() => {});
  await repo.delete(LEGACY_FILE_HANDLES_STORE, sessionKey).catch(() => {});
  return docId;
}

/**
 * Resolves the latest remote `LedgerState` and revision etag for an active
 * `'external_disk_change'` conflict. With `opaque_etag`, `DocumentSessionManager` avoids
 * reading/decoding full binary payloads during conflict detection, so this helper lazily
 * reads and decodes the backing file handle only when the user chooses to merge.
 */
export async function resolveConflictRemoteDocument(
  snapshot: SessionStateSnapshot<LedgerState, LedgerDocMeta, Uint8Array, LedgerDraftExtras>,
  deps: {
    readonly codec: Pick<DocumentCodec<LedgerState, LedgerDocMeta, Uint8Array>, 'deserialize'>;
    readonly filePicker: Pick<FilePickerDriverLike<Uint8Array>, 'readFileFromHandle'>;
    readonly remoteLoader?: () => Promise<StorageLoadResult>;
  },
): Promise<{
  readonly state: LedgerState;
  readonly revision: StorageRevision | null;
  readonly fileName: string;
}> {
  const conflict: ConflictPromptState<LedgerState, Uint8Array> | null = snapshot.conflict;
  const pending = conflict?.pendingFile ?? null;
  const fileName = pending?.name ?? conflict?.fileName ?? snapshot.fileName ?? snapshot.title;
  const revision: StorageRevision | null = pending?.diskHash
    ? {
        etag: pending.diskHash,
        ...(pending.fileMeta?.lastModified !== undefined
          ? { modifiedAtMs: pending.fileMeta.lastModified }
          : {}),
      }
    : null;

  if (conflict?.conflictingDocument) {
    return { state: conflict.conflictingDocument, revision, fileName };
  }
  if (pending?.content && pending.content.byteLength > 0) {
    const state = await deps.codec.deserialize(pending.content);
    return { state, revision, fileName };
  }
  if (deps.remoteLoader) {
    const loaded = await deps.remoteLoader();
    const state = await deps.codec.deserialize(loaded.bytes);
    return {
      state,
      revision: loaded.revision ?? revision,
      fileName: loaded.fileName || fileName,
    };
  }
  const handle = pending?.handle ?? snapshot.fileHandle;
  if (!handle) {
    throw new Error('Cannot merge: no backing file handle is available for this ledger.');
  }
  const { content, fileMeta } = await deps.filePicker.readFileFromHandle(handle);
  const state = await deps.codec.deserialize(content);
  const resolvedRev: StorageRevision | null =
    revision ??
    (fileMeta?.lastModified !== undefined
      ? {
          etag: `etag:${fileMeta.lastModified}:${fileMeta.size ?? content.byteLength}`,
          modifiedAtMs: fileMeta.lastModified,
        }
      : null);
  return { state, revision: resolvedRev, fileName };
}
