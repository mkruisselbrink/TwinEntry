// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { addDaysIso, addMonthsIso, daysBetweenIso, isValidIsoDate } from './calendar.js';
import { adjustForWeekend, advanceScheduleDate } from './schedules.js';

describe('Civil ISO calendar & KMyMoney schedule recurrence rules', () => {
  it('validates leap years and clamps end-of-month recurrence', () => {
    expect(isValidIsoDate('2024-02-29')).toBe(true);
    expect(isValidIsoDate('2025-02-29')).toBe(false);

    // Jan 31 + 1 month -> Feb 28 (2026), and with anchorDay=31 returns to Mar 31 next month
    const feb = addMonthsIso('2026-01-31', 1, 31);
    expect(feb).toBe('2026-02-28');
    expect(advanceScheduleDate(feb, 'monthly', 1, '2026-01-31')).toBe('2026-03-31');
    expect(advanceScheduleDate('2026-02-28', 'monthly', 1, '2026-02-28', true)).toBe(
      '2026-03-31'
    );
  });

  it('advances every-half-month and every-thirty-days honoring multiplier and anchor day without February drift', () => {
    // Anchor on the 15th: Jan 15 -> Jan 30 -> Feb 15 -> Feb 28 -> Mar 15 (no drift to Mar 13!)
    const d1 = advanceScheduleDate('2026-01-15', 'every-half-month', 1, '2026-01-15')!;
    expect(d1).toBe('2026-01-30');
    const d2 = advanceScheduleDate(d1, 'every-half-month', 1, '2026-01-15')!;
    expect(d2).toBe('2026-02-15');
    const d3 = advanceScheduleDate(d2, 'every-half-month', 1, '2026-01-15')!;
    expect(d3).toBe('2026-02-28');
    const d4 = advanceScheduleDate(d3, 'every-half-month', 1, '2026-01-15')!;
    expect(d4).toBe('2026-03-15');

    // Multiplier = 2 steps two half-months at once
    expect(advanceScheduleDate('2026-01-05', 'every-half-month', 2, '2026-01-05')).toBe(
      '2026-02-05'
    );
    expect(advanceScheduleDate('2026-01-01', 'every-thirty-days', 1)).toBe('2026-01-31');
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
