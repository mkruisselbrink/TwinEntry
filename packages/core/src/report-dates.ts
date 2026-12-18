// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure report date-range resolution for quick presets, fiscal/calendar year
 * stepping, and all 31 KMyMoney `datelock` presets (`xmlstoragehelper.cpp`).
 */

import {
  addDaysIso,
  addMonthsIso,
  compareIsoDates,
  endOfMonthIso,
  parseIsoDateParts,
  startOfMonthIso,
  type IsoDate,
} from './calendar.js';
import { fiscalYearStartForDate, type LedgerDateBounds } from './period-buckets.js';

export type ReportRangePresetId =
  'this-month' | 'this-quarter' | 'ytd' | 'last-12m' | '3y' | '5y' | 'all-time' | 'year' | 'custom';

export interface ResolvedReportDateRange {
  readonly startDate: IsoDate;
  readonly endDate: IsoDate;
  readonly preset: ReportRangePresetId;
  readonly selectedYearStart: number | null;
}

export function getAvailableFiscalYearStarts(
  bounds: LedgerDateBounds,
  fiscalStartMonth: number,
): number[] {
  const earliestFy = parseIsoDateParts(
    fiscalYearStartForDate(bounds.earliestDate, fiscalStartMonth),
  );
  const latestFy = parseIsoDateParts(fiscalYearStartForDate(bounds.latestDate, fiscalStartMonth));
  const minY = earliestFy?.year ?? 2026;
  const maxY = latestFy?.year ?? minY;
  const years: number[] = [];
  for (let y = maxY; y >= minY; y--) {
    years.push(y);
  }
  return years;
}

export function resolveFiscalOrCalendarYearRange(
  startYear: number,
  fiscalStartMonth: number,
  referenceDate: IsoDate,
): ResolvedReportDateRange {
  const mStr = String(fiscalStartMonth).padStart(2, '0');
  const fyStart = `${String(startYear).padStart(4, '0')}-${mStr}-01`;
  const fyFullEnd = endOfMonthIso(addMonthsIso(fyStart, 11, 1));
  const clippedEnd =
    compareIsoDates(fyStart, referenceDate) <= 0 && compareIsoDates(referenceDate, fyFullEnd) < 0
      ? referenceDate
      : fyFullEnd;

  return {
    startDate: fyStart,
    endDate: clippedEnd,
    preset: 'year',
    selectedYearStart: startYear,
  };
}

export function resolveReportRangePreset(
  preset: Exclude<ReportRangePresetId, 'year' | 'custom'>,
  referenceDate: IsoDate,
  fiscalStartMonth: number,
  bounds: LedgerDateBounds,
): ResolvedReportDateRange {
  switch (preset) {
    case 'this-month':
      return {
        startDate: startOfMonthIso(referenceDate),
        endDate: referenceDate,
        preset,
        selectedYearStart: null,
      };
    case 'this-quarter': {
      const p = parseIsoDateParts(referenceDate)!;
      const offsetFromFy = (p.month - fiscalStartMonth + 12) % 12;
      const qMod = offsetFromFy % 3;
      return {
        startDate: addMonthsIso(startOfMonthIso(referenceDate), -qMod, 1),
        endDate: referenceDate,
        preset,
        selectedYearStart: null,
      };
    }
    case 'ytd':
      return {
        startDate: fiscalYearStartForDate(referenceDate, fiscalStartMonth),
        endDate: referenceDate,
        preset,
        selectedYearStart: null,
      };
    case 'last-12m':
      return {
        startDate: addMonthsIso(startOfMonthIso(referenceDate), -11, 1),
        endDate: referenceDate,
        preset,
        selectedYearStart: null,
      };
    case '3y':
      return {
        startDate: addMonthsIso(startOfMonthIso(referenceDate), -35, 1),
        endDate: referenceDate,
        preset,
        selectedYearStart: null,
      };
    case '5y':
      return {
        startDate: addMonthsIso(startOfMonthIso(referenceDate), -59, 1),
        endDate: referenceDate,
        preset,
        selectedYearStart: null,
      };
    case 'all-time':
      return {
        startDate: bounds.earliestDate,
        endDate: bounds.latestDate,
        preset,
        selectedYearStart: null,
      };
  }
}

function customRange(startDate: IsoDate, endDate: IsoDate): ResolvedReportDateRange {
  return { startDate, endDate, preset: 'custom', selectedYearStart: null };
}

function currentQuarterStart(ref: IsoDate, fiscalStartMonth: number): IsoDate {
  const p = parseIsoDateParts(ref)!;
  const offsetFromFy = (p.month - fiscalStartMonth + 12) % 12;
  const qMod = offsetFromFy % 3;
  return addMonthsIso(startOfMonthIso(ref), -qMod, 1);
}

/**
 * Resolves any KMyMoney `datelock` string (case-insensitive) into a concrete date range.
 * Returns `null` for `'userdefined'` or unknown values.
 */
export function resolveKmyDateLock(
  dateLock: string,
  referenceDate: IsoDate,
  fiscalStartMonth: number,
  bounds: LedgerDateBounds,
): ResolvedReportDateRange | null {
  const lock = dateLock.trim().toLowerCase();
  if (!referenceDate || !lock || lock === 'userdefined') return null;

  switch (lock) {
    case 'alldates':
      return resolveReportRangePreset('all-time', referenceDate, fiscalStartMonth, bounds);
    case 'untiltoday':
      return customRange(bounds.earliestDate, referenceDate);
    case 'yeartodate':
    case 'fiscalyeartodate':
      return resolveReportRangePreset('ytd', referenceDate, fiscalStartMonth, bounds);
    case 'monthtodate':
    case 'fiscalmonthtodate':
      return resolveReportRangePreset('this-month', referenceDate, fiscalStartMonth, bounds);
    case 'currentmonth': {
      const start = startOfMonthIso(referenceDate);
      return customRange(start, endOfMonthIso(start));
    }
    case 'yeartomonth': {
      const fyStart = fiscalYearStartForDate(referenceDate, fiscalStartMonth);
      const prevMonthEnd = endOfMonthIso(addMonthsIso(startOfMonthIso(referenceDate), -1, 1));
      return customRange(
        fyStart,
        compareIsoDates(prevMonthEnd, fyStart) < 0 ? referenceDate : prevMonthEnd,
      );
    }
    case 'currentquarter':
      return resolveReportRangePreset('this-quarter', referenceDate, fiscalStartMonth, bounds);
    case 'lastquarter': {
      const prevQStart = addMonthsIso(currentQuarterStart(referenceDate, fiscalStartMonth), -3, 1);
      return customRange(prevQStart, endOfMonthIso(addMonthsIso(prevQStart, 2, 1)));
    }
    case 'nextquarter': {
      const nextQStart = addMonthsIso(currentQuarterStart(referenceDate, fiscalStartMonth), 3, 1);
      return customRange(nextQStart, endOfMonthIso(addMonthsIso(nextQStart, 2, 1)));
    }
    case 'last12months':
      return resolveReportRangePreset('last-12m', referenceDate, fiscalStartMonth, bounds);
    case 'last11months':
      return customRange(addMonthsIso(startOfMonthIso(referenceDate), -10, 1), referenceDate);
    case 'currentyear': {
      const y = parseIsoDateParts(referenceDate)?.year;
      return y
        ? customRange(`${String(y).padStart(4, '0')}-01-01`, `${String(y).padStart(4, '0')}-12-31`)
        : null;
    }
    case 'lastyear': {
      const y = parseIsoDateParts(referenceDate)?.year;
      return y
        ? customRange(
            `${String(y - 1).padStart(4, '0')}-01-01`,
            `${String(y - 1).padStart(4, '0')}-12-31`,
          )
        : null;
    }
    case 'currentfiscalyear': {
      const fyStart = fiscalYearStartForDate(referenceDate, fiscalStartMonth);
      const fyEnd = endOfMonthIso(addMonthsIso(fyStart, 11, 1));
      return customRange(fyStart, fyEnd);
    }
    case 'lastfiscalyear': {
      const fy = parseIsoDateParts(fiscalYearStartForDate(referenceDate, fiscalStartMonth))?.year;
      return fy ? resolveFiscalOrCalendarYearRange(fy - 1, fiscalStartMonth, referenceDate) : null;
    }
    case 'lastmonth': {
      const prevStart = addMonthsIso(startOfMonthIso(referenceDate), -1, 1);
      return customRange(prevStart, endOfMonthIso(prevStart));
    }
    case 'last7days':
      return customRange(addDaysIso(referenceDate, -7), referenceDate);
    case 'last30days':
      return customRange(addDaysIso(referenceDate, -30), referenceDate);
    case 'last3months':
      return customRange(addMonthsIso(referenceDate, -3), referenceDate);
    case 'last6months':
      return customRange(addMonthsIso(referenceDate, -6), referenceDate);
    case 'next7days':
      return customRange(referenceDate, addDaysIso(referenceDate, 7));
    case 'next30days':
      return customRange(referenceDate, addDaysIso(referenceDate, 30));
    case 'next3months':
      return customRange(referenceDate, addMonthsIso(referenceDate, 3));
    case 'next6months':
      return customRange(referenceDate, addMonthsIso(referenceDate, 6));
    case 'next12months':
      return customRange(referenceDate, addMonthsIso(referenceDate, 12));
    case 'next18months':
      return customRange(referenceDate, addMonthsIso(referenceDate, 18));
    case 'last3tonext3months':
      return customRange(addMonthsIso(referenceDate, -3), addMonthsIso(referenceDate, 3));
    case 'today':
      return customRange(referenceDate, referenceDate);
    default:
      return null;
  }
}
