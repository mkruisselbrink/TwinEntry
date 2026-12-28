// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Reconciliation milestone backup coordination:
 * - For Google Drive-backed ledgers, writes an immutable `backups/YYYY-MM-DD-reconciled.kmy`
 *   snapshot via `GoogleDriveStorageBackend.saveMilestoneSnapshot`.
 * - For local/manual ledgers, surfaces a non-blocking 1-click **Download Milestone Backup**
 *   prompt (`<bookSlug>-YYYY-MM-DD-reconciled.kmy`) in `<te-topbar>`.
 */

import type { IsoDate, LedgerState } from '@twinentry/core';
import type { GoogleDriveStorageBackend, PersistedDriveBinding } from '@twinentry/state';
import { encodeKmyBackupBytes, type FilePersistenceHost } from './kmy-session-config.js';

/** Non-blocking prompt shown after finishing reconciliation on a local/manual ledger. */
export interface MilestoneBackupPrompt {
  readonly fileName: string;
  readonly statementDate: IsoDate;
}

/** Builds a filesystem-safe `<bookSlug>-YYYY-MM-DD-reconciled.kmy` backup filename. */
export function buildMilestoneBackupFileName(bookName: string, statementDate: IsoDate): string {
  const stem = bookName.replace(/\.(kmy|xml)$/i, '').trim() || 'ledger';
  const slug =
    stem
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'ledger';
  return `${slug}-${statementDate}-reconciled.kmy`;
}

/** Triggers a non-blocking browser download for a `.kmy` milestone backup archive. */
export function downloadBinaryFile(fileName: string, bytes: Uint8Array): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: 'application/x-kmymoney' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Archives a Drive milestone snapshot into `backups/` or activates a 1-click download prompt. */
export async function finishReconciliationBackup(params: {
  readonly state: LedgerState;
  readonly bookName: string;
  readonly statementDate: IsoDate;
  readonly driveBinding: PersistedDriveBinding | null;
  readonly createBackend: (binding: PersistedDriveBinding) => GoogleDriveStorageBackend;
  readonly setPrompt: (prompt: MilestoneBackupPrompt | null) => void;
  readonly host: FilePersistenceHost;
}): Promise<void> {
  if (params.driveBinding) {
    try {
      const bytes = await encodeKmyBackupBytes(params.state);
      const result = await params
        .createBackend(params.driveBinding)
        .saveMilestoneSnapshot(`${params.statementDate}-reconciled.kmy`, bytes);
      params.host.onToast(`Saved milestone backup backups/${result.fileName}`);
    } catch (err) {
      params.host.onToast(
        `Reconciliation finished, but milestone backup failed: ${err instanceof Error ? err.message : String(err)}`,
        'error',
      );
    }
    return;
  }

  params.setPrompt({
    fileName: buildMilestoneBackupFileName(params.bookName, params.statementDate),
    statementDate: params.statementDate,
  });
  params.host.onStateOrMetaChanged();
}

/** Executes the 1-click download for `prompt` and clears the topbar prompt on success. */
export async function downloadPendingMilestoneBackup(params: {
  readonly prompt: MilestoneBackupPrompt | null;
  readonly state: LedgerState;
  readonly setPrompt: (prompt: MilestoneBackupPrompt | null) => void;
  readonly host: FilePersistenceHost;
}): Promise<void> {
  if (!params.prompt) return;
  const { fileName } = params.prompt;
  try {
    const bytes = await encodeKmyBackupBytes(params.state);
    downloadBinaryFile(fileName, bytes);
    params.setPrompt(null);
    params.host.onStateOrMetaChanged();
    params.host.onToast(`Downloaded milestone backup ${fileName}`);
  } catch (err) {
    params.host.onToast(err instanceof Error ? err.message : String(err), 'error');
  }
}
