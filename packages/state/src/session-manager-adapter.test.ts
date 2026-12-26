// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  STANDARD_ACCOUNT_IDS,
  createEmptyLedgerState,
  deserializeWithRationals,
  rational,
  serializeWithRationals,
  type LedgerState,
} from '@twinentry/core';
import { describe, expect, it } from 'vitest';
import {
  DocumentSessionManager,
  IdbDraftStore,
  InMemorySnapshotRepository,
  LEGACY_ACTIVE_SESSION_KEY,
  LEGACY_FILE_HANDLES_STORE,
  LEGACY_SESSIONS_STORE,
  LedgerSessionStore,
  createLedgerDocumentCodec,
  createOpaqueEtagRevisionStrategy,
  createTwinEntrySessionRepository,
  extractLedgerDocMeta,
  migrateLegacyV1SessionToDraftStore,
  resolveConflictRemoteDocument,
  type AppBinaryFileHandle,
  type DocLockLease,
  type FilePickerDriverLike,
  type KmyBytesCodecAdapter,
  type LedgerDraftExtras,
  type OpenedSessionFile,
  type PersistedLedgerSnapshot,
  type SessionEnvLike,
} from './index.js';

function createMemoryJsonBinaryCodec(): KmyBytesCodecAdapter {
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  return {
    async encodeBytes(state) {
      return enc.encode(serializeWithRationals(state));
    },
    async decodeBytes(bytes) {
      return deserializeWithRationals<LedgerState>(dec.decode(bytes));
    },
  };
}

function createFakeEnv(): SessionEnvLike<Uint8Array> & {
  urlDocId: string | null;
  tabDocId: string | null;
} {
  const env = {
    urlDocId: null as string | null,
    tabDocId: null as string | null,
    getDocIdFromUrl: () => env.urlDocId,
    replaceDocQueryParam: (docId: string | null) => {
      env.urlDocId = docId;
    },
    getTabDocId: () => env.tabDocId,
    setTabDocId: (docId: string) => {
      env.tabDocId = docId;
    },
    clearTabDocId: () => {
      env.tabDocId = null;
    },
    acquireDocLock: async (): Promise<DocLockLease> => ({
      acquired: true,
      release: () => {},
    }),
    queryOpenDocIds: async () => new Set<string>(),
    openBroadcastChannel: () => null,
    onVisibilityHide: () => () => {},
    onPageHide: () => () => {},
  };
  return env;
}

function createMockDiskHandle(initialName: string, initialBytes: Uint8Array, initialMtime: number) {
  const disk = {
    name: initialName,
    bytes: new Uint8Array(initialBytes),
    lastModified: initialMtime,
  };
  const handle: AppBinaryFileHandle = {
    get name() {
      return disk.name;
    },
    async queryPermission() {
      return 'granted';
    },
    async requestPermission() {
      return 'granted';
    },
    async getFile() {
      const snap = new Uint8Array(disk.bytes);
      return {
        name: disk.name,
        lastModified: disk.lastModified,
        size: snap.byteLength,
        async arrayBuffer() {
          return snap.buffer.slice(snap.byteOffset, snap.byteOffset + snap.byteLength);
        },
      };
    },
    async createWritable() {
      let pending = new Uint8Array();
      return {
        async write(data: Uint8Array | ArrayBuffer | ArrayBufferView | Blob) {
          if (data instanceof Uint8Array) {
            pending = new Uint8Array(data);
          } else if (data instanceof ArrayBuffer) {
            pending = new Uint8Array(data);
          } else if (ArrayBuffer.isView(data)) {
            pending = new Uint8Array(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
          } else {
            pending = new Uint8Array(await data.arrayBuffer());
          }
        },
        async close() {
          disk.bytes = new Uint8Array(pending);
          disk.lastModified += 1000;
        },
      };
    },
    async isSameEntry(other) {
      return other === handle;
    },
  };
  return { disk, handle };
}

function createFakeFilePicker(
  nextOpen?: () => Promise<OpenedSessionFile<Uint8Array> | null>,
): FilePickerDriverLike<Uint8Array> {
  return {
    openFile: async () => (nextOpen ? nextOpen() : null),
    saveFileToHandle: async (handle, content) => {
      const w = await handle.createWritable();
      await w.write(content);
      await w.close();
      return true;
    },
    saveFileAs: async (_content, suggestedName) => ({
      saved: true,
      handle: null,
      fileName: suggestedName,
    }),
    readFileFromHandle: async (handle) => {
      const file = await handle.getFile();
      const content = new Uint8Array(await file.arrayBuffer());
      return {
        content,
        fileMeta: {
          name: file.name ?? handle.name,
          lastModified: file.lastModified ?? 0,
          size: file.size ?? content.byteLength,
        },
      };
    },
  };
}

describe('stagebus/session TwinEntry adapter', () => {
  it('extracts LedgerDocMeta, preserves binary Uint8Array round-trip, and clones copies cleanly', async () => {
    const store = new LedgerSessionStore(createEmptyLedgerState('USD', '2026-04-01'), {
      repository: new InMemorySnapshotRepository(),
    });
    store.dispatch({
      type: 'upsert-account',
      account: {
        id: 'A000001',
        name: 'Checking',
        type: 'checking',
        parentId: STANDARD_ACCOUNT_IDS.asset,
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: true,
      },
    });
    store.dispatch({
      type: 'upsert-transaction',
      transaction: {
        postDate: '2026-04-02',
        commodity: 'USD',
        splits: [
          {
            accountId: 'A000001',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(-50, 1),
            shares: rational(-50, 1),
          },
          {
            accountId: STANDARD_ACCOUNT_IDS.expense,
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(50, 1),
            shares: rational(50, 1),
          },
        ],
      },
    });

    const meta = extractLedgerDocMeta(store.state);
    expect(meta).toEqual({
      accountCount: 1,
      transactionCount: 1,
      baseCurrency: 'USD',
      lastModifiedDate: '2026-04-01',
    });

    const codec = createLedgerDocumentCodec({ codec: createMemoryJsonBinaryCodec() });
    const bytes = await codec.serialize(store.state);
    expect(bytes).toBeInstanceOf(Uint8Array);
    const decoded = await codec.deserialize(bytes);
    expect(decoded.accounts['A000001']?.name).toBe('Checking');

    const copied = codec.prepareCopy!(store.state, 'copy-doc-id');
    expect(copied.accounts['A000001']?.name).toBe('Checking');
    expect(copied).not.toBe(store.state);
  });

  it('persists pendingCommands in draft.appState, detects opaque-etag conflicts, and supports partial replay merge + undo sync', async () => {
    const binaryCodec = createMemoryJsonBinaryCodec();
    const repo = createTwinEntrySessionRepository({ isDemoSession: true });
    expect(repo.isUsingMemoryFallback).toBe(true);

    const draftStore = new IdbDraftStore<LedgerState, LedgerDraftExtras, Uint8Array>(repo);
    const env = createFakeEnv();
    const sessionStore = new LedgerSessionStore(createEmptyLedgerState('USD', '2026-04-01'), {
      repository: new InMemorySnapshotRepository(),
    });

    // Build initial disk file containing Checking (A000001) and Savings (A000002)
    const diskBuilder = new LedgerSessionStore(createEmptyLedgerState('USD', '2026-04-01'), {
      repository: new InMemorySnapshotRepository(),
    });
    diskBuilder.dispatch({
      type: 'upsert-account',
      account: {
        id: 'A000001',
        name: 'Checking',
        type: 'checking',
        parentId: STANDARD_ACCOUNT_IDS.asset,
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: true,
      },
    });
    diskBuilder.dispatch({
      type: 'upsert-account',
      account: {
        id: 'A000002',
        name: 'Savings',
        type: 'savings',
        parentId: STANDARD_ACCOUNT_IDS.asset,
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: false,
      },
    });
    const baseDiskBytes = await binaryCodec.encodeBytes(diskBuilder.state);
    const { disk, handle } = createMockDiskHandle('Household.kmy', baseDiskBytes, 1700000000000);

    const filePicker = createFakeFilePicker(async () => ({
      name: disk.name,
      content: new Uint8Array(disk.bytes),
      handle,
      fileMeta: { name: disk.name, lastModified: disk.lastModified, size: disk.bytes.byteLength },
    }));

    const manager: DocumentSessionManager<
      LedgerState,
      ReturnType<typeof extractLedgerDocMeta>,
      Uint8Array,
      LedgerDraftExtras
    > = new DocumentSessionManager({
      codec: createLedgerDocumentCodec({ codec: binaryCodec }),
      draftStore,
      env,
      filePicker,
      revisionStrategy: createOpaqueEtagRevisionStrategy(),
      autosaveDelayMs: 10,
      onDocumentReplaced: (doc, reason) => {
        const snap = manager.getSnapshot();
        sessionStore.syncFromSessionDocument(doc, {
          bookName: snap.fileName ?? snap.title,
          revision: snap.lastSavedDiskHash ? { etag: snap.lastSavedDiskHash } : null,
          extras: snap.appState,
          reason,
        });
      },
    });

    await manager.boot();
    await manager.openFileFromPicker();
    expect(sessionStore.state.accounts['A000001']?.name).toBe('Checking');
    expect(sessionStore.canUndo).toBe(false);

    // Edit 1 (Checking) + Edit 2 (Savings)
    const txChecking = sessionStore.dispatch({
      type: 'upsert-transaction',
      transaction: {
        postDate: '2026-04-03',
        commodity: 'USD',
        memo: 'Local Checking Edit',
        splits: [
          {
            accountId: 'A000001',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(-20, 1),
            shares: rational(-20, 1),
          },
          {
            accountId: STANDARD_ACCOUNT_IDS.expense,
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(20, 1),
            shares: rational(20, 1),
          },
        ],
      },
    });
    sessionStore.dispatch({
      type: 'upsert-transaction',
      transaction: {
        postDate: '2026-04-04',
        commodity: 'USD',
        memo: 'Will Conflict With Deleted Savings',
        splits: [
          {
            accountId: 'A000002',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(-35, 1),
            shares: rational(-35, 1),
          },
          {
            accountId: STANDARD_ACCOUNT_IDS.expense,
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(35, 1),
            shares: rational(35, 1),
          },
        ],
      },
    });
    manager.updateDocument(sessionStore.state, sessionStore.exportDraftExtras());
    await manager.flushNow();

    // Verify pendingCommands persisted atomically inside draft.appState
    const docId = manager.getSnapshot().docId!;
    const savedDraft = await draftStore.getDraft(docId);
    expect(savedDraft?.appState?.bookName).toBe('Household.kmy');
    expect(
      deserializeWithRationals<unknown[]>(savedDraft!.appState!.serializedPendingCommands),
    ).toHaveLength(2);

    // Simulate external desktop KMyMoney edit that deletes Savings (A000002) and updates mtime
    diskBuilder.dispatch({ type: 'delete-account', accountId: 'A000002' });
    disk.bytes = new Uint8Array(await binaryCodec.encodeBytes(diskBuilder.state));
    disk.lastModified += 50000;

    // Explicit save detects opaque-etag external_disk_change conflict
    const savedOk = await manager.saveToDisk();
    expect(savedOk).toBe(false);
    expect(manager.getSnapshot().status).toBe('conflict');
    expect(manager.getSnapshot().conflict?.reason).toBe('external_disk_change');

    // Replay local pendingCommands onto conflicting disk document -> partial merge (1 applied, 1 failed)
    const codec = createLedgerDocumentCodec({ codec: binaryCodec });
    const remote = await resolveConflictRemoteDocument(manager.getSnapshot(), {
      codec,
      filePicker,
    });
    const replay = sessionStore.replayPendingOntoRemote(remote.state, remote.revision);
    expect(replay.appliedCount).toBe(1);
    expect(replay.failedCommands).toHaveLength(1);
    expect(sessionStore.state.transactions[txChecking.createdIds.transactionId!]).toBeDefined();

    const mergeResult = await manager.resolveExternalConflictWithDocument(sessionStore.state, {
      appState: sessionStore.exportDraftExtras(),
      appliedCount: replay.appliedCount,
      failedItems: replay.failedCommands,
    });
    expect(mergeResult.status).toBe('partial');
    expect(mergeResult.appliedCount).toBe(1);
    expect(mergeResult.failedItems).toHaveLength(1);
    expect(manager.getSnapshot().status).toBe('ready');
    expect(sessionStore.failedReplayCommands).toHaveLength(1);
    // Undo stack was reset at the merge floor so user cannot undo past external disk state
    expect(sessionStore.canUndo).toBe(false);

    await manager.dispose();
  });

  it('migrates legacy twin-entry-db v1 active-session + file handle idempotently into IdbDraftStore', async () => {
    const repo = new InMemorySnapshotRepository({
      stores: [
        { name: 'drafts', keyPath: 'docId' },
        { name: 'assets', keyPath: 'assetId' },
        { name: LEGACY_SESSIONS_STORE, keyPath: 'id' },
        { name: LEGACY_FILE_HANDLES_STORE, keyPath: 'id' },
      ],
    });
    const draftStore = new IdbDraftStore<LedgerState, LedgerDraftExtras, Uint8Array>(repo);

    // Seed a legacy v1 snapshot with a pending command and a persisted file handle
    const v1Store = new LedgerSessionStore(createEmptyLedgerState('USD', '2026-04-01'), {
      bookName: 'LegacyFamily.kmy',
      repository: repo,
    });
    v1Store.dispatch({
      type: 'upsert-account',
      account: {
        id: 'A000001',
        name: 'Legacy Checking',
        type: 'checking',
        parentId: STANDARD_ACCOUNT_IDS.asset,
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: true,
      },
    });
    v1Store.markSynced({ etag: 'mtime:1700000:size:3', modifiedAtMs: 1700000 });
    v1Store.dispatch({
      type: 'upsert-account',
      account: {
        id: 'A000002',
        name: 'Legacy Savings',
        type: 'savings',
        parentId: STANDARD_ACCOUNT_IDS.asset,
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: false,
      },
    });
    await v1Store.persistWorkingSnapshot();
    const { handle } = createMockDiskHandle('LegacyFamily.kmy', new Uint8Array([1, 2, 3]), 1700000);
    await repo.put(LEGACY_FILE_HANDLES_STORE, {
      id: LEGACY_ACTIVE_SESSION_KEY,
      handle,
      updatedAtMs: 1700000,
    });

    const migratedDocId = await migrateLegacyV1SessionToDraftStore(repo, draftStore);
    expect(migratedDocId).toBeTruthy();

    const migrated = await draftStore.getDraft(migratedDocId!);
    expect(migrated?.title).toBe('LegacyFamily.kmy');
    expect(migrated?.fileName).toBe('LegacyFamily.kmy');
    expect(migrated?.fileHandle).toBe(handle);
    expect(migrated?.lastSavedDiskHash).toBe('etag:1700000:3');
    expect(migrated?.appState?.baseRevision?.etag).toBe('etag:1700000:3');
    expect(migrated?.dirty).toBe(true);
    expect(migrated?.document.accounts['A000001']?.name).toBe('Legacy Checking');
    expect(
      deserializeWithRationals<unknown[]>(migrated!.appState!.serializedPendingCommands),
    ).toHaveLength(1);

    // Legacy v1 rows are cleaned up so subsequent calls are idempotent no-ops
    expect(
      await repo.get<PersistedLedgerSnapshot>(LEGACY_SESSIONS_STORE, LEGACY_ACTIVE_SESSION_KEY),
    ).toBeUndefined();
    expect(await migrateLegacyV1SessionToDraftStore(repo, draftStore)).toBeNull();
  });
});
