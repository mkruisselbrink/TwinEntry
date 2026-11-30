// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Configurable zero-dependency bank CSV tokenizer, civil date parser, placeholder cell
 * normalizer, and exact `Rational` statement parser.
 */

import { isValidIsoDate, type IsoDate } from '../calendar.js';
import {
  ZERO_RATIONAL,
  absRational,
  formatRational,
  negRational,
  subRational,
  type Rational,
} from '../rational.js';
import {
  buildDeterministicStatementBankId,
  parseStatementAmount,
  type CsvDateFormat,
  type CsvDelimiter,
  type CsvImportProfile,
  type ImportedStatementCandidate,
  type ParsedStatementResult,
} from './types.js';

const MONTH_NAME_MAP: Readonly<Record<string, number>> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

export function isCsvPlaceholderCell(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  return /^(?:[-–—]+|n\/?a|none|null)$/i.test(trimmed);
}

export function cleanCsvTextCell(raw: string | undefined): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (!trimmed || isCsvPlaceholderCell(trimmed)) return '';
  return trimmed;
}

export function tokenizeCsvTable(rawText: string, delimiter: CsvDelimiter = ','): string[][] {
  const text = rawText.startsWith('\uFEFF') ? rawText.slice(1) : rawText;
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"' && cell.trim() === '') {
      cell = '';
      inQuotes = true;
    } else if (ch === delimiter) {
      currentRow.push(cell);
      cell = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      currentRow.push(cell);
      cell = '';
      if (currentRow.some((c) => c.trim().length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || currentRow.length > 0) {
    currentRow.push(cell);
    if (currentRow.some((c) => c.trim().length > 0)) {
      rows.push(currentRow);
    }
  }

  return rows;
}

function normalizeYear(twoOrFourDigit: string): string | null {
  if (/^\d{4}$/.test(twoOrFourDigit)) return twoOrFourDigit;
  if (/^\d{2}$/.test(twoOrFourDigit)) {
    const yy = Number.parseInt(twoOrFourDigit, 10);
    return String(yy >= 70 ? 1900 + yy : 2000 + yy);
  }
  return null;
}

function buildCheckedIso(yyyy: string, mm: number, dd: number): IsoDate | null {
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
  const iso = `${yyyy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
  return isValidIsoDate(iso) ? iso : null;
}

export function parseCsvDate(raw: string, format: CsvDateFormat = 'auto'): IsoDate | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Month-name formats (`Jan 15, 2026`, `January 15 2026`, `15-Jan-2026`, `15 Jan 26`)
  const monthFirstMatch =
    /^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{2,4})(?:\s+\d{1,2}:\d{2}.*)?$/.exec(trimmed);
  if (monthFirstMatch) {
    const mm = MONTH_NAME_MAP[monthFirstMatch[1].toLowerCase()];
    const yyyy = normalizeYear(monthFirstMatch[3]);
    if (mm && yyyy) {
      return buildCheckedIso(yyyy, mm, Number.parseInt(monthFirstMatch[2], 10));
    }
  }

  const dayFirstMonthMatch =
    /^(\d{1,2})[\s\-/]([A-Za-z]{3,9})\.?[\s\-/,]+(\d{2,4})(?:\s+\d{1,2}:\d{2}.*)?$/.exec(trimmed);
  if (dayFirstMonthMatch) {
    const mm = MONTH_NAME_MAP[dayFirstMonthMatch[2].toLowerCase()];
    const yyyy = normalizeYear(dayFirstMonthMatch[3]);
    if (mm && yyyy) {
      return buildCheckedIso(yyyy, mm, Number.parseInt(dayFirstMonthMatch[1], 10));
    }
  }

  const token = (trimmed.split(/[T\s]/)[0] ?? '').replace(/,+$/, '');
  if (!token) return null;

  // Compact 8-digit ISO (`20260115`, restricted to 19xx/20xx years so 8-digit IDs do not match)
  if (/^(?:19|20)\d{6}$/.test(token) && (format === 'auto' || format === 'YYYY-MM-DD')) {
    return buildCheckedIso(
      token.slice(0, 4),
      Number.parseInt(token.slice(4, 6), 10),
      Number.parseInt(token.slice(6, 8), 10),
    );
  }

  const isoMatch = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(token);
  if (isoMatch && (format === 'auto' || format === 'YYYY-MM-DD')) {
    return buildCheckedIso(
      isoMatch[1],
      Number.parseInt(isoMatch[2], 10),
      Number.parseInt(isoMatch[3], 10),
    );
  }

  const partsMatch = /^(\d{1,2})([/\-.])(\d{1,2})\2(\d{2,4})$/.exec(token);
  if (!partsMatch) return null;

  const first = Number.parseInt(partsMatch[1], 10);
  const sep = partsMatch[2];
  const second = Number.parseInt(partsMatch[3], 10);
  const yyyy = normalizeYear(partsMatch[4]);
  if (!yyyy) return null;

  if (format === 'MM/DD/YYYY') {
    return buildCheckedIso(yyyy, first, second);
  }
  if (format === 'DD/MM/YYYY' || format === 'DD.MM.YYYY') {
    return buildCheckedIso(yyyy, second, first);
  }

  // `auto`: dotted dates (`15.04.2026`) default day-first; slashed/dashed check >12 disambiguation
  if (sep === '.' || first > 12) {
    return buildCheckedIso(yyyy, second, first);
  }
  return buildCheckedIso(yyyy, first, second);
}

export function parseBankCsvStatement(
  rawText: string,
  profile: CsvImportProfile,
): ParsedStatementResult {
  const rows = tokenizeCsvTable(rawText, profile.delimiter);
  const start = Math.max(0, profile.skipHeaderRows);
  const end = Math.max(start, rows.length - Math.max(0, profile.skipFooterRows));
  const slice = rows.slice(start, end);

  const candidates: ImportedStatementCandidate[] = [];
  const warnings: string[] = [];
  const sameDayAmountCounts = new Map<string, number>();
  let skippedCount = 0;

  for (let i = 0; i < slice.length; i++) {
    const row = slice[i];
    const lineNum = start + i + 1;
    const rawDate = row[profile.dateColumn] ?? '';
    const postDate = parseCsvDate(rawDate, profile.dateFormat);
    if (!postDate) {
      skippedCount++;
      warnings.push(`Skipped CSV row ${lineNum}: invalid date "${rawDate.trim()}".`);
      continue;
    }

    let amount: Rational;
    if (profile.amountMode === 'inflow-outflow') {
      const rawInCell = profile.inflowColumn >= 0 ? (row[profile.inflowColumn] ?? '').trim() : '';
      const rawOutCell =
        profile.outflowColumn >= 0 ? (row[profile.outflowColumn] ?? '').trim() : '';
      const effectiveIn = isCsvPlaceholderCell(rawInCell) ? '' : rawInCell;
      const effectiveOut = isCsvPlaceholderCell(rawOutCell) ? '' : rawOutCell;
      if (!effectiveIn && !effectiveOut) {
        skippedCount++;
        warnings.push(`Skipped CSV row ${lineNum} (${postDate}): empty inflow and outflow cells.`);
        continue;
      }
      const parsedIn = effectiveIn ? parseStatementAmount(effectiveIn) : ZERO_RATIONAL;
      const parsedOut = effectiveOut ? parseStatementAmount(effectiveOut) : ZERO_RATIONAL;
      if (parsedIn === null || parsedOut === null) {
        skippedCount++;
        warnings.push(
          `Skipped CSV row ${lineNum} (${postDate}): unparseable inflow/outflow amount.`,
        );
        continue;
      }
      amount = subRational(absRational(parsedIn), absRational(parsedOut));
    } else {
      const rawSigned = row[profile.signedAmountColumn] ?? '';
      const parsed = parseStatementAmount(rawSigned);
      if (parsed === null) {
        skippedCount++;
        warnings.push(
          `Skipped CSV row ${lineNum} (${postDate}): invalid amount "${rawSigned.trim()}".`,
        );
        continue;
      }
      amount = parsed;
    }

    if (profile.invertSign && amount.num !== 0n) {
      amount = negRational(amount);
    }

    const rawPayee = profile.payeeColumn >= 0 ? cleanCsvTextCell(row[profile.payeeColumn]) : '';
    const rawMemo = profile.memoColumn >= 0 ? cleanCsvTextCell(row[profile.memoColumn]) : '';
    const number = profile.numberColumn >= 0 ? cleanCsvTextCell(row[profile.numberColumn]) : '';
    const rawCategoryHint =
      profile.categoryColumn >= 0
        ? cleanCsvTextCell(row[profile.categoryColumn]) || undefined
        : undefined;
    const explicitBankId =
      profile.bankIdColumn >= 0 ? cleanCsvTextCell(row[profile.bankIdColumn]) : '';

    const seqKey = `${postDate}|${formatRational(amount)}`;
    const nextSeq = (sameDayAmountCounts.get(seqKey) ?? 0) + 1;
    sameDayAmountCounts.set(seqKey, nextSeq);

    const bankId =
      explicitBankId ||
      buildDeterministicStatementBankId(
        'CSV',
        postDate,
        amount,
        nextSeq,
        rawPayee,
        rawMemo,
        number,
      );

    candidates.push({
      index: candidates.length,
      postDate,
      amount,
      rawPayee,
      rawMemo,
      number,
      bankId,
      action: number ? 'check' : amount.num > 0n ? 'deposit' : 'withdrawal',
      rawCategoryHint,
    });
  }

  return {
    format: 'csv',
    candidates,
    skippedCount,
    warnings,
  };
}
