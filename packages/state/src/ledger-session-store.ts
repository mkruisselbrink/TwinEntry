// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Encapsulated `LedgerSessionStore` maintaining strict invariants between:
 * - 60-deep undo/redo history (`ReactiveUndoStore`),
 * - Coherent `pendingCommands` (`ResolvedLedgerCommand[]`) since the last `.kmy` sync point
 *   (truncating on `undo()`, restoring on `redo()`, and synthesizing compensating delta
 *   commands if the user undoes past `markSynced`),
 * - Surfaced `failedReplayCommands` during remote `.kmy` conflict merges, and
 * - Crash-safe `SnapshotRepository` working-copy & `FileSystemFileHandle` persistence.
 */

import {
  deserializeWithRationals,
  isResolvedLedgerCommand,
  normalizeAndApplyLedgerCommand,
  normalizeLedgerCommand,
  serializeWithRationals,
  type LedgerCommand,
  type LedgerState,
  type ResolvedLedgerCommand,
} from '@twinentry/core';
import type { DocumentReplacedReason } from 'stagebus/session';
import {
  IdbRepository,
  ReactiveUndoStore,
  type ReactiveUndoStoreOptions,
  type SnapshotRepository,
} from 'stagebus/state';
import {
  computeStateDeltaCommand,
  replayLedgerCommands,
  serializePendingLedgerCommands,
} from './command-replay.js';
import type { LedgerDraftExtras } from './ledger-session-adapter.js';
import type {
  DispatchResult,
  FailedReplayCommand,
  PersistedLedgerSnapshot,
  ReplayCommandsResult,
  SessionMetaListener,
  SessionStateListener,
} from './session-types.js';
import type { FileSystemFileHandleLike, StorageRevision } from './storage-backend.js';

interface PersistedFileHandleRecord {
  readonly id: string;
  readonly handle: FileSystemFileHandleLike;
  readonly updatedAtMs: number;
}

interface SessionHistoryEntry {
  readonly state: LedgerState;
  readonly syncEpoch: number;
  readonly pendingCommands: readonly ResolvedLedgerCommand[];
}

/** Migrates older persisted `LedgerState` snapshots to ensure all top-level collections and counters exist. */
export function migrateRestoredLedgerState(raw: LedgerState): LedgerState {
  const counters = raw.fileMeta?.nextCounters;
  const needsMigration =
    !raw.budgets ||
    !raw.reports ||
    !raw.schedules ||
    !raw.tags ||
    !raw.payees ||
    !raw.institutions ||
    !raw.securities ||
    !raw.currencies ||
    !raw.prices ||
    !raw.transactions ||
    !raw.accounts ||
    !raw.transactionTemplates ||
    typeof counters?.budget !== 'number' ||
    typeof counters?.report !== 'number' ||
    typeof counters?.transactionTemplate !== 'number';

  if (!needsMigration) return raw;

  return {
    ...raw,
    fileMeta: {
      ...raw.fileMeta,
      nextCounters: {
        institution: counters?.institution ?? 1,
        account: counters?.account ?? 1,
        payee: counters?.payee ?? 1,
        tag: counters?.tag ?? 1,
        security: counters?.security ?? 1,
        transaction: counters?.transaction ?? 1,
        schedule: counters?.schedule ?? 1,
        report: counters?.report ?? 1,
        budget: counters?.budget ?? 1,
        transactionTemplate: counters?.transactionTemplate ?? 1,
      },
    },
    currencies: raw.currencies ?? {},
    securities: raw.securities ?? {},
    institutions: raw.institutions ?? {},
    accounts: raw.accounts ?? {},
    payees: raw.payees ?? {},
    tags: raw.tags ?? {},
    transactions: raw.transactions ?? {},
    schedules: raw.schedules ?? {},
    prices: raw.prices ?? [],
    reports: raw.reports ?? {},
    budgets: raw.budgets ?? {},
    transactionTemplates: raw.transactionTemplates ?? {},
  };
}

/** Command-sourced ledger session store with undo/redo history, dirty tracking, and offline sync replay. */
export class LedgerSessionStore {
  private readonly history: ReactiveUndoStore<SessionHistoryEntry>;
  private readonly repository: SnapshotRepository;
  private readonly sessionKey: string;

  private currentBookName: string;
  private baseRevision: StorageRevision | null = null;
  private syncEpoch = 0;
  private syncedStateRef: LedgerState;
  private nextSeq = 1;
  private failedReplayList: FailedReplayCommand[] = [];
  private cachedDelta?: {
    readonly from: LedgerState;
    readonly to: LedgerState;
    readonly commands: readonly ResolvedLedgerCommand[];
  };

  private readonly stateListeners = new Set<SessionStateListener>();
  private readonly metaListeners = new Set<SessionMetaListener>();

  constructor(
    initialState: LedgerState,
    options: {
      readonly bookName?: string;
      readonly repository?: SnapshotRepository;
      readonly sessionKey?: string;
      readonly undoOptions?: ReactiveUndoStoreOptions;
    } = {},
  ) {
    this.syncedStateRef = initialState;
    this.currentBookName = options.bookName ?? 'Household.kmy';
    this.sessionKey = options.sessionKey ?? 'active-session';
    this.repository =
      options.repository ??
      new IdbRepository({
        dbName: 'twin-entry-db',
        dbVersion: 1,
        storeNames: ['sessions', 'file-handles'],
        strictErrors: true,
      });

    this.history = new ReactiveUndoStore<SessionHistoryEntry>(
      {
        state: initialState,
        syncEpoch: 0,
        pendingCommands: [],
      },
      options.undoOptions,
    );

    this.history.subscribe((entry, isInteractive) => {
      for (const fn of this.stateListeners) {
        fn(entry.state, isInteractive);
      }
      this.emitMeta();
    });
  }

  public get state(): LedgerState {
    return this.history.state.state;
  }

  public get bookName(): string {
    return this.currentBookName;
  }

  public get isUsingMemoryFallback(): boolean {
    return this.repository.isUsingMemoryFallback;
  }

  public get lastSyncedRevision(): StorageRevision | null {
    return this.baseRevision;
  }

  public get pendingCommands(): readonly ResolvedLedgerCommand[] {
    const entry = this.history.state;
    if (entry.syncEpoch === this.syncEpoch) {
      return entry.pendingCommands;
    }
    if (entry.state === this.syncedStateRef) {
      return [];
    }
    if (
      this.cachedDelta &&
      this.cachedDelta.from === this.syncedStateRef &&
      this.cachedDelta.to === entry.state
    ) {
      return this.cachedDelta.commands;
    }
    const delta = computeStateDeltaCommand(this.syncedStateRef, entry.state);
    const commands = delta ? [delta] : [];
    this.cachedDelta = { from: this.syncedStateRef, to: entry.state, commands };
    return commands;
  }

  public get failedReplayCommands(): readonly FailedReplayCommand[] {
    return this.failedReplayList;
  }

  public clearFailedReplayCommands(): void {
    if (this.failedReplayList.length === 0) return;
    this.failedReplayList = [];
    this.emitMeta();
  }

  public get hasUnsavedFileChanges(): boolean {
    return this.state !== this.syncedStateRef;
  }

  public get canUndo(): boolean {
    return this.history.canUndo;
  }

  public get canRedo(): boolean {
    return this.history.canRedo;
  }

  public subscribe(listener: SessionStateListener): () => void {
    this.stateListeners.add(listener);
    return () => {
      this.stateListeners.delete(listener);
    };
  }

  public subscribeMeta(listener: SessionMetaListener): () => void {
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

  public endTransaction(): void {
    this.history.endTransaction();
  }

  public undo(): boolean {
    return this.history.undo();
  }

  public redo(): boolean {
    return this.history.redo();
  }

  public dispatch(command: LedgerCommand, txKey?: string): DispatchResult {
    const currentEntry = this.history.state;
    const basePending = this.pendingCommands;
    const exec = normalizeAndApplyLedgerCommand(currentEntry.state, command, {
      seq: this.nextSeq,
    });

    if (exec.state === currentEntry.state) {
      return {
        state: currentEntry.state,
        command: exec.command,
        createdIds: exec.createdIds,
        changed: false,
      };
    }

    this.nextSeq += 1;
    const nextPending = [...basePending, exec.command];
    const changed = this.history.update(
      () => ({
        state: exec.state,
        syncEpoch: this.syncEpoch,
        pendingCommands: nextPending,
      }),
      txKey,
    );

    return {
      state: this.state,
      command: exec.command,
      createdIds: exec.createdIds,
      changed,
    };
  }

  public loadBook(
    nextState: LedgerState,
    bookName: string,
    revision: StorageRevision | null = null,
  ): void {
    this.currentBookName = bookName;
    this.baseRevision = revision;
    this.syncEpoch += 1;
    this.syncedStateRef = nextState;
    this.failedReplayList = [];
    this.history.replace(
      {
        state: nextState,
        syncEpoch: this.syncEpoch,
        pendingCommands: [],
      },
      false,
    );
    this.emitMeta();
  }

  public markSynced(revision: StorageRevision | null, bookName?: string): void {
    const currentState = this.state;
    if (bookName !== undefined) {
      this.currentBookName = bookName;
    }
    this.baseRevision = revision;
    this.syncEpoch += 1;
    this.syncedStateRef = currentState;
    this.failedReplayList = [];
    this.cachedDelta = undefined;
    // Seal any active txKey coalescing window so post-save edits never coalesce into pre-save history
    this.history.endTransaction();
    // Keep undo/redo stack intact by NOT calling replace(); current entry's `state === syncedStateRef`
    // immediately yields `hasUnsavedFileChanges === false` and `pendingCommands === []`.
    this.emitMeta();
  }

  public replayPendingOntoRemote(
    remoteState: LedgerState,
    remoteRevision: StorageRevision | null,
  ): ReplayCommandsResult {
    const queued = [...this.pendingCommands];
    const result = replayLedgerCommands(remoteState, queued);
    this.baseRevision = remoteRevision;
    this.syncEpoch += 1;
    this.syncedStateRef = remoteState;
    this.failedReplayList = [...result.failedCommands];

    const survivingPending = queued.filter(
      (cmd) => !result.failedCommands.some((f) => f.command === cmd),
    );

    // Reset undo floor to the merged remote state so Undo can never revert past
    // external desktop KMyMoney edits and synthesize delete commands against them.
    this.history.replace(
      {
        state: result.state,
        syncEpoch: this.syncEpoch,
        pendingCommands: survivingPending,
      },
      false,
    );
    this.emitMeta();
    return result;
  }

  /** Serializes `pendingCommands`, `baseRevision`, and `bookName` for `DraftRecord.appState`. */
  public exportDraftExtras(): LedgerDraftExtras {
    return {
      serializedPendingCommands: serializePendingLedgerCommands(this.pendingCommands),
      baseRevision: this.baseRevision,
      bookName: this.currentBookName,
    };
  }

  /**
   * Synchronizes `LedgerSessionStore` (including `ReactiveUndoStore` and `pendingCommands`)
   * when `DocumentSessionManager` replaces the active document via `onDocumentReplaced`.
   */
  public syncFromSessionDocument(
    nextState: LedgerState | null,
    options: {
      readonly bookName: string;
      readonly revision: StorageRevision | null;
      readonly extras?: LedgerDraftExtras;
      readonly reason: DocumentReplacedReason;
      readonly emptyFallbackState?: LedgerState;
    },
  ): void {
    if (!nextState) {
      if (options.emptyFallbackState) {
        this.loadBook(options.emptyFallbackState, options.bookName, null);
      }
      return;
    }

    // `merge` is preceded by `replayPendingOntoRemote`, which already updated history and
    // `failedReplayList`; avoid wiping `failedReplayList` if state reference already matches.
    if (options.reason === 'merge' && nextState === this.state) {
      this.currentBookName = options.bookName;
      this.baseRevision = options.extras?.baseRevision ?? options.revision ?? this.baseRevision;
      this.emitMeta();
      return;
    }

    const migrated = migrateRestoredLedgerState(nextState);

    if (
      (options.reason === 'open' || options.reason === 'takeover' || options.reason === 'merge') &&
      options.extras
    ) {
      const rawCommands = deserializeWithRationals<LedgerCommand[]>(
        options.extras.serializedPendingCommands,
      );
      const normalizedCommands = rawCommands.map((cmd) =>
        isResolvedLedgerCommand(cmd) ? cmd : normalizeLedgerCommand(migrated, cmd),
      );
      this.currentBookName = options.extras.bookName || options.bookName;
      this.baseRevision = options.extras.baseRevision ?? options.revision;
      this.syncEpoch += 1;
      if (options.reason !== 'merge') {
        this.failedReplayList = [];
      }
      this.cachedDelta = undefined;
      this.syncedStateRef = normalizedCommands.length === 0 ? migrated : { ...migrated };
      this.history.replace(
        {
          state: migrated,
          syncEpoch: this.syncEpoch,
          pendingCommands: normalizedCommands,
        },
        false,
      );
      this.emitMeta();
      return;
    }

    this.loadBook(migrated, options.bookName, options.revision);
  }

  public async persistWorkingSnapshot(): Promise<void> {
    const record: PersistedLedgerSnapshot = {
      id: this.sessionKey,
      bookName: this.currentBookName,
      serializedState: serializeWithRationals(this.state),
      serializedPendingCommands: serializeWithRationals(this.pendingCommands),
      baseRevision: this.baseRevision,
      updatedAtMs: Date.now(),
    };
    await this.repository.put('sessions', record);
  }

  public async restoreWorkingSnapshot(): Promise<boolean> {
    const saved = await this.repository.get<PersistedLedgerSnapshot>('sessions', this.sessionKey);
    if (!saved) return false;

    const restoredState = migrateRestoredLedgerState(
      deserializeWithRationals<LedgerState>(saved.serializedState),
    );
    const rawRestoredCommands = deserializeWithRationals<LedgerCommand[]>(
      saved.serializedPendingCommands,
    );
    const normalizedCommands = rawRestoredCommands.map((cmd) =>
      isResolvedLedgerCommand(cmd) ? cmd : normalizeLedgerCommand(restoredState, cmd),
    );

    this.currentBookName = saved.bookName;
    this.baseRevision = saved.baseRevision;
    this.syncEpoch += 1;
    this.failedReplayList = [];
    this.syncedStateRef = normalizedCommands.length === 0 ? restoredState : this.syncedStateRef;

    this.history.replace(
      {
        state: restoredState,
        syncEpoch: this.syncEpoch,
        pendingCommands: normalizedCommands,
      },
      false,
    );
    this.emitMeta();
    return true;
  }

  public async savePersistedFileHandle(handle: FileSystemFileHandleLike): Promise<void> {
    const record: PersistedFileHandleRecord = {
      id: this.sessionKey,
      handle,
      updatedAtMs: Date.now(),
    };
    await this.repository.put('file-handles', record);
  }

  public async loadPersistedFileHandle(): Promise<FileSystemFileHandleLike | undefined> {
    const record = await this.repository.get<PersistedFileHandleRecord>(
      'file-handles',
      this.sessionKey,
    );
    return record?.handle;
  }

  public async clearPersistedFileHandle(): Promise<void> {
    await this.repository.delete('file-handles', this.sessionKey);
  }
}
