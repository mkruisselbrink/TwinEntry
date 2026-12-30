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
  DRIVE_BINDINGS_STORE,
  DocumentSessionManager,
  DriveBindingStore,
  GoogleDriveHttpError,
  GoogleDriveStorageBackend,
  InMemorySnapshotRepository,
  LedgerSessionStore,
  TWIN_ENTRY_IDB_VERSION,
  createGoogleDriveFile,
  createLedgerDocumentCodec,
  createOpaqueEtagRevisionStrategy,
  createResilientLedgerDraftStore,
  createTwinEntrySessionRepository,
  resolveConflictRemoteDocument,
  sanitizeDriveBoundDrafts,
  type AppBinaryFileHandle,
  type FilePickerDriverLike,
  type GoogleDriveFetchLike,
  type GoogleDriveRequestInit,
  type GoogleDriveResponseLike,
  type IdbFactoryLike,
  type KmyBytesCodecAdapter,
  type LedgerDocMeta,
  type LedgerDraftExtras,
  type PersistedDriveBinding,
  type SessionEnvLike,
} from './index.js';

interface RecordedFetchCall {
  readonly url: string;
  readonly init: GoogleDriveRequestInit;
}

function makeJsonResponse(status: number, body: unknown, statusText = ''): GoogleDriveResponseLike {
  const raw = typeof body === 'string' ? body : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText,
    async json() {
      return typeof body === 'string' ? JSON.parse(body) : body;
    },
    async text() {
      return raw;
    },
    async arrayBuffer() {
      return new TextEncoder().encode(raw).buffer;
    },
  };
}

function makeBinaryResponse(status: number, bytes: Uint8Array): GoogleDriveResponseLike {
  const copy = new Uint8Array(bytes);
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      throw new Error('Binary response is not JSON');
    },
    async text() {
      return new TextDecoder().decode(copy);
    },
    async arrayBuffer() {
      return copy.buffer.slice(copy.byteOffset, copy.byteOffset + copy.byteLength);
    },
  };
}

function extractMultipartParts(
  contentType: string,
  body: Uint8Array,
): { readonly metadata: Record<string, unknown>; readonly payload: Uint8Array } {
  const match = /boundary=([^\s;]+)/.exec(contentType);
  if (!match) throw new Error(`Missing multipart boundary in ${contentType}`);
  const boundary = match[1];
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();

  const headerSep = encoder.encode('\r\n\r\n');
  const findSeq = (haystack: Uint8Array, needle: Uint8Array, from = 0): number => {
    outer: for (let i = from; i <= haystack.length - needle.length; i++) {
      for (let j = 0; j < needle.length; j++) {
        if (haystack[i + j] !== needle[j]) continue outer;
      }
      return i;
    }
    return -1;
  };

  const firstMarker = encoder.encode(`--${boundary}\r\n`);
  const secondMarker = encoder.encode(`\r\n--${boundary}\r\n`);
  const endMarker = encoder.encode(`\r\n--${boundary}--`);

  const p1Start = findSeq(body, firstMarker, 0) + firstMarker.length;
  const p1HeadersEnd = findSeq(body, headerSep, p1Start);
  const p2MarkerPos = findSeq(body, secondMarker, p1HeadersEnd + 4);
  const metaJson = decoder.decode(body.slice(p1HeadersEnd + 4, p2MarkerPos));

  const p2Start = p2MarkerPos + secondMarker.length;
  const p2HeadersEnd = findSeq(body, headerSep, p2Start);
  const endPos = findSeq(body, endMarker, p2HeadersEnd + 4);
  const payload = body.slice(p2HeadersEnd + 4, endPos);

  return { metadata: JSON.parse(metaJson) as Record<string, unknown>, payload };
}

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

function createFakeEnv(): SessionEnvLike<Uint8Array> {
  let urlDocId: string | null = null;
  let tabDocId: string | null = null;
  return {
    getDocIdFromUrl: () => urlDocId,
    replaceDocQueryParam: (docId) => {
      urlDocId = docId;
    },
    getTabDocId: () => tabDocId,
    setTabDocId: (docId) => {
      tabDocId = docId;
    },
    clearTabDocId: () => {
      tabDocId = null;
    },
    acquireDocLock: async () => ({ acquired: true, release: () => {} }),
    queryOpenDocIds: async () => new Set<string>(),
    openBroadcastChannel: () => null,
    onVisibilityHide: () => () => {},
    onPageHide: () => () => {},
  };
}

function createNoopFilePicker(): FilePickerDriverLike<Uint8Array> {
  return {
    openFile: async () => null,
    saveFileToHandle: async () => false,
    saveFileAs: async (_content, suggestedName) => ({
      saved: true,
      handle: null,
      fileName: suggestedName,
    }),
    readFileFromHandle: async () => {
      throw new Error('Local handle reader should not be called for Drive remoteLoader test');
    },
  };
}

describe('GoogleDriveStorageBackend', () => {
  it('loads metadata + media bytes with supportsAllDrives=true and selects revision etag priority', async () => {
    const calls: RecordedFetchCall[] = [];
    const payload = new Uint8Array([31, 139, 8, 0, 1, 2, 3]);
    const fetchImpl: GoogleDriveFetchLike = async (url, init = {}) => {
      calls.push({ url, init });
      if (url.includes('alt=media')) {
        return makeBinaryResponse(200, payload);
      }
      return makeJsonResponse(200, {
        id: 'file-123',
        name: 'Household.kmy',
        headRevisionId: 'rev-head-1',
        md5Checksum: 'md5-abc',
        modifiedTime: '2026-04-15T10:20:30.000Z',
        parents: ['folder-parent-1'],
        driveId: 'shared-drive-9',
      });
    };

    const backend = new GoogleDriveStorageBackend({
      file: { fileId: 'file-123', fileName: 'Initial.kmy' },
      getAccessToken: async () => 'token-xyz',
      fetchImpl,
    });

    expect(backend.kind).toBe('cloud-file');
    expect(backend.supportsDirectSave).toBe(true);
    expect(backend.displayName).toBe('Initial.kmy');

    const loaded = await backend.load();
    expect(loaded.fileName).toBe('Household.kmy');
    expect(loaded.bytes).toEqual(payload);
    expect(loaded.revision).toEqual({
      etag: 'rev-head-1',
      modifiedAtMs: Date.parse('2026-04-15T10:20:30.000Z'),
    });
    expect(backend.displayName).toBe('Household.kmy');
    expect(backend.fileRef).toEqual({
      fileId: 'file-123',
      fileName: 'Household.kmy',
      parentFolderId: 'folder-parent-1',
      driveId: 'shared-drive-9',
    });

    expect(calls).toHaveLength(2);
    expect(calls[0].url).toContain('https://www.googleapis.com/drive/v3/files/file-123?');
    expect(calls[0].url).toContain('supportsAllDrives=true');
    expect(calls[0].init.headers?.Authorization).toBe('Bearer token-xyz');
    expect(calls[1].url).toBe(
      'https://www.googleapis.com/drive/v3/files/file-123?alt=media&supportsAllDrives=true',
    );
  });

  it('falls back to md5Checksum and modifiedTime when headRevisionId is absent', async () => {
    let mode: 'md5' | 'mtime' = 'md5';
    const backend = new GoogleDriveStorageBackend({
      file: { fileId: 'f-1', fileName: 'Book.kmy' },
      getAccessToken: async () => 'tok',
      fetchImpl: async () => {
        if (mode === 'md5') {
          return makeJsonResponse(200, {
            id: 'f-1',
            name: 'Book.kmy',
            md5Checksum: 'deadbeef',
            modifiedTime: '2026-04-15T11:00:00.000Z',
          });
        }
        return makeJsonResponse(200, {
          id: 'f-1',
          name: 'Book.kmy',
          modifiedTime: '2026-04-15T12:00:00.000Z',
        });
      },
    });

    const rev1 = await backend.checkRemoteRevision();
    expect(rev1?.etag).toBe('deadbeef');
    mode = 'mtime';
    const rev2 = await backend.checkRemoteRevision();
    expect(rev2?.etag).toBe('2026-04-15T12:00:00.000Z');
  });

  it('rejects save on headRevisionId mismatch without PATCHing, and allows forceOverwrite', async () => {
    const calls: RecordedFetchCall[] = [];
    let remoteHead = 'rev-2';
    const fetchImpl: GoogleDriveFetchLike = async (url, init = {}) => {
      calls.push({ url, init });
      if ((init.method ?? 'GET') === 'GET') {
        return makeJsonResponse(200, {
          id: 'file-1',
          name: 'Family.kmy',
          headRevisionId: remoteHead,
          modifiedTime: '2026-04-15T10:00:00.000Z',
        });
      }
      return makeJsonResponse(200, {
        id: 'file-1',
        name: 'Family.kmy',
        headRevisionId: 'rev-3',
        modifiedTime: '2026-04-15T10:05:00.000Z',
      });
    };

    const backend = new GoogleDriveStorageBackend({
      file: { fileId: 'file-1', fileName: 'Family.kmy' },
      getAccessToken: async () => 'tok-save',
      fetchImpl,
    });

    const updatedBytes = new Uint8Array([10, 20, 30, 40]);

    // Mismatched expectedRevision -> conflict before PATCH
    const conflictOutcome = await backend.save(updatedBytes, {
      expectedRevision: { etag: 'rev-1' },
    });
    expect(conflictOutcome).toEqual({
      ok: false,
      reason: 'conflict',
      message: '"Family.kmy" was updated in Google Drive since it was opened.',
      remoteRevision: {
        etag: 'rev-2',
        modifiedAtMs: Date.parse('2026-04-15T10:00:00.000Z'),
      },
    });
    expect(calls.filter((c) => c.init.method === 'PATCH')).toHaveLength(0);

    // Matching expectedRevision -> multipart PATCH succeeds
    remoteHead = 'rev-2';
    const okOutcome = await backend.save(updatedBytes, {
      expectedRevision: { etag: 'rev-2' },
    });
    expect(okOutcome).toEqual({
      ok: true,
      revision: {
        etag: 'rev-3',
        modifiedAtMs: Date.parse('2026-04-15T10:05:00.000Z'),
      },
    });
    const patchCall = calls.find((c) => c.init.method === 'PATCH')!;
    expect(patchCall.url).toContain(
      'https://www.googleapis.com/upload/drive/v3/files/file-1?uploadType=multipart&supportsAllDrives=true',
    );
    const parsedBody = extractMultipartParts(
      patchCall.init.headers!['Content-Type'],
      patchCall.init.body as Uint8Array,
    );
    expect(parsedBody.metadata).toEqual({ name: 'Family.kmy', mimeType: 'application/x-kmymoney' });
    expect(parsedBody.payload).toEqual(updatedBytes);

    // forceOverwrite skips GET preflight check and issues PATCH directly
    const callsBeforeForce = calls.length;
    const forced = await backend.save(updatedBytes, {
      expectedRevision: { etag: 'stale-rev' },
      forceOverwrite: true,
    });
    expect(forced.ok).toBe(true);
    expect(calls.slice(callsBeforeForce).map((c) => c.init.method)).toEqual(['PATCH']);
  });

  it('maps HTTP 401, 403, 404, and 412 responses cleanly on save', async () => {
    const runSaveWithStatus = async (status: number) => {
      const backend = new GoogleDriveStorageBackend({
        file: { fileId: 'file-err', fileName: 'Err.kmy' },
        getAccessToken: async () => 'tok',
        fetchImpl: async (url, init = {}) => {
          if (init.method === 'PATCH') {
            return makeJsonResponse(status, { error: { message: `HTTP ${status}` } });
          }
          if (url.includes('fields=')) {
            return makeJsonResponse(status === 412 ? 200 : status, {
              id: 'file-err',
              name: 'Err.kmy',
              headRevisionId: 'rev-remote',
            });
          }
          return makeJsonResponse(status, { error: { message: `HTTP ${status}` } });
        },
      });
      return backend.save(new Uint8Array([1, 2, 3]), {
        expectedRevision: status === 412 ? undefined : { etag: 'rev-remote' },
      });
    };

    expect((await runSaveWithStatus(401)).ok).toBe(false);
    expect(await runSaveWithStatus(401)).toMatchObject({ ok: false, reason: 'permission-denied' });
    expect(await runSaveWithStatus(403)).toMatchObject({ ok: false, reason: 'permission-denied' });
    expect(await runSaveWithStatus(404)).toMatchObject({ ok: false, reason: 'io-error' });
    expect(await runSaveWithStatus(412)).toMatchObject({
      ok: false,
      reason: 'conflict',
      remoteRevision: { etag: 'rev-remote' },
    });
  });

  it('creates backups/ folder in Shared Drive and appends -HHMMSS / -(N) suffixes without overwriting', async () => {
    const calls: RecordedFetchCall[] = [];
    const foldersInParent: Array<{ id: string; name: string }> = [];
    const filesInBackups: Array<{ id: string; name: string }> = [];

    const fetchImpl: GoogleDriveFetchLike = async (url, init = {}) => {
      calls.push({ url, init });
      const method = init.method ?? 'GET';

      if (method === 'GET' && url.startsWith('https://www.googleapis.com/drive/v3/files?')) {
        if (url.includes("mimeType%20%3D%20'application%2Fvnd.google-apps.folder'")) {
          return makeJsonResponse(200, { files: foldersInParent });
        }
        return makeJsonResponse(200, { files: filesInBackups });
      }

      if (method === 'POST' && url.startsWith('https://www.googleapis.com/drive/v3/files?')) {
        foldersInParent.push({ id: 'backups-folder-id', name: 'backups' });
        return makeJsonResponse(200, { id: 'backups-folder-id', name: 'backups' });
      }

      if (
        method === 'POST' &&
        url.startsWith('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart')
      ) {
        const { metadata } = extractMultipartParts(
          init.headers!['Content-Type'],
          init.body as Uint8Array,
        );
        const createdId = `backup-${filesInBackups.length + 1}`;
        const createdName = String(metadata.name);
        filesInBackups.push({ id: createdId, name: createdName });
        return makeJsonResponse(200, {
          id: createdId,
          name: createdName,
          headRevisionId: `rev-${createdId}`,
        });
      }

      return makeJsonResponse(404, { error: { message: 'Unexpected call' } });
    };

    const fixedNow = new Date(2026, 3, 15, 14, 5, 9); // 14:05:09 local
    const backend = new GoogleDriveStorageBackend({
      file: {
        fileId: 'ledger-id',
        fileName: 'Household.kmy',
        parentFolderId: 'shared-parent-1',
        driveId: 'drive-team-7',
      },
      getAccessToken: async () => 'tok-backup',
      fetchImpl,
      now: () => fixedNow,
    });

    const bytes = new Uint8Array([9, 8, 7]);
    const snap1 = await backend.saveMilestoneSnapshot('2026-04-15-reconciled.kmy', bytes);
    expect(snap1.fileName).toBe('2026-04-15-reconciled.kmy');
    expect(snap1.parentFolderId).toBe('backups-folder-id');

    // Verify Shared Drives parameters on list & folder creation
    const folderSearchUrl = calls[0].url;
    expect(folderSearchUrl).toContain('supportsAllDrives=true');
    expect(folderSearchUrl).toContain('includeItemsFromAllDrives=true');
    expect(folderSearchUrl).toContain('corpora=drive');
    expect(folderSearchUrl).toContain('driveId=drive-team-7');

    // Second backup on same day reuses existing backups/ folder and adds -HHMMSS
    const snap2 = await backend.saveMilestoneSnapshot('2026-04-15-reconciled.kmy', bytes);
    expect(snap2.fileName).toBe('2026-04-15-reconciled-140509.kmy');
    expect(
      calls.filter(
        (c) =>
          c.init.method === 'POST' &&
          c.url.startsWith('https://www.googleapis.com/drive/v3/files?'),
      ),
    ).toHaveLength(1);

    // Third backup in same second appends -(2) without overwriting snap1 or snap2
    const snap3 = await backend.saveMilestoneSnapshot('2026-04-15-reconciled.kmy', bytes);
    expect(snap3.fileName).toBe('2026-04-15-reconciled-140509-(2).kmy');
    expect(filesInBackups.map((f) => f.name)).toEqual([
      '2026-04-15-reconciled.kmy',
      '2026-04-15-reconciled-140509.kmy',
      '2026-04-15-reconciled-140509-(2).kmy',
    ]);
  });

  it('creates a new .kmy file in My Drive root or a target Shared Drive folder via createGoogleDriveFile', async () => {
    const calls: RecordedFetchCall[] = [];
    const fetchImpl: GoogleDriveFetchLike = async (url, init = {}) => {
      calls.push({ url, init });
      const { metadata } = extractMultipartParts(
        init.headers!['Content-Type'],
        init.body as Uint8Array,
      );
      return makeJsonResponse(200, {
        id: 'created-file-1',
        name: metadata.name,
        headRevisionId: 'rev-created-1',
        modifiedTime: '2026-04-15T12:00:00.000Z',
        parents: Array.isArray(metadata.parents) ? metadata.parents : ['root-folder'],
        driveId: Array.isArray(metadata.parents) ? 'team-drive-9' : undefined,
      });
    };

    const bytes = new Uint8Array([31, 139, 8, 0]);
    const rootCreated = await createGoogleDriveFile({
      fileName: 'Household.kmy',
      bytes,
      getAccessToken: async () => 'tok-create',
      fetchImpl,
    });
    expect(rootCreated.fileRef).toEqual({
      fileId: 'created-file-1',
      fileName: 'Household.kmy',
      parentFolderId: 'root-folder',
    });
    expect(rootCreated.revision.etag).toBe('rev-created-1');
    expect(calls[0].url).toContain('uploadType=multipart');
    expect(calls[0].url).toContain('supportsAllDrives=true');

    const folderCreated = await createGoogleDriveFile({
      fileName: 'TeamBooks.kmy',
      bytes,
      parentFolderId: 'shared-folder-42',
      driveId: 'team-drive-9',
      getAccessToken: async () => 'tok-create',
      fetchImpl,
    });
    expect(folderCreated.fileRef).toEqual({
      fileId: 'created-file-1',
      fileName: 'TeamBooks.kmy',
      parentFolderId: 'shared-folder-42',
      driveId: 'team-drive-9',
    });

    await expect(
      createGoogleDriveFile({
        fileName: 'Fail.kmy',
        bytes,
        getAccessToken: async () => 'tok-create',
        fetchImpl: async () => makeJsonResponse(403, { error: { message: 'Forbidden' } }),
      }),
    ).rejects.toBeInstanceOf(GoogleDriveHttpError);
  });
});

describe('DriveBindingStore, IDB v3 schema & remote conflict replay', () => {
  it('configures twin-entry-db v3 with drive-bindings keyPath "docId" on IDB upgrade', async () => {
    const createdStores: Array<{ name: string; keyPath?: string | string[] | null }> = [];
    let openedVersion: number | undefined;
    const mockIdbFactory = {
      open(_name: string, version?: number) {
        openedVersion = version;
        const storeSet = new Set<string>();
        const fakeDb = {
          objectStoreNames: {
            contains: (storeName: string) => storeSet.has(storeName),
          },
          createObjectStore: (
            storeName: string,
            options?: { keyPath?: string | string[] | null },
          ) => {
            storeSet.add(storeName);
            createdStores.push({ name: storeName, keyPath: options?.keyPath });
            return {};
          },
          transaction: () => ({}),
          close: () => {},
          onclose: null,
          onversionchange: null,
        };
        const req = {
          result: fakeDb,
          error: null,
          transaction: null,
          onupgradeneeded: null as ((ev: unknown) => void) | null,
          onsuccess: null as ((ev: unknown) => void) | null,
          onerror: null as ((ev: unknown) => void) | null,
          onblocked: null as ((ev: unknown) => void) | null,
        };
        queueMicrotask(() => {
          req.onupgradeneeded?.({
            oldVersion: 2,
            newVersion: version ?? 3,
            target: { transaction: null },
          });
          req.onsuccess?.({});
        });
        return req;
      },
    } as unknown as IdbFactoryLike;

    expect(TWIN_ENTRY_IDB_VERSION).toBe(3);
    const repo = createTwinEntrySessionRepository({ indexedDbFactory: mockIdbFactory });
    await repo.getAll(DRIVE_BINDINGS_STORE).catch(() => []);
    expect(openedVersion).toBe(3);
    expect(createdStores).toContainEqual({
      name: DRIVE_BINDINGS_STORE,
      keyPath: 'docId',
    });
  });

  it('supports DriveBindingStore CRUD with unconfigured InMemorySnapshotRepository and strips non-cloneable handles', async () => {
    const bareRepo = new InMemorySnapshotRepository();
    const bindings = new DriveBindingStore(bareRepo);

    await bindings.put({
      docId: 'doc-a',
      fileId: 'file-a',
      fileName: 'Alpha.kmy',
      lastSyncedEtag: 'etag-a',
      updatedAtMs: 100,
    });
    await bindings.put({
      docId: 'doc-b',
      fileId: 'file-b',
      fileName: 'Beta.kmy',
      parentFolderId: 'folder-b',
      driveId: 'drive-b',
      lastSyncedEtag: null,
      updatedAtMs: 200,
    });

    expect((await bindings.listAll()).map((b) => b.docId)).toEqual(['doc-b', 'doc-a']);
    expect((await bindings.findByFileId('file-a'))?.docId).toBe('doc-a');
    await bindings.delete('doc-a');
    expect(await bindings.get('doc-a')).toBeUndefined();

    // Verify DataCloneError resilience in createResilientLedgerDraftStore
    const storedDrafts = new Map<string, unknown>();
    let firstPut = true;
    const cloneFailingRepo = {
      isUsingMemoryFallback: true,
      storeNames: ['drafts', DRIVE_BINDINGS_STORE],
      async get<T>(_store: string, key: string) {
        return storedDrafts.get(key) as T | undefined;
      },
      async put<T>(store: string, record: T) {
        if (store === 'drafts' && firstPut) {
          firstPut = false;
          const err = new Error('Handle could not be cloned');
          err.name = 'DataCloneError';
          throw err;
        }
        const rec = record as { readonly docId: string };
        storedDrafts.set(rec.docId, rec);
      },
      async delete(_store: string, id: string) {
        storedDrafts.delete(id);
      },
      async getAll<T>() {
        return Array.from(storedDrafts.values()) as T[];
      },
      async clear() {
        storedDrafts.clear();
      },
    };

    const resilientStore = createResilientLedgerDraftStore(cloneFailingRepo);
    await resilientStore.putDraft({
      docId: 'doc-clone',
      title: 'CloneTest',
      document: createEmptyLedgerState('USD', '2026-04-15'),
      dirty: false,
      fileName: 'CloneTest.kmy',
      fileHandle: {
        name: 'CloneTest.kmy',
        getFile: async () => {
          throw new Error('unused');
        },
        createWritable: async () => {
          throw new Error('unused');
        },
      },
      lastSavedDiskHash: null,
      updatedAt: '2026-04-15T00:00:00.000Z',
      source: 'file',
      scope: 'standalone',
    });

    const saved = await resilientStore.getDraft('doc-clone');
    expect(saved?.fileHandle).toBeNull();
  });

  it('normalizes dirty: false and lastSavedDiskHash in putDraft when Drive binding matches empty pending commands', async () => {
    const repo = createTwinEntrySessionRepository({ isDemoSession: true });
    const draftStore = createResilientLedgerDraftStore(repo);
    const bindings = new DriveBindingStore(repo);
    const docId = 'doc-drive-sync';

    await bindings.put({
      docId,
      fileId: 'drive-file-sync',
      fileName: 'CloudSync.kmy',
      lastSyncedEtag: 'rev-synced-2',
      updatedAtMs: 1700000002000,
    });

    const doc = createEmptyLedgerState('USD', '2026-04-15');

    // Empty pendingCommands + matching Drive binding -> normalized to dirty: false & lastSavedDiskHash
    await draftStore.putDraft({
      docId,
      title: 'CloudSync',
      document: doc,
      appState: {
        serializedPendingCommands: '[]',
        baseRevision: { etag: 'rev-synced-2' },
        bookName: 'CloudSync.kmy',
      },
      dirty: true,
      fileName: 'CloudSync.kmy',
      fileHandle: null,
      lastSavedDiskHash: 'rev-stale-1',
      updatedAt: '2026-04-15T12:00:00.000Z',
      source: 'file',
      scope: 'standalone',
    });

    const syncedDraft = await draftStore.getDraft(docId);
    expect(syncedDraft?.dirty).toBe(false);
    expect(syncedDraft?.lastSavedDiskHash).toBe('rev-synced-2');

    // Non-empty pendingCommands -> preserves dirty: true
    await draftStore.putDraft({
      docId,
      title: 'CloudSync',
      document: doc,
      appState: {
        serializedPendingCommands: JSON.stringify([{ type: 'upsert-account' }]),
        baseRevision: { etag: 'rev-synced-2' },
        bookName: 'CloudSync.kmy',
      },
      dirty: true,
      fileName: 'CloudSync.kmy',
      fileHandle: null,
      lastSavedDiskHash: 'rev-synced-2',
      updatedAt: '2026-04-15T12:01:00.000Z',
      source: 'file',
      scope: 'standalone',
    });

    const dirtyDraft = await draftStore.getDraft(docId);
    expect(dirtyDraft?.dirty).toBe(true);
    expect(dirtyDraft?.lastSavedDiskHash).toBe('rev-synced-2');
  });

  it('strips stale local fileHandle on Drive-bound drafts in putDraft and sanitizeDriveBoundDrafts so reload never hits a false disk conflict', async () => {
    const repo = createTwinEntrySessionRepository({ isDemoSession: true });
    const draftStore = createResilientLedgerDraftStore(repo);
    const bindings = new DriveBindingStore(repo);
    const doc = createEmptyLedgerState('USD', '2026-04-15');

    const staleLocalHandle: AppBinaryFileHandle = {
      name: 'sharedaccounts2.kmy',
      async queryPermission() {
        return 'granted';
      },
      async requestPermission() {
        return 'granted';
      },
      async getFile() {
        return {
          name: 'sharedaccounts2.kmy',
          lastModified: 1700000000000,
          size: 988403,
          async arrayBuffer() {
            return new ArrayBuffer(0);
          },
        };
      },
      async createWritable() {
        return { async write() {}, async close() {} };
      },
    };

    // 1. Non-Drive local draft preserves its fileHandle normally
    await draftStore.putDraft({
      docId: 'doc-local-only',
      title: 'LocalBook',
      document: doc,
      dirty: false,
      fileName: 'LocalBook.kmy',
      fileHandle: staleLocalHandle,
      lastSavedDiskHash: 'etag:1700000000000:988403',
      updatedAt: '2026-04-15T12:00:00.000Z',
      source: 'file',
      scope: 'standalone',
    });
    expect((await draftStore.getDraft('doc-local-only'))?.fileHandle).toBe(staleLocalHandle);

    // 2. Drive-bound draft has fileHandle stripped on putDraft (even while dirty)
    await bindings.put({
      docId: 'doc-drive-bound',
      fileId: 'drive-file-99',
      fileName: 'sharedaccounts2.kmy',
      lastSyncedEtag: 'drive-head-rev-42',
      updatedAtMs: 1700000005000,
    });
    await draftStore.putDraft({
      docId: 'doc-drive-bound',
      title: 'sharedaccounts2.kmy',
      document: doc,
      appState: {
        serializedPendingCommands: JSON.stringify([{ type: 'set-split-reconcile-state' }]),
        baseRevision: { etag: 'drive-head-rev-42' },
        bookName: 'sharedaccounts2.kmy',
      },
      dirty: true,
      fileName: 'sharedaccounts2.kmy',
      fileHandle: staleLocalHandle,
      lastSavedDiskHash: 'drive-head-rev-42',
      updatedAt: '2026-04-15T12:05:00.000Z',
      source: 'file',
      scope: 'standalone',
    });
    const boundDraft = await draftStore.getDraft('doc-drive-bound');
    expect(boundDraft?.fileHandle).toBeNull();
    expect(boundDraft?.dirty).toBe(true);

    // 3. Pre-existing legacy IDB draft (written before this fix) carrying both a Drive binding
    //    and a stale local fileHandle is healed by sanitizeDriveBoundDrafts before boot(),
    //    preventing checkBackgroundDiskChange() from firing a false external_disk_change conflict.
    await repo.put('drafts', {
      docId: 'doc-legacy-stale',
      title: 'sharedaccounts2.kmy',
      document: doc,
      appState: {
        serializedPendingCommands: '[]',
        baseRevision: { etag: 'drive-head-rev-99' },
        bookName: 'sharedaccounts2.kmy',
      },
      dirty: false,
      fileName: 'sharedaccounts2.kmy',
      fileHandle: staleLocalHandle,
      lastSavedDiskHash: 'drive-head-rev-99',
      updatedAt: '2026-04-15T12:10:00.000Z',
      source: 'file',
      scope: 'standalone',
    });
    await bindings.put({
      docId: 'doc-legacy-stale',
      fileId: 'drive-file-100',
      fileName: 'sharedaccounts2.kmy',
      lastSyncedEtag: 'drive-head-rev-99',
      updatedAtMs: 1700000010000,
    });

    const healedCount = await sanitizeDriveBoundDrafts(draftStore, bindings);
    expect(healedCount).toBe(1);
    expect((await draftStore.getDraft('doc-legacy-stale'))?.fileHandle).toBeNull();
    // Non-Drive local draft remains completely untouched
    expect((await draftStore.getDraft('doc-local-only'))?.fileHandle).toBe(staleLocalHandle);

    // Booting DocumentSessionManager on the healed doc succeeds cleanly with zero conflict
    const codec = createLedgerDocumentCodec({ codec: createMemoryJsonBinaryCodec() });
    const manager = new DocumentSessionManager<
      LedgerState,
      LedgerDocMeta,
      Uint8Array,
      LedgerDraftExtras
    >({
      codec,
      draftStore,
      env: { ...createFakeEnv(), getDocIdFromUrl: () => 'doc-legacy-stale' },
      filePicker: createNoopFilePicker(),
      revisionStrategy: createOpaqueEtagRevisionStrategy(),
      autosaveDelayMs: 5,
    });
    const snap = await manager.boot();
    expect(snap.status).toBe('ready');
    expect(snap.conflict).toBeNull();
    expect(snap.fileHandle).toBeNull();
    await manager.dispose();
  });

  it('survives stagebus/session appState: undefined cycles and cleans up bindings on deleteDraft', async () => {
    const repo = createTwinEntrySessionRepository({ isDemoSession: true });
    const draftStore = createResilientLedgerDraftStore(repo);
    const bindings = new DriveBindingStore(repo);
    const codec = createLedgerDocumentCodec({ codec: createMemoryJsonBinaryCodec() });

    const manager = new DocumentSessionManager<
      LedgerState,
      LedgerDocMeta,
      Uint8Array,
      LedgerDraftExtras
    >({
      codec,
      draftStore,
      env: createFakeEnv(),
      filePicker: createNoopFilePicker(),
      revisionStrategy: createOpaqueEtagRevisionStrategy(),
      autosaveDelayMs: 5,
    });

    await manager.boot();
    const initialState = createEmptyLedgerState('USD', '2026-04-15');
    const opened = await manager.openExternalFile({
      name: 'CloudBook.kmy',
      content: await codec.serialize(initialState),
      handle: null,
      fileMeta: { name: 'CloudBook.kmy', lastModified: 1700000000000, size: 128 },
    });
    const docId = opened.docId!;

    const binding: PersistedDriveBinding = {
      docId,
      fileId: 'drive-file-1',
      fileName: 'CloudBook.kmy',
      parentFolderId: 'folder-1',
      driveId: 'shared-drive-1',
      lastSyncedEtag: 'head-rev-1',
      updatedAtMs: 1700000001000,
    };
    await bindings.put(binding);
    expect(await bindings.findByFileId('drive-file-1')).toEqual(binding);

    // Simulate stagebus/session resetting appState: undefined on clean save/reload
    const currentDraft = (await draftStore.getDraft(docId))!;
    await draftStore.putDraft({ ...currentDraft, appState: undefined, dirty: false });
    expect(await bindings.get(docId)).toEqual(binding);

    // Deleting a second draft leaves docId binding intact; deleting docId cleans it up
    const secondState = createEmptyLedgerState('EUR', '2026-04-15');
    const opened2 = await manager.openExternalFile({
      name: 'Second.kmy',
      content: await codec.serialize(secondState),
      handle: null,
    });
    const docId2 = opened2.docId!;
    await bindings.put({
      docId: docId2,
      fileId: 'drive-file-2',
      fileName: 'Second.kmy',
      lastSyncedEtag: 'head-rev-2',
      updatedAtMs: 1700000002000,
    });
    expect(await bindings.listAll()).toHaveLength(2);

    await manager.deleteDraft(docId2);
    expect(await bindings.get(docId2)).toBeUndefined();
    expect(await bindings.get(docId)).toEqual(binding);

    await manager.deleteDraft(docId);
    expect(await bindings.get(docId)).toBeUndefined();
    expect(await bindings.findByFileId('drive-file-1')).toBeUndefined();

    await manager.dispose();
  });

  it('resolves Drive-backed conflicts via remoteLoader and replays pendingCommands cleanly', async () => {
    const binaryCodec = createMemoryJsonBinaryCodec();
    const codec = createLedgerDocumentCodec({ codec: binaryCodec });

    // Local store starts at Checking (A000001) and adds a local transaction
    const baseBuilder = new LedgerSessionStore(createEmptyLedgerState('USD', '2026-04-01'), {
      repository: new InMemorySnapshotRepository(),
    });
    baseBuilder.dispatch({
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

    const localStore = new LedgerSessionStore(baseBuilder.state, {
      bookName: 'DriveBook.kmy',
      repository: new InMemorySnapshotRepository(),
    });
    localStore.markSynced({ etag: 'drive-rev-1' }, 'DriveBook.kmy');
    const localTx = localStore.dispatch({
      type: 'upsert-transaction',
      transaction: {
        postDate: '2026-04-15',
        commodity: 'USD',
        memo: 'Offline Drive Tx',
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

    // Remote Drive version adds Savings (A000002)
    baseBuilder.dispatch({
      type: 'upsert-account',
      account: {
        id: 'A000002',
        name: 'Drive Savings',
        type: 'savings',
        parentId: STANDARD_ACCOUNT_IDS.asset,
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: false,
      },
    });
    const remoteBytes = await binaryCodec.encodeBytes(baseBuilder.state);

    const driveBackend = new GoogleDriveStorageBackend({
      file: { fileId: 'drive-id-99', fileName: 'DriveBook.kmy' },
      getAccessToken: async () => 'tok',
      fetchImpl: async (url) => {
        if (url.includes('alt=media')) {
          return makeBinaryResponse(200, remoteBytes);
        }
        return makeJsonResponse(200, {
          id: 'drive-id-99',
          name: 'DriveBook.kmy',
          headRevisionId: 'drive-rev-2',
        });
      },
    });

    const repo = createTwinEntrySessionRepository({ isDemoSession: true });
    const draftStore = createResilientLedgerDraftStore(repo);
    const manager = new DocumentSessionManager<
      LedgerState,
      LedgerDocMeta,
      Uint8Array,
      LedgerDraftExtras
    >({
      codec,
      draftStore,
      env: createFakeEnv(),
      filePicker: createNoopFilePicker(),
      revisionStrategy: createOpaqueEtagRevisionStrategy(),
    });
    await manager.boot();
    await manager.openExternalFile({
      name: 'DriveBook.kmy',
      content: await binaryCodec.encodeBytes(localStore.state),
      handle: null,
    });

    const remote = await resolveConflictRemoteDocument(manager.getSnapshot(), {
      codec,
      filePicker: createNoopFilePicker(),
      remoteLoader: () => driveBackend.load(),
    });
    expect(remote.revision?.etag).toBe('drive-rev-2');
    expect(remote.state.accounts['A000002']?.name).toBe('Drive Savings');

    const replay = localStore.replayPendingOntoRemote(remote.state, remote.revision);
    expect(replay.appliedCount).toBe(1);
    expect(replay.failedCommands).toHaveLength(0);
    expect(localStore.state.accounts['A000002']?.name).toBe('Drive Savings');
    expect(localStore.state.transactions[localTx.createdIds.transactionId!]?.memo).toBe(
      'Offline Drive Tx',
    );

    await manager.dispose();
  });
});
