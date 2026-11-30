// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * CSV delimiter, header row, date format, and column mapping inference (`inferCsvImportProfile`).
 */

import { cleanCsvTextCell, parseCsvDate, tokenizeCsvTable } from './csv.js';
import {
  parseStatementAmount,
  type CsvDateFormat,
  type CsvDelimiter,
  type CsvImportProfile,
} from './types.js';

export interface InferredCsvPreview {
  readonly delimiter: CsvDelimiter;
  readonly headers: readonly string[];
  readonly sampleRows: ReadonlyArray<readonly string[]>;
  readonly totalRowCount: number;
  readonly profile: CsvImportProfile;
}

function normalizeHeaderWords(raw: string): string {
  return raw
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/_/g, ' ')
    .trim()
    .toLowerCase();
}

function detectBestDelimiter(rawText: string): CsvDelimiter {
  const candidates: readonly CsvDelimiter[] = [',', ';', '\t'];
  let best: CsvDelimiter = ',';
  let bestScore = -1;

  for (const delim of candidates) {
    const sample = tokenizeCsvTable(rawText.slice(0, 16384), delim).slice(0, 25);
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
    const val = ((row[col] ?? '').trim().split(/[T\s]/)[0] ?? '').replace(/,+$/, '');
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

function computeEffectiveColumnCount(rows: ReadonlyArray<readonly string[]>): number {
  let maxUsedIdx = -1;
  for (const row of rows) {
    for (let i = row.length - 1; i > maxUsedIdx; i--) {
      if ((row[i] ?? '').trim().length > 0) {
        maxUsedIdx = i;
        break;
      }
    }
  }
  return Math.max(1, maxUsedIdx + 1);
}

function findHeaderRowIndex(rows: ReadonlyArray<readonly string[]>): number {
  const limit = Math.min(rows.length, 25);
  let fallbackTwoColIdx = -1;

  for (let r = 0; r < limit; r++) {
    const nonEmptyCells = rows[r].map((c) => normalizeHeaderWords(c)).filter((c) => c.length > 0);
    if (nonEmptyCells.length < 2) continue;
    const hasLiteralDate = rows[r].some(
      (c) => c.trim().length > 0 && parseCsvDate(c, 'auto') !== null,
    );
    if (hasLiteralDate) continue;

    const hasDateWord = nonEmptyCells.some((h) =>
      /\b(?:date|posted|posting|datum|timestamp)\b|(?:post(?:ed|ing)?|trans(?:action)?|tx|txn|trade|value|booking|entry|eff(?:ective)?)date\b|datum\b/.test(
        h,
      ),
    );
    const hasAmtWord = nonEmptyCells.some((h) =>
      /\b(?:amount|amounts|amt|amts|debit|debits|credit|credits|withdrawal|withdrawals|deposit|deposits|outflow|outflows|inflow|inflows|payment|payments|charge|charges|receipt|receipts|money\s*(?:in|out)|paid\s*(?:in|out))\b|(?:trans(?:action)?|tx|txn|trn|net|gross|total|stmt|statement|debit|credit|withdrawal|deposit|payment|charge)\s*(?:amount|amt)s?\b/.test(
        h,
      ),
    );
    if (hasDateWord && hasAmtWord) {
      if (nonEmptyCells.length >= 3) {
        return r;
      }
      if (fallbackTwoColIdx < 0) {
        fallbackTwoColIdx = r;
      }
    }
  }
  return fallbackTwoColIdx;
}

function looksLikeTimeOrNumericOnly(val: string): boolean {
  if (/^\d{1,2}:\d{2}(?::\d{2})?(?:\s*[ap]m)?$/i.test(val)) return true;
  if (parseCsvDate(val, 'auto') !== null) return true;
  if (parseStatementAmount(val) !== null) return true;
  if (/^[\d\s\-/#.]+$/.test(val)) return true;
  return false;
}

function pickBestFallbackPayeeColumn(
  dataRows: ReadonlyArray<readonly string[]>,
  colCount: number,
  excludedCols: ReadonlySet<number>,
): number {
  let bestCol = -1;
  let bestScore = -1;
  const sample = dataRows.slice(0, 20);

  for (let col = 0; col < colCount; col++) {
    if (excludedCols.has(col)) continue;
    let textCells = 0;
    let nonEmptyCells = 0;
    for (const row of sample) {
      const cleaned = cleanCsvTextCell(row[col]);
      if (!cleaned) continue;
      nonEmptyCells++;
      if (/[a-z]/i.test(cleaned) && !looksLikeTimeOrNumericOnly(cleaned)) {
        textCells++;
      }
    }
    const score = textCells * 10 + (nonEmptyCells > 0 ? 1 : 0);
    if (score > bestScore) {
      bestScore = score;
      bestCol = col;
    }
  }
  return bestCol;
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

  const headerRowIdx = findHeaderRowIndex(rows);
  const hasHeader = headerRowIdx >= 0;
  const effectiveHeaderIdx = hasHeader ? headerRowIdx : 0;
  const colCount = computeEffectiveColumnCount(rows.slice(effectiveHeaderIdx));

  const trimmedRows = rows.map((r) => r.slice(0, colCount));
  const headers = hasHeader
    ? Array.from(
        { length: colCount },
        (_, idx) => trimmedRows[effectiveHeaderIdx][idx]?.trim() || `Column ${idx + 1}`,
      )
    : Array.from({ length: colCount }, (_, idx) => `Column ${idx + 1}`);

  const skipHeaderRows = hasHeader ? effectiveHeaderIdx + 1 : 0;
  const dataRows = trimmedRows.slice(skipHeaderRows);

  const findCol = (rx: RegExp, exclude: readonly number[] = []): number => {
    if (!hasHeader) return -1;
    return headers.findIndex((h, i) => !exclude.includes(i) && rx.test(normalizeHeaderWords(h)));
  };

  // Prefer explicit Posted Date first, then Transaction/Trade/Value Date
  let dateColumn = findCol(/^(?:post(?:ed|ing)?\s*date)$/);
  if (dateColumn < 0) {
    dateColumn = findCol(
      /^(?:trans(?:action)?\s*date|trade\s*date|date|tx\s*date|txn\s*date|value\s*date|booking\s*date)$/,
    );
  }
  if (dateColumn < 0) {
    dateColumn = findCol(
      /\b(?:date|posted|datum)\b|(?:post(?:ed|ing)?|trans(?:action)?|tx|txn|trade|value|booking|entry|eff(?:ective)?)date\b|datum\b/,
    );
  }
  if (dateColumn < 0) {
    const sampleRow = dataRows.find((r) => r.some((cell) => parseCsvDate(cell, 'auto') !== null));
    dateColumn = sampleRow ? sampleRow.findIndex((cell) => parseCsvDate(cell, 'auto') !== null) : 0;
    if (dateColumn < 0) dateColumn = 0;
  }

  const nonPayeeIdRx = /\b(?:code|id|number|num|account|category|bank|card|institution|tag)\b/;
  let payeeColumn = hasHeader
    ? headers.findIndex((h, i) => {
        if (i === dateColumn) return false;
        const w = normalizeHeaderWords(h);
        return (
          !nonPayeeIdRx.test(w) &&
          /\b(?:payee|merchant|description|vendor|counterparty|exit\s*plaza|particulars|narration)\b/.test(
            w,
          )
        );
      })
    : -1;
  if (payeeColumn < 0 && hasHeader) {
    payeeColumn = headers.findIndex((h, i) => {
      if (i === dateColumn) return false;
      const w = normalizeHeaderWords(h);
      return !nonPayeeIdRx.test(w) && /\bname\b/.test(w);
    });
  }
  const memoColumn = findCol(
    /\bmemo\b|\bnote(?:s)?\b|\bdetail(?:s)?\b|\breference\b|\bnarrative\b|\bentry\s*plaza\b/,
    [dateColumn, payeeColumn],
  );
  const numberColumn = findCol(/\bcheck(?:\s*(?:no|num|number|#))?\b|\bcheque\b|^number$|^#$/, [
    dateColumn,
    payeeColumn,
    memoColumn,
  ]);
  let categoryColumn = findCol(/\bcategory\b/, [dateColumn, payeeColumn, memoColumn, numberColumn]);
  if (categoryColumn < 0) {
    categoryColumn = findCol(/^(?:counter\s*account|transfer\s*account|account)$/, [
      dateColumn,
      payeeColumn,
      memoColumn,
      numberColumn,
    ]);
  }
  const bankIdColumn = findCol(/\bfitid\b|\bbank\s*id\b|\btransaction\s*id\b|^id$/, [
    dateColumn,
    payeeColumn,
    memoColumn,
    numberColumn,
    categoryColumn,
  ]);

  const signedAmountColumn = findCol(
    /^(?:amount|amounts|amt|trans(?:action)?\s*(?:amount|amt)|tx\s*(?:amount|amt)|net\s*(?:amount|amt)|value)(?:\s*\([^)]*\))?$/,
    [dateColumn, payeeColumn, memoColumn, numberColumn],
  );
  const nonAmountDescriptorRx = /\b(?:type|method|status|card|mode|indicator|account|number|id)\b/;
  const findAmountSplitCol = (rx: RegExp, exclude: readonly number[]): number => {
    if (!hasHeader) return -1;
    return headers.findIndex((h, i) => {
      const lower = normalizeHeaderWords(h);
      return !exclude.includes(i) && !nonAmountDescriptorRx.test(lower) && rx.test(lower);
    });
  };
  const rawOutflowCol = findAmountSplitCol(
    /\b(?:debit(?:s)?|withdrawal(?:s)?|outflow(?:s)?|payment(?:s)?|charge(?:s)?)(?:\s*(?:amount|amt)s?)?\b|\bmoney\s*out\b|\bpaid\s*out\b/,
    [dateColumn, payeeColumn, memoColumn, numberColumn, signedAmountColumn],
  );
  const rawInflowCol = findAmountSplitCol(
    /\b(?:credit(?:s)?|deposit(?:s)?|inflow(?:s)?|receipt(?:s)?)(?:\s*(?:amount|amt)s?)?\b|\bmoney\s*in\b|\bpaid\s*in\b/,
    [dateColumn, payeeColumn, memoColumn, numberColumn, signedAmountColumn, rawOutflowCol],
  );

  const useSplitAmounts = signedAmountColumn < 0 && rawOutflowCol >= 0 && rawInflowCol >= 0;
  const outflowColumn = useSplitAmounts ? rawOutflowCol : -1;
  const inflowColumn = useSplitAmounts ? rawInflowCol : -1;

  let fallbackSignedCol = signedAmountColumn;
  if (!useSplitAmounts && fallbackSignedCol < 0) {
    fallbackSignedCol = findCol(/amount|\bamt\b/, [dateColumn]);
    if (fallbackSignedCol < 0) {
      const sampleAmtRow = dataRows.find((r) =>
        r.some((cell, idx) => idx !== dateColumn && parseStatementAmount(cell) !== null),
      );
      const detected = sampleAmtRow
        ? sampleAmtRow.findIndex(
            (cell, idx) => idx !== dateColumn && parseStatementAmount(cell) !== null,
          )
        : -1;
      fallbackSignedCol =
        detected >= 0 ? detected : colCount >= 3 ? 2 : Math.min(1, Math.max(0, colCount - 1));
    }
  }

  let fallbackPayeeCol = payeeColumn;
  if (fallbackPayeeCol < 0 && colCount >= 2) {
    const excluded = new Set<number>([
      dateColumn,
      fallbackSignedCol,
      inflowColumn,
      outflowColumn,
      memoColumn,
      numberColumn,
      categoryColumn,
      bankIdColumn,
    ]);
    fallbackPayeeCol = pickBestFallbackPayeeColumn(dataRows, colCount, excluded);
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
