// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Local file open/import/save, multi-tab takeover/copy, and unified local + Google Drive
 * conflict resolution & pending-command replay controller composed by `FilePersistenceController`.
 */

import type { LedgerState } from '@twinentry/core';
import {
  resolveConflictRemoteDocument,
  type DocumentCodec,
  type FilePickerDriverLike,
  type LedgerDocMeta,
  type LedgerSessionStore,
  type PersistedDriveBinding,
} from '@twinentry/state';
import type { SessionConflictAction } from 'stagebus/ui/session-conflict-dialog';
import type { DriveSyncController, DriveSyncSessionDeps } from './drive-sync-controller.js';
import type {
  FilePersistenceHost,
  LedgerSessionManager,
  LedgerSessionSnapshot,
} from './kmy-session-config.js';

/** Dependencies injected into {@link BookIoController} by {@link FilePersistenceController}. */
export interface BookIoControllerDeps {
  readonly sessionStore: LedgerSessionStore;
  readonly sessionManager: LedgerSessionManager;
  readonly codec: DocumentCodec<LedgerState, LedgerDocMeta, Uint8Array>;
  readonly filePicker: FilePickerDriverLike<Uint8Array>;
  readonly driveSync: DriveSyncController;
  readonly host: FilePersistenceHost;
  readonly getBookName: () => string;
  readonly getActiveDriveBinding: () => PersistedDriveBinding | null;
  readonly getDriveDeps: () => DriveSyncSessionDeps;
}

/** Coordinates local `.kmy`/`.xml` file I/O, multi-tab takeover/copy, and conflict merges. */
export class BookIoController {
  private readonly deps: BookIoControllerDeps;

  constructor(deps: BookIoControllerDeps) {
    this.deps = deps;
  }

  private get snapshot(): LedgerSessionSnapshot {
    return this.deps.sessionManager.getSnapshot();
  }

  /** Opens a local `.kmy`/`.xml` file via the browser picker and surfaces a confirmation toast. */
  public async openLocalKmyFile(): Promise<void> {
    const before = this.snapshot;
    const snap = await this.deps.sessionManager.openFileFromPicker();
    if (
      snap.status === 'ready' &&
      snap.fileName &&
      (snap.docId !== before.docId || snap.updatedAt !== before.updatedAt)
    ) {
      this.deps.host.onToast(`Opened ${snap.fileName}`);
    }
  }

  /** Reads a browser `File` fallback selection and opens it via `DocumentSessionManager`. */
  public async importFallbackFile(file: File): Promise<void> {
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const snap = await this.deps.sessionManager.openExternalFile({
        name: file.name,
        content: bytes,
        handle: null,
        fileMeta: { name: file.name, lastModified: file.lastModified, size: file.size },
      });
      if (snap.status === 'ready') {
        this.deps.host.onToast(`Imported ${file.name}`);
      }
    } catch (err) {
      this.deps.host.onToast(
        `Failed to parse KMyMoney file: ${err instanceof Error ? err.message : String(err)}`,
        'error',
      );
    }
  }

  /** Saves the active ledger to Google Drive (if Drive-bound) or local disk / download export. */
  public async saveOrExportBook(forceOverwrite: boolean = false): Promise<void> {
    if (this.snapshot.readOnly) {
      return this.saveAsCopy();
    }
    const driveBinding = this.deps.getActiveDriveBinding();
    if (driveBinding) {
      return this.deps.driveSync.saveToGoogleDrive(
        this.deps.getDriveDeps(),
        driveBinding,
        forceOverwrite,
      );
    }
    const ok = forceOverwrite
      ? await this.deps.sessionManager.overwriteDisk()
      : await this.deps.sessionManager.saveToDisk();
    if (ok) {
      this.finalizeLocalSave('Saved directly to');
    }
  }

  /** Saves the active ledger to a new local `.kmy` file and detaches any prior Drive binding. */
  public async saveAsCopy(): Promise<void> {
    const ok = await this.deps.sessionManager.saveAsToDisk();
    if (!ok) return;
    const snap = this.snapshot;
    if (!snap.readOnly && snap.fileHandle && snap.docId) {
      await this.deps.driveSync.deleteBinding(snap.docId);
      // Persist the new local fileHandle now that the Drive binding is gone.
      await this.deps.sessionManager.flushNow();
    }
    this.deps.driveSync.clearConflict();
    this.finalizeLocalSave('Saved to');
  }

  /** Acquires the exclusive edit lock for the active ledger in this browser tab. */
  public async takeOverActiveLedger(): Promise<void> {
    const snap = await this.deps.sessionManager.takeOver();
    if (snap.status === 'ready' && !snap.readOnly) {
      this.deps.host.onToast(`Took over editing ${this.deps.getBookName()}`);
    }
  }

  /** Duplicates the active ledger into an independent draft copy in this browser tab. */
  public async openActiveAsCopy(): Promise<void> {
    const snap = await this.deps.sessionManager.openAsCopy();
    if (snap.status === 'ready') {
      this.deps.host.onToast(`Opened a copy of ${this.deps.getBookName()}`);
    }
  }

  /** Routes a conflict modal action to the Drive sync controller or local session manager. */
  public async handleConflictResolve(action: SessionConflictAction): Promise<void> {
    const handled = await this.deps.driveSync.resolveDriveConflictAction(
      this.deps.getDriveDeps(),
      this.deps.getActiveDriveBinding(),
      action,
    );
    if (handled) return;
    await this.resolveLocalConflictAction(action);
  }

  /** Replays pending local commands onto an updated Google Drive or local disk file. */
  public async replayLocalOntoDiskFile(): Promise<void> {
    try {
      const { activeConflict: driveConflict } = this.deps.driveSync;
      const driveBinding = this.deps.getActiveDriveBinding();
      if (driveConflict && driveBinding) {
        const merged = await this.deps.driveSync.mergeRemoteConflict(
          this.deps.getDriveDeps(),
          this.snapshot,
          driveBinding,
          driveConflict,
        );
        this.notifyReplayOutcome(merged.appliedCount, merged.failedCommands, merged.fileName);
        return;
      }
      const remote = await resolveConflictRemoteDocument(this.snapshot, {
        codec: this.deps.codec,
        filePicker: this.deps.filePicker,
      });
      const replay = this.deps.sessionStore.replayPendingOntoRemote(remote.state, remote.revision);
      await this.deps.sessionManager.resolveExternalConflictWithDocument(
        this.deps.sessionStore.state,
        {
          appState: this.deps.sessionStore.exportDraftExtras(),
          appliedCount: replay.appliedCount,
          failedItems: replay.failedCommands,
        },
      );
      this.deps.host.onStateOrMetaChanged();
      this.notifyReplayOutcome(replay.appliedCount, replay.failedCommands, remote.fileName);
    } catch (err) {
      this.deps.host.onToast(err instanceof Error ? err.message : String(err), 'error');
    }
  }

  private async resolveLocalConflictAction(action: SessionConflictAction): Promise<void> {
    switch (action) {
      case 'reload_from_disk': {
        const snap = await this.deps.sessionManager.reloadFromDisk();
        if (snap.status === 'ready') {
          this.deps.host.onToast(`Reloaded ${this.deps.getBookName()} from disk`);
        }
        return;
      }
      case 'overwrite_disk':
        await this.saveOrExportBook(true);
        return;
      case 'save_as_copy':
        await this.saveAsCopy();
        return;
      case 'open_as_copy':
        await this.openActiveAsCopy();
        return;
      case 'view_read_only':
        await this.deps.sessionManager.viewReadOnly();
        return;
      case 'take_over':
        await this.takeOverActiveLedger();
        return;
      case 'back_to_start':
        await this.deps.sessionManager.returnToPicker();
        return;
      case 'dismiss':
        await this.deps.sessionManager.dismissConflict();
        return;
    }
  }

  private finalizeLocalSave(directVerb: string): void {
    const snap = this.snapshot;
    const savedName = snap.fileName ?? this.deps.getBookName();
    if (!snap.readOnly) {
      const rev = snap.lastSavedDiskHash
        ? { etag: snap.lastSavedDiskHash }
        : { etag: `saved:${Date.now()}` };
      this.deps.sessionStore.markSynced(rev, savedName);
    }
    this.deps.host.onStateOrMetaChanged();
    this.deps.host.onToast(
      snap.fileHandle ? `${directVerb} ${savedName}` : `Downloaded export of ${savedName}`,
    );
  }

  private notifyReplayOutcome(
    appliedCount: number,
    failedCommands: readonly { readonly error: string }[],
    fileName: string,
  ): void {
    this.deps.host.onToast(
      failedCommands.length > 0
        ? `Merged ${appliedCount} edit(s); ${failedCommands.length} conflicted (${failedCommands[0].error})`
        : `Merged ${appliedCount} local edit(s) onto updated ${fileName}`,
      failedCommands.length > 0 ? 'error' : 'info',
    );
  }
}
