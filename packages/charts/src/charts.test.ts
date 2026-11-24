// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { computeNiceAxisBound, computeNiceAxisScale } from './te-financial-chart.js';

describe('@twinentry/charts axis scaling', () => {
  it('computes asymmetric zero-anchored nice axis bounds & ticks without wasting negative space', () => {
    expect(computeNiceAxisBound(0)).toBe(100);
    expect(computeNiceAxisBound(1850)).toBe(2000);
    expect(computeNiceAxisBound(420_000)).toBe(500_000);
    expect(computeNiceAxisBound(6800)).toBe(10_000);

    // Asymmetric Net Worth: +3.41M assets vs -0.69M liabilities -> [-1M .. +4M], NOT [-5M .. +5M]
    const nwScale = computeNiceAxisScale(-693_732, 3_408_915);
    expect(nwScale.yMin).toBe(-1_000_000);
    expect(nwScale.yMax).toBe(4_000_000);
    expect(nwScale.ticks).toEqual([-1_000_000, 0, 1_000_000, 2_000_000, 3_000_000, 4_000_000]);

    // Income/Expense with small negative net dip: -1,250 vs +8,100 -> [-2,000 .. +10,000]
    const ieScale = computeNiceAxisScale(-1_250, 8_100);
    expect(ieScale.yMin).toBe(-2_000);
    expect(ieScale.yMax).toBe(10_000);
    expect(ieScale.ticks).toContain(0);

    // Purely non-negative Income/Expense -> yMin stays 0
    const posScale = computeNiceAxisScale(0, 6_850);
    expect(posScale.yMin).toBe(0);
    expect(posScale.yMax).toBe(8_000);
    expect(posScale.ticks).toEqual([0, 2_000, 4_000, 6_000, 8_000]);
  });
});
