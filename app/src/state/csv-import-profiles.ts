// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Privacy-safe per-account CSV column-mapping profile persistence in `localStorage`
 * (`'twin-entry:csv-profiles:v1'`), storing only opaque `accountId` keys and numeric column
 * indices / delimiter / date-format flags (never account names, payees, or amounts).
 */

import type { CsvAmountMode, CsvDateFormat, CsvDelimiter, CsvImportProfile } from '@twinentry/core';

export const CSV_PROFILES_STORAGE_KEY = 'twin-entry:csv-profiles:v1';

export type CsvProfileStorage = Pick<Storage, 'getItem' | 'setItem'>;

const VALID_DELIMITERS = new Set<CsvDelimiter>([',', ';', '\t']);
const VALID_DATE_FORMATS = new Set<CsvDateFormat>([
  'auto',
  'YYYY-MM-DD',
  'MM/DD/YYYY',
  'DD/MM/YYYY',
  'DD.MM.YYYY',
]);
const VALID_AMOUNT_MODES = new Set<CsvAmountMode>(['signed', 'inflow-outflow']);

function defaultStorage(): CsvProfileStorage | undefined {
  return typeof localStorage !== 'undefined' ? localStorage : undefined;
}

function toSafeColIndex(val: unknown, fallback: number): number {
  return typeof val === 'number' && Number.isInteger(val) && val >= -1 && val < 200
    ? val
    : fallback;
}

function sanitizeStoredProfile(raw: unknown): CsvImportProfile | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const delimiter = VALID_DELIMITERS.has(r.delimiter as CsvDelimiter)
    ? (r.delimiter as CsvDelimiter)
    : ',';
  const dateFormat = VALID_DATE_FORMATS.has(r.dateFormat as CsvDateFormat)
    ? (r.dateFormat as CsvDateFormat)
    : 'auto';
  const amountMode = VALID_AMOUNT_MODES.has(r.amountMode as CsvAmountMode)
    ? (r.amountMode as CsvAmountMode)
    : 'signed';

  return {
    delimiter,
    skipHeaderRows: Math.max(0, toSafeColIndex(r.skipHeaderRows, 1)),
    skipFooterRows: Math.max(0, toSafeColIndex(r.skipFooterRows, 0)),
    dateFormat,
    amountMode,
    invertSign: Boolean(r.invertSign),
    dateColumn: Math.max(0, toSafeColIndex(r.dateColumn, 0)),
    payeeColumn: toSafeColIndex(r.payeeColumn, -1),
    memoColumn: toSafeColIndex(r.memoColumn, -1),
    signedAmountColumn: Math.max(0, toSafeColIndex(r.signedAmountColumn, 0)),
    inflowColumn: toSafeColIndex(r.inflowColumn, -1),
    outflowColumn: toSafeColIndex(r.outflowColumn, -1),
    numberColumn: toSafeColIndex(r.numberColumn, -1),
    categoryColumn: toSafeColIndex(r.categoryColumn, -1),
    bankIdColumn: toSafeColIndex(r.bankIdColumn, -1),
  };
}

function readAllProfiles(
  storage: CsvProfileStorage | undefined = defaultStorage(),
): Record<string, CsvImportProfile> {
  if (!storage) return {};
  try {
    const raw = storage.getItem(CSV_PROFILES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, CsvImportProfile> = {};
    for (const [acctId, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (!/^[A-Za-z0-9:_-]+$/.test(acctId)) continue;
      const clean = sanitizeStoredProfile(val);
      if (clean) out[acctId] = clean;
    }
    return out;
  } catch {
    return {};
  }
}

export function loadSavedCsvImportProfile(
  accountId: string,
  storage: CsvProfileStorage | undefined = defaultStorage(),
): CsvImportProfile | null {
  if (!accountId) return null;
  return readAllProfiles(storage)[accountId] ?? null;
}

export function saveCsvImportProfile(
  accountId: string,
  profile: CsvImportProfile,
  storage: CsvProfileStorage | undefined = defaultStorage(),
): void {
  if (!accountId || !/^[A-Za-z0-9:_-]+$/.test(accountId) || !storage) {
    return;
  }
  try {
    const clean = sanitizeStoredProfile(profile);
    if (!clean) return;
    const all = readAllProfiles(storage);
    all[accountId] = clean;
    storage.setItem(CSV_PROFILES_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function isCsvProfileCompatibleWithColumnCount(
  profile: CsvImportProfile,
  columnCount: number,
): boolean {
  const maxCol = columnCount - 1;
  if (maxCol < 0) return false;
  if (profile.dateColumn < 0 || profile.dateColumn > maxCol) return false;

  const optionalCols = [
    profile.payeeColumn,
    profile.memoColumn,
    profile.numberColumn,
    profile.categoryColumn,
    profile.bankIdColumn,
  ];
  if (optionalCols.some((c) => c < -1 || c > maxCol)) return false;

  if (profile.amountMode === 'signed') {
    return profile.signedAmountColumn >= 0 && profile.signedAmountColumn <= maxCol;
  }
  return (
    (profile.inflowColumn >= 0 || profile.outflowColumn >= 0) &&
    profile.inflowColumn >= -1 &&
    profile.inflowColumn <= maxCol &&
    profile.outflowColumn >= -1 &&
    profile.outflowColumn <= maxCol
  );
}

export function clearSavedCsvImportProfile(
  accountId: string,
  storage: CsvProfileStorage | undefined = defaultStorage(),
): void {
  if (!accountId || !storage) return;
  try {
    const all = readAllProfiles(storage);
    delete all[accountId];
    storage.setItem(CSV_PROFILES_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Ignore storage errors cleanly
  }
}
