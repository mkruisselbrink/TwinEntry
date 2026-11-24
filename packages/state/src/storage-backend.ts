// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pluggable `StorageBackend` (byte-level `.kmy` file storage with optimistic `etag` revision
 * checks) and `CommandSyncBackend` (event-sourced `ResolvedLedgerCommand` push/pull sync)
 * contracts.
 */

import type { ResolvedLedgerCommand } from '@twinentry/core';

export type StorageBackendKind =
  | 'local-file-handle'
  | 'manual-file'
  | 'cloud-file'
  | 'custom-server';

export interface StorageRevision {
  readonly etag: string;
  readonly modifiedAtMs?: number;
  readonly description?: string;
}

export interface StorageLease {
  readonly leaseId: string;
  readonly holderLabel: string;
  readonly expiresAtMs: number;
}

export interface StorageLoadResult {
  readonly fileName: string;
  readonly bytes: Uint8Array;
  readonly revision: StorageRevision;
}

export type StorageSaveOutcome =
  | { readonly ok: true; readonly revision: StorageRevision }
  | {
      readonly ok: false;
      readonly reason: 'conflict' | 'permission-denied' | 'unsupported' | 'io-error';
      readonly message: string;
      readonly remoteRevision?: StorageRevision;
    };

export interface StorageBackend {
  readonly kind: StorageBackendKind;
  readonly displayName: string;
  readonly supportsDirectSave: boolean;
  load(): Promise<StorageLoadResult>;
  save(
    bytes: Uint8Array,
    options?: {
      readonly expectedRevision?: StorageRevision;
      readonly forceOverwrite?: boolean;
    }
  ): Promise<StorageSaveOutcome>;
  checkRemoteRevision?(): Promise<StorageRevision | null>;
  acquireLease?(holderLabel: string, ttlMs?: number): Promise<StorageLease | null>;
  releaseLease?(leaseId: string): Promise<void>;
}

export interface SyncedCommandEnvelope {
  readonly seq: number;
  readonly command: ResolvedLedgerCommand;
}

export interface CommandPushOutcome {
  readonly ok: boolean;
  readonly headSeq: number;
  readonly conflictRemoteCommands?: readonly SyncedCommandEnvelope[];
}

export interface CommandSyncBackend {
  readonly kind: 'command-sync';
  readonly displayName: string;
  push(
    commands: readonly ResolvedLedgerCommand[],
    baseSeq: number
  ): Promise<CommandPushOutcome>;
  pull(sinceSeq: number): Promise<{
    readonly headSeq: number;
    readonly commands: readonly SyncedCommandEnvelope[];
  }>;
}

export interface FileSystemWritableLike {
  write(data: Uint8Array): Promise<void>;
  close(): Promise<void>;
}

export interface FileSystemFileHandleLike {
  readonly name: string;
  getFile(): Promise<{
    readonly name: string;
    readonly lastModified: number;
    readonly size: number;
    arrayBuffer(): Promise<ArrayBuffer>;
  }>;
  createWritable(): Promise<FileSystemWritableLike>;
  queryPermission?(descriptor: { mode: 'read' | 'readwrite' }): Promise<string>;
  requestPermission?(descriptor: { mode: 'read' | 'readwrite' }): Promise<string>;
}

function buildLocalFileRevision(lastModified: number, size: number): StorageRevision {
  return {
    etag: `mtime:${lastModified}:size:${size}`,
    modifiedAtMs: lastModified,
  };
}

export function supportsFileSystemAccessApi(win: unknown = globalThis): boolean {
  return Boolean(
    win &&
      typeof win === 'object' &&
      'showOpenFilePicker' in win &&
      typeof (win as { showOpenFilePicker?: unknown }).showOpenFilePicker === 'function'
  );
}

export function supportsSaveFilePickerApi(win: unknown = globalThis): boolean {
  return Boolean(
    win &&
      typeof win === 'object' &&
      'showSaveFilePicker' in win &&
      typeof (win as { showSaveFilePicker?: unknown }).showSaveFilePicker === 'function'
  );
}

/**
 * Chromium `FileSystemFileHandle` backend supporting direct `Cmd/Ctrl+S` writes back
 * to a local `.kmy` file while detecting concurrent edits made on disk by desktop KMyMoney.
 */
export class LocalFileHandleBackend implements StorageBackend {
  public readonly kind = 'local-file-handle' as const;
  public readonly supportsDirectSave = true;
  private readonly handle: FileSystemFileHandleLike;

  constructor(handle: FileSystemFileHandleLike) {
    this.handle = handle;
  }

  public get displayName(): string {
    return this.handle.name;
  }

  public get rawHandle(): FileSystemFileHandleLike {
    return this.handle;
  }

  /**
   * Non-prompting permission check safe to call outside user gestures (e.g. background
   * revision checks or page reload handle restoration).
   */
  public async hasPermission(mode: 'read' | 'readwrite'): Promise<boolean> {
    if (typeof this.handle.queryPermission === 'function') {
      const current = await this.handle.queryPermission({ mode });
      return current === 'granted';
    }
    return true;
  }

  /**
   * User-gesture permission check that requests access if not yet granted.
   */
  public async requestAccessPermission(mode: 'read' | 'readwrite'): Promise<boolean> {
    if (await this.hasPermission(mode)) {
      return true;
    }
    if (typeof this.handle.requestPermission === 'function') {
      const requested = await this.handle.requestPermission({ mode });
      return requested === 'granted';
    }
    return false;
  }

  public async checkRemoteRevision(): Promise<StorageRevision | null> {
    try {
      const ok = await this.hasPermission('read');
      if (!ok) return null;
      const file = await this.handle.getFile();
      return buildLocalFileRevision(file.lastModified, file.size);
    } catch {
      return null;
    }
  }

  public async load(): Promise<StorageLoadResult> {
    const ok = await this.requestAccessPermission('read');
    if (!ok) {
      throw new Error(`Read permission denied for ${this.handle.name}`);
    }
    const file = await this.handle.getFile();
    const bytes = new Uint8Array(await file.arrayBuffer());
    return {
      fileName: file.name,
      bytes,
      revision: buildLocalFileRevision(file.lastModified, file.size),
    };
  }

  public async save(
    bytes: Uint8Array,
    options: {
      readonly expectedRevision?: StorageRevision;
      readonly forceOverwrite?: boolean;
    } = {}
  ): Promise<StorageSaveOutcome> {
    const permitted = await this.requestAccessPermission('readwrite');
    if (!permitted) {
      return {
        ok: false,
        reason: 'permission-denied',
        message: `Write permission was not granted for "${this.handle.name}".`,
      };
    }

    if (options.expectedRevision && !options.forceOverwrite) {
      const diskRev = await this.checkRemoteRevision();
      if (diskRev && diskRev.etag !== options.expectedRevision.etag) {
        return {
          ok: false,
          reason: 'conflict',
          message: `"${this.handle.name}" changed on disk (e.g. edited in KMyMoney) since it was opened.`,
          remoteRevision: diskRev,
        };
      }
    }

    try {
      const writable = await this.handle.createWritable();
      await writable.write(bytes);
      await writable.close();
      const updatedFile = await this.handle.getFile();
      return {
        ok: true,
        revision: buildLocalFileRevision(updatedFile.lastModified, updatedFile.size),
      };
    } catch (err) {
      return {
        ok: false,
        reason: 'io-error',
        message: err instanceof Error ? err.message : String(err),
      };
    }
  }
}

/**
 * Fallback backend for Safari/Firefox or imported files without a persistent file handle.
 */
export class ManualFileBackend implements StorageBackend {
  public readonly kind = 'manual-file' as const;
  public readonly supportsDirectSave = false;
  public readonly displayName: string;
  private cachedBytes: Uint8Array;
  private currentRevision: StorageRevision;

  constructor(fileName: string, initialBytes: Uint8Array = new Uint8Array()) {
    this.displayName = fileName;
    this.cachedBytes = initialBytes;
    this.currentRevision = { etag: `manual:${Date.now()}:${initialBytes.byteLength}` };
  }

  public async load(): Promise<StorageLoadResult> {
    return {
      fileName: this.displayName,
      bytes: this.cachedBytes,
      revision: this.currentRevision,
    };
  }

  public async save(bytes: Uint8Array): Promise<StorageSaveOutcome> {
    this.cachedBytes = bytes;
    this.currentRevision = { etag: `manual:${Date.now()}:${bytes.byteLength}` };
    return { ok: true, revision: this.currentRevision };
  }
}
