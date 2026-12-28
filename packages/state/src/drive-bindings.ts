// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Durable IndexedDB sidecar store (`'drive-bindings'`) mapping local `docId`s to
 * Google Drive file metadata (`fileId`, `parentFolderId`, `driveId`, `lastSyncedEtag`).
 *
 * Kept separate from `stagebus/session`'s `DraftRecord.appState` because
 * `DocumentSessionManager` resets `appState` to `undefined` across clean disk/reload cycles.
 */

import type { SnapshotRepository } from 'stagebus/state';
import type { GoogleDriveFileRef } from './google-drive-backend.js';

/** IndexedDB object store name holding persisted Google Drive bindings keyed by `'docId'`. */
export const DRIVE_BINDINGS_STORE = 'drive-bindings';

/** Structured-clone-safe Drive binding record stored in `'drive-bindings'`. */
export interface PersistedDriveBinding extends GoogleDriveFileRef {
  readonly docId: string;
  readonly lastSyncedEtag: string | null;
  readonly updatedAtMs: number;
}

function toPlainDriveBinding(binding: PersistedDriveBinding): PersistedDriveBinding {
  return {
    docId: binding.docId,
    fileId: binding.fileId,
    fileName: binding.fileName,
    ...(binding.parentFolderId !== undefined ? { parentFolderId: binding.parentFolderId } : {}),
    ...(binding.driveId !== undefined ? { driveId: binding.driveId } : {}),
    lastSyncedEtag: binding.lastSyncedEtag,
    updatedAtMs: binding.updatedAtMs,
  };
}

function shouldSupplyExplicitKey(repo: SnapshotRepository, storeName: string): boolean {
  const candidate = repo as SnapshotRepository & { readonly storeNames?: readonly string[] };
  return (
    repo.isUsingMemoryFallback &&
    Array.isArray(candidate.storeNames) &&
    !candidate.storeNames.includes(storeName)
  );
}

/**
 * Typed CRUD wrapper around the `'drive-bindings'` object store supporting both
 * IndexedDB (`IdbRepository`) and headless `InMemorySnapshotRepository` fallbacks.
 */
export class DriveBindingStore {
  private readonly repo: SnapshotRepository;
  private readonly storeName: string;

  constructor(repo: SnapshotRepository, storeName: string = DRIVE_BINDINGS_STORE) {
    this.repo = repo;
    this.storeName = storeName;
  }

  /** Reads a persisted Google Drive binding by local `docId`, or `undefined` when absent. */
  public async get(docId: string): Promise<PersistedDriveBinding | undefined> {
    return this.repo.get<PersistedDriveBinding>(this.storeName, docId);
  }

  /** Inserts or updates a structured-clone-safe Google Drive binding for `binding.docId`. */
  public async put(binding: PersistedDriveBinding): Promise<void> {
    const plain = toPlainDriveBinding(binding);
    if (shouldSupplyExplicitKey(this.repo, this.storeName)) {
      await this.repo.put(this.storeName, plain, plain.docId);
      return;
    }
    await this.repo.put(this.storeName, plain);
  }

  /** Deletes any persisted Google Drive binding for `docId`. */
  public async delete(docId: string): Promise<void> {
    await this.repo.delete(this.storeName, docId);
  }

  /** Lists all persisted Google Drive bindings sorted by `updatedAtMs` descending. */
  public async listAll(): Promise<PersistedDriveBinding[]> {
    const all = await this.repo.getAll<PersistedDriveBinding>(this.storeName);
    return [...all].sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  }

  /** Finds the most recently updated binding matching a Google Drive `fileId`, if any. */
  public async findByFileId(fileId: string): Promise<PersistedDriveBinding | undefined> {
    const all = await this.listAll();
    return all.find((binding) => binding.fileId === fileId);
  }
}
