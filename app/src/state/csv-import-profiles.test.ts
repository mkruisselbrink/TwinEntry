// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { CsvImportProfile } from '@twinentry/core';
import { describe, expect, it } from 'vitest';
import {
  CSV_PROFILES_STORAGE_KEY,
  clearSavedCsvImportProfile,
  isCsvProfileCompatibleWithColumnCount,
  loadSavedCsvImportProfile,
  saveCsvImportProfile,
} from './csv-import-profiles.js';

describe('Per-account CSV import profile persistence', () => {
  it('saves, loads, sanitizes, and clears per-account profiles using opaque account IDs only', () => {
    const mem = new Map<string, string>();
    const mockStorage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => {
        mem.set(k, v);
      },
    };

    const profileA: CsvImportProfile = {
      delimiter: ';',
      skipHeaderRows: 2,
      skipFooterRows: 1,
      dateFormat: 'DD.MM.YYYY',
      amountMode: 'inflow-outflow',
      invertSign: false,
      dateColumn: 0,
      payeeColumn: 1,
      memoColumn: 2,
      signedAmountColumn: 0,
      inflowColumn: 4,
      outflowColumn: 3,
      numberColumn: -1,
      categoryColumn: 5,
      bankIdColumn: 6,
    };

    saveCsvImportProfile('A000001', profileA, mockStorage);
    expect(loadSavedCsvImportProfile('A000001', mockStorage)).toEqual(profileA);
    expect(loadSavedCsvImportProfile('A000002', mockStorage)).toBeNull();

    // Rejects non-opaque account names containing spaces/PII
    saveCsvImportProfile('Pacific Checking Secret', profileA, mockStorage);
    const rawJson = mem.get(CSV_PROFILES_STORAGE_KEY) ?? '';
    expect(rawJson).not.toContain('Pacific Checking Secret');

    // Sanitizes malformed JSON or out-of-range indices gracefully
    mem.set(
      CSV_PROFILES_STORAGE_KEY,
      JSON.stringify({
        A000003: {
          delimiter: 'INVALID',
          dateFormat: 'UNKNOWN',
          amountMode: 'signed',
          skipHeaderRows: -5,
          dateColumn: 999,
          payeeColumn: 2,
          signedAmountColumn: 3,
        },
        'Unsafe Key': profileA,
      }),
    );
    const sanitized = loadSavedCsvImportProfile('A000003', mockStorage);
    expect(sanitized?.delimiter).toBe(',');
    expect(sanitized?.dateFormat).toBe('auto');
    expect(sanitized?.skipHeaderRows).toBe(1);
    expect(sanitized?.dateColumn).toBe(0);
    expect(sanitized?.payeeColumn).toBe(2);
    expect(sanitized?.signedAmountColumn).toBe(3);

    clearSavedCsvImportProfile('A000003', mockStorage);
    expect(loadSavedCsvImportProfile('A000003', mockStorage)).toBeNull();

    // Column-count compatibility checks optional columns and inflow/outflow requirements
    expect(isCsvProfileCompatibleWithColumnCount(profileA, 7)).toBe(true);
    expect(isCsvProfileCompatibleWithColumnCount(profileA, 4)).toBe(false); // bankIdColumn=6 > maxCol=3
    expect(
      isCsvProfileCompatibleWithColumnCount(
        { ...profileA, amountMode: 'inflow-outflow', inflowColumn: -1, outflowColumn: -1 },
        7,
      ),
    ).toBe(false);
  });
});
