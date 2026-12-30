// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Coordinates durable Google Drive bindings (`DriveBindingStore`), passive metadata-only
 * revision checks, `GoogleDriveStorageBackend` load/save/conflict/merge workflows, and
 * recent-draft `storageKind` enrichment.
 */

import type { LedgerState } from '@twinentry/core';
import {
  DriveBindingStore,
  GoogleDriveStorageBackend,
  createGoogleDriveFile,
  resolveConflictRemoteDocument,
  type ConflictPromptState,
  type DocumentCodec,
  type DraftSummary,
  type FilePickerDriverLike,
  type GoogleDriveFileRef,
  type IdbDraftStoreLike,
  type LedgerDocMeta,
  type LedgerDraftExtras,
  type LedgerSessionStore,
  type PersistedDriveBinding,
  type SnapshotRepository,
  type StorageRevision,
} from '@twinentry/state';
import type { SessionConflictAction } from 'stagebus/ui/session-conflict-dialog';
import {
  getGoogleDriveFetchImpl,
  requestGoogleDriveAccessToken,
} from '../state/google-drive-auth.js';
import { pickGoogleDriveFile, pickGoogleDriveFolder } from './google-drive-picker.js';
import type {
  FilePersistenceHost,
  LedgerSessionManager,
  LedgerSessionSnapshot,
} from './kmy-session-config.js';
import type { MilestoneBackupPrompt } from './milestone-backup.js';

/** Session dependencies injected into {@link DriveSyncController} operations. */
export interface DriveSyncSessionDeps {
  readonly sessionStore: LedgerSessionStore;
  readonly draftStore: IdbDraftStoreLike<LedgerState, LedgerDraftExtras, Uint8Array>;
  readonly codec: DocumentCodec<LedgerState, LedgerDocMeta, Uint8Array>;
  readonly filePicker: FilePickerDriverLike<Uint8Array>;
  readonly sessionManager: LedgerSessionManager;
  readonly host: FilePersistenceHost;
  readonly setSyncingFromSession: (syncing: boolean) => void;
  readonly saveOverwrite: () => Promise<void>;
  readonly saveAsCopy: () => Promise<void>;
}

/** Sidecar synchronization controller for Google Drive-backed ledgers. */
export class DriveSyncController {
  public readonly bindings: DriveBindingStore;

  private readonly bindingsByDocId = new Map<string, PersistedDriveBinding>();
  private readonly bindingsByFileId = new Map<string, PersistedDriveBinding>();

  private driveConflict: ConflictPromptState<LedgerState, Uint8Array> | null = null;
  private milestonePrompt: MilestoneBackupPrompt | null = null;
  private remoteCheckInFlight = false;

  constructor(repository: SnapshotRepository) {
    this.bindings = new DriveBindingStore(repository);
  }

  /** Active remote revision conflict detected on a Drive-backed ledger, if any. */
  public get activeConflict(): ConflictPromptState<LedgerState, Uint8Array> | null {
    return this.driveConflict;
  }

  /** Active 1-click milestone backup prompt for local/manual ledgers, if any. */
  public get milestoneBackupPrompt(): MilestoneBackupPrompt | null {
    return this.milestonePrompt;
  }

  /** Reloads all persisted Drive bindings into synchronous lookup maps. */
  public async refreshCache(): Promise<void> {
    const all = await this.bindings.listAll();
    this.bindingsByDocId.clear();
    this.bindingsByFileId.clear();
    for (const binding of all) {
      this.bindingsByDocId.set(binding.docId, binding);
      if (!this.bindingsByFileId.has(binding.fileId)) {
        this.bindingsByFileId.set(binding.fileId, binding);
      }
    }
  }

  /** Returns the cached Drive binding for `docId`, or `null` when locally backed. */
  public getBindingForDoc(docId: string | null): PersistedDriveBinding | null {
    return docId ? (this.bindingsByDocId.get(docId) ?? null) : null;
  }

  /** Returns the cached Drive binding matching `fileId`, if any. */
  public getBindingByFileId(fileId: string): PersistedDriveBinding | undefined {
    return this.bindingsByFileId.get(fileId);
  }

  /** Persists `binding` to IndexedDB and updates synchronous lookup maps. */
  public async putBinding(binding: PersistedDriveBinding): Promise<void> {
    const prev = this.bindingsByDocId.get(binding.docId);
    await this.bindings.put(binding);
    this.bindingsByDocId.set(binding.docId, binding);
    if (
      prev &&
      prev.fileId !== binding.fileId &&
      this.bindingsByFileId.get(prev.fileId)?.docId === binding.docId
    ) {
      this.bindingsByFileId.delete(prev.fileId);
      for (const candidate of this.bindingsByDocId.values()) {
        if (candidate.fileId === prev.fileId) {
          this.bindingsByFileId.set(prev.fileId, candidate);
          break;
        }
      }
    }
    this.bindingsByFileId.set(binding.fileId, binding);
  }

  /** Removes any persisted Drive binding for `docId`. */
  public async deleteBinding(docId: string): Promise<void> {
    const existing = this.bindingsByDocId.get(docId);
    await this.bindings.delete(docId);
    this.bindingsByDocId.delete(docId);
    if (existing && this.bindingsByFileId.get(existing.fileId)?.docId === docId) {
      this.bindingsByFileId.delete(existing.fileId);
      for (const candidate of this.bindingsByDocId.values()) {
        if (candidate.fileId === existing.fileId) {
          this.bindingsByFileId.set(existing.fileId, candidate);
          break;
        }
      }
    }
  }

  /** Clears any active Drive revision conflict prompt. */
  public clearConflict(): void {
    this.driveConflict = null;
  }

  /** Sets the active non-blocking milestone backup prompt for a manual/local file. */
  public setMilestoneBackupPrompt(prompt: MilestoneBackupPrompt | null): void {
    this.milestonePrompt = prompt;
  }

  /** Enriches `DraftSummary.metadata.storageKind` with `'google-drive'` / `'file'` / `'local'`. */
  public enrichRecentDrafts(
    drafts: readonly DraftSummary<LedgerDocMeta>[],
  ): readonly DraftSummary<LedgerDocMeta>[] {
    return drafts.map((draft) => {
      const storageKind: LedgerDocMeta['storageKind'] = this.bindingsByDocId.has(draft.docId)
        ? 'google-drive'
        : draft.source === 'file'
          ? 'file'
          : 'local';
      const baseMeta: LedgerDocMeta = draft.metadata ?? {
        accountCount: 0,
        transactionCount: 0,
        baseCurrency: 'USD',
        lastModifiedDate: '',
      };
      if (baseMeta.storageKind === storageKind && draft.metadata) return draft;
      return { ...draft, metadata: { ...baseMeta, storageKind } };
    });
  }

  /** Instantiates a `GoogleDriveStorageBackend` wired with current browser auth and fetch hooks. */
  public createBackend(file: GoogleDriveFileRef): GoogleDriveStorageBackend {
    return new GoogleDriveStorageBackend({
      file,
      getAccessToken: () => requestGoogleDriveAccessToken(),
      fetchImpl: getGoogleDriveFetchImpl(),
    });
  }

  private setConflictFromRevision(
    docId: string,
    binding: PersistedDriveBinding,
    message: string,
    remoteRevision?: StorageRevision,
  ): void {
    this.driveConflict = {
      reason: 'external_disk_change',
      docId,
      fileName: binding.fileName,
      message,
      pendingFile: remoteRevision
        ? {
            name: binding.fileName,
            content: new Uint8Array(0),
            handle: null,
            diskHash: remoteRevision.etag,
            ...(remoteRevision.modifiedAtMs !== undefined
              ? {
                  fileMeta: { name: binding.fileName, lastModified: remoteRevision.modifiedAtMs },
                }
              : {}),
          }
        : null,
    };
  }

  /** Performs a metadata-only remote revision check for `docId`, setting `driveConflict` on divergence. */
  public async checkRemoteRevision(
    docId: string,
    options: { readonly silent?: boolean } = {},
  ): Promise<boolean> {
    const binding = this.getBindingForDoc(docId);
    if (!binding || this.remoteCheckInFlight || this.driveConflict) return false;
    this.remoteCheckInFlight = true;
    try {
      const remoteRev = await this.createBackend(binding).checkRemoteRevision();
      if (remoteRev && binding.lastSyncedEtag && remoteRev.etag !== binding.lastSyncedEtag) {
        this.setConflictFromRevision(
          docId,
          binding,
          `"${binding.fileName}" was modified in Google Drive since it was last synced.`,
          remoteRev,
        );
        return true;
      }
      return false;
    } catch (err) {
      if (!options.silent) throw err;
      return false;
    } finally {
      this.remoteCheckInFlight = false;
    }
  }

  private async syncCleanDraftState(
    deps: DriveSyncSessionDeps,
    docId: string,
    fileName: string,
    etag: string,
  ): Promise<void> {
    const cleanExtras = deps.sessionStore.exportDraftExtras();
    deps.sessionManager.updateDocument(deps.sessionStore.state, cleanExtras);
    await deps.sessionManager.flushNow();
    const draft = await deps.draftStore.getDraft(docId);
    if (
      draft &&
      (draft.dirty ||
        draft.fileHandle !== null ||
        draft.fileName !== fileName ||
        draft.lastSavedDiskHash !== etag ||
        draft.appState?.baseRevision?.etag !== etag ||
        draft.appState?.serializedPendingCommands !== cleanExtras.serializedPendingCommands)
    ) {
      await deps.draftStore.putDraft({
        ...draft,
        document: deps.sessionStore.state,
        dirty: false,
        fileName,
        fileHandle: null,
        lastSavedDiskHash: etag,
        appState: cleanExtras,
        updatedAt: new Date().toISOString(),
      });
    }
    await deps.sessionManager.refreshDrafts();
  }

  /** Picks a file via Google Picker + OAuth, opens or switches to its draft, and persists its binding. */
  public async openFromGoogleDrive(deps: DriveSyncSessionDeps): Promise<void> {
    try {
      const fileRef = await pickGoogleDriveFile();
      if (!fileRef) return;
      await this.refreshCache();
      const existing = this.getBindingByFileId(fileRef.fileId);
      if (existing) {
        if (await deps.draftStore.getDraft(existing.docId)) {
          const snap = await deps.sessionManager.openDoc(existing.docId);
          if (snap.status === 'ready') {
            const conflict = await this.checkRemoteRevision(existing.docId, { silent: false });
            if (conflict) deps.host.onStateOrMetaChanged();
            else deps.host.onToast(`Opened ${existing.fileName} from Google Drive`);
          }
          return;
        }
        await this.deleteBinding(existing.docId);
      }

      const backend = this.createBackend(fileRef);
      const loaded = await backend.load();
      const snap = await deps.sessionManager.openExternalFile({
        name: loaded.fileName,
        content: loaded.bytes,
        handle: null,
        fileMeta: {
          name: loaded.fileName,
          lastModified: loaded.revision.modifiedAtMs ?? Date.now(),
          size: loaded.bytes.byteLength,
        },
      });
      if (snap.status === 'ready' && snap.docId) {
        await this.putBinding({
          docId: snap.docId,
          ...backend.fileRef,
          lastSyncedEtag: loaded.revision.etag,
          updatedAtMs: Date.now(),
        });
        deps.sessionStore.markSynced(loaded.revision, loaded.fileName);
        await this.syncCleanDraftState(deps, snap.docId, loaded.fileName, loaded.revision.etag);
        deps.host.onStateOrMetaChanged();
        deps.host.onToast(`Opened ${loaded.fileName} from Google Drive`);
      }
    } catch (err) {
      deps.host.onToast(err instanceof Error ? err.message : String(err), 'error');
    }
  }

  /**
   * Uploads the active ledger as a new `.kmy` file in Google Drive (My Drive root or a
   * user-chosen folder in My Drive / Shared Drives) and binds the active session to it.
   */
  public async saveCurrentBookToGoogleDrive(
    deps: DriveSyncSessionDeps,
    options: { readonly chooseFolder?: boolean } = {},
  ): Promise<void> {
    try {
      const snap = deps.sessionManager.getSnapshot();
      const docId = snap.docId;
      if (!docId) {
        deps.host.onToast('Open or create a ledger before saving to Google Drive.', 'error');
        return;
      }

      let parentFolderId: string | undefined;
      let driveId: string | undefined;
      let folderLabel = '';
      if (options.chooseFolder) {
        const folder = await pickGoogleDriveFolder();
        if (!folder) return;
        parentFolderId = folder.folderId;
        driveId = folder.driveId;
        folderLabel = folder.folderName;
      }

      if (!snap.readOnly) {
        await deps.sessionManager.flushNow();
      }
      const bytes = await deps.codec.serialize(deps.sessionStore.state);
      const rawName = (deps.sessionStore.bookName || 'Ledger.kmy').trim();
      const fileName = /\.(kmy|xml)$/i.test(rawName) ? rawName : `${rawName}.kmy`;
      const created = await createGoogleDriveFile({
        fileName,
        bytes,
        parentFolderId,
        driveId,
        getAccessToken: () => requestGoogleDriveAccessToken(),
        fetchImpl: getGoogleDriveFetchImpl(),
      });

      if (snap.readOnly) {
        deps.host.onToast(
          folderLabel
            ? `Saved a copy of ${created.fileRef.fileName} to Google Drive (${folderLabel})`
            : `Saved a copy of ${created.fileRef.fileName} to Google Drive`,
        );
        return;
      }

      this.clearConflict();
      await this.putBinding({
        docId,
        ...created.fileRef,
        lastSyncedEtag: created.revision.etag,
        updatedAtMs: Date.now(),
      });
      deps.sessionStore.markSynced(created.revision, created.fileRef.fileName);
      await this.syncCleanDraftState(deps, docId, created.fileRef.fileName, created.revision.etag);
      deps.host.onStateOrMetaChanged();
      deps.host.onToast(
        folderLabel
          ? `Saved ${created.fileRef.fileName} to Google Drive (${folderLabel})`
          : `Saved ${created.fileRef.fileName} to Google Drive`,
      );
    } catch (err) {
      deps.host.onToast(err instanceof Error ? err.message : String(err), 'error');
    }
  }

  /** Saves the active ledger directly to Google Drive with optimistic `headRevisionId` checks. */
  public async saveToGoogleDrive(
    deps: DriveSyncSessionDeps,
    binding: PersistedDriveBinding,
    forceOverwrite: boolean,
  ): Promise<void> {
    try {
      await deps.sessionManager.flushNow();
      const bytes = await deps.codec.serialize(deps.sessionStore.state);
      const backend = this.createBackend(binding);
      const outcome = await backend.save(bytes, {
        expectedRevision: binding.lastSyncedEtag ? { etag: binding.lastSyncedEtag } : undefined,
        forceOverwrite,
      });
      if (!outcome.ok) {
        if (outcome.reason === 'conflict') {
          this.setConflictFromRevision(
            binding.docId,
            binding,
            outcome.message,
            outcome.remoteRevision,
          );
          deps.host.onStateOrMetaChanged();
        } else {
          deps.host.onToast(outcome.message, 'error');
        }
        return;
      }

      this.clearConflict();
      await this.putBinding({
        docId: binding.docId,
        ...backend.fileRef,
        lastSyncedEtag: outcome.revision.etag,
        updatedAtMs: Date.now(),
      });
      deps.sessionStore.markSynced(outcome.revision, backend.displayName);
      await this.syncCleanDraftState(
        deps,
        binding.docId,
        backend.displayName,
        outcome.revision.etag,
      );
      deps.host.onStateOrMetaChanged();
      deps.host.onToast(`Saved to Google Drive (${backend.displayName})`);
    } catch (err) {
      deps.host.onToast(err instanceof Error ? err.message : String(err), 'error');
    }
  }

  /** Handles conflict dialog actions when `driveConflict` is active; returns `true` if handled. */
  public async resolveDriveConflictAction(
    deps: DriveSyncSessionDeps,
    binding: PersistedDriveBinding | null,
    action: SessionConflictAction,
  ): Promise<boolean> {
    if (!this.driveConflict) return false;
    if (action === 'reload_from_disk' && binding) {
      try {
        await this.reloadFromGoogleDrive(deps, binding);
      } catch (err) {
        deps.host.onToast(err instanceof Error ? err.message : String(err), 'error');
      }
      return true;
    }
    if (action === 'overwrite_disk') {
      await deps.saveOverwrite();
      return true;
    }
    if (action === 'save_as_copy') {
      await deps.saveAsCopy();
      return true;
    }
    if (action === 'dismiss') {
      this.clearConflict();
      deps.host.onStateOrMetaChanged();
      return true;
    }
    this.clearConflict();
    return false;
  }

  private async reloadFromGoogleDrive(
    deps: DriveSyncSessionDeps,
    binding: PersistedDriveBinding,
  ): Promise<void> {
    const backend = this.createBackend(binding);
    const loaded = await backend.load();
    const state = await deps.codec.deserialize(loaded.bytes);
    await this.putBinding({
      docId: binding.docId,
      ...backend.fileRef,
      lastSyncedEtag: loaded.revision.etag,
      updatedAtMs: Date.now(),
    });
    this.clearConflict();
    deps.setSyncingFromSession(true);
    try {
      deps.sessionStore.loadBook(state, loaded.fileName, loaded.revision);
    } finally {
      deps.setSyncingFromSession(false);
    }
    await this.syncCleanDraftState(deps, binding.docId, loaded.fileName, loaded.revision.etag);
    deps.host.onStateOrMetaChanged();
    deps.host.onToast(`Reloaded ${loaded.fileName} from Google Drive`);
  }

  /** Downloads remote Drive state and replays local `pendingCommands` onto it. */
  public async mergeRemoteConflict(
    deps: DriveSyncSessionDeps,
    snapshot: LedgerSessionSnapshot,
    binding: PersistedDriveBinding,
    conflict: ConflictPromptState<LedgerState, Uint8Array>,
  ): Promise<{
    readonly appliedCount: number;
    readonly failedCommands: readonly { readonly error: string }[];
    readonly fileName: string;
  }> {
    const backend = this.createBackend(binding);
    const remote = await resolveConflictRemoteDocument(
      { ...snapshot, conflict },
      { codec: deps.codec, filePicker: deps.filePicker, remoteLoader: () => backend.load() },
    );
    const replay = deps.sessionStore.replayPendingOntoRemote(remote.state, remote.revision);
    await this.putBinding({
      docId: binding.docId,
      ...backend.fileRef,
      lastSyncedEtag: remote.revision?.etag ?? binding.lastSyncedEtag,
      updatedAtMs: Date.now(),
    });
    this.clearConflict();
    deps.sessionManager.updateDocument(
      deps.sessionStore.state,
      deps.sessionStore.exportDraftExtras(),
    );
    await deps.sessionManager.flushNow();
    await deps.sessionManager.refreshDrafts();
    deps.host.onStateOrMetaChanged();
    return {
      appliedCount: replay.appliedCount,
      failedCommands: replay.failedCommands,
      fileName: remote.fileName,
    };
  }
}
