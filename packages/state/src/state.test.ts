// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  STANDARD_ACCOUNT_IDS,
  createEmptyLedgerState,
  formatDecimal,
  rational,
} from '@twinentry/core';
import { describe, expect, it } from 'vitest';
import {
  IdbRepository,
  LedgerSessionStore,
  LocalFileHandleBackend,
  ReactiveUndoStore,
  computeBookDurabilityStatus,
  requestPersistentBrowserStorage,
  type FileSystemFileHandleLike,
} from './index.js';

describe('@twinentry/state undo coalescing, IDB persistence & optimistic conflict replay', () => {
  it('coalesces rapid interactive updates with matching txKey into one undo step', () => {
    let clock = 1000;
    const store = new ReactiveUndoStore(0, {
      coalesceWindowMs: 500,
      now: () => clock,
    });
    store.update(() => 1, 'typing-memo');
    clock += 100;
    store.update(() => 2, 'typing-memo');
    clock += 100;
    store.update(() => 3, 'typing-memo');
    expect(store.state).toBe(3);

    expect(store.undo()).toBe(true);
    expect(store.state).toBe(0);
    expect(store.redo()).toBe(true);
    expect(store.state).toBe(3);
  });

  it('persists Rationals in LedgerSessionStore and replays queued commands onto newer remote state', async () => {
    const repo = new IdbRepository({
      dbName: 'test-te-db',
      dbVersion: 1,
      storeNames: ['sessions', 'file-handles'],
      fallbackMode: 'memory',
    });

    const base = createEmptyLedgerState('USD', '2026-04-01');
    const session = new LedgerSessionStore(base, {
      bookName: 'Family.kmy',
      repository: repo,
    });

    session.dispatch({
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
    session.markSynced({ etag: 'rev-1' });
    expect(session.hasUnsavedFileChanges).toBe(false);

    // Offline local edit on client A
    session.dispatch({
      type: 'upsert-transaction',
      transaction: {
        uuid: 'offline-tx-uuid-1',
        postDate: '2026-04-03',
        commodity: 'USD',
        splits: [
          {
            accountId: 'A000001',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(-42, 1),
            shares: rational(-42, 1),
          },
          {
            accountId: STANDARD_ACCOUNT_IDS.expense,
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(42, 1),
            shares: rational(42, 1),
          },
        ],
      },
    });
    expect(session.hasUnsavedFileChanges).toBe(true);
    expect(session.pendingCommands).toHaveLength(1);

    await session.persistWorkingSnapshot();

    const restored = new LedgerSessionStore(createEmptyLedgerState('USD', '2026-01-01'), {
      repository: repo,
    });
    expect(await restored.restoreWorkingSnapshot()).toBe(true);
    expect(restored.bookName).toBe('Family.kmy');
    expect(restored.pendingCommands).toHaveLength(1);

    // Simulate KMyMoney or Google Drive client B adding a different transaction on rev-2
    const remoteSession = new LedgerSessionStore(session.state);
    remoteSession.undo(); // back to empty if undoable, or load rev-1 state
    const rev1State = createEmptyLedgerState('USD', '2026-04-01');
    const rev1Session = new LedgerSessionStore(rev1State);
    rev1Session.dispatch({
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
    const { state: remoteUpdated } = rev1Session.dispatch({
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000001',
        uuid: 'remote-kmymoney-tx',
        postDate: '2026-04-02',
        commodity: 'USD',
        splits: [
          {
            accountId: 'A000001',
            tagIds: [],
            reconcileState: 'cleared',
            value: rational(500, 1),
            shares: rational(500, 1),
          },
          {
            accountId: STANDARD_ACCOUNT_IDS.income,
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(-500, 1),
            shares: rational(-500, 1),
          },
        ],
      },
    });

    const replay = restored.replayPendingOntoRemote(remoteUpdated, { etag: 'rev-2' });
    expect(replay.appliedCount).toBe(1);
    expect(replay.failedCommands).toHaveLength(0);
    expect(Object.keys(restored.state.transactions)).toHaveLength(2);
    expect(
      formatDecimal(restored.state.transactions['T000000000000000002'].splits[0].value, 2),
    ).toBe('-42.00');
  });

  it('detects concurrent disk edits in LocalFileHandleBackend before overwriting .kmy', async () => {
    let diskBytes = new Uint8Array([1, 2, 3]);
    let lastModified = 1000;

    const fakeHandle: FileSystemFileHandleLike = {
      name: 'finances.kmy',
      async getFile() {
        return {
          name: 'finances.kmy',
          lastModified,
          size: diskBytes.byteLength,
          async arrayBuffer() {
            return diskBytes.slice().buffer;
          },
        };
      },
      async createWritable() {
        let pending = new Uint8Array();
        return {
          async write(data) {
            pending = data.slice();
          },
          async close() {
            diskBytes = pending;
            lastModified += 500;
          },
        };
      },
    };

    const backend = new LocalFileHandleBackend(fakeHandle);
    const loaded = await backend.load();
    expect(loaded.fileName).toBe('finances.kmy');

    // Simulate desktop KMyMoney modifying the file externally
    lastModified = 9999;
    const conflictOutcome = await backend.save(new Uint8Array([4, 5]), {
      expectedRevision: loaded.revision,
    });
    expect(conflictOutcome.ok).toBe(false);
    if (!conflictOutcome.ok) {
      expect(conflictOutcome.reason).toBe('conflict');
    }

    const forcedOutcome = await backend.save(new Uint8Array([4, 5]), {
      expectedRevision: loaded.revision,
      forceOverwrite: true,
    });
    expect(forcedOutcome.ok).toBe(true);
  });

  it('requests persistent browser storage safely and computes book durability badges across all modes', async () => {
    expect(await requestPersistentBrowserStorage(null)).toBe('unsupported');
    expect(await requestPersistentBrowserStorage({})).toBe('unsupported');

    let persistCalled = false;
    expect(
      await requestPersistentBrowserStorage({
        persisted: async () => true,
        persist: async () => {
          persistCalled = true;
          return true;
        },
      }),
    ).toBe('persisted');
    expect(persistCalled).toBe(false);

    expect(
      await requestPersistentBrowserStorage({
        persisted: async () => false,
        persist: async () => true,
      }),
    ).toBe('persisted');

    expect(
      await requestPersistentBrowserStorage({
        persisted: async () => false,
        persist: async () => false,
      }),
    ).toBe('evictable');

    expect(
      await requestPersistentBrowserStorage({
        persist: async () => {
          throw new Error('SecurityError');
        },
      }),
    ).toBe('unsupported');

    expect(
      computeBookDurabilityStatus({
        isDemoSession: false,
        backendKind: 'manual-file',
        supportsDirectSave: false,
        hasUnsavedFileChanges: false,
        hasFileRevision: false,
        storagePersistence: 'evictable',
      }),
    ).toMatchObject({
      kind: 'local-browser-only',
      label: 'Local only',
      tone: 'warn',
      isUnsavedBadge: false,
    });

    expect(
      computeBookDurabilityStatus({
        isDemoSession: false,
        backendKind: 'local-file-handle',
        supportsDirectSave: true,
        hasUnsavedFileChanges: false,
        hasFileRevision: true,
        storagePersistence: 'persisted',
      }),
    ).toMatchObject({
      kind: 'saved-to-disk',
      label: 'Saved to disk',
      tone: 'ok',
      isUnsavedBadge: false,
    });

    expect(
      computeBookDurabilityStatus({
        isDemoSession: false,
        backendKind: 'manual-file',
        supportsDirectSave: false,
        hasUnsavedFileChanges: false,
        hasFileRevision: true,
        storagePersistence: 'persisted',
      }),
    ).toMatchObject({
      kind: 'exported-manual',
      label: 'Exported',
      tone: 'ok',
      isUnsavedBadge: false,
    });

    expect(
      computeBookDurabilityStatus({
        isDemoSession: false,
        backendKind: 'cloud-file',
        supportsDirectSave: true,
        hasUnsavedFileChanges: false,
        hasFileRevision: true,
        storagePersistence: 'persisted',
      }),
    ).toMatchObject({
      kind: 'synced-remote',
      label: 'Synced',
      tone: 'ok',
      isUnsavedBadge: false,
    });

    expect(
      computeBookDurabilityStatus({
        isDemoSession: true,
        backendKind: 'manual-file',
        supportsDirectSave: false,
        hasUnsavedFileChanges: false,
        hasFileRevision: false,
        storagePersistence: 'unsupported',
      }),
    ).toMatchObject({
      kind: 'demo-memory',
      label: 'Demo',
      tone: 'neutral',
      isUnsavedBadge: false,
    });

    // Saving or exporting inside a demo session transitions out of 'Demo' to 'Saved to disk' / 'Exported'
    expect(
      computeBookDurabilityStatus({
        isDemoSession: true,
        backendKind: 'local-file-handle',
        supportsDirectSave: true,
        hasUnsavedFileChanges: false,
        hasFileRevision: true,
        storagePersistence: 'unsupported',
      }),
    ).toMatchObject({
      kind: 'saved-to-disk',
      label: 'Saved to disk',
      tone: 'ok',
      isUnsavedBadge: false,
    });

    expect(
      computeBookDurabilityStatus({
        isDemoSession: true,
        backendKind: 'manual-file',
        supportsDirectSave: false,
        hasUnsavedFileChanges: false,
        hasFileRevision: true,
        storagePersistence: 'unsupported',
      }),
    ).toMatchObject({
      kind: 'exported-manual',
      label: 'Exported',
      tone: 'ok',
      isUnsavedBadge: false,
    });

    // markSynced(rev, bookName) renames book while keeping Undo stack intact
    const session = new LedgerSessionStore(createEmptyLedgerState('USD', '2026-04-01'), {
      bookName: 'My Finances.kmy',
    });
    session.dispatch({
      type: 'upsert-payee',
      payee: { name: 'Undoable Payee' },
    });
    expect(session.canUndo).toBe(true);
    session.markSynced({ etag: 'saved-1' }, 'Renamed.kmy');
    expect(session.bookName).toBe('Renamed.kmy');
    expect(session.hasUnsavedFileChanges).toBe(false);
    expect(session.canUndo).toBe(true);

    expect(
      computeBookDurabilityStatus({
        isDemoSession: false,
        backendKind: 'local-file-handle',
        supportsDirectSave: true,
        hasUnsavedFileChanges: true,
        hasFileRevision: true,
        storagePersistence: 'persisted',
      }),
    ).toMatchObject({
      kind: 'unsaved-direct',
      label: 'Unsaved',
      tone: 'warn',
      isUnsavedBadge: true,
    });

    expect(
      computeBookDurabilityStatus({
        isDemoSession: true,
        backendKind: 'manual-file',
        supportsDirectSave: false,
        hasUnsavedFileChanges: true,
        hasFileRevision: false,
        storagePersistence: 'unsupported',
      }),
    ).toMatchObject({
      kind: 'unexported-manual',
      label: 'Unexported',
      tone: 'warn',
      isUnsavedBadge: true,
    });
  });
});
