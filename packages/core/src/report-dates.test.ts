// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  getAvailableFiscalYearStarts,
  resolveFiscalOrCalendarYearRange,
  resolveKmyDateLock,
  resolveReportRangePreset,
} from './report-dates.js';

const BOUNDS = { earliestDate: '2022-03-10', latestDate: '2026-04-15' } as const;
const REF = '2026-04-15';

describe('report-dates', () => {
  it('resolves quick presets and fiscal-year ranges accurately', () => {
    expect(resolveReportRangePreset('ytd', REF, 1, BOUNDS)).toEqual({
      startDate: '2026-01-01',
      endDate: '2026-04-15',
      preset: 'ytd',
      selectedYearStart: null,
    });
    expect(resolveReportRangePreset('ytd', REF, 7, BOUNDS)).toEqual({
      startDate: '2025-07-01',
      endDate: '2026-04-15',
      preset: 'ytd',
      selectedYearStart: null,
    });
    expect(resolveFiscalOrCalendarYearRange(2025, 1, REF)).toEqual({
      startDate: '2025-01-01',
      endDate: '2025-12-31',
      preset: 'year',
      selectedYearStart: 2025,
    });
    expect(getAvailableFiscalYearStarts(BOUNDS, 1)).toEqual([2026, 2025, 2024, 2023, 2022]);
  });

  it('resolves KMyMoney datelock presets including quarters, fiscal years, and relative ranges', () => {
    expect(resolveKmyDateLock('today', REF, 1, BOUNDS)).toMatchObject({
      startDate: '2026-04-15',
      endDate: '2026-04-15',
    });
    expect(resolveKmyDateLock('lastYear', REF, 1, BOUNDS)).toMatchObject({
      startDate: '2025-01-01',
      endDate: '2025-12-31',
    });
    expect(resolveKmyDateLock('lastQuarter', REF, 1, BOUNDS)).toMatchObject({
      startDate: '2026-01-01',
      endDate: '2026-03-31',
    });
    expect(resolveKmyDateLock('currentFiscalYear', REF, 7, BOUNDS)).toMatchObject({
      startDate: '2025-07-01',
      endDate: '2026-06-30',
    });
    // yeartomonth in month 1 of fiscal year must not return an inverted range (startDate > endDate)
    expect(resolveKmyDateLock('yeartomonth', '2026-07-15', 7, BOUNDS)).toMatchObject({
      startDate: '2026-07-01',
      endDate: '2026-07-15',
    });
    expect(resolveKmyDateLock('alldates', REF, 1, BOUNDS)).toMatchObject({
      startDate: '2022-03-10',
      endDate: '2026-04-15',
      preset: 'all-time',
    });
    expect(resolveKmyDateLock('userdefined', REF, 1, BOUNDS)).toBeNull();
  });
});
