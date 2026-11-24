// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { computeNiceAxisBound } from './te-financial-chart.js';

describe('@twinentry/charts axis scaling', () => {
  it('computes clean 1.2 / 2 / 5 / 10 axis bounds across magnitudes', () => {
    expect(computeNiceAxisBound(0)).toBe(100);
    expect(computeNiceAxisBound(1850)).toBe(2000);
    expect(computeNiceAxisBound(420_000)).toBe(500_000);
    expect(computeNiceAxisBound(6800)).toBe(10_000);
  });
});
