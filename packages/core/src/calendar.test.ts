// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  addDaysIso,
  addMonthsIso,
  adjustForWeekend,
  advanceScheduleDate,
  daysBetweenIso,
  isValidIsoDate,
} from './calendar.js';

describe('Civil ISO calendar & KMyMoney schedule recurrence rules', () => {
  it('validates leap years and clamps end-of-month recurrence', () => {
    expect(isValidIsoDate('2024-02-29')).toBe(true);
    expect(isValidIsoDate('2025-02-29')).toBe(false);

    // Jan 31 + 1 month -> Feb 28 (2026), and with anchorDay=31 returns to Mar 31 next month
    const feb = addMonthsIso('2026-01-31', 1, 31);
    expect(feb).toBe('2026-02-28');
    expect(advanceScheduleDate(feb, 'monthly', 1, '2026-01-31')).toBe('2026-03-31');
  });

  it('applies weekend move-before and move-after rules accurately', () => {
    // 2026-04-18 is Saturday, 2026-04-19 is Sunday
    expect(adjustForWeekend('2026-04-18', 'move-before')).toBe('2026-04-17');
    expect(adjustForWeekend('2026-04-18', 'move-after')).toBe('2026-04-20');
    expect(adjustForWeekend('2026-04-19', 'move-before')).toBe('2026-04-17');
    expect(adjustForWeekend('2026-04-19', 'move-nothing')).toBe('2026-04-19');
    expect(daysBetweenIso('2026-04-15', addDaysIso('2026-04-15', -3))).toBe(-3);
  });
});
