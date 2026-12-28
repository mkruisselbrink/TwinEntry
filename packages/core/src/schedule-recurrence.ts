// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure schedule recurrence date-stepping (`adjustForWeekend`, `advanceScheduleDate`)
 * and frequency-to-payments-per-year conversion (`paymentsPerYearForFrequency`).
 *
 * Extracted from `schedules.ts` and `loans.ts` to break the runtime circular import
 * between loan amortization and schedule occurrence projection.
 */

import {
  addDaysIso,
  addMonthsIso,
  dayOfWeekIso,
  daysInMonth,
  formatIsoDateParts,
  parseIsoDateParts,
  type IsoDate,
} from './calendar.js';
import type { ScheduleFrequency, WeekendOption } from './entities.js';
import { isBankHoliday, type HolidayCalendarRegion } from './holiday-calendars.js';

const MAX_HOLIDAY_SHIFT_STEPS = 14;

export function adjustForWeekend(
  iso: IsoDate,
  weekendOption: WeekendOption,
  holidayRegion: HolidayCalendarRegion = 'none',
): IsoDate {
  if (weekendOption === 'move-nothing') return iso;

  if (holidayRegion === 'none') {
    const dow = dayOfWeekIso(iso);
    if (dow === 6) {
      return addDaysIso(iso, weekendOption === 'move-before' ? -1 : 2);
    }
    if (dow === 0) {
      return addDaysIso(iso, weekendOption === 'move-before' ? -2 : 1);
    }
    return iso;
  }

  const delta = weekendOption === 'move-before' ? -1 : 1;
  let cursor = iso;
  for (let step = 0; step < MAX_HOLIDAY_SHIFT_STEPS; step++) {
    const dow = dayOfWeekIso(cursor);
    if (dow !== 6 && dow !== 0 && !isBankHoliday(cursor, holidayRegion)) {
      return cursor;
    }
    cursor = addDaysIso(cursor, delta);
  }
  return cursor;
}

function stepSingleHalfMonth(
  currentIso: IsoDate,
  anchorDay: number | undefined,
  lastDayInMonth: boolean,
): IsoDate {
  const p = parseIsoDateParts(currentIso);
  if (!p) throw new RangeError(`Invalid ISO date: "${currentIso}"`);

  const maxDayThisMonth = daysInMonth(p.year, p.month);
  const firstHalfAnchor =
    anchorDay !== undefined
      ? anchorDay <= 15
        ? anchorDay
        : Math.min(15, Math.max(1, anchorDay - 15))
      : undefined;

  if (p.day <= 15) {
    if (p.day === 15 && lastDayInMonth) {
      return formatIsoDateParts({ year: p.year, month: p.month, day: maxDayThisMonth });
    }
    const secondHalfTarget = anchorDay !== undefined && anchorDay > 15 ? anchorDay : p.day + 15;
    return formatIsoDateParts({
      year: p.year,
      month: p.month,
      day: Math.min(secondHalfTarget, maxDayThisMonth),
    });
  }

  const nextMonthTargetDay =
    firstHalfAnchor ?? (lastDayInMonth ? 15 : Math.min(15, Math.max(1, p.day - 15)));
  return addMonthsIso(currentIso, 1, nextMonthTargetDay);
}

export function advanceScheduleDate(
  currentIso: IsoDate,
  occurrence: ScheduleFrequency,
  multiplier: number = 1,
  anchorDateIso?: IsoDate,
  lastDayInMonth: boolean = false,
): IsoDate | null {
  const mult = Math.max(1, Math.trunc(multiplier));
  const anchorParts = anchorDateIso
    ? parseIsoDateParts(anchorDateIso)
    : parseIsoDateParts(currentIso);
  const anchorDay = lastDayInMonth ? 31 : anchorParts?.day;

  switch (occurrence) {
    case 'once':
      return null;
    case 'daily':
      return addDaysIso(currentIso, 1 * mult);
    case 'weekly':
      return addDaysIso(currentIso, 7 * mult);
    case 'every-other-week':
      return addDaysIso(currentIso, 14 * mult);
    case 'every-three-weeks':
      return addDaysIso(currentIso, 21 * mult);
    case 'every-thirty-days':
      return addDaysIso(currentIso, 30 * mult);
    case 'every-four-weeks':
      return addDaysIso(currentIso, 28 * mult);
    case 'every-eight-weeks':
      return addDaysIso(currentIso, 56 * mult);
    case 'every-half-month': {
      let cursor = currentIso;
      for (let i = 0; i < mult; i++) {
        cursor = stepSingleHalfMonth(cursor, anchorDay, lastDayInMonth);
      }
      return cursor;
    }
    case 'monthly':
      return addMonthsIso(currentIso, 1 * mult, anchorDay);
    case 'every-two-months':
      return addMonthsIso(currentIso, 2 * mult, anchorDay);
    case 'every-three-months':
      return addMonthsIso(currentIso, 3 * mult, anchorDay);
    case 'every-four-months':
      return addMonthsIso(currentIso, 4 * mult, anchorDay);
    case 'twice-yearly':
      return addMonthsIso(currentIso, 6 * mult, anchorDay);
    case 'yearly':
      return addMonthsIso(currentIso, 12 * mult, anchorDay);
    case 'every-other-year':
      return addMonthsIso(currentIso, 24 * mult, anchorDay);
  }
}
