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

export { LedgerSessionStore } from './ledger-session-store.js';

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
