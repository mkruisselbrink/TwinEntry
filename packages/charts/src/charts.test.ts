// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { nothing, type TemplateResult } from 'lit';
import { describe, expect, it, vi } from 'vitest';
import { describeCartesianSeries, renderCartesianChart } from './render-cartesian.js';
import { renderCategoryBarsChart, renderPieOrRingChart } from './render-categorical.js';
import { renderMultiSeriesChart } from './render-multi-series.js';
import { formatCompactAxisTick, selectAxisLabelIndices, type ChartDatum } from './scale.js';
import { computeNiceAxisBound, computeNiceAxisScale } from './te-financial-chart.js';

/** Recursively flattens a Lit TemplateResult (strings + nested values) into inspectable text. */
function flattenTemplate(node: unknown): string {
  if (node === null || node === undefined || node === nothing) return '';
  if (typeof node === 'string' || typeof node === 'number' || typeof node === 'boolean') {
    return String(node);
  }
  if (typeof node === 'function') return '';
  if (Array.isArray(node)) return node.map(flattenTemplate).join('');
  if (typeof node === 'object' && 'strings' in node && 'values' in node) {
    const tpl = node as TemplateResult;
    let out = '';
    for (let i = 0; i < tpl.strings.length; i++) {
      out += tpl.strings[i];
      if (i < tpl.values.length) {
        out += flattenTemplate(tpl.values[i]);
      }
    }
    return out;
  }
  return '';
}

describe('@twinentry/charts axis scaling & formatting', () => {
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

    // Degenerate zero range falls back to [0..100]
    expect(computeNiceAxisScale(0, 0)).toEqual({
      yMin: 0,
      yMax: 100,
      step: 25,
      ticks: [0, 25, 50, 75, 100],
    });
  });

  it('formats compact axis ticks across millions, thousands, integers, and fractional step < 1 ticks', () => {
    expect(formatCompactAxisTick(1_000_000)).toBe('1M');
    expect(formatCompactAxisTick(-2_500_000)).toBe('-2.5M');
    expect(formatCompactAxisTick(1_500)).toBe('1.5k');
    expect(formatCompactAxisTick(12_000)).toBe('12k');
    expect(formatCompactAxisTick(0)).toBe('0');
    expect(formatCompactAxisTick(42)).toBe('42');
    // Fractional ticks (< 10) preserve up to 2 decimals without trailing zeros
    expect(formatCompactAxisTick(0.25)).toBe('0.25');
    expect(formatCompactAxisTick(0.5)).toBe('0.5');
    expect(formatCompactAxisTick(-2.75)).toBe('-2.75');
    expect(formatCompactAxisTick(9.5)).toBe('9.5');
  });

  it('thins X-axis label indices without crowding the final label', () => {
    expect([...selectAxisLabelIndices(0)]).toEqual([]);
    expect([...selectAxisLabelIndices(4, 10)]).toEqual([0, 1, 2, 3]);
    const thinned = selectAxisLabelIndices(24, 6);
    expect(thinned.has(0)).toBe(true);
    expect(thinned.has(23)).toBe(true);
    expect(thinned.size).toBeLessThanOrEqual(7);
  });
});

describe('@twinentry/charts SVG renderers', () => {
  const sampleSeries: readonly ChartDatum[] = [
    {
      key: '2026-01',
      label: 'Jan',
      primary: 6850,
      secondary: -3100,
      net: 3750,
      formattedPrimary: '$6,850.00',
      formattedSecondary: '-$3,100.00',
      formattedNet: '$3,750.00',
    },
    {
      key: '2026-02',
      label: 'Feb',
      primary: 7100,
      secondary: -2950,
      net: 4150,
      formattedPrimary: '$7,100.00',
      formattedSecondary: '-$2,950.00',
      formattedNet: '$4,150.00',
    },
  ];

  it('renders cartesian empty state, income-expense grouped bars, and net-worth area/line charts', () => {
    const emptyHtml = flattenTemplate(
      renderCartesianChart({
        mode: 'income-expense',
        chartTitle: 'Empty',
        data: [],
        hoveredIndex: -1,
        onHover: vi.fn(),
        onDrilldown: vi.fn(),
        onItemKeyDown: vi.fn(),
      }),
    );
    expect(emptyHtml).toContain('No data in selected date range.');

    const ieHtml = flattenTemplate(
      renderCartesianChart({
        mode: 'income-expense',
        chartTitle: 'Income vs Expenses',
        data: sampleSeries,
        hoveredIndex: 1,
        onHover: vi.fn(),
        onDrilldown: vi.fn(),
        onItemKeyDown: vi.fn(),
      }),
    );
    expect(ieHtml).toContain('<svg viewBox="0 0 760 220"');
    expect(ieHtml).toContain('fill="var(--_te-positive)"');
    expect(ieHtml).toContain('fill="var(--_te-negative)"');
    expect(ieHtml).toContain('<polyline');
    expect(ieHtml).toContain('stroke="var(--_te-accent)"'); // hover crosshair

    const nwHtml = flattenTemplate(
      renderCartesianChart({
        mode: 'net-worth',
        chartTitle: 'Net Worth',
        data: sampleSeries,
        hoveredIndex: -1,
        onHover: vi.fn(),
        onDrilldown: vi.fn(),
        onItemKeyDown: vi.fn(),
      }),
    );
    expect(nwHtml).toContain('<polygon');
    expect(nwHtml).toContain('var(--_te-negative) 38%');
    expect(nwHtml).toContain('<circle');

    // Dense series (> 60 points) suppresses circle dots
    const denseSeries: ChartDatum[] = Array.from({ length: 65 }, (_, i) => ({
      key: `p-${i}`,
      label: `P${i}`,
      primary: 100 + i,
      formattedPrimary: `$${100 + i}`,
    }));
    const denseHtml = flattenTemplate(
      renderCartesianChart({
        mode: 'net-worth',
        chartTitle: 'Dense',
        data: denseSeries,
        hoveredIndex: -1,
        onHover: vi.fn(),
        onDrilldown: vi.fn(),
        onItemKeyDown: vi.fn(),
      }),
    );
    expect(denseHtml).not.toContain('<circle');
  });

  it('renders category bars and pie/ring charts including single-slice semicircular arcs', () => {
    const barsHtml = flattenTemplate(
      renderCategoryBarsChart(
        [
          { key: 'a', label: 'Housing', primary: 2000, formattedPrimary: '$2,000.00' },
          { key: 'b', label: 'Tiny', primary: 1, formattedPrimary: '$1.00' },
        ],
        vi.fn(),
      ),
    );
    expect(barsHtml).toContain('width:100.0%');
    expect(barsHtml).toContain('width:2.0%'); // clamped minimum visual bar width

    // Empty / zero-only pie chart
    const emptyPie = flattenTemplate(
      renderPieOrRingChart({
        chartTitle: 'Empty Pie',
        data: [{ key: 'z', label: 'Zero', primary: 0, formattedPrimary: '$0.00' }],
        isRing: false,
        hoveredIndex: -1,
        onHover: vi.fn(),
        onDrilldown: vi.fn(),
      }),
    );
    expect(emptyPie).toContain('No positive totals in this date range.');

    // Single-slice 100% pie uses 2 outer semicircular arcs without an inner cutout
    const singleSlice: readonly ChartDatum[] = [
      { key: 'only', label: 'Mortgage', primary: 5000, formattedPrimary: '$5,000.00' },
    ];
    const singlePie = flattenTemplate(
      renderPieOrRingChart({
        chartTitle: 'Single Pie',
        data: singleSlice,
        isRing: false,
        hoveredIndex: 0,
        onHover: vi.fn(),
        onDrilldown: vi.fn(),
      }),
    );
    expect(singlePie).toContain('A 96 96 0 1 1 110 206 A 96 96 0 1 1 110 14 Z');
    expect(singlePie).not.toContain('A 52 52 0 1 0');
    expect(singlePie).toContain('pie-legend-row hovered');

    // Single-slice 100% ring uses both outer and inner semicircular arcs (evenodd cutout)
    const singleRing = flattenTemplate(
      renderPieOrRingChart({
        chartTitle: 'Single Ring',
        data: singleSlice,
        isRing: true,
        hoveredIndex: -1,
        onHover: vi.fn(),
        onDrilldown: vi.fn(),
      }),
    );
    expect(singleRing).toContain('A 96 96 0 1 1 110 206 A 96 96 0 1 1 110 14 Z');
    expect(singleRing).toContain('A 52 52 0 1 0 110 162 A 52 52 0 1 0 110 58 Z');
    expect(singleRing).toContain('fill-rule="evenodd"');

    // Multi-slice pie and ring handle largeArc=1 (>50%) and largeArc=0 (<=50%)
    const multiSlices: readonly ChartDatum[] = [
      { key: 'm1', label: 'Major', primary: 750, formattedPrimary: '$750.00' },
      { key: 'm2', label: 'Minor', primary: 250, formattedPrimary: '$250.00' },
    ];
    const multiPie = flattenTemplate(
      renderPieOrRingChart({
        chartTitle: 'Multi Pie',
        data: multiSlices,
        isRing: false,
        hoveredIndex: -1,
        onHover: vi.fn(),
        onDrilldown: vi.fn(),
      }),
    );
    expect(multiPie).toContain('A 96 96 0 1 1');
    expect(multiPie).toContain('A 96 96 0 0 1');

    const multiRing = flattenTemplate(
      renderPieOrRingChart({
        chartTitle: 'Multi Ring',
        data: multiSlices,
        isRing: true,
        hoveredIndex: -1,
        onHover: vi.fn(),
        onDrilldown: vi.fn(),
      }),
    );
    expect(multiRing).toContain('A 52 52 0 1 0');
    expect(multiRing).toContain('A 52 52 0 0 0');
  });

  it('omits 0 counter-bars and negative mirror Net lines on single-sided Expense-only or Income-only charts', () => {
    const expenseOnly: readonly ChartDatum[] = [
      {
        key: '2026-01',
        label: 'Jan',
        primary: 0,
        secondary: 1850,
        net: -1850,
        formattedPrimary: 'In $0.00',
        formattedSecondary: '$1,850.00',
        formattedNet: '-$1,850.00',
      },
      {
        key: '2026-02',
        label: 'Feb',
        primary: 0,
        secondary: 2100,
        net: -2100,
        formattedPrimary: 'In $0.00',
        formattedSecondary: '$2,100.00',
        formattedNet: '-$2,100.00',
      },
    ];
    expect(describeCartesianSeries('income-expense', expenseOnly)).toEqual({
      hasPrimary: false,
      hasSecondary: true,
      showNet: false,
    });
    const expHtml = flattenTemplate(
      renderCartesianChart({
        mode: 'income-expense',
        chartTitle: 'Expenses Only',
        data: expenseOnly,
        hoveredIndex: 0,
        onHover: vi.fn(),
        onDrilldown: vi.fn(),
        onItemKeyDown: vi.fn(),
      }),
    );
    expect(expHtml).toContain('role="group"');
    expect(expHtml).toContain('fill=var(--_te-negative)');
    expect(expHtml).not.toContain('var(--_te-positive)');
    expect(expHtml).not.toContain('<polyline');
    expect(expHtml).not.toContain('-1k');
    expect(expHtml).not.toContain('-2k');

    // Liabilities-only net-worth keeps signed negative debt below 0 without flipping positive
    const liabOnlyHtml = flattenTemplate(
      renderCartesianChart({
        mode: 'net-worth',
        chartTitle: 'Liabilities Only',
        data: [
          {
            key: '2026-01-31',
            label: 'Jan',
            primary: 0,
            secondary: -5000,
            formattedPrimary: '$0.00',
            formattedSecondary: '-$5,000.00',
          },
        ],
        hoveredIndex: -1,
        onHover: vi.fn(),
        onDrilldown: vi.fn(),
        onItemKeyDown: vi.fn(),
      }),
    );
    expect(liabOnlyHtml).toContain('-5k');
    expect(liabOnlyHtml).not.toContain('var(--_te-positive)');
  });

  it('renders multi-series line, stacked-bar, and grouped-bar charts for KMyMoney pivot reports (R000008)', () => {
    const multiLine = flattenTemplate(
      renderMultiSeriesChart({
        chartTitle: 'Main Accounts',
        chartStyle: 'line',
        skipZero: true,
        xKeys: ['2026-01-01', '2026-01-02', '2026-01-03'],
        xLabels: ['Jan 1', 'Jan 2', 'Jan 3'],
        series: [
          {
            key: 'A000001',
            label: 'Checking',
            values: [5200, 5150, 5400],
            formattedValues: ['$5,200', '$5,150', '$5,400'],
          },
          {
            key: 'A000074',
            label: 'Savings',
            values: [12000, 0, 12500],
            formattedValues: ['$12,000', '$0', '$12,500'],
          },
        ],
        hoveredIndex: 1,
        onHover: vi.fn(),
        onDrilldownColumn: vi.fn(),
        onColumnKeyDown: vi.fn(),
      }),
    );
    expect(multiLine).toContain('data-series-key=A000001');
    expect(multiLine).toContain('data-series-key=A000074');
    expect(multiLine).toContain('<polyline');

    const multiStacked = flattenTemplate(
      renderMultiSeriesChart({
        chartTitle: 'Stacked Categories',
        chartStyle: 'stacked-bar',
        xKeys: ['2025', '2026'],
        xLabels: ['2025', '2026'],
        series: [
          {
            key: 'c1',
            label: 'Housing',
            values: [1200, 1400],
            formattedValues: ['$1,200', '$1,400'],
          },
          { key: 'c2', label: 'Dining', values: [400, 350], formattedValues: ['$400', '$350'] },
        ],
        hoveredIndex: -1,
        onHover: vi.fn(),
        onDrilldownColumn: vi.fn(),
        onColumnKeyDown: vi.fn(),
      }),
    );
    expect(multiStacked).toContain('<rect');
  });
});
