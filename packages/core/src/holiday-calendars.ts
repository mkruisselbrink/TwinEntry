// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure civil-date bank/public holiday calendars (`us-federal`, `uk`, `ca`, `eu-target`)
 * for schedule weekend-and-holiday business-day shifting.
 */

import {
  addDaysIso,
  dayOfWeekIso,
  daysInMonth,
  formatIsoDateParts,
  parseIsoDateParts,
  type IsoDate,
} from './calendar.js';

/** Supported regional bank holiday calendars for schedule date shifting. */
export type HolidayCalendarRegion = 'none' | 'us-federal' | 'uk' | 'ca' | 'eu-target';

/** Canonical list of supported holiday calendar regions with display labels. */
export const HOLIDAY_CALENDAR_REGIONS: ReadonlyArray<{
  readonly id: HolidayCalendarRegion;
  readonly label: string;
}> = Object.freeze([
  { id: 'none', label: 'None (weekends only)' },
  { id: 'us-federal', label: 'United States (Federal)' },
  { id: 'uk', label: 'United Kingdom (England & Wales)' },
  { id: 'ca', label: 'Canada (Federal)' },
  { id: 'eu-target', label: 'Eurozone (ECB TARGET2)' },
]);

function easterSundayIso(year: number): IsoDate {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return formatIsoDateParts({ year, month, day });
}

function isNthWeekdayOfMonth(day: number, dow: number, targetDow: number, n: number): boolean {
  return dow === targetDow && Math.floor((day - 1) / 7) + 1 === n;
}

function isLastWeekdayOfMonth(
  year: number,
  month: number,
  day: number,
  dow: number,
  targetDow: number,
): boolean {
  return dow === targetDow && day + 7 > daysInMonth(year, month);
}

function observedNearestWeekdayIso(year: number, month: number, day: number): IsoDate {
  const actual = formatIsoDateParts({ year, month, day });
  const dow = dayOfWeekIso(actual);
  if (dow === 6) return addDaysIso(actual, -1);
  if (dow === 0) return addDaysIso(actual, 1);
  return actual;
}

function observedNextMondayIso(year: number, month: number, day: number): IsoDate {
  const actual = formatIsoDateParts({ year, month, day });
  const dow = dayOfWeekIso(actual);
  if (dow === 6) return addDaysIso(actual, 2);
  if (dow === 0) return addDaysIso(actual, 1);
  return actual;
}

function christmasAndBoxingObserved(year: number): readonly [IsoDate, IsoDate] {
  const dec25 = formatIsoDateParts({ year, month: 12, day: 25 });
  const dow25 = dayOfWeekIso(dec25);
  if (dow25 === 5) {
    // Dec 25 Friday, Dec 26 Saturday -> Boxing Day observed Monday Dec 28
    return [dec25, formatIsoDateParts({ year, month: 12, day: 28 })];
  }
  if (dow25 === 6) {
    // Dec 25 Saturday, Dec 26 Sunday -> observed Monday Dec 27 & Tuesday Dec 28
    return [
      formatIsoDateParts({ year, month: 12, day: 27 }),
      formatIsoDateParts({ year, month: 12, day: 28 }),
    ];
  }
  if (dow25 === 0) {
    // Dec 25 Sunday, Dec 26 Monday -> Boxing Day Dec 26, Christmas observed Tuesday Dec 27
    return [
      formatIsoDateParts({ year, month: 12, day: 26 }),
      formatIsoDateParts({ year, month: 12, day: 27 }),
    ];
  }
  return [dec25, formatIsoDateParts({ year, month: 12, day: 26 })];
}

function isUsFederalHoliday(iso: IsoDate, year: number, month: number, day: number): boolean {
  const dow = dayOfWeekIso(iso);

  // Fixed holidays (observed Friday if Saturday, Monday if Sunday), including Dec 31 for next Jan 1
  if (
    iso === observedNearestWeekdayIso(year, 1, 1) ||
    iso === observedNearestWeekdayIso(year + 1, 1, 1) ||
    iso === observedNearestWeekdayIso(year, 6, 19) ||
    iso === observedNearestWeekdayIso(year, 7, 4) ||
    iso === observedNearestWeekdayIso(year, 11, 11) ||
    iso === observedNearestWeekdayIso(year, 12, 25)
  ) {
    return true;
  }

  // Floating Monday / Thursday holidays
  if (month === 1 && isNthWeekdayOfMonth(day, dow, 1, 3)) return true; // MLK Day
  if (month === 2 && isNthWeekdayOfMonth(day, dow, 1, 3)) return true; // Presidents Day
  if (month === 5 && isLastWeekdayOfMonth(year, month, day, dow, 1)) return true; // Memorial Day
  if (month === 9 && isNthWeekdayOfMonth(day, dow, 1, 1)) return true; // Labor Day
  if (month === 10 && isNthWeekdayOfMonth(day, dow, 1, 2)) return true; // Columbus Day
  if (month === 11 && isNthWeekdayOfMonth(day, dow, 4, 4)) return true; // Thanksgiving

  return false;
}

function isUkBankHoliday(iso: IsoDate, year: number, month: number, day: number): boolean {
  const dow = dayOfWeekIso(iso);
  if (iso === observedNextMondayIso(year, 1, 1)) return true;

  const easter = easterSundayIso(year);
  if (iso === addDaysIso(easter, -2) || iso === addDaysIso(easter, 1)) return true;

  if (month === 5 && isNthWeekdayOfMonth(day, dow, 1, 1)) return true; // Early May
  if (month === 5 && isLastWeekdayOfMonth(year, month, day, dow, 1)) return true; // Spring
  if (month === 8 && isLastWeekdayOfMonth(year, month, day, dow, 1)) return true; // Summer

  const [xmasObs, boxingObs] = christmasAndBoxingObserved(year);
  return iso === xmasObs || iso === boxingObs;
}

function isCaBankHoliday(iso: IsoDate, year: number, month: number, day: number): boolean {
  const dow = dayOfWeekIso(iso);
  if (iso === observedNextMondayIso(year, 1, 1)) return true;

  const easter = easterSundayIso(year);
  if (iso === addDaysIso(easter, -2)) return true; // Good Friday

  // Victoria Day: Monday on or before May 24
  if (month === 5 && dow === 1 && day >= 18 && day <= 24) return true;

  if (iso === observedNextMondayIso(year, 7, 1)) return true; // Canada Day
  if (month === 9 && isNthWeekdayOfMonth(day, dow, 1, 1)) return true; // Labour Day
  if (month === 10 && isNthWeekdayOfMonth(day, dow, 1, 2)) return true; // Thanksgiving

  const [xmasObs, boxingObs] = christmasAndBoxingObserved(year);
  return iso === xmasObs || iso === boxingObs;
}

function isEuTargetHoliday(iso: IsoDate, year: number, month: number, day: number): boolean {
  if (month === 1 && day === 1) return true;
  if (month === 5 && day === 1) return true;
  if (month === 12 && (day === 25 || day === 26)) return true;

  const easter = easterSundayIso(year);
  return iso === addDaysIso(easter, -2) || iso === addDaysIso(easter, 1);
}

/**
 * Returns `true` when `iso` falls on a recognized bank/public holiday for `region`.
 */
export function isBankHoliday(iso: IsoDate, region: HolidayCalendarRegion): boolean {
  if (region === 'none') return false;
  const parts = parseIsoDateParts(iso);
  if (!parts) return false;

  switch (region) {
    case 'us-federal':
      return isUsFederalHoliday(iso, parts.year, parts.month, parts.day);
    case 'uk':
      return isUkBankHoliday(iso, parts.year, parts.month, parts.day);
    case 'ca':
      return isCaBankHoliday(iso, parts.year, parts.month, parts.day);
    case 'eu-target':
      return isEuTargetHoliday(iso, parts.year, parts.month, parts.day);
  }
}
