// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Browser session environment, binary `.kmy` codec, and `FilePickerDriverLike` factories
 * wiring `@twinentry/kmy` into `stagebus/session` for `FilePersistenceController`.
 */

import { createEmptyLedgerState, todayIsoDate, type LedgerState } from '@twinentry/core';
import { decodeKmyBytes, encodeKmyBytes } from '@twinentry/kmy';
import {
  IdbDraftStore,
  createLedgerDocumentCodec,
  type DocLockLease,
  type DocumentCodec,
  type DocumentSessionManager,
  type DraftRecord,
  type FilePickerDriverLike,
  type IdbDraftStoreLike,
  type LedgerDocMeta,
  type LedgerDraftExtras,
  type SessionEnvLike,
  type SessionStateSnapshot,
  type SnapshotRepository,
} from '@twinentry/state';
import { BrowserSessionEnv, createBinaryFilePickerDriver } from 'stagebus/session/browser';
import type { FilePickerAcceptType } from 'stagebus/utils/file-picker';

/** Host callback interface notified by `FilePersistenceController`. */
export interface FilePersistenceHost {
  onStateOrMetaChanged(): void;
  onActiveDocChanged(docId: string | null): void;
  onToast(message: string, tone?: 'info' | 'error'): void;
}

/** Concrete `DocumentSessionManager` type parameterized for TwinEntry ledgers. */
export type LedgerSessionManager = DocumentSessionManager<
  LedgerState,
  LedgerDocMeta,
  Uint8Array,
  LedgerDraftExtras
>;

/** Concrete `SessionStateSnapshot` type parameterized for TwinEntry ledgers. */
export type LedgerSessionSnapshot = SessionStateSnapshot<
  LedgerState,
  LedgerDocMeta,
  Uint8Array,
  LedgerDraftExtras
>;

/** Shared `BroadcastChannel` name for TwinEntry multi-tab session presence and lock handoff. */
export const SESSION_BROADCAST_CHANNEL = 'twin-entry-doc-sessions';

/** File picker accept filter for KMyMoney compressed (`.kmy`) and uncompressed (`.xml`) files. */
export const KMY_FILE_PICKER_TYPES: readonly FilePickerAcceptType[] = [
  {
    description: 'KMyMoney Files (.kmy, .xml)',
    accept: {
      'application/x-kmymoney': ['.kmy'],
      'application/xml': ['.xml'],
    },
  },
];

/** Returns an isolated no-op `SessionEnvLike` so `?demoDate` sessions never touch browser URL/locks/storage. */
export function createIsolatedDemoEnv(): SessionEnvLike<Uint8Array> {
  return {
    getDocIdFromUrl: () => null,
    replaceDocQueryParam: () => {},
    getTabDocId: () => null,
    setTabDocId: () => {},
    clearTabDocId: () => {},
    acquireDocLock: async (): Promise<DocLockLease> => ({ acquired: true, release: () => {} }),
    queryOpenDocIds: async () => new Set<string>(),
    openBroadcastChannel: () => null,
    onVisibilityHide: () => () => {},
    onPageHide: () => () => {},
  };
}

/** Creates the TwinEntry `BrowserSessionEnv` with binary `launchQueue` payload decoding. */
export function createKmyBrowserSessionEnv(isDemoSession: boolean): SessionEnvLike<Uint8Array> {
  if (isDemoSession) {
    return createIsolatedDemoEnv();
  }
  return new BrowserSessionEnv<Uint8Array>({
    tabStorageKey: 'twin-entry.tab.docId',
    lockPrefix: 'twin-entry-doc-',
    docQueryParam: 'doc',
    readLaunchPayload: async (file) => new Uint8Array(await file.arrayBuffer()),
  });
}

/** Creates the binary `.kmy`/`.xml` `FilePickerDriverLike` with FSAA + `<input>`/download fallback. */
export function createKmyFilePickerDriver(): FilePickerDriverLike<Uint8Array> {
  return createBinaryFilePickerDriver({
    openTypes: KMY_FILE_PICKER_TYPES,
    saveTypes: KMY_FILE_PICKER_TYPES,
    inputAccept: '.kmy,.xml',
    mimeType: 'application/gzip',
    fallbackOpenName: 'Ledger.kmy',
  });
}

function isCloneError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; message?: string; cause?: unknown };
  if (e.name === 'DataCloneError' || /could not be cloned/i.test(e.message ?? '')) {
    return true;
  }
  return e.cause ? isCloneError(e.cause) : false;
}

/**
 * Wraps `IdbDraftStore` so if a non-cloneable file handle (e.g., synthetic mock handle or
 * browser-restricted handle) triggers `DataCloneError` during IndexedDB structured clone,
 * the draft document and metadata still persist with `fileHandle: null` rather than failing save.
 */
export function createResilientLedgerDraftStore(
  repo: SnapshotRepository,
): IdbDraftStoreLike<LedgerState, LedgerDraftExtras, Uint8Array> {
  const inner = new IdbDraftStore<LedgerState, LedgerDraftExtras, Uint8Array>(repo);
  return {
    getDraft: (docId) => inner.getDraft(docId),
    deleteDraft: (docId) => inner.deleteDraft(docId),
    listDrafts: () => inner.listDrafts(),
    listDraftsByScope: (scope) => inner.listDraftsByScope(scope),
    async putDraft(record: DraftRecord<LedgerState, LedgerDraftExtras, Uint8Array>): Promise<void> {
      try {
        await inner.putDraft(record);
      } catch (err) {
        if (record.fileHandle && isCloneError(err)) {
          await inner.putDraft({ ...record, fileHandle: null });
          return;
        }
        throw err;
      }
    },
  };
}

/** Creates the binary `.kmy` `DocumentCodec` wired to `@twinentry/kmy`. */
export function createKmySessionCodec(options: {
  readonly getBookName: () => string;
  readonly getTitle: () => string;
  readonly hasUnsavedChanges: () => boolean;
}): DocumentCodec<LedgerState, LedgerDocMeta, Uint8Array> {
  return createLedgerDocumentCodec({
    codec: {
      decodeBytes: async (bytes) => (await decodeKmyBytes(bytes)).state,
      encodeBytes: async (state, encodeOpts) => {
        const stateToEncode: LedgerState = options.hasUnsavedChanges()
          ? {
              ...state,
              fileMeta: { ...state.fileMeta, lastModifiedDate: todayIsoDate() },
            }
          : state;
        return encodeKmyBytes(stateToEncode, encodeOpts);
      },
    },
    shouldCompress: () => !options.getBookName().toLowerCase().endsWith('.xml'),
    getTitle: () => options.getTitle().replace(/\.(kmy|xml)$/i, ''),
    createEmpty: () => createEmptyLedgerState('USD', todayIsoDate()),
  });
}
