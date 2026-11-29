// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Shared types, exact `Rational` amount parser, and deterministic `Split.bankId` helpers
 * for OFX/QFX and configurable CSV bank statement imports.
 */

import type { IsoDate } from '../calendar.js';
import type { SplitAction } from '../entities.js';
import { formatRational, negRational, tryParseRational, type Rational } from '../rational.js';

export type StatementFormat = 'ofx' | 'csv';

export type CsvDelimiter = ',' | ';' | '\t';

export type CsvDateFormat = 'auto' | 'YYYY-MM-DD' | 'MM/DD/YYYY' | 'DD/MM/YYYY' | 'DD.MM.YYYY';

export type CsvAmountMode = 'signed' | 'inflow-outflow';

export interface CsvImportProfile {
  readonly delimiter: CsvDelimiter;
  readonly skipHeaderRows: number;
  readonly skipFooterRows: number;
  readonly dateFormat: CsvDateFormat;
  readonly amountMode: CsvAmountMode;
  readonly invertSign: boolean;
  readonly dateColumn: number;
  readonly payeeColumn: number;
  readonly memoColumn: number;
  readonly signedAmountColumn: number;
  readonly inflowColumn: number;
  readonly outflowColumn: number;
  readonly numberColumn: number;
  readonly categoryColumn: number;
  readonly bankIdColumn: number;
}

export interface ImportedStatementCandidate {
  readonly index: number;
  readonly postDate: IsoDate;
  readonly amount: Rational;
  readonly rawPayee: string;
  readonly rawMemo: string;
  readonly number: string;
  readonly bankId: string;
  readonly action?: SplitAction;
  readonly rawCategoryHint?: string;
}

export interface ParsedStatementResult {
  readonly format: StatementFormat;
  readonly currencyId?: string;
  readonly accountNumber?: string;
  readonly ledgerBalance?: Rational;
  readonly balanceAsOfDate?: IsoDate;
  readonly candidates: readonly ImportedStatementCandidate[];
  readonly skippedCount: number;
  readonly warnings: readonly string[];
}

export type StatementMatchDisposition =
  'new' | 'match-existing' | 'link-transfer' | 'duplicate' | 'skip';

export interface StatementImportRowOverride {
  readonly disposition?: StatementMatchDisposition;
  readonly counterAccountId?: string;
  readonly payeeId?: string;
  readonly newPayeeName?: string;
}

export interface EvaluatedImportRow {
  readonly candidate: ImportedStatementCandidate;
  readonly disposition: StatementMatchDisposition;
  readonly defaultDisposition: Exclude<StatementMatchDisposition, 'skip'>;
  readonly matchedTransactionId?: string;
  readonly matchedSplitId?: string;
  readonly matchedTransferAccountId?: string;
  readonly matchedSummary?: string;
  readonly payeeId?: string;
  readonly newPayeeName?: string;
  readonly payeeMatchKind: 'match-rule' | 'exact-name' | 'new-payee' | 'none';
  readonly counterAccountId: string;
}

export interface StatementImportPlan {
  readonly targetAccountId: string;
  readonly rows: readonly EvaluatedImportRow[];
  readonly duplicateCount: number;
  readonly matchedExistingCount: number;
  readonly linkedTransferCount: number;
  readonly newCount: number;
  readonly skippedCount: number;
}

export function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

export function buildDeterministicStatementBankId(
  prefix: 'OFX' | 'CSV',
  postDate: IsoDate,
  amount: Rational,
  sameDayAmountSeq: number,
  rawPayee: string,
  rawMemo: string,
  number: string,
): string {
  const fingerprint = fnv1aHex(
    `${rawPayee.trim().toLowerCase()}|${rawMemo.trim().toLowerCase()}|${number.trim()}`,
  );
  return `${prefix}:${postDate}:${formatRational(amount)}#${sameDayAmountSeq}:${fingerprint}`;
}

export function normalizeCheckNumber(raw: string | undefined): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^\d+$/.test(trimmed)) {
    return trimmed.replace(/^0+(?=\d)/, '');
  }
  return trimmed.toLowerCase();
}

/**
 * Parses bank/CSV currency strings into exact `Rational` values, supporting accounting
 * parentheses `(1,234.56)`, leading/trailing signs, currency symbols, European decimal commas,
 * and `CR`/`DR` suffixes without floating-point intermediates.
 */
export function parseStatementAmount(raw: string): Rational | null {
  let s = raw.trim();
  if (!s) return null;

  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1).trim();
  }
  if (/\bDR$/i.test(s)) {
    negative = true;
    s = s.replace(/\bDR$/i, '').trim();
  } else if (/\bCR$/i.test(s)) {
    s = s.replace(/\bCR$/i, '').trim();
  }

  // Strip currency symbols and spaces while keeping digits, signs, `,`, `.`, and `/`
  s = s.replace(/[^\d+\-.,/]/g, '');
  if (!s) return null;

  if (s.endsWith('-') && !s.startsWith('-')) {
    negative = !negative;
    s = s.slice(0, -1);
  }
  if (s.startsWith('-')) {
    negative = !negative;
    s = s.slice(1);
  } else if (s.startsWith('+')) {
    s = s.slice(1);
  }

  const parsed = tryParseRational(s);
  if (!parsed) return null;
  return negative && parsed.num > 0n ? negRational(parsed) : parsed;
}
