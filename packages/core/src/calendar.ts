// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Timezone-independent ISO-8601 civil date (`YYYY-MM-DD`) arithmetic.
 */

export type IsoDate = string;

export interface CivilDateParts {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month: number): number {
  switch (month) {
    case 2:
      return isLeapYear(year) ? 29 : 28;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    default:
      return 31;
  }
}

export function parseIsoDateParts(iso: IsoDate): CivilDateParts | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12) return null;
  if (day < 1 || day > daysInMonth(year, month)) return null;
  return { year, month, day };
}

export function isValidIsoDate(iso: string): iso is IsoDate {
  return parseIsoDateParts(iso) !== null;
}

export function formatIsoDateParts(parts: CivilDateParts): IsoDate {
  const y = String(parts.year).padStart(4, '0');
  const m = String(parts.month).padStart(2, '0');
  const d = String(parts.day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function todayIsoDate(now: Date = new Date()): IsoDate {
  return formatIsoDateParts({
    year: now.getFullYear(),
    month: now.getMonth() + 1,
    day: now.getDate(),
  });
}

export function compareIsoDates(a: IsoDate, b: IsoDate): -1 | 0 | 1 {
  return a < b ? -1 : a > b ? 1 : 0;
}

function toUtcEpochDays(iso: IsoDate): number {
  const p = parseIsoDateParts(iso);
  if (!p) throw new RangeError(`Invalid ISO date: "${iso}"`);
  return Math.trunc(Date.UTC(p.year, p.month - 1, p.day) / 86_400_000);
}

function fromUtcEpochDays(epochDays: number): IsoDate {
  const dt = new Date(epochDays * 86_400_000);
  return formatIsoDateParts({
    year: dt.getUTCFullYear(),
    month: dt.getUTCMonth() + 1,
    day: dt.getUTCDate(),
  });
}

export function addDaysIso(iso: IsoDate, deltaDays: number): IsoDate {
  return fromUtcEpochDays(toUtcEpochDays(iso) + Math.trunc(deltaDays));
}

export function daysBetweenIso(startIso: IsoDate, endIso: IsoDate): number {
  return toUtcEpochDays(endIso) - toUtcEpochDays(startIso);
}

export function addMonthsIso(
  iso: IsoDate,
  deltaMonths: number,
  anchorDay?: number
): IsoDate {
  const p = parseIsoDateParts(iso);
  if (!p) throw new RangeError(`Invalid ISO date: "${iso}"`);
  const totalMonths = p.year * 12 + (p.month - 1) + Math.trunc(deltaMonths);
  const nextYear = Math.floor(totalMonths / 12);
  const nextMonth = (((totalMonths % 12) + 12) % 12) + 1;
  const desiredDay = anchorDay ?? p.day;
  const clampedDay = Math.min(desiredDay, daysInMonth(nextYear, nextMonth));
  return formatIsoDateParts({ year: nextYear, month: nextMonth, day: clampedDay });
}

export function addYearsIso(iso: IsoDate, deltaYears: number, anchorDay?: number): IsoDate {
  return addMonthsIso(iso, deltaYears * 12, anchorDay);
}

/**
 * Returns `0` (Sunday) through `6` (Saturday).
 */
export function dayOfWeekIso(iso: IsoDate): number {
  const p = parseIsoDateParts(iso);
  if (!p) throw new RangeError(`Invalid ISO date: "${iso}"`);
  return new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay();
}

export function startOfMonthIso(iso: IsoDate): IsoDate {
  const p = parseIsoDateParts(iso);
  if (!p) throw new RangeError(`Invalid ISO date: "${iso}"`);
  return formatIsoDateParts({ year: p.year, month: p.month, day: 1 });
}

export function endOfMonthIso(iso: IsoDate): IsoDate {
  const p = parseIsoDateParts(iso);
  if (!p) throw new RangeError(`Invalid ISO date: "${iso}"`);
  return formatIsoDateParts({
    year: p.year,
    month: p.month,
    day: daysInMonth(p.year, p.month),
  });
}

export function startOfYearIso(iso: IsoDate): IsoDate {
  const p = parseIsoDateParts(iso);
  if (!p) throw new RangeError(`Invalid ISO date: "${iso}"`);
  return formatIsoDateParts({ year: p.year, month: 1, day: 1 });
}

export function endOfYearIso(iso: IsoDate): IsoDate {
  const p = parseIsoDateParts(iso);
  if (!p) throw new RangeError(`Invalid ISO date: "${iso}"`);
  return formatIsoDateParts({ year: p.year, month: 12, day: 31 });
}
