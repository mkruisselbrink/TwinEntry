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
  applyLedgerCommand,
  deserializeWithRationals,
  generateEntityUuid,
  isResolvedLedgerCommand,
  isStandardRootAccountId,
  normalizeAndApplyLedgerCommand,
  normalizeLedgerCommand,
  serializeWithRationals,
  type Account,
  type CommandCreatedIds,
  type LedgerCommand,
  type LedgerState,
  type ResolvedAtomicCommand,
  type ResolvedLedgerCommand,
} from '@twinentry/core';
import { IdbRepository, type SnapshotRepository } from './idb-repository.js';
import {
  ReactiveUndoStore,
  type ReactiveUndoStoreOptions,
  type UndoStoreListener,
} from './reactive-undo-store.js';
import type { FileSystemFileHandleLike, StorageRevision } from './storage-backend.js';

export interface PersistedLedgerSnapshot {
  readonly id: string;
  readonly bookName: string;
  readonly serializedState: string;
  readonly serializedPendingCommands: string;
  readonly baseRevision: StorageRevision | null;
  readonly updatedAtMs: number;
}

interface PersistedFileHandleRecord {
  readonly id: string;
  readonly handle: FileSystemFileHandleLike;
  readonly updatedAtMs: number;
}

export interface FailedReplayCommand {
  readonly command: ResolvedLedgerCommand;
  readonly error: string;
}

export interface ReplayCommandsResult {
  readonly state: LedgerState;
  readonly appliedCount: number;
  readonly failedCommands: readonly FailedReplayCommand[];
}

export interface DispatchResult {
  readonly state: LedgerState;
  readonly command: ResolvedLedgerCommand;
  readonly createdIds: CommandCreatedIds;
  readonly changed: boolean;
}

interface SessionHistoryEntry {
  readonly state: LedgerState;
  readonly syncEpoch: number;
  readonly pendingCommands: readonly ResolvedLedgerCommand[];
}

function sortAccountsParentFirst(accounts: readonly Account[]): Account[] {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const depthOf = (acct: Account): number => {
    let depth = 0;
    let cur: Account | undefined = acct;
    const seen = new Set<string>();
    while (cur?.parentId && byId.has(cur.parentId) && !seen.has(cur.id)) {
      seen.add(cur.id);
      depth++;
      cur = byId.get(cur.parentId);
    }
    return depth;
  };
  return [...accounts].sort((a, b) => depthOf(a) - depthOf(b));
}

/**
 * Computes a deterministic compensating `ResolvedLedgerCommand` transforming `fromState`
 * into `toState` when `undo()` crosses an earlier `markSynced` boundary.
 */
export function computeStateDeltaCommand(
  fromState: LedgerState,
  toState: LedgerState,
): ResolvedLedgerCommand | null {
  if (fromState === toState) return null;
  const actions: ResolvedAtomicCommand[] = [];

  for (const [id, ccy] of Object.entries(toState.currencies)) {
    if (fromState.currencies[id] !== ccy) {
      actions.push({ type: 'upsert-currency', currency: ccy });
    }
  }
  for (const [id, sec] of Object.entries(toState.securities)) {
    if (fromState.securities[id] !== sec) {
      actions.push({
        type: 'upsert-security',
        security: sec,
        isInsert: !fromState.securities[id],
      });
    }
  }
  for (const [id, inst] of Object.entries(toState.institutions)) {
    if (fromState.institutions[id] !== inst) {
      actions.push({
        type: 'upsert-institution',
        institution: inst,
        isInsert: !fromState.institutions[id],
      });
    }
  }
  const changedAccounts = Object.values(toState.accounts).filter(
    (acct) => !isStandardRootAccountId(acct.id) && fromState.accounts[acct.id] !== acct,
  );
  for (const acct of sortAccountsParentFirst(changedAccounts)) {
    actions.push({
      type: 'upsert-account',
      account: acct,
      isInsert: !fromState.accounts[acct.id],
    });
  }
  for (const [id, payee] of Object.entries(toState.payees)) {
    if (fromState.payees[id] !== payee) {
      actions.push({
        type: 'upsert-payee',
        payee,
        isInsert: !fromState.payees[id],
      });
    }
  }
  for (const [id, tag] of Object.entries(toState.tags)) {
    if (fromState.tags[id] !== tag) {
      actions.push({
        type: 'upsert-tag',
        tag,
        isInsert: !fromState.tags[id],
      });
    }
  }

  // Prices diff
  if (fromState.prices !== toState.prices) {
    const toKeyMap = new Map(
      toState.prices.map((p) => [`${p.fromId}\u0000${p.toId}\u0000${p.date}`, p]),
    );
    for (const oldP of fromState.prices) {
      const k = `${oldP.fromId}\u0000${oldP.toId}\u0000${oldP.date}`;
      if (!toKeyMap.has(k)) {
        actions.push({
          type: 'delete-price',
          fromId: oldP.fromId,
          toId: oldP.toId,
          date: oldP.date,
        });
      }
    }
    const changedPrices = toState.prices.filter((p) => {
      const match = fromState.prices.find(
        (fp) => fp.fromId === p.fromId && fp.toId === p.toId && fp.date === p.date,
      );
      return match !== p;
    });
    if (changedPrices.length > 0) {
      actions.push({ type: 'import-prices', prices: changedPrices });
    }
  }

  // Delete removed schedules & transactions BEFORE deleting accounts they referenced
  for (const id of Object.keys(fromState.schedules)) {
    if (!toState.schedules[id]) {
      actions.push({ type: 'delete-schedule', scheduleId: id });
    }
  }
  for (const id of Object.keys(fromState.transactions)) {
    if (!toState.transactions[id]) {
      actions.push({ type: 'delete-transaction', transactionId: id });
    }
  }

  // Upsert added/modified transactions, schedules, reports
  for (const [id, tx] of Object.entries(toState.transactions)) {
    if (fromState.transactions[id] !== tx) {
      actions.push({
        type: 'upsert-transaction',
        transaction: tx,
        isInsert: !fromState.transactions[id],
      });
    }
  }
  for (const [id, sch] of Object.entries(toState.schedules)) {
    if (fromState.schedules[id] !== sch) {
      actions.push({
        type: 'upsert-schedule',
        schedule: sch,
        isInsert: !fromState.schedules[id],
      });
    }
  }
  for (const [id, rep] of Object.entries(toState.reports)) {
    if (fromState.reports[id] !== rep) {
      actions.push({
        type: 'upsert-report',
        report: rep,
        isInsert: !fromState.reports[id],
      });
    }
  }
  for (const [id, bud] of Object.entries(toState.budgets ?? {})) {
    if (fromState.budgets?.[id] !== bud) {
      actions.push({
        type: 'upsert-budget',
        budget: bud,
        isInsert: !fromState.budgets?.[id],
      });
    }
  }

  // Delete removed budgets, reports, tags, payees, accounts (children before parents), institutions
  for (const id of Object.keys(fromState.budgets ?? {})) {
    if (!toState.budgets?.[id]) {
      actions.push({ type: 'delete-budget', budgetId: id });
    }
  }
  for (const id of Object.keys(fromState.reports)) {
    if (!toState.reports[id]) {
      actions.push({ type: 'delete-report', reportId: id });
    }
  }
  for (const id of Object.keys(fromState.tags)) {
    if (!toState.tags[id]) {
      actions.push({ type: 'delete-tag', tagId: id });
    }
  }
  for (const id of Object.keys(fromState.payees)) {
    if (!toState.payees[id]) {
      actions.push({ type: 'delete-payee', payeeId: id });
    }
  }
  const removedAccounts = Object.values(fromState.accounts).filter(
    (acct) => !isStandardRootAccountId(acct.id) && !toState.accounts[acct.id],
  );
  // Delete dependents before targets via post-order DFS over { parentId, brokerageAccountId,
  // loan.interestCategoryId } so children and referencing accounts (investment/loan) always
  // delete before their parent, brokerage, or interest-category accounts regardless of depth.
  const removedById = new Map(removedAccounts.map((a) => [a.id, a]));
  const dependents = new Map<string, string[]>();
  for (const acct of removedAccounts) {
    const refs = [acct.parentId, acct.brokerageAccountId, acct.loan?.interestCategoryId];
    for (const ref of refs) {
      if (!ref || ref === acct.id || !removedById.has(ref)) continue;
      let list = dependents.get(ref);
      if (!list) {
        list = [];
        dependents.set(ref, list);
      }
      list.push(acct.id);
    }
  }
  const visited = new Set<string>();
  const orderedRemovals: typeof removedAccounts = [];
  const visitRemoval = (id: string): void => {
    if (visited.has(id)) return;
    visited.add(id);
    for (const depId of dependents.get(id) ?? []) {
      visitRemoval(depId);
    }
    const acct = removedById.get(id);
    if (acct) orderedRemovals.push(acct);
  };
  for (const acct of sortAccountsParentFirst(removedAccounts).reverse()) {
    visitRemoval(acct.id);
  }
  for (const acct of orderedRemovals) {
    actions.push({ type: 'delete-account', accountId: acct.id });
  }
  for (const id of Object.keys(fromState.securities)) {
    if (!toState.securities[id]) {
      actions.push({ type: 'delete-security', securityId: id });
    }
  }
  for (const id of Object.keys(fromState.institutions)) {
    if (!toState.institutions[id]) {
      actions.push({ type: 'delete-institution', institutionId: id });
    }
  }

  if (actions.length === 0) return null;
  return {
    __resolved: true,
    commandId: generateEntityUuid(),
    actions,
  };
}

export function replayLedgerCommands(
  baseState: LedgerState,
  commands: readonly LedgerCommand[],
): ReplayCommandsResult {
  let state = baseState;
  let appliedCount = 0;
  const failedCommands: FailedReplayCommand[] = [];

  for (const rawCmd of commands) {
    const resolved = isResolvedLedgerCommand(rawCmd)
      ? rawCmd
      : normalizeLedgerCommand(state, rawCmd);
    try {
      state = applyLedgerCommand(state, resolved);
      appliedCount++;
    } catch (err) {
      failedCommands.push({
        command: resolved,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return { state, appliedCount, failedCommands };
}

function migrateRestoredLedgerState(raw: LedgerState): LedgerState {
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
    typeof counters?.budget !== 'number' ||
    typeof counters?.report !== 'number';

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

  private readonly stateListeners = new Set<UndoStoreListener<LedgerState>>();
  private readonly metaListeners = new Set<() => void>();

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

  public subscribe(listener: UndoStoreListener<LedgerState>): () => void {
    this.stateListeners.add(listener);
    return () => {
      this.stateListeners.delete(listener);
    };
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
