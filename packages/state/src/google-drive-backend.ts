// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Zero-DOM Google Drive REST v3 `StorageBackend` implementation (`kind = 'cloud-file'`)
 * with optimistic `headRevisionId` / `md5Checksum` conflict detection, Shared Drives
 * support (`supportsAllDrives=true`), and immutable `backups/` milestone archives.
 */

import type {
  StorageBackend,
  StorageLoadResult,
  StorageRevision,
  StorageSaveOutcome,
} from './storage-backend.js';

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3/files';
const DRIVE_FOLDER_MIME = 'application/vnd.google-apps.folder';
const KMY_MEDIA_MIME = 'application/x-kmymoney';
const DRIVE_FILE_FIELDS = 'id,name,headRevisionId,md5Checksum,modifiedTime,parents,driveId';
const DRIVE_SAVE_FIELDS = 'id,name,headRevisionId,md5Checksum,modifiedTime';

/** Minimal HTTP response interface compatible with `Response` without DOM lib types. */
export interface GoogleDriveResponseLike {
  readonly ok: boolean;
  readonly status: number;
  readonly statusText?: string;
  json(): Promise<unknown>;
  text(): Promise<string>;
  arrayBuffer(): Promise<ArrayBuffer>;
}

/** Minimal HTTP request options compatible with `fetch(url, init)` without DOM lib types. */
export interface GoogleDriveRequestInit {
  readonly method?: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: Uint8Array<ArrayBuffer> | string;
}

/** Injectable `fetch`-compatible function for `GoogleDriveStorageBackend` (`noDomGlobals`-clean). */
export type GoogleDriveFetchLike = (
  input: string,
  init?: GoogleDriveRequestInit,
) => Promise<GoogleDriveResponseLike>;

/** Reference identifying a `.kmy` / `.xml` file stored on Google Drive (My Drive or Shared Drive). */
export interface GoogleDriveFileRef {
  readonly fileId: string;
  readonly fileName: string;
  readonly parentFolderId?: string;
  readonly driveId?: string;
}

/** Constructor options for {@link GoogleDriveStorageBackend}. */
export interface GoogleDriveClientOptions {
  readonly file: GoogleDriveFileRef;
  readonly getAccessToken: () => Promise<string>;
  readonly fetchImpl?: GoogleDriveFetchLike;
  readonly now?: () => Date;
}

/** Result returned when writing an immutable milestone backup into Drive's `backups/` folder. */
export interface GoogleDriveMilestoneSnapshotResult {
  readonly fileId: string;
  readonly fileName: string;
  readonly parentFolderId: string;
  readonly revision: StorageRevision;
}

/** Options for uploading a brand-new `.kmy` / `.xml` file to Google Drive. */
export interface GoogleDriveCreateFileOptions {
  readonly fileName: string;
  readonly bytes: Uint8Array;
  readonly parentFolderId?: string;
  readonly driveId?: string;
  readonly getAccessToken: () => Promise<string>;
  readonly fetchImpl?: GoogleDriveFetchLike;
}

/** Result returned after creating a new ledger file in Google Drive. */
export interface GoogleDriveCreateFileResult {
  readonly fileRef: GoogleDriveFileRef;
  readonly revision: StorageRevision;
}

interface DriveFileMetadataResponse {
  readonly id?: string;
  readonly name?: string;
  readonly headRevisionId?: string;
  readonly md5Checksum?: string;
  readonly modifiedTime?: string;
  readonly parents?: readonly string[];
  readonly driveId?: string;
}

interface DriveFileListResponse {
  readonly files?: readonly DriveFileMetadataResponse[];
}

/** HTTP error thrown internally for non-2xx Google Drive REST responses. */
export class GoogleDriveHttpError extends Error {
  public readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'GoogleDriveHttpError';
    this.status = status;
  }
}

function resolveFetch(fetchImpl?: GoogleDriveFetchLike): GoogleDriveFetchLike {
  if (fetchImpl) {
    return fetchImpl;
  }
  const candidate = Reflect.get(globalThis, 'fetch');
  if (typeof candidate === 'function') {
    return candidate.bind(globalThis) as GoogleDriveFetchLike;
  }
  throw new Error('GoogleDriveStorageBackend requires fetchImpl when global fetch is unavailable.');
}

function escapeDriveQueryLiteral(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function parseModifiedAtMs(modifiedTime: string | undefined): number | undefined {
  if (!modifiedTime) return undefined;
  const parsed = Date.parse(modifiedTime);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function extractStorageRevision(meta: DriveFileMetadataResponse): StorageRevision | null {
  const etag = meta.headRevisionId || meta.md5Checksum || meta.modifiedTime || '';
  if (!etag) return null;
  const modifiedAtMs = parseModifiedAtMs(meta.modifiedTime);
  return modifiedAtMs !== undefined ? { etag, modifiedAtMs } : { etag };
}

function formatTimeHms(date: Date): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${hh}${mm}${ss}`;
}

function splitFileNameParts(fileName: string): { readonly stem: string; readonly ext: string } {
  const dotIndex = fileName.lastIndexOf('.');
  if (dotIndex <= 0) {
    return { stem: fileName, ext: '' };
  }
  return {
    stem: fileName.slice(0, dotIndex),
    ext: fileName.slice(dotIndex),
  };
}

function resolveImmutableSnapshotName(
  desiredName: string,
  existingNames: ReadonlySet<string>,
  nowDate: Date,
): string {
  if (!existingNames.has(desiredName)) {
    return desiredName;
  }
  const { stem, ext } = splitFileNameParts(desiredName);
  const hmsCandidate = `${stem}-${formatTimeHms(nowDate)}${ext}`;
  if (!existingNames.has(hmsCandidate)) {
    return hmsCandidate;
  }
  let counter = 2;
  while (existingNames.has(`${stem}-${formatTimeHms(nowDate)}-(${counter})${ext}`)) {
    counter += 1;
  }
  return `${stem}-${formatTimeHms(nowDate)}-(${counter})${ext}`;
}

function buildMultipartRelatedBody(
  metadata: Record<string, unknown>,
  bytes: Uint8Array,
  mediaMimeType: string,
  boundary: string,
): Uint8Array<ArrayBuffer> {
  const encoder = new TextEncoder();
  const preamble = encoder.encode(
    `--${boundary}\r\n` +
      `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
      `${JSON.stringify(metadata)}\r\n` +
      `--${boundary}\r\n` +
      `Content-Type: ${mediaMimeType}\r\n\r\n`,
  );
  const epilogue = encoder.encode(`\r\n--${boundary}--\r\n`);
  const body = new Uint8Array(preamble.byteLength + bytes.byteLength + epilogue.byteLength);
  body.set(preamble, 0);
  body.set(bytes, preamble.byteLength);
  body.set(epilogue, preamble.byteLength + bytes.byteLength);
  return body;
}

async function readErrorMessage(res: GoogleDriveResponseLike): Promise<string> {
  try {
    const raw = await res.text();
    if (!raw) {
      return `Google Drive API error (${res.status}${res.statusText ? ` ${res.statusText}` : ''})`;
    }
    try {
      const parsed = JSON.parse(raw) as { readonly error?: { readonly message?: string } };
      if (parsed?.error?.message) {
        return `Google Drive API (${res.status}): ${parsed.error.message}`;
      }
    } catch {
      // Fall back to raw text when error body is not JSON
    }
    return `Google Drive API (${res.status}): ${raw}`;
  } catch {
    return `Google Drive API error (${res.status})`;
  }
}

/**
 * Google Drive REST v3 `StorageBackend` supporting direct save, optimistic `headRevisionId`
 * conflict checks, Shared Drives, and immutable `backups/` milestone snapshots.
 */
export class GoogleDriveStorageBackend implements StorageBackend {
  public readonly kind = 'cloud-file' as const;
  public readonly supportsDirectSave = true;

  private readonly getAccessToken: () => Promise<string>;
  private readonly fetchImpl: GoogleDriveFetchLike;
  private readonly now: () => Date;
  private currentFile: GoogleDriveFileRef;

  constructor(options: GoogleDriveClientOptions) {
    this.currentFile = { ...options.file };
    this.getAccessToken = options.getAccessToken;
    this.fetchImpl = resolveFetch(options.fetchImpl);
    this.now = options.now ?? (() => new Date());
  }

  public get displayName(): string {
    return this.currentFile.fileName;
  }

  public get fileRef(): GoogleDriveFileRef {
    return this.currentFile;
  }

  private async authorizedFetch(
    url: string,
    init: GoogleDriveRequestInit = {},
  ): Promise<GoogleDriveResponseLike> {
    const token = await this.getAccessToken();
    const headers: Record<string, string> = {
      ...(init.headers ?? {}),
      Authorization: `Bearer ${token}`,
    };
    const res = await this.fetchImpl(url, { ...init, headers });
    if (!res.ok) {
      throw new GoogleDriveHttpError(res.status, await readErrorMessage(res));
    }
    return res;
  }

  private updateCachedFileMeta(meta: DriveFileMetadataResponse): void {
    const nextParent = meta.parents?.[0] ?? this.currentFile.parentFolderId;
    const nextDriveId = meta.driveId ?? this.currentFile.driveId;
    this.currentFile = {
      fileId: meta.id ?? this.currentFile.fileId,
      fileName: meta.name ?? this.currentFile.fileName,
      ...(nextParent !== undefined ? { parentFolderId: nextParent } : {}),
      ...(nextDriveId !== undefined ? { driveId: nextDriveId } : {}),
    };
  }

  private async fetchFileMetadata(): Promise<DriveFileMetadataResponse> {
    const id = encodeURIComponent(this.currentFile.fileId);
    const url = `${DRIVE_API_BASE}/${id}?fields=${encodeURIComponent(DRIVE_FILE_FIELDS)}&supportsAllDrives=true`;
    const res = await this.authorizedFetch(url, { method: 'GET' });
    const meta = (await res.json()) as DriveFileMetadataResponse;
    this.updateCachedFileMeta(meta);
    return meta;
  }

  /** Fetches Drive file metadata and returns the current revision (`headRevisionId || md5Checksum || modifiedTime`). */
  public async checkRemoteRevision(): Promise<StorageRevision | null> {
    const meta = await this.fetchFileMetadata();
    return extractStorageRevision(meta);
  }

  /** Downloads both metadata and binary `.kmy` content from Google Drive. */
  public async load(): Promise<StorageLoadResult> {
    const meta = await this.fetchFileMetadata();
    const id = encodeURIComponent(this.currentFile.fileId);
    const mediaUrl = `${DRIVE_API_BASE}/${id}?alt=media&supportsAllDrives=true`;
    const mediaRes = await this.authorizedFetch(mediaUrl, { method: 'GET' });
    const buffer = await mediaRes.arrayBuffer();
    const revision = extractStorageRevision(meta) ?? {
      etag: `drive:${this.currentFile.fileId}:${buffer.byteLength}`,
    };
    return {
      fileName: meta.name || this.currentFile.fileName,
      bytes: new Uint8Array(buffer),
      revision,
    };
  }

  /**
   * Uploads updated `.kmy` bytes via Drive multipart `PATCH`.
   * Checks remote revision first when `expectedRevision` is supplied and `forceOverwrite` is false.
   */
  public async save(
    bytes: Uint8Array,
    options: {
      readonly expectedRevision?: StorageRevision;
      readonly forceOverwrite?: boolean;
    } = {},
  ): Promise<StorageSaveOutcome> {
    if (options.expectedRevision && !options.forceOverwrite) {
      try {
        const remoteRevision = await this.checkRemoteRevision();
        if (remoteRevision && remoteRevision.etag !== options.expectedRevision.etag) {
          return {
            ok: false,
            reason: 'conflict',
            message: `"${this.currentFile.fileName}" was updated in Google Drive since it was opened.`,
            remoteRevision,
          };
        }
      } catch (err) {
        return this.mapSaveError(err);
      }
    }

    const boundary = `twinentry_drive_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
    const body = buildMultipartRelatedBody(
      { name: this.currentFile.fileName, mimeType: KMY_MEDIA_MIME },
      bytes,
      KMY_MEDIA_MIME,
      boundary,
    );
    const id = encodeURIComponent(this.currentFile.fileId);
    const url = `${DRIVE_UPLOAD_BASE}/${id}?uploadType=multipart&supportsAllDrives=true&fields=${encodeURIComponent(DRIVE_SAVE_FIELDS)}`;

    try {
      const res = await this.authorizedFetch(url, {
        method: 'PATCH',
        headers: {
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body,
      });
      const meta = (await res.json()) as DriveFileMetadataResponse;
      this.updateCachedFileMeta(meta);
      const revision = extractStorageRevision(meta) ?? {
        etag: `drive:${this.currentFile.fileId}:${bytes.byteLength}`,
      };
      return { ok: true, revision };
    } catch (err) {
      if (err instanceof GoogleDriveHttpError && err.status === 412) {
        const remoteRevision = await this.checkRemoteRevision().catch(() => null);
        return {
          ok: false,
          reason: 'conflict',
          message: err.message,
          ...(remoteRevision ? { remoteRevision } : {}),
        };
      }
      return this.mapSaveError(err);
    }
  }

  private mapSaveError(err: unknown): StorageSaveOutcome {
    if (err instanceof GoogleDriveHttpError) {
      if (err.status === 401 || err.status === 403) {
        return { ok: false, reason: 'permission-denied', message: err.message };
      }
      if (err.status === 412) {
        return { ok: false, reason: 'conflict', message: err.message };
      }
      return { ok: false, reason: 'io-error', message: err.message };
    }
    return {
      ok: false,
      reason: 'io-error',
      message: err instanceof Error ? err.message : String(err),
    };
  }

  private buildListQueryUrl(query: string, fields: string, pageSize?: number): string {
    const params: string[] = [
      `q=${encodeURIComponent(query)}`,
      `fields=${encodeURIComponent(fields)}`,
      'supportsAllDrives=true',
      'includeItemsFromAllDrives=true',
    ];
    if (pageSize !== undefined) {
      params.push(`pageSize=${pageSize}`);
    }
    if (this.currentFile.driveId) {
      params.push('corpora=drive');
      params.push(`driveId=${encodeURIComponent(this.currentFile.driveId)}`);
    }
    return `${DRIVE_API_BASE}?${params.join('&')}`;
  }

  private async ensureBackupsFolder(): Promise<string> {
    const parentId = this.currentFile.parentFolderId ?? 'root';
    const findQuery = [
      `name = 'backups'`,
      `mimeType = '${DRIVE_FOLDER_MIME}'`,
      `'${escapeDriveQueryLiteral(parentId)}' in parents`,
      'trashed = false',
    ].join(' and ');

    const searchRes = await this.authorizedFetch(
      this.buildListQueryUrl(findQuery, 'files(id,name,driveId)', 10),
      { method: 'GET' },
    );
    const list = (await searchRes.json()) as DriveFileListResponse;
    const existingId = list.files?.[0]?.id;
    if (existingId) {
      return existingId;
    }

    const createUrl = `${DRIVE_API_BASE}?supportsAllDrives=true&fields=id,name,driveId`;
    const createRes = await this.authorizedFetch(createUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify({
        name: 'backups',
        mimeType: DRIVE_FOLDER_MIME,
        parents: [parentId],
      }),
    });
    const created = (await createRes.json()) as DriveFileMetadataResponse;
    if (!created.id) {
      throw new Error('Google Drive did not return a folder id when creating backups folder.');
    }
    return created.id;
  }

  /**
   * Saves an immutable milestone `.kmy` backup inside the sibling `backups/` folder.
   * Existing files with the same name are never overwritten; a `-HHMMSS` (and `-(N)` if needed)
   * suffix is appended to guarantee unique archive names.
   */
  public async saveMilestoneSnapshot(
    snapshotFileName: string,
    bytes: Uint8Array,
  ): Promise<GoogleDriveMilestoneSnapshotResult> {
    const backupsFolderId = await this.ensureBackupsFolder();
    const listQuery = `'${escapeDriveQueryLiteral(backupsFolderId)}' in parents and trashed = false`;
    const existingRes = await this.authorizedFetch(
      this.buildListQueryUrl(listQuery, 'files(id,name)', 1000),
      { method: 'GET' },
    );
    const existingList = (await existingRes.json()) as DriveFileListResponse;
    const existingNames = new Set(
      (existingList.files ?? []).map((f) => f.name).filter((n): n is string => Boolean(n)),
    );

    const finalName = resolveImmutableSnapshotName(snapshotFileName, existingNames, this.now());
    const boundary = `twinentry_backup_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
    const body = buildMultipartRelatedBody(
      {
        name: finalName,
        parents: [backupsFolderId],
        mimeType: KMY_MEDIA_MIME,
      },
      bytes,
      KMY_MEDIA_MIME,
      boundary,
    );
    const uploadUrl = `${DRIVE_UPLOAD_BASE}?uploadType=multipart&supportsAllDrives=true&fields=${encodeURIComponent(DRIVE_SAVE_FIELDS)}`;
    const uploadRes = await this.authorizedFetch(uploadUrl, {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    });
    const uploaded = (await uploadRes.json()) as DriveFileMetadataResponse;
    const uploadedId = uploaded.id || `${backupsFolderId}/${finalName}`;
    const revision = extractStorageRevision(uploaded) ?? {
      etag: `drive:${uploadedId}:${bytes.byteLength}`,
    };
    return {
      fileId: uploadedId,
      fileName: uploaded.name || finalName,
      parentFolderId: backupsFolderId,
      revision,
    };
  }
}

/**
 * Uploads a brand-new `.kmy` / `.xml` file to Google Drive (My Drive root or a target folder /
 * Shared Drive folder) via multipart `POST`, returning its durable `GoogleDriveFileRef` and revision.
 */
export async function createGoogleDriveFile(
  options: GoogleDriveCreateFileOptions,
): Promise<GoogleDriveCreateFileResult> {
  const fetchImpl = resolveFetch(options.fetchImpl);
  const token = await options.getAccessToken();
  const normalizedName = options.fileName.trim() || 'Ledger.kmy';
  const boundary = `twinentry_create_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
  const metadata: Record<string, unknown> = {
    name: normalizedName,
    mimeType: KMY_MEDIA_MIME,
    ...(options.parentFolderId ? { parents: [options.parentFolderId] } : {}),
  };
  const body = buildMultipartRelatedBody(metadata, options.bytes, KMY_MEDIA_MIME, boundary);
  const url = `${DRIVE_UPLOAD_BASE}?uploadType=multipart&supportsAllDrives=true&fields=${encodeURIComponent(DRIVE_FILE_FIELDS)}`;
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body,
  });
  if (!res.ok) {
    throw new GoogleDriveHttpError(res.status, await readErrorMessage(res));
  }
  const created = (await res.json()) as DriveFileMetadataResponse;
  if (!created.id) {
    throw new Error('Google Drive did not return a file id when creating the ledger file.');
  }
  const parentFolderId = created.parents?.[0] ?? options.parentFolderId;
  const driveId = created.driveId ?? options.driveId;
  const fileRef: GoogleDriveFileRef = {
    fileId: created.id,
    fileName: created.name || normalizedName,
    ...(parentFolderId !== undefined ? { parentFolderId } : {}),
    ...(driveId !== undefined ? { driveId } : {}),
  };
  const revision = extractStorageRevision(created) ?? {
    etag: `drive:${created.id}:${options.bytes.byteLength}`,
  };
  return { fileRef, revision };
}
