// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Configurable zero-dependency bank CSV tokenizer, header/delimiter/date-format inference,
 * and exact `Rational` statement parser.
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

export interface InferredCsvPreview {
  readonly delimiter: CsvDelimiter;
  readonly headers: readonly string[];
  readonly sampleRows: ReadonlyArray<readonly string[]>;
  readonly totalRowCount: number;
  readonly profile: CsvImportProfile;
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
  const token = raw.trim().split(/[T\s]/)[0] ?? '';
  if (!token) return null;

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

function detectBestDelimiter(rawText: string): CsvDelimiter {
  const candidates: readonly CsvDelimiter[] = [',', ';', '\t'];
  let best: CsvDelimiter = ',';
  let bestScore = -1;

  for (const delim of candidates) {
    const sample = tokenizeCsvTable(rawText.slice(0, 8192), delim).slice(0, 12);
    if (sample.length === 0) continue;
    const widths = sample.map((r) => r.length).filter((w) => w > 1);
    if (widths.length === 0) continue;
    const modeMap = new Map<number, number>();
    for (const w of widths) modeMap.set(w, (modeMap.get(w) ?? 0) + 1);
    let maxFreq = 0;
    let modeWidth = 0;
    for (const [w, freq] of modeMap) {
      if (freq > maxFreq || (freq === maxFreq && w > modeWidth)) {
        maxFreq = freq;
        modeWidth = w;
      }
    }
    const score = maxFreq * 100 + Math.min(modeWidth, 20);
    if (score > bestScore) {
      bestScore = score;
      best = delim;
    }
  }
  return best;
}

function inferDateFormatFromColumn(
  rows: ReadonlyArray<readonly string[]>,
  col: number,
): CsvDateFormat {
  if (col < 0) return 'auto';
  let sawIso = false;
  let sawDot = false;
  let sawFirstGt12 = false;
  let sawSecondGt12 = false;

  for (const row of rows.slice(0, 50)) {
    const val = (row[col] ?? '').trim().split(/[T\s]/)[0] ?? '';
    if (!val) continue;
    if (/^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}$/.test(val)) {
      sawIso = true;
      continue;
    }
    const m = /^(\d{1,2})([/\-.])(\d{1,2})\2(\d{2,4})$/.exec(val);
    if (!m) continue;
    if (m[2] === '.') sawDot = true;
    const a = Number.parseInt(m[1], 10);
    const b = Number.parseInt(m[3], 10);
    if (a > 12) sawFirstGt12 = true;
    if (b > 12) sawSecondGt12 = true;
  }

  if (sawIso && !sawFirstGt12 && !sawSecondGt12 && !sawDot) return 'YYYY-MM-DD';
  if (sawDot) return 'DD.MM.YYYY';
  if (sawFirstGt12 && !sawSecondGt12) return 'DD/MM/YYYY';
  if (sawSecondGt12 && !sawFirstGt12) return 'MM/DD/YYYY';
  return 'auto';
}

export function inferCsvImportProfile(
  rawText: string,
  forcedDelimiter?: CsvDelimiter,
): InferredCsvPreview {
  const delimiter = forcedDelimiter ?? detectBestDelimiter(rawText);
  const rows = tokenizeCsvTable(rawText, delimiter);
  if (rows.length === 0) {
    return {
      delimiter,
      headers: [],
      sampleRows: [],
      totalRowCount: 0,
      profile: {
        delimiter,
        skipHeaderRows: 1,
        skipFooterRows: 0,
        dateFormat: 'auto',
        amountMode: 'signed',
        invertSign: false,
        dateColumn: 0,
        payeeColumn: 1,
        memoColumn: -1,
        signedAmountColumn: 2,
        inflowColumn: -1,
        outflowColumn: -1,
        numberColumn: -1,
        categoryColumn: -1,
        bankIdColumn: -1,
      },
    };
  }

  // Locate header row within the first 8 rows (skipping optional bank banner rows)
  let headerRowIdx = -1;
  for (let r = 0; r < Math.min(rows.length, 8); r++) {
    const normalized = rows[r].map((c) => c.trim().toLowerCase());
    const hasDateWord = normalized.some((h) => /\bdate\b|posted|datum/.test(h));
    const hasAmtWord = normalized.some((h) =>
      /\bamount\b|\bdebit\b|\bcredit\b|withdrawal|deposit|outflow|inflow|payment|charge/.test(h),
    );
    if (hasDateWord && hasAmtWord && rows[r].length >= 2) {
      headerRowIdx = r;
      break;
    }
  }

  const hasHeader = headerRowIdx >= 0;
  const effectiveHeaderIdx = hasHeader ? headerRowIdx : 0;
  const colCount = Math.max(
    ...rows.slice(effectiveHeaderIdx, effectiveHeaderIdx + 10).map((r) => r.length),
  );
  const headers = hasHeader
    ? Array.from(
        { length: colCount },
        (_, idx) => rows[effectiveHeaderIdx][idx]?.trim() || `Column ${idx + 1}`,
      )
    : Array.from({ length: colCount }, (_, idx) => `Column ${idx + 1}`);

  const skipHeaderRows = hasHeader ? effectiveHeaderIdx + 1 : 0;
  const dataRows = rows.slice(skipHeaderRows);

  const findCol = (rx: RegExp, exclude: readonly number[] = []): number => {
    if (!hasHeader) return -1;
    return headers.findIndex((h, i) => !exclude.includes(i) && rx.test(h.toLowerCase()));
  };

  let dateColumn = findCol(
    /^(?:post(?:ed|ing)?\s*date|transaction\s*date|date|tx\s*date|value\s*date)$/,
  );
  if (dateColumn < 0) dateColumn = findCol(/\bdate\b/);
  if (dateColumn < 0) {
    dateColumn = dataRows[0]?.findIndex((cell) => parseCsvDate(cell, 'auto') !== null) ?? 0;
    if (dateColumn < 0) dateColumn = 0;
  }

  const payeeColumn = findCol(
    /\bpayee\b|\bmerchant\b|\bdescription\b|\bname\b|\bvendor\b|\bcounterparty\b/,
    [dateColumn],
  );
  const memoColumn = findCol(
    /\bmemo\b|\bnote(?:s)?\b|\bdetail(?:s)?\b|\breference\b|\bnarrative\b/,
    [dateColumn, payeeColumn],
  );
  const numberColumn = findCol(/\bcheck(?:\s*(?:no|num|number|#))?\b|\bcheque\b|^number$|^#$/, [
    dateColumn,
    payeeColumn,
    memoColumn,
  ]);
  const categoryColumn = findCol(/\bcategory\b|\baccount\b/, [
    dateColumn,
    payeeColumn,
    memoColumn,
    numberColumn,
  ]);
  const bankIdColumn = findCol(/\bfitid\b|\bbank\s*id\b|\btransaction\s*id\b|^id$/, [
    dateColumn,
    payeeColumn,
    memoColumn,
    numberColumn,
    categoryColumn,
  ]);

  const signedAmountColumn = findCol(
    /^(?:amount|amt|transaction\s*amount|net\s*amount|value)(?:\s*\([^)]*\))?$/,
    [dateColumn, payeeColumn, memoColumn, numberColumn],
  );
  const nonAmountDescriptorRx = /\b(?:type|method|status|card|mode|indicator|account|number|id)\b/;
  const findAmountSplitCol = (rx: RegExp, exclude: readonly number[]): number => {
    if (!hasHeader) return -1;
    return headers.findIndex((h, i) => {
      const lower = h.toLowerCase();
      return !exclude.includes(i) && !nonAmountDescriptorRx.test(lower) && rx.test(lower);
    });
  };
  const rawOutflowCol = findAmountSplitCol(
    /\bdebit(?:s)?\b|\bwithdrawal(?:s)?\b|\boutflow\b|\bpayment(?:s)?\b|\bcharge(?:s)?\b/,
    [dateColumn, payeeColumn, memoColumn, numberColumn, signedAmountColumn],
  );
  const rawInflowCol = findAmountSplitCol(
    /\bcredit(?:s)?\b|\bdeposit(?:s)?\b|\binflow\b|\breceipt(?:s)?\b/,
    [dateColumn, payeeColumn, memoColumn, numberColumn, signedAmountColumn, rawOutflowCol],
  );

  const useSplitAmounts = signedAmountColumn < 0 && rawOutflowCol >= 0 && rawInflowCol >= 0;
  const outflowColumn = useSplitAmounts ? rawOutflowCol : -1;
  const inflowColumn = useSplitAmounts ? rawInflowCol : -1;
  let fallbackSignedCol = signedAmountColumn;
  if (!useSplitAmounts && fallbackSignedCol < 0) {
    fallbackSignedCol = findCol(/\bamount\b/, [dateColumn]);
    if (fallbackSignedCol < 0) {
      fallbackSignedCol =
        dataRows[0]?.findIndex(
          (cell, idx) => idx !== dateColumn && parseStatementAmount(cell) !== null,
        ) ?? Math.min(2, colCount - 1);
      if (fallbackSignedCol < 0) fallbackSignedCol = Math.min(1, colCount - 1);
    }
  }

  let fallbackPayeeCol = payeeColumn;
  if (fallbackPayeeCol < 0 && colCount >= 2) {
    fallbackPayeeCol =
      Array.from({ length: colCount }, (_, i) => i).find(
        (i) =>
          i !== dateColumn && i !== fallbackSignedCol && i !== inflowColumn && i !== outflowColumn,
      ) ?? -1;
  }

  return {
    delimiter,
    headers,
    sampleRows: dataRows.slice(0, 5),
    totalRowCount: dataRows.length,
    profile: {
      delimiter,
      skipHeaderRows,
      skipFooterRows: 0,
      dateFormat: inferDateFormatFromColumn(dataRows, dateColumn),
      amountMode: useSplitAmounts ? 'inflow-outflow' : 'signed',
      invertSign: false,
      dateColumn,
      payeeColumn: fallbackPayeeCol,
      memoColumn,
      signedAmountColumn: fallbackSignedCol >= 0 ? fallbackSignedCol : 0,
      inflowColumn,
      outflowColumn,
      numberColumn,
      categoryColumn,
      bankIdColumn,
    },
  };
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
      const rawIn = profile.inflowColumn >= 0 ? (row[profile.inflowColumn] ?? '').trim() : '';
      const rawOut = profile.outflowColumn >= 0 ? (row[profile.outflowColumn] ?? '').trim() : '';
      if (!rawIn && !rawOut) {
        skippedCount++;
        warnings.push(`Skipped CSV row ${lineNum} (${postDate}): empty inflow and outflow cells.`);
        continue;
      }
      const parsedIn = rawIn ? parseStatementAmount(rawIn) : ZERO_RATIONAL;
      const parsedOut = rawOut ? parseStatementAmount(rawOut) : ZERO_RATIONAL;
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

    const rawPayee = profile.payeeColumn >= 0 ? (row[profile.payeeColumn] ?? '').trim() : '';
    const rawMemo = profile.memoColumn >= 0 ? (row[profile.memoColumn] ?? '').trim() : '';
    const number = profile.numberColumn >= 0 ? (row[profile.numberColumn] ?? '').trim() : '';
    const rawCategoryHint =
      profile.categoryColumn >= 0
        ? (row[profile.categoryColumn] ?? '').trim() || undefined
        : undefined;
    const explicitBankId =
      profile.bankIdColumn >= 0 ? (row[profile.bankIdColumn] ?? '').trim() : '';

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
