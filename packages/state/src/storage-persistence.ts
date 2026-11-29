// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Zero-DOM browser storage persistence helper (`navigator.storage.persist()`) and
 * pure book durability status computation (`computeBookDurabilityStatus`) for `<te-topbar>`.
 */

import type { StorageBackendKind } from './storage-backend.js';

export interface NavigatorStorageManagerLike {
  persisted?(): Promise<boolean>;
  persist?(): Promise<boolean>;
}

export type BrowserStoragePersistenceState = 'persisted' | 'evictable' | 'unsupported';

export type BookDurabilityKind =
  | 'unsaved-direct'
  | 'unexported-manual'
  | 'saved-to-disk'
  | 'synced-remote'
  | 'exported-manual'
  | 'local-browser-only'
  | 'demo-memory';

export interface BookDurabilityStatus {
  readonly kind: BookDurabilityKind;
  readonly label: string;
  readonly tone: 'ok' | 'warn' | 'neutral';
  readonly tooltip: string;
  readonly isUnsavedBadge: boolean;
}

export interface ComputeBookDurabilityParams {
  readonly isDemoSession: boolean;
  readonly backendKind: StorageBackendKind;
  readonly supportsDirectSave: boolean;
  readonly hasUnsavedFileChanges: boolean;
  readonly hasFileRevision: boolean;
  readonly storagePersistence: BrowserStoragePersistenceState;
}

/**
 * Requests persistent browser storage (`navigator.storage.persist()`) so local `IndexedDB`
 * working copies are protected from automatic storage-pressure or 7-day inactivity eviction.
 */
export async function requestPersistentBrowserStorage(
  storageManager?: NavigatorStorageManagerLike | null,
): Promise<BrowserStoragePersistenceState> {
  if (!storageManager) return 'unsupported';
  try {
    if (typeof storageManager.persisted === 'function') {
      const alreadyPersisted = await storageManager.persisted();
      if (alreadyPersisted) return 'persisted';
    }
    if (typeof storageManager.persist === 'function') {
      const granted = await storageManager.persist();
      return granted ? 'persisted' : 'evictable';
    }
    return 'unsupported';
  } catch {
    return 'unsupported';
  }
}

/**
 * Computes the exact topbar durability status badge for the active book so users can always
 * distinguish browser-only working copies (`Local only`) from disk-backed (`Saved to disk`),
 * downloaded/imported (`Exported`), cloud-synced (`Synced`), and dirty (`Unsaved` / `Unexported`) books.
 */
export function computeBookDurabilityStatus(
  params: ComputeBookDurabilityParams,
): BookDurabilityStatus {
  if (params.hasUnsavedFileChanges) {
    if (params.supportsDirectSave) {
      return {
        kind: 'unsaved-direct',
        label: 'Unsaved',
        tone: 'warn',
        tooltip: 'Unsaved changes — press Cmd/Ctrl+S or click Save to write to your .kmy file',
        isUnsavedBadge: true,
      };
    }
    return {
      kind: 'unexported-manual',
      label: 'Unexported',
      tone: 'warn',
      tooltip: 'Changes live in browser storage until you click Export .kmy',
      isUnsavedBadge: true,
    };
  }

  if (params.backendKind === 'local-file-handle') {
    return {
      kind: 'saved-to-disk',
      label: 'Saved to disk',
      tone: 'ok',
      tooltip: 'All changes saved directly to your local .kmy file on disk',
      isUnsavedBadge: false,
    };
  }

  if (params.backendKind === 'cloud-file' || params.backendKind === 'custom-server') {
    return {
      kind: 'synced-remote',
      label: 'Synced',
      tone: 'ok',
      tooltip: 'All changes synced to remote storage',
      isUnsavedBadge: false,
    };
  }

  if (params.hasFileRevision) {
    return {
      kind: 'exported-manual',
      label: 'Exported',
      tone: 'ok',
      tooltip:
        'Matches imported/exported .kmy file; future edits stay in browser storage until exported',
      isUnsavedBadge: false,
    };
  }

  if (params.isDemoSession) {
    return {
      kind: 'demo-memory',
      label: 'Demo',
      tone: 'neutral',
      tooltip: 'In-memory demo book — click Save / Export .kmy to save a local copy',
      isUnsavedBadge: false,
    };
  }

  return {
    kind: 'local-browser-only',
    label: 'Local only',
    tone: 'warn',
    tooltip:
      params.storagePersistence === 'persisted'
        ? 'Stored only in persistent browser storage — click Save / Export .kmy to back up to a file'
        : 'Stored only in browser storage (subject to browser cleanup) — click Save / Export .kmy to back up to a file',
    isUnsavedBadge: false,
  };
}
