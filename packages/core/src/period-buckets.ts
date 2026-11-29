// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure report period-bucketing (`none`, `day`, `week`, `month`, `bimonth`, `quarter`, `year`),
 * fiscal-year alignment, and ledger date-bound helpers.
 */

import {
  addDaysIso,
  addMonthsIso,
  compareIsoDates,
  endOfMonthIso,
  endOfYearIso,
  parseIsoDateParts,
  startOfMonthIso,
  startOfYearIso,
  type IsoDate,
} from './calendar.js';
import type { LedgerState, ReportInterval } from './entities.js';
import { getLedgerIndex } from './index-cache.js';

export interface LedgerDateBounds {
  readonly earliestDate: IsoDate;
  readonly latestDate: IsoDate;
}

export function getLedgerDateBounds(state: LedgerState, fallbackDate: IsoDate): LedgerDateBounds {
  const { sortedTransactions } = getLedgerIndex(state);
  if (sortedTransactions.length === 0) {
    return { earliestDate: fallbackDate, latestDate: fallbackDate };
  }
  const earliestDate = sortedTransactions[0].postDate;
  const lastTxDate = sortedTransactions[sortedTransactions.length - 1].postDate;
  const latestDate = compareIsoDates(lastTxDate, fallbackDate) >= 0 ? lastTxDate : fallbackDate;
  return { earliestDate, latestDate };
}

export function resolveAutoReportInterval(
  startDate: IsoDate,
  endDate: IsoDate,
  reportKind: 'net-worth' | 'income-expense' = 'income-expense',
): ReportInterval {
  const s = parseIsoDateParts(startDate);
  const e = parseIsoDateParts(endDate);
  if (!s || !e) return 'month';
  const totalMonths = (e.year - s.year) * 12 + (e.month - s.month) + 1;
  if (reportKind === 'net-worth') {
    if (totalMonths <= 48) return 'month';
    if (totalMonths <= 144) return 'quarter';
    return 'year';
  }
  if (totalMonths <= 24) return 'month';
  if (totalMonths <= 72) return 'quarter';
  return 'year';
}

export interface PeriodBucket {
  readonly label: string;
  readonly startDate: IsoDate;
  readonly endDate: IsoDate;
}

function formatFiscalYearLabel(startYear: number, fiscalStartMonth: number): string {
  if (fiscalStartMonth === 1) {
    return `${startYear}`;
  }
  const endYearShort = String((startYear + 1) % 100).padStart(2, '0');
  return `FY ${startYear}–${endYearShort}`;
}

export function fiscalYearStartForDate(date: IsoDate, fiscalStartMonth: number = 1): IsoDate {
  const m = Math.min(12, Math.max(1, Math.trunc(fiscalStartMonth) || 1));
  if (m === 1) return startOfYearIso(date);
  const p = parseIsoDateParts(date);
  if (!p) return date;
  const startYear = p.month >= m ? p.year : p.year - 1;
  return `${String(startYear).padStart(4, '0')}-${String(m).padStart(2, '0')}-01`;
}

export function buildPeriodBuckets(
  startDate: IsoDate,
  endDate: IsoDate,
  interval: ReportInterval,
  fiscalStartMonth: number = 1,
): PeriodBucket[] {
  const buckets: PeriodBucket[] = [];
  if (!parseIsoDateParts(startDate) || !parseIsoDateParts(endDate)) return buckets;
  if (compareIsoDates(startDate, endDate) > 0) return buckets;
  if (interval === 'none') {
    const label = startDate === endDate ? startDate : `${startDate} – ${endDate}`;
    return [{ label, startDate, endDate }];
  }
  if (interval === 'day') {
    let cursor = startDate;
    let guard = 0;
    while (compareIsoDates(cursor, endDate) <= 0 && guard++ < 40_000) {
      buckets.push({ label: cursor, startDate: cursor, endDate: cursor });
      cursor = addDaysIso(cursor, 1);
    }
    return buckets;
  }
  if (interval === 'week') {
    let cursor = startDate;
    let guard = 0;
    while (compareIsoDates(cursor, endDate) <= 0 && guard++ < 6_000) {
      const rawEnd = addDaysIso(cursor, 6);
      const clippedEnd = compareIsoDates(rawEnd, endDate) > 0 ? endDate : rawEnd;
      buckets.push({ label: cursor, startDate: cursor, endDate: clippedEnd });
      cursor = addDaysIso(cursor, 7);
    }
    return buckets;
  }

  const fyMonth = Math.min(12, Math.max(1, Math.trunc(fiscalStartMonth) || 1));

  let cursor =
    interval === 'year'
      ? fiscalYearStartForDate(startDate, fyMonth)
      : interval === 'quarter' || interval === 'bimonth'
        ? (() => {
            const step = interval === 'quarter' ? 3 : 2;
            const p = parseIsoDateParts(startDate)!;
            const offsetFromFy = (p.month - fyMonth + 12) % 12;
            const alignedOffset = offsetFromFy - (offsetFromFy % step);
            return addMonthsIso(
              `${String(p.year).padStart(4, '0')}-${String(p.month).padStart(2, '0')}-01`,
              -(offsetFromFy - alignedOffset),
              1,
            );
          })()
        : startOfMonthIso(startDate);

  let guard = 0;
  while (compareIsoDates(cursor, endDate) <= 0 && guard++ < 1200) {
    const p = parseIsoDateParts(cursor)!;
    let bucketEnd: IsoDate;
    let label: string;
    let nextCursor: IsoDate;

    if (interval === 'year') {
      bucketEnd = fyMonth === 1 ? endOfYearIso(cursor) : endOfMonthIso(addMonthsIso(cursor, 11, 1));
      label = formatFiscalYearLabel(p.year, fyMonth);
      nextCursor = addMonthsIso(cursor, 12, 1);
    } else if (interval === 'quarter') {
      bucketEnd = endOfMonthIso(addMonthsIso(cursor, 2, 1));
      if (fyMonth === 1) {
        const q = Math.floor((p.month - 1) / 3) + 1;
        label = `${p.year} Q${q}`;
      } else {
        const fyStart = parseIsoDateParts(fiscalYearStartForDate(cursor, fyMonth))!;
        const fq = Math.floor(((p.month - fyMonth + 12) % 12) / 3) + 1;
        const endShort = String((fyStart.year + 1) % 100).padStart(2, '0');
        label = `FY${String(fyStart.year % 100).padStart(2, '0')}–${endShort} Q${fq}`;
      }
      nextCursor = addMonthsIso(cursor, 3, 1);
    } else if (interval === 'bimonth') {
      bucketEnd = endOfMonthIso(addMonthsIso(cursor, 1, 1));
      const endParts = parseIsoDateParts(bucketEnd)!;
      const startYm = `${p.year}-${String(p.month).padStart(2, '0')}`;
      const endYm =
        endParts.year === p.year
          ? String(endParts.month).padStart(2, '0')
          : `${endParts.year}-${String(endParts.month).padStart(2, '0')}`;
      label = `${startYm}–${endYm}`;
      nextCursor = addMonthsIso(cursor, 2, 1);
    } else {
      bucketEnd = endOfMonthIso(cursor);
      label = `${p.year}-${String(p.month).padStart(2, '0')}`;
      nextCursor = addMonthsIso(cursor, 1, 1);
    }

    const clippedStart = compareIsoDates(cursor, startDate) < 0 ? startDate : cursor;
    const clippedEnd = compareIsoDates(bucketEnd, endDate) > 0 ? endDate : bucketEnd;
    buckets.push({ label, startDate: clippedStart, endDate: clippedEnd });
    cursor = nextCursor;
  }

  return buckets;
}
