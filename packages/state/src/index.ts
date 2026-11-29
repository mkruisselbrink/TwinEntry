// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

export {
  ReactiveUndoStore,
  type ReactiveUndoStoreOptions,
  type UndoStoreListener,
} from './reactive-undo-store.js';

export {
  IdbRepository,
  InMemorySnapshotRepository,
  StoragePersistenceError,
  type IdbDatabaseLike,
  type IdbFactoryLike,
  type IdbObjectStoreLike,
  type IdbOpenRequestLike,
  type IdbRepositoryConfig,
  type IdbRequestLike,
  type IdbTransactionLike,
  type SnapshotRepository,
} from './idb-repository.js';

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
  LedgerSessionStore,
  computeStateDeltaCommand,
  replayLedgerCommands,
  type DispatchResult,
  type FailedReplayCommand,
  type PersistedLedgerSnapshot,
  type ReplayCommandsResult,
} from './ledger-session-store.js';

export {
  computeBookDurabilityStatus,
  requestPersistentBrowserStorage,
  type BookDurabilityKind,
  type BookDurabilityStatus,
  type BrowserStoragePersistenceState,
  type ComputeBookDurabilityParams,
  type NavigatorStorageManagerLike,
} from './storage-persistence.js';
