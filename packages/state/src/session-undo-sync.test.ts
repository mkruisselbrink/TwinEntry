// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  STANDARD_ACCOUNT_IDS,
  createEmptyLedgerState,
  deserializeWithRationals,
  rational,
  serializeWithRationals,
} from '@twinentry/core';
import { describe, expect, it } from 'vitest';
import {
  IdbRepository,
  InMemorySnapshotRepository,
  LedgerSessionStore,
  LocalFileHandleBackend,
  StoragePersistenceError,
  type IdbDatabaseLike,
  type IdbFactoryLike,
} from './index.js';

describe('LedgerSessionStore undo/redo × pendingCommands coherence & IDB error handling', () => {
  it('truncates pendingCommands on undo(), restores on redo(), and never resurrects undone edits on conflict replay', () => {
    const repo = new InMemorySnapshotRepository();
    const s0 = createEmptyLedgerState('USD', '2026-04-01');
    const session = new LedgerSessionStore(s0, { repository: repo });

    const { createdIds } = session.dispatch({
      type: 'upsert-account',
      account: {
        name: 'Checking',
        type: 'checking',
        parentId: STANDARD_ACCOUNT_IDS.asset,
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: false,
      },
    });
    const checkingId = createdIds.accountId!;
    expect(checkingId).toBe('A000001');
    session.markSynced({ etag: 'rev-1' });
    expect(session.pendingCommands).toHaveLength(0);

    // Add tx1 ($40) and tx2 ($99 mistake)
    const tx1 = session.dispatch({
      type: 'upsert-transaction',
      transaction: {
        postDate: '2026-04-02',
        commodity: 'USD',
        splits: [
          {
            accountId: checkingId,
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(-40, 1),
            shares: rational(-40, 1),
          },
          {
            accountId: STANDARD_ACCOUNT_IDS.expense,
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(40, 1),
            shares: rational(40, 1),
          },
        ],
      },
    });
    const tx2 = session.dispatch({
      type: 'upsert-transaction',
      transaction: {
        postDate: '2026-04-03',
        commodity: 'USD',
        splits: [
          {
            accountId: checkingId,
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(-99, 1),
            shares: rational(-99, 1),
          },
          {
            accountId: STANDARD_ACCOUNT_IDS.expense,
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(99, 1),
            shares: rational(99, 1),
          },
        ],
      },
    });
    expect(session.pendingCommands).toHaveLength(2);

    // Undo tx2 -> pendingCommands must drop tx2 immediately!
    expect(session.undo()).toBe(true);
    expect(session.pendingCommands).toHaveLength(1);
    expect(session.state.transactions[tx2.createdIds.transactionId!]).toBeUndefined();

    // Redo tx2 -> pendingCommands restores tx2; Undo again -> drops tx2
    expect(session.redo()).toBe(true);
    expect(session.pendingCommands).toHaveLength(2);
    expect(session.undo()).toBe(true);
    expect(session.pendingCommands).toHaveLength(1);

    // Replay onto remote rev-2: ONLY tx1 is applied; undone tx2 is NEVER resurrected!
    const remoteBase = session.state; // take checking account structure from rev-1
    const cleanRemote = {
      ...remoteBase,
      transactions: {},
    };
    const replay = session.replayPendingOntoRemote(cleanRemote, { etag: 'rev-2' });
    expect(replay.appliedCount).toBe(1);
    expect(Object.keys(session.state.transactions)).toEqual([tx1.createdIds.transactionId!]);
  });

  it('synthesizes compensating delete command when undoing past markSynced()', () => {
    const session = new LedgerSessionStore(createEmptyLedgerState('USD', '2026-04-01'), {
      repository: new InMemorySnapshotRepository(),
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
        favorite: false,
      },
    });
    session.markSynced({ etag: 'rev-0' });

    const added = session.dispatch({
      type: 'upsert-transaction',
      transaction: {
        postDate: '2026-04-05',
        commodity: 'USD',
        splits: [
          {
            accountId: 'A000001',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(-25, 1),
            shares: rational(-25, 1),
          },
          {
            accountId: STANDARD_ACCOUNT_IDS.expense,
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(25, 1),
            shares: rational(25, 1),
          },
        ],
      },
    });
    const savedStateOnDisk = session.state;
    session.markSynced({ etag: 'rev-1' });
    expect(session.hasUnsavedFileChanges).toBe(false);

    // Undo PAST markSynced(rev-1)
    expect(session.undo()).toBe(true);
    expect(session.hasUnsavedFileChanges).toBe(true);
    expect(session.pendingCommands).toHaveLength(1);

    // Replaying pendingCommands onto disk rev-1 deletes the undone transaction!
    const replay = session.replayPendingOntoRemote(savedStateOnDisk, { etag: 'rev-1b' });
    expect(replay.appliedCount).toBe(1);
    expect(session.state.transactions[added.createdIds.transactionId!]).toBeUndefined();
  });

  it('surfaces failedReplayCommands when remote removed a referenced account, and never prompts permission in checkRemoteRevision', async () => {
    const session = new LedgerSessionStore(createEmptyLedgerState('USD', '2026-04-01'), {
      repository: new InMemorySnapshotRepository(),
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
        favorite: false,
      },
    });
    session.markSynced({ etag: 'rev-1' });

    session.dispatch({
      type: 'upsert-transaction',
      transaction: {
        postDate: '2026-04-06',
        commodity: 'USD',
        splits: [
          {
            accountId: 'A000001',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(-15, 1),
            shares: rational(-15, 1),
          },
          {
            accountId: STANDARD_ACCOUNT_IDS.expense,
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(15, 1),
            shares: rational(15, 1),
          },
        ],
      },
    });

    // Remote state deleted A000001!
    const remoteWithoutA1 = createEmptyLedgerState('USD', '2026-04-01');
    const replay = session.replayPendingOntoRemote(remoteWithoutA1, { etag: 'rev-2' });
    expect(replay.failedCommands).toHaveLength(1);
    expect(session.failedReplayCommands).toHaveLength(1);
    expect(session.failedReplayCommands[0].error).toMatch(/non-existent account A000001/);

    session.clearFailedReplayCommands();
    expect(session.failedReplayCommands).toHaveLength(0);

    // LocalFileHandleBackend.checkRemoteRevision must NOT invoke requestPermission
    let requestPermCalled = false;
    const backend = new LocalFileHandleBackend({
      name: 'book.kmy',
      async getFile() {
        return {
          name: 'book.kmy',
          lastModified: 100,
          size: 10,
          async arrayBuffer() {
            return new ArrayBuffer(10);
          },
        };
      },
      async createWritable() {
        return { async write() {}, async close() {} };
      },
      async queryPermission() {
        return 'prompt';
      },
      async requestPermission() {
        requestPermCalled = true;
        return 'granted';
      },
    });

    const rev = await backend.checkRemoteRevision();
    expect(rev).toBeNull();
    expect(requestPermCalled).toBe(false);
  });

  it('rejects with StoragePersistenceError when an IndexedDB write transaction aborts on quota exhaustion', async () => {
    const quotaErr = Object.assign(new Error('Disk full'), { name: 'QuotaExceededError' });
    const fakeDb: IdbDatabaseLike = {
      objectStoreNames: { contains: () => true },
      createObjectStore: () => {
        throw new Error('not needed');
      },
      transaction: () => {
        const tx = {
          error: quotaErr,
          oncomplete: null as (() => void) | null,
          onerror: null as (() => void) | null,
          onabort: null as (() => void) | null,
          objectStore: () => ({
            get: () => ({ result: undefined, error: null, onsuccess: null, onerror: null }),
            getAll: () => ({ result: [], error: null, onsuccess: null, onerror: null }),
            put: () => {
              queueMicrotask(() => tx.onabort?.());
              return { result: undefined, error: quotaErr, onsuccess: null, onerror: null };
            },
            delete: () => ({ result: undefined, error: null, onsuccess: null, onerror: null }),
            clear: () => ({ result: undefined, error: null, onsuccess: null, onerror: null }),
          }),
        };
        return tx;
      },
      close: () => {},
      onclose: null,
      onversionchange: null,
    };

    const fakeFactory: IdbFactoryLike = {
      open: () => {
        const req = {
          result: fakeDb,
          error: null,
          onupgradeneeded: null,
          onblocked: null,
          onsuccess: null as (() => void) | null,
          onerror: null,
        };
        queueMicrotask(() => req.onsuccess?.());
        return req;
      },
    };

    let reported: StoragePersistenceError | undefined;
    const repo = new IdbRepository({
      dbName: 'quota-test-db',
      dbVersion: 1,
      storeNames: ['sessions'],
      strictErrors: true,
      indexedDbFactory: fakeFactory,
      onError: (err) => {
        reported = err;
      },
    });

    await expect(repo.put('sessions', { id: 's1', data: 'abc' })).rejects.toThrow(
      StoragePersistenceError,
    );
    expect(reported?.isQuotaExceeded).toBe(true);
  });

  it('migrates legacy IndexedDB snapshots missing budgets and nextCounters.budget on restore', async () => {
    const repo = new InMemorySnapshotRepository();
    const base = createEmptyLedgerState('USD', '2026-04-01');
    // Simulate a snapshot saved before LedgerState.budgets and nextCounters.budget existed
    const legacyState = JSON.parse(JSON.stringify(base)) as Record<string, unknown>;
    delete legacyState.budgets;
    delete (legacyState.fileMeta as { nextCounters: Record<string, unknown> }).nextCounters.budget;

    await repo.put('sessions', {
      id: 'active-working-book',
      bookName: 'Legacy.kmy',
      serializedState: JSON.stringify(legacyState),
      serializedPendingCommands: '[]',
      baseRevision: null,
      updatedAtMs: Date.now(),
    });

    const session = new LedgerSessionStore(createEmptyLedgerState('USD', '2026-04-01'), {
      repository: repo,
      sessionKey: 'active-working-book',
    });
    expect(await session.restoreWorkingSnapshot()).toBe(true);
    expect(session.state.budgets).toEqual({});
    expect(session.state.fileMeta.nextCounters.budget).toBe(1);

    // Creating a new budget after restoring a legacy snapshot succeeds cleanly
    const res = session.dispatch({
      type: 'upsert-budget',
      budget: {
        name: '2026 Budget',
        startDate: '2026-01-01',
        version: 2,
        allocations: {},
      },
    });
    expect(res.createdIds.budgetId).toBe('B000001');
    expect(session.state.budgets['B000001']?.name).toBe('2026 Budget');
  });

  it('synthesizes compensating delta commands for budgets, reports, and securities on undo past markSynced() and enforces undo floor after replayPendingOntoRemote()', () => {
    const repo = new InMemorySnapshotRepository();
    const s0 = createEmptyLedgerState('USD', '2026-04-01');
    const session = new LedgerSessionStore(s0, { repository: repo });

    const sec = session.dispatch({
      type: 'upsert-security',
      security: {
        name: 'Vanguard Total Stock',
        symbol: 'VTI',
        type: 'stock',
        tradingCurrency: 'USD',
        smallestAccountFraction: 10000,
        pricePrecision: 4,
      },
    });
    const budget = session.dispatch({
      type: 'upsert-budget',
      budget: {
        name: '2026 Plan',
        startDate: '2026-01-01',
        version: 2,
        allocations: {},
      },
    });
    const report = session.dispatch({
      type: 'upsert-report',
      report: {
        name: 'Saved Cash Flow',
        kind: 'income-expense',
        interval: 'month',
      },
    });

    const secId = sec.createdIds.securityId!;
    const budgetId = budget.createdIds.budgetId!;
    const reportId = report.createdIds.reportId!;
    session.markSynced({ etag: 'rev-entities' });
    expect(session.pendingCommands).toHaveLength(0);

    // Undo all 3 past the sync boundary -> synthesizes a compensating batch delta with all 3 deletes
    expect(session.undo()).toBe(true);
    expect(session.state.reports[reportId]).toBeUndefined();
    expect(session.undo()).toBe(true);
    expect(session.state.budgets[budgetId]).toBeUndefined();
    expect(session.undo()).toBe(true);
    expect(session.state.securities[secId]).toBeUndefined();
    expect(session.pendingCommands).toHaveLength(1);
    const deltaTypes = (session.pendingCommands[0]?.actions ?? []).map((a) => a.type).sort();
    expect(deltaTypes).toEqual(['delete-budget', 'delete-report', 'delete-security']);

    // Replay those compensating deletes onto a remote copy that still has all 3 entities
    const remoteWithAllThree = session.state;
    const hydratedRemote = {
      ...remoteWithAllThree,
      securities: {
        [secId]: {
          id: secId,
          uuid: 'sec-uuid-1',
          name: 'Vanguard Total Stock',
          symbol: 'VTI',
          type: 'stock' as const,
          tradingCurrency: 'USD',
          smallestAccountFraction: 10000,
          pricePrecision: 4,
        },
      },
      budgets: {
        [budgetId]: {
          id: budgetId,
          uuid: 'bud-uuid-1',
          name: '2026 Plan',
          startDate: '2026-01-01',
          version: 2,
          allocations: {},
        },
      },
      reports: {
        [reportId]: {
          id: reportId,
          uuid: 'rep-uuid-1',
          name: 'Saved Cash Flow',
          kind: 'income-expense' as const,
          interval: 'month' as const,
        },
      },
    };

    const replay = session.replayPendingOntoRemote(hydratedRemote, { etag: 'rev-remote-2' });
    expect(replay.appliedCount).toBe(1);
    expect(session.state.reports[reportId]).toBeUndefined();
    expect(session.state.budgets[budgetId]).toBeUndefined();
    expect(session.state.securities[secId]).toBeUndefined();

    // After replayPendingOntoRemote(), undo stack resets to the replayed floor (cannot undo past remote)
    expect(session.canUndo).toBe(false);
    expect(session.undo()).toBe(false);
  });

  it('orders child stock account deletion before parent investment account when undoing past markSynced()', () => {
    const session = new LedgerSessionStore(createEmptyLedgerState('USD', '2026-04-01'), {
      repository: new InMemorySnapshotRepository(),
    });
    const inv = session.dispatch({
      type: 'upsert-account',
      account: {
        name: 'Brokerage Portfolio',
        type: 'investment',
        parentId: STANDARD_ACCOUNT_IDS.asset,
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: false,
      },
    });
    const invId = inv.createdIds.accountId!;
    const stock = session.dispatch({
      type: 'upsert-account',
      account: {
        name: 'VTI',
        type: 'stock',
        parentId: invId,
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: false,
      },
    });
    const stockId = stock.createdIds.accountId!;
    const syncedSnapshot = session.state;
    session.markSynced({ etag: 'rev-inv' });

    // Undo both child stock and parent investment past sync boundary
    expect(session.undo()).toBe(true);
    expect(session.undo()).toBe(true);
    const deleteIds = (session.pendingCommands[0]?.actions ?? [])
      .filter((a) => a.type === 'delete-account')
      .map((a) => a.accountId);
    expect(deleteIds).toEqual([stockId, invId]);

    // Replaying onto remote copy with both accounts must succeed without child-account error
    const replay = session.replayPendingOntoRemote(syncedSnapshot, { etag: 'rev-inv-2' });
    expect(replay.appliedCount).toBe(1);
    expect(session.state.accounts[stockId]).toBeUndefined();
    expect(session.state.accounts[invId]).toBeUndefined();
  });

  it('orders transactionTemplate deletion before referenced account deletion and replays template edits across markSynced()', () => {
    const session = new LedgerSessionStore(createEmptyLedgerState('USD', '2026-04-01'), {
      repository: new InMemorySnapshotRepository(),
    });
    session.markSynced({ etag: 'rev-0' });

    const acctRes = session.dispatch({
      type: 'upsert-account',
      account: {
        name: 'Checking',
        type: 'checking',
        parentId: STANDARD_ACCOUNT_IDS.asset,
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: false,
      },
    });
    const acctId = acctRes.createdIds.accountId!;
    const tmplRes = session.dispatch({
      type: 'upsert-transaction-template',
      template: {
        name: 'Weekly Coffee',
        defaultAccountId: acctId,
        commodity: 'USD',
        memo: 'Original',
        splits: [
          {
            accountId: acctId,
            tagIds: [],
            value: rational(-12, 1),
            shares: rational(-12, 1),
          },
          {
            accountId: STANDARD_ACCOUNT_IDS.expense,
            tagIds: [],
            value: rational(12, 1),
            shares: rational(12, 1),
          },
        ],
      },
    });
    const tmplId = tmplRes.createdIds.templateId!;
    const syncedWithTmpl = session.state;
    session.markSynced({ etag: 'rev-1' });

    // Edit template, sync again, then undo edit past rev-2 and replay onto rev-2
    session.dispatch({
      type: 'upsert-transaction-template',
      template: {
        ...session.state.transactionTemplates![tmplId],
        memo: 'Edited Memo',
      },
    });
    const syncedEdited = session.state;
    session.markSynced({ etag: 'rev-2' });

    expect(session.undo()).toBe(true);
    expect(session.pendingCommands[0]?.actions.map((a) => a.type)).toEqual([
      'upsert-transaction-template',
    ]);
    const editReplay = session.replayPendingOntoRemote(syncedEdited, { etag: 'rev-2b' });
    expect(editReplay.appliedCount).toBe(1);
    expect(editReplay.failedCommands).toEqual([]);
    expect(session.state.transactionTemplates![tmplId].memo).toBe('Original');

    // Now test paired account + template undo past markSynced in a fresh session
    const paired = new LedgerSessionStore(createEmptyLedgerState('USD', '2026-04-01'), {
      repository: new InMemorySnapshotRepository(),
    });
    const pAcct = paired.dispatch({
      type: 'upsert-account',
      account: {
        name: 'Checking',
        type: 'checking',
        parentId: STANDARD_ACCOUNT_IDS.asset,
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: false,
      },
    });
    const pAcctId = pAcct.createdIds.accountId!;
    const pTmpl = paired.dispatch({
      type: 'upsert-transaction-template',
      template: {
        ...syncedWithTmpl.transactionTemplates![tmplId],
        id: undefined,
        uuid: undefined,
        splits: [
          {
            accountId: pAcctId,
            tagIds: [],
            value: rational(-12, 1),
            shares: rational(-12, 1),
          },
          {
            accountId: STANDARD_ACCOUNT_IDS.expense,
            tagIds: [],
            value: rational(12, 1),
            shares: rational(12, 1),
          },
        ],
      },
    });
    const pTmplId = pTmpl.createdIds.templateId!;
    const pairedSynced = paired.state;
    paired.markSynced({ etag: 'rev-p1' });

    expect(paired.undo()).toBe(true);
    expect(paired.undo()).toBe(true);
    const deltaTypes = (paired.pendingCommands[0]?.actions ?? []).map((a) => a.type);
    expect(deltaTypes.indexOf('delete-transaction-template')).toBeGreaterThanOrEqual(0);
    expect(deltaTypes.indexOf('delete-account')).toBeGreaterThan(
      deltaTypes.indexOf('delete-transaction-template'),
    );

    const pairedReplay = paired.replayPendingOntoRemote(pairedSynced, { etag: 'rev-p2' });
    expect(pairedReplay.appliedCount).toBe(1);
    expect(pairedReplay.failedCommands).toEqual([]);
    expect(paired.state.transactionTemplates?.[pTmplId]).toBeUndefined();
    expect(paired.state.accounts[pAcctId]).toBeUndefined();
  });

  it('produces identical serializedPendingCommands via cached exportDraftExtras across edits and undo/redo', () => {
    const repo = new InMemorySnapshotRepository();
    const session = new LedgerSessionStore(createEmptyLedgerState('USD', '2026-04-01'), {
      repository: repo,
    });
    expect(session.exportDraftExtras().serializedPendingCommands).toBe('[]');

    const acct = session.dispatch({
      type: 'upsert-account',
      account: {
        name: 'Checking',
        type: 'checking',
        parentId: STANDARD_ACCOUNT_IDS.asset,
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: false,
      },
    });
    const tx = session.dispatch({
      type: 'upsert-transaction',
      transaction: {
        postDate: '2026-04-05',
        commodity: 'USD',
        splits: [
          {
            accountId: acct.createdIds.accountId!,
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(-4250, 100),
            shares: rational(-4250, 100),
          },
          {
            accountId: STANDARD_ACCOUNT_IDS.expense,
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(4250, 100),
            shares: rational(4250, 100),
          },
        ],
      },
    });
    const splitId = session.state.transactions[tx.createdIds.transactionId!].splits[0].id;
    session.dispatch({
      type: 'set-split-reconcile-state',
      transactionId: tx.createdIds.transactionId!,
      splitId,
      reconcileState: 'cleared',
    });

    const extras = session.exportDraftExtras();
    expect(extras.serializedPendingCommands).toBe(serializeWithRationals(session.pendingCommands));
    expect(deserializeWithRationals(extras.serializedPendingCommands)).toEqual(
      session.pendingCommands,
    );

    expect(session.undo()).toBe(true);
    expect(session.exportDraftExtras().serializedPendingCommands).toBe(
      serializeWithRationals(session.pendingCommands),
    );
    expect(session.redo()).toBe(true);
    expect(session.exportDraftExtras().serializedPendingCommands).toBe(
      serializeWithRationals(session.pendingCommands),
    );
  });
});
