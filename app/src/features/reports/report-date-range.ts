// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Fiscal-year persistence and saved-report date-range resolution helpers for
 * `<te-reports-view>` and `ReportViewController`.
 */

import {
  fiscalYearStartForDate,
  parseIsoDateParts,
  resolveKmyDateLock,
  resolveReportRangePreset,
  type IsoDate,
  type LedgerDateBounds,
  type LedgerState,
  type ReportRangePresetId,
  type ResolvedReportDateRange,
  type SavedReportConfig,
} from '@twinentry/core';

const FISCAL_MONTH_STORAGE_KEY = 'te:fiscal-start-month';

export const PRESET_TO_DATELOCK: Partial<Record<ReportRangePresetId, string>> = {
  ytd: 'yeartodate',
  'this-month': 'monthtodate',
  'this-quarter': 'currentquarter',
  'last-12m': 'last12months',
  'all-time': 'alldates',
};

export function readInitialFiscalMonth(state?: LedgerState): number {
  const kvpMonth = Number(state?.fileMeta?.kmyMeta?.kvp?.['kmm-fiscal-year-month'] ?? '');
  if (Number.isInteger(kvpMonth) && kvpMonth >= 1 && kvpMonth <= 12) return kvpMonth;
  try {
    const saved = Number(localStorage.getItem(FISCAL_MONTH_STORAGE_KEY) ?? '');
    if (Number.isInteger(saved) && saved >= 1 && saved <= 12) return saved;
  } catch {
    // Ignore storage access errors
  }
  return 1;
}

export function persistFiscalMonth(month: number): void {
  try {
    localStorage.setItem(FISCAL_MONTH_STORAGE_KEY, String(month));
  } catch {
    // Ignore storage errors
  }
}

export function resolveSavedReportDateRange(params: {
  readonly hydrated: SavedReportConfig;
  readonly referenceDate: IsoDate;
  readonly fiscalStartMonth: number;
  readonly bounds: LedgerDateBounds;
}): {
  readonly range: ResolvedReportDateRange;
  readonly dateLock: string | undefined;
  readonly openEndedStart: boolean;
  readonly openEndedEnd: boolean;
} {
  const { hydrated, referenceDate, fiscalStartMonth, bounds } = params;
  const from = hydrated.filter?.dateFrom ?? hydrated.startDate;
  const to = hydrated.filter?.dateTo ?? hydrated.endDate;
  if (from || to) {
    return {
      range: {
        startDate: from ?? bounds.earliestDate,
        endDate: to ?? bounds.latestDate,
        preset: 'custom',
        selectedYearStart: null,
      },
      dateLock: hydrated.dateLock ?? 'userdefined',
      openEndedStart: !from,
      openEndedEnd: !to,
    };
  }
  const locked = hydrated.dateLock
    ? resolveKmyDateLock(hydrated.dateLock, referenceDate, fiscalStartMonth, bounds)
    : null;
  return {
    range: locked ?? resolveReportRangePreset('ytd', referenceDate, fiscalStartMonth, bounds),
    dateLock: hydrated.dateLock,
    openEndedStart: false,
    openEndedEnd: false,
  };
}

export function computeSteppedFiscalYear(params: {
  readonly delta: -1 | 1;
  readonly availableYears: readonly number[];
  readonly selectedYearStart: number | null;
  readonly endDate: IsoDate;
  readonly referenceDate: IsoDate;
  readonly fiscalStartMonth: number;
}): number | null {
  const { delta, availableYears, selectedYearStart, endDate, referenceDate, fiscalStartMonth } =
    params;
  if (availableYears.length === 0) return null;
  const currentRefStart =
    selectedYearStart ??
    parseIsoDateParts(fiscalYearStartForDate(endDate || referenceDate, fiscalStartMonth))?.year ??
    availableYears[0];
  return Math.min(
    availableYears[0],
    Math.max(availableYears[availableYears.length - 1], currentRefStart + delta),
  );
}
