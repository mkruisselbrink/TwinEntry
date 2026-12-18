// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure target-account resolution, statement account-number matching, and saved vs. inferred
 * CSV profile selection helpers for `<te-statement-import-dialog>`.
 */

import {
  inferCsvImportProfile,
  isCategoryAccountType,
  isStandardRootAccountId,
  parseBankCsvStatement,
  type Account,
  type CsvDelimiter,
  type CsvImportProfile,
  type LedgerState,
} from '@twinentry/core';
import {
  isCsvProfileCompatibleWithColumnCount,
  loadSavedCsvImportProfile,
  type CsvProfileStorage,
} from '../../state/csv-import-profiles.js';

export function matchesStatementAccountNumber(
  acct: Account,
  rawStmtAccountNumber: string,
): boolean {
  if (!acct.number || !rawStmtAccountNumber.trim()) return false;
  const acctDigits = acct.number.replace(/\D/g, '');
  const stmtDigits = rawStmtAccountNumber.replace(/\D/g, '');
  if (acctDigits.length >= 4 && stmtDigits.length >= 4) {
    return (
      acctDigits === stmtDigits ||
      acctDigits.endsWith(stmtDigits) ||
      stmtDigits.endsWith(acctDigits)
    );
  }
  return acct.number.trim().toLowerCase() === rawStmtAccountNumber.trim().toLowerCase();
}

export function resolveValidImportTargetAccountId(
  ledgerState: LedgerState | undefined,
  preferredId: string,
): string {
  const isEligible = (a: Account | undefined): a is Account =>
    Boolean(
      a &&
      !isStandardRootAccountId(a.id) &&
      !a.closed &&
      !isCategoryAccountType(a.type) &&
      a.type !== 'investment' &&
      a.type !== 'stock',
    );

  const preferred = ledgerState?.accounts[preferredId];
  if (isEligible(preferred)) {
    return preferred.id;
  }
  return Object.values(ledgerState?.accounts ?? {}).find(isEligible)?.id ?? '';
}

export function resolveCsvProfileForStatement(
  text: string,
  accountId: string,
  forcedDelimiter?: CsvDelimiter,
  storage?: CsvProfileStorage,
): {
  readonly headers: readonly string[];
  readonly profile: CsvImportProfile;
  readonly hasSavedProfile: boolean;
} {
  const saved = !forcedDelimiter ? loadSavedCsvImportProfile(accountId, storage) : null;
  if (saved) {
    const preview = inferCsvImportProfile(text, saved.delimiter);
    if (isCsvProfileCompatibleWithColumnCount(saved, preview.headers.length)) {
      if (parseBankCsvStatement(text, saved).candidates.length > 0) {
        return { headers: preview.headers, profile: saved, hasSavedProfile: true };
      }
      const inferredCheck = inferCsvImportProfile(text, forcedDelimiter);
      if (parseBankCsvStatement(text, inferredCheck.profile).candidates.length === 0) {
        return { headers: preview.headers, profile: saved, hasSavedProfile: true };
      }
    }
  }
  const inferred = inferCsvImportProfile(text, forcedDelimiter);
  return { headers: inferred.headers, profile: inferred.profile, hasSavedProfile: false };
}
