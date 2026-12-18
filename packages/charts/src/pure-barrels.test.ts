// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';

describe('@twinentry/charts pure barrel', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('exports TeFinancialChart and axis helpers without registering <te-financial-chart>', async () => {
    const defineSpy = vi.spyOn(customElements, 'define');
    const mod = await import('./index.js');

    expect(mod.TeFinancialChart).toBeTypeOf('function');
    expect(mod.computeNiceAxisBound).toBeTypeOf('function');
    expect(mod.computeNiceAxisScale).toBeTypeOf('function');
    expect(mod.selectAxisLabelIndices).toBeTypeOf('function');

    expect(defineSpy).not.toHaveBeenCalled();
    expect(customElements.get('te-financial-chart')).toBeUndefined();
  });
});
