// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

export {
  IdbRepository,
  InMemorySnapshotRepository,
  ReactiveUndoStore,
  StoragePersistenceError,
  type IdbDatabaseLike,
  type IdbFactoryLike,
  type IdbRepositoryConfig,
  type ReactiveUndoStoreOptions,
  type SnapshotRepository,
  type UndoStoreListener,
} from 'stagebus/state';

export {
  LocalFileHandleBackend,
  ManualFileBackend,
  supportsFileSystemAccessApi,
  supportsSaveFilePickerApi,
  type CommandPushOutcome,
  type CommandSyncBackend,
  type FileSystemFileHandleLike,
  type FileSystemWritableLike,
  type StorageBackend,
  type StorageBackendKind,
  type StorageLease,
  type StorageLoadResult,
  type StorageRevision,
  type StorageSaveOutcome,
  type SyncedCommandEnvelope,
} from './storage-backend.js';

export {
  DEFAULT_ASSETS_STORE,
  DEFAULT_AUTOSAVE_DELAY_MS,
  DEFAULT_DRAFTS_STORE,
  DEFAULT_SESSION_CHANNEL,
  DocumentSessionManager,
  IdbAssetStore,
  IdbDraftStore,
  SessionPresenceTracker,
  computePayloadHash,
  createContentHashRevisionStrategy,
  createOpaqueEtagRevisionStrategy,
  createSessionIdbRepository,
  type AppBinaryFileHandle,
  type ConflictPromptState,
  type ConflictReason,
  type DocLockLease,
  type DocumentCodec,
  type DocumentReplacedReason,
  type DocumentSessionManagerOptions,
  type DraftRecord,
  type DraftScope,
  type DraftSource,
  type DraftSummary,
  type ExternalMergeResult,
  type FilePickerDriverLike,
  type IdbDraftStoreLike,
  type OpenedSessionFile,
  type PendingDiskFileInfo,
  type ReadOnlyReason,
  type SaveAsResult,
  type SessionBroadcastMessage,
  type SessionChannelHandle,
  type SessionEnvLike,
  type SessionFileMeta,
  type SessionPayload,
  type SessionRevisionStrategy,
  type SessionStateSnapshot,
  type SessionStatus,
} from 'stagebus/session';

export {
  LEGACY_ACTIVE_SESSION_KEY,
  LEGACY_FILE_HANDLES_STORE,
  LEGACY_SESSIONS_STORE,
  TWIN_ENTRY_IDB_NAME,
  TWIN_ENTRY_IDB_VERSION,
  createLedgerDocumentCodec,
  createResilientLedgerDraftStore,
  createTwinEntrySessionRepository,
  extractLedgerDocMeta,
  migrateLegacyV1SessionToDraftStore,
  normalizeLegacyOpaqueEtag,
  resolveConflictRemoteDocument,
  sanitizeDriveBoundDrafts,
  type CreateLedgerDocumentCodecOptions,
  type CreateResilientLedgerDraftStoreOptions,
  type CreateTwinEntrySessionRepositoryOptions,
  type KmyBytesCodecAdapter,
  type LedgerDocMeta,
  type LedgerDraftExtras,
} from './ledger-session-adapter.js';

export {
  DRIVE_BINDINGS_STORE,
  DriveBindingStore,
  type PersistedDriveBinding,
} from './drive-bindings.js';

export {
  GoogleDriveHttpError,
  GoogleDriveStorageBackend,
  createGoogleDriveFile,
  type GoogleDriveClientOptions,
  type GoogleDriveCreateFileOptions,
  type GoogleDriveCreateFileResult,
  type GoogleDriveFetchLike,
  type GoogleDriveFileRef,
  type GoogleDriveMilestoneSnapshotResult,
  type GoogleDriveRequestInit,
  type GoogleDriveResponseLike,
} from './google-drive-backend.js';

export { LedgerSessionStore, migrateRestoredLedgerState } from './ledger-session-store.js';

export { computeStateDeltaCommand, replayLedgerCommands } from './command-replay.js';

export type {
  DispatchResult,
  FailedReplayCommand,
  PersistedLedgerSnapshot,
  ReplayCommandsResult,
  SessionMetaListener,
  SessionStateListener,
} from './session-types.js';

export {
  computeBookDurabilityStatus,
  requestPersistentBrowserStorage,
  type BookDurabilityKind,
  type BookDurabilityStatus,
  type BrowserStoragePersistenceState,
  type ComputeBookDurabilityParams,
  type NavigatorStorageManagerLike,
} from './storage-persistence.js';
