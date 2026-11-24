// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * High-level `LedgerSessionStore` combining:
 * - 60-deep undo/redo over `LedgerState` (`ReactiveUndoStore`),
 * - Append-only `pendingCommands` journal since the last synced/exported `.kmy` revision,
 * - Deterministic command replay onto newer remote `.kmy` snapshots (for cloud/KMyMoney coexistence).
 */

import {
  applyLedgerCommand,
  deserializeWithRationals,
  serializeWithRationals,
  type LedgerCommand,
  type LedgerState,
} from '@twinentry/core';
import { IdbRepository } from './idb-repository.js';
import { ReactiveUndoStore, type ReactiveUndoStoreOptions } from './reactive-undo-store.js';
import type { StorageRevision } from './storage-backend.js';

export interface PersistedLedgerSnapshot {
  readonly id: string;
  readonly bookName: string;
  readonly serializedState: string;
  readonly serializedPendingCommands: string;
  readonly baseRevision: StorageRevision | null;
  readonly updatedAtMs: number;
}

export interface ReplayCommandsResult {
  readonly state: LedgerState;
  readonly appliedCount: number;
  readonly failedCommands: ReadonlyArray<{
    readonly command: LedgerCommand;
    readonly error: string;
  }>;
}

export function replayLedgerCommands(
  baseState: LedgerState,
  commands: readonly LedgerCommand[]
): ReplayCommandsResult {
  let state = baseState;
  let appliedCount = 0;
  const failedCommands: Array<{ readonly command: LedgerCommand; readonly error: string }> = [];

  for (const command of commands) {
    try {
      state = applyLedgerCommand(state, command);
      appliedCount++;
    } catch (err) {
      failedCommands.push({
        command,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return { state, appliedCount, failedCommands };
}

export class LedgerSessionStore {
  public readonly undoStore: ReactiveUndoStore<LedgerState>;
  private readonly repository: IdbRepository;
  private readonly sessionKey: string;

  private currentBookName: string;
  private baseRevision: StorageRevision | null = null;
  private pendingCommandsList: LedgerCommand[] = [];
  private syncedStateRef: LedgerState;
  private readonly metaListeners = new Set<() => void>();

  constructor(
    initialState: LedgerState,
    options: {
      readonly bookName?: string;
      readonly repository?: IdbRepository;
      readonly sessionKey?: string;
      readonly undoOptions?: ReactiveUndoStoreOptions;
    } = {}
  ) {
    this.undoStore = new ReactiveUndoStore(initialState, options.undoOptions);
    this.syncedStateRef = initialState;
    this.currentBookName = options.bookName ?? 'Household.kmy';
    this.sessionKey = options.sessionKey ?? 'active-session';
    this.repository =
      options.repository ??
      new IdbRepository({
        dbName: 'twin-entry-db',
        dbVersion: 1,
        storeNames: ['sessions', 'file-handles'],
      });
  }

  public get state(): LedgerState {
    return this.undoStore.state;
  }

  public get bookName(): string {
    return this.currentBookName;
  }

  public get lastSyncedRevision(): StorageRevision | null {
    return this.baseRevision;
  }

  public get pendingCommands(): readonly LedgerCommand[] {
    return this.pendingCommandsList;
  }

  public get hasUnsavedFileChanges(): boolean {
    return this.undoStore.state !== this.syncedStateRef;
  }

  public subscribeMeta(listener: () => void): () => void {
    this.metaListeners.add(listener);
    return () => {
      this.metaListeners.delete(listener);
    };
  }

  private emitMeta(): void {
    for (const fn of this.metaListeners) {
      fn();
    }
  }

  public dispatch(command: LedgerCommand, txKey?: string): LedgerState {
    const changed = this.undoStore.update(
      (prev) => applyLedgerCommand(prev, command),
      txKey
    );
    if (changed) {
      this.pendingCommandsList.push(command);
      this.emitMeta();
    }
    return this.undoStore.state;
  }

  public loadBook(
    nextState: LedgerState,
    bookName: string,
    revision: StorageRevision | null = null
  ): void {
    this.currentBookName = bookName;
    this.baseRevision = revision;
    this.pendingCommandsList = [];
    this.syncedStateRef = nextState;
    this.undoStore.replace(nextState, false);
    this.emitMeta();
  }

  public markSynced(revision: StorageRevision | null): void {
    this.baseRevision = revision;
    this.pendingCommandsList = [];
    this.syncedStateRef = this.undoStore.state;
    this.emitMeta();
  }

  public replayPendingOntoRemote(
    remoteState: LedgerState,
    remoteRevision: StorageRevision | null
  ): ReplayCommandsResult {
    const queued = [...this.pendingCommandsList];
    const result = replayLedgerCommands(remoteState, queued);
    this.baseRevision = remoteRevision;
    this.syncedStateRef = remoteState;
    this.pendingCommandsList = queued.filter(
      (cmd) => !result.failedCommands.some((f) => f.command === cmd)
    );
    this.undoStore.replace(result.state, true);
    this.emitMeta();
    return result;
  }

  public async persistWorkingSnapshot(): Promise<void> {
    const record: PersistedLedgerSnapshot = {
      id: this.sessionKey,
      bookName: this.currentBookName,
      serializedState: serializeWithRationals(this.undoStore.state),
      serializedPendingCommands: serializeWithRationals(this.pendingCommandsList),
      baseRevision: this.baseRevision,
      updatedAtMs: Date.now(),
    };
    await this.repository.put('sessions', record);
  }

  public async restoreWorkingSnapshot(): Promise<boolean> {
    const saved = await this.repository.get<PersistedLedgerSnapshot>(
      'sessions',
      this.sessionKey
    );
    if (!saved) return false;
    try {
      const restoredState = deserializeWithRationals<LedgerState>(saved.serializedState);
      const restoredCommands = deserializeWithRationals<LedgerCommand[]>(
        saved.serializedPendingCommands
      );
      this.currentBookName = saved.bookName;
      this.baseRevision = saved.baseRevision;
      this.pendingCommandsList = restoredCommands;
      this.syncedStateRef =
        restoredCommands.length === 0 ? restoredState : this.syncedStateRef;
      this.undoStore.replace(restoredState, false);
      this.emitMeta();
      return true;
    } catch {
      return false;
    }
  }
}
