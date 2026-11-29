// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure chart data types, nice axis-scale computation, compact tick formatting,
 * and X-axis label thinning helpers for `@twinentry/charts`.
 */

export type CartesianChartStyle = 'bar' | 'stacked-bar' | 'line';

export interface ChartSeries {
  readonly key: string;
  readonly label: string;
  readonly values: readonly number[];
  readonly formattedValues: readonly string[];
  readonly color?: string;
}

export interface ChartDatum {
  readonly key: string;
  readonly label: string;
  readonly primary: number;
  readonly secondary?: number;
  readonly net?: number;
  readonly formattedPrimary: string;
  readonly formattedSecondary?: string;
  readonly formattedNet?: string;
}

export interface NiceAxisScale {
  readonly yMin: number;
  readonly yMax: number;
  readonly step: number;
  readonly ticks: readonly number[];
}

export function computeNiceAxisBound(maxAbs: number): number {
  if (!Number.isFinite(maxAbs) || maxAbs <= 0) return 100;
  const exp = Math.floor(Math.log10(maxAbs));
  const base = 10 ** exp;
  const frac = maxAbs / base;
  const niceFrac = frac <= 1.2 ? 1.2 : frac <= 2 ? 2 : frac <= 5 ? 5 : 10;
  return niceFrac * base;
}

export function computeNiceAxisScale(
  rawMin: number,
  rawMax: number,
  targetSteps: number = 5,
): NiceAxisScale {
  const lo = Math.min(0, Number.isFinite(rawMin) ? rawMin : 0);
  const hi = Math.max(0, Number.isFinite(rawMax) ? rawMax : 0);
  const rawSpan = hi - lo;
  if (rawSpan <= 0) {
    return { yMin: 0, yMax: 100, step: 25, ticks: [0, 25, 50, 75, 100] };
  }

  const roughStep = rawSpan / Math.max(2, targetSteps);
  const exp = Math.floor(Math.log10(roughStep));
  const base = 10 ** exp;
  const frac = roughStep / base;
  const step =
    frac <= 1
      ? 1 * base
      : frac <= 2
        ? 2 * base
        : frac <= 2.5
          ? 2.5 * base
          : frac <= 5
            ? 5 * base
            : 10 * base;

  const minSteps = lo < 0 ? Math.floor(lo / step) : 0;
  const maxSteps = hi > 0 ? Math.ceil(hi / step) : 0;
  const yMin = minSteps * step;
  const yMax = maxSteps * step;

  const ticks: number[] = [];
  for (let i = minSteps; i <= maxSteps; i++) {
    ticks.push(i === 0 ? 0 : Number((i * step).toPrecision(12)));
  }

  return { yMin, yMax, step, ticks };
}

export function formatCompactAxisTick(tv: number): string {
  const abs = Math.abs(tv);
  if (abs >= 1_000_000) {
    const m = tv / 1_000_000;
    return `${Number.isInteger(m) ? m.toFixed(0) : m.toFixed(1)}M`;
  }
  if (abs >= 1_000) {
    const k = tv / 1_000;
    return `${Math.abs(k) < 10 && !Number.isInteger(k) ? k.toFixed(1) : k.toFixed(0)}k`;
  }
  if (abs > 0 && abs < 10 && !Number.isInteger(tv)) {
    return String(Number(tv.toFixed(2)));
  }
  return tv.toFixed(0);
}

export function selectAxisLabelIndices(
  totalPoints: number,
  maxLabels: number = 10,
): ReadonlySet<number> {
  const indices = new Set<number>();
  if (totalPoints <= 0) return indices;
  if (totalPoints <= maxLabels) {
    for (let i = 0; i < totalPoints; i++) indices.add(i);
    return indices;
  }
  const stride = Math.ceil(totalPoints / maxLabels);
  for (let i = 0; i < totalPoints; i += stride) {
    indices.add(i);
  }
  const lastAdded = Math.floor((totalPoints - 1) / stride) * stride;
  if (totalPoints - 1 - lastAdded < Math.ceil(stride * 0.55)) {
    indices.delete(lastAdded);
  }
  indices.add(totalPoints - 1);
  return indices;
}

export function buildPolylineSegments(
  coords: ReadonlyArray<{ readonly cx: number; readonly cy: number; readonly val: number }>,
  skipZero: boolean,
): string[] {
  if (!skipZero) {
    return coords.length > 0
      ? [coords.map((pt) => `${pt.cx.toFixed(1)},${pt.cy.toFixed(1)}`).join(' ')]
      : [];
  }
  const segments: string[] = [];
  let cur: string[] = [];
  for (const pt of coords) {
    if (pt.val === 0) {
      if (cur.length > 0) {
        segments.push(cur.join(' '));
        cur = [];
      }
    } else {
      cur.push(`${pt.cx.toFixed(1)},${pt.cy.toFixed(1)}`);
    }
  }
  if (cur.length > 0) segments.push(cur.join(' '));
  return segments;
}
