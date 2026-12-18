// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Snapshot, command-replay, dispatch, and listener types for `LedgerSessionStore`.
 */

import type { CommandCreatedIds, LedgerState, ResolvedLedgerCommand } from '@twinentry/core';
import type { UndoStoreListener } from 'stagebus/state';
import type { StorageRevision } from './storage-backend.js';

/** Serialized IndexedDB working-copy snapshot for crash-safe session recovery. */
export interface PersistedLedgerSnapshot {
  readonly id: string;
  readonly bookName: string;
  readonly serializedState: string;
  readonly serializedPendingCommands: string;
  readonly baseRevision: StorageRevision | null;
  readonly updatedAtMs: number;
}

/** Command that failed during conflict replay onto a newer remote `.kmy` state. */
export interface FailedReplayCommand {
  readonly command: ResolvedLedgerCommand;
  readonly error: string;
}

/** Result returned after replaying queued local commands onto a remote `LedgerState`. */
export interface ReplayCommandsResult {
  readonly state: LedgerState;
  readonly appliedCount: number;
  readonly failedCommands: readonly FailedReplayCommand[];
}

/** Result returned by `LedgerSessionStore.dispatch()`. */
export interface DispatchResult {
  readonly state: LedgerState;
  readonly command: ResolvedLedgerCommand;
  readonly createdIds: CommandCreatedIds;
  readonly changed: boolean;
}

/** Listener notified whenever the active `LedgerState` changes. */
export type SessionStateListener = UndoStoreListener<LedgerState>;

/** Listener notified whenever session metadata (sync status, book name, replay errors) changes. */
export type SessionMetaListener = () => void;
