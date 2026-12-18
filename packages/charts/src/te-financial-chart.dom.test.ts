// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { afterEach, describe, expect, it } from 'vitest';
import './define/te-financial-chart.js';
import type { ChartDatum, ChartSeries, TeFinancialChart } from './te-financial-chart.js';

const mounted: HTMLElement[] = [];

afterEach(() => {
  while (mounted.length > 0) {
    mounted.pop()!.remove();
  }
});

const SAMPLE_CARTESIAN: readonly ChartDatum[] = [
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

describe('<te-financial-chart> rendered SVG, legend/HUD, and keyboard drilldown', () => {
  it('renders income-expense bar mode with legend/HUD and emits chart-drilldown on Enter and Space', async () => {
    const chart = document.createElement('te-financial-chart') as TeFinancialChart;
    chart.chartTitle = 'Monthly Cashflow';
    chart.mode = 'income-expense';
    chart.chartStyle = 'bar';
    chart.data = SAMPLE_CARTESIAN;
    document.body.appendChild(chart);
    mounted.push(chart);
    await chart.updateComplete;

    expect(chart.renderRoot.querySelector('.chart-title')?.textContent).toBe('Monthly Cashflow');
    expect(chart.renderRoot.querySelector('.hud-pill')?.textContent).toContain('Feb');
    const legendText = chart.renderRoot.querySelector('.legend')?.textContent ?? '';
    expect(legendText).toContain('Income');
    expect(legendText).toContain('Expense');
    expect(legendText).toContain('Net');

    const targets = chart.renderRoot.querySelectorAll<SVGGElement>('g.hit-target');
    expect(targets.length).toBe(2);

    const drilldowns: Array<{ key: string; label: string }> = [];
    chart.addEventListener('chart-drilldown', (e: Event) => {
      drilldowns.push((e as CustomEvent<{ key: string; label: string }>).detail);
    });

    targets[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    targets[1].dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));

    expect(drilldowns).toEqual([
      { key: '2026-01', label: 'Jan' },
      { key: '2026-02', label: 'Feb' },
    ]);
  });

  it('renders net-worth line mode and multi-series line/stacked-bar modes with series legend & keyboard drilldown', async () => {
    const chart = document.createElement('te-financial-chart') as TeFinancialChart;
    chart.chartTitle = 'Net Worth';
    chart.mode = 'net-worth';
    chart.chartStyle = 'line';
    chart.data = SAMPLE_CARTESIAN;
    document.body.appendChild(chart);
    mounted.push(chart);
    await chart.updateComplete;

    const nwLegend = chart.renderRoot.querySelector('.legend')?.textContent ?? '';
    expect(nwLegend).toContain('Assets');
    expect(nwLegend).toContain('Liabilities');
    expect(nwLegend).toContain('Net Worth');
    expect(chart.renderRoot.querySelectorAll('polyline').length).toBeGreaterThan(0);

    // Switch to multi-series line mode
    const series: readonly ChartSeries[] = [
      {
        key: 'A1',
        label: 'Checking',
        color: '#2563eb',
        values: [5200, 5400],
        formattedValues: ['$5,200', '$5,400'],
      },
      {
        key: 'A2',
        label: 'Savings',
        color: '#10b981',
        values: [12000, 12500],
        formattedValues: ['$12,000', '$12,500'],
      },
    ];
    chart.chartTitle = 'Account Balances';
    chart.mode = 'multi-series';
    chart.chartStyle = 'line';
    chart.xKeys = ['2026-01', '2026-02'];
    chart.xLabels = ['Jan', 'Feb'];
    chart.series = series;
    await chart.updateComplete;

    const svgEl = chart.renderRoot.querySelector('svg[data-testid="multi-series-svg"]');
    expect(svgEl).not.toBeNull();
    expect(chart.renderRoot.querySelector('.hud-pill')?.textContent).toContain('Checking');
    expect(chart.renderRoot.querySelectorAll('.legend-dot').length).toBe(2);

    const drilldowns: Array<{ key: string; label: string }> = [];
    chart.addEventListener('chart-drilldown', (e: Event) => {
      drilldowns.push((e as CustomEvent<{ key: string; label: string }>).detail);
    });

    const cols = chart.renderRoot.querySelectorAll<SVGGElement>('g.hit-target');
    expect(cols.length).toBe(2);
    cols[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(drilldowns).toEqual([{ key: '2026-01', label: 'Jan' }]);
  });

  it('renders category-bars, pie, and ring modes and emits drilldowns on click', async () => {
    const chart = document.createElement('te-financial-chart') as TeFinancialChart;
    chart.chartTitle = 'Spending by Category';
    chart.mode = 'category-bars';
    chart.data = [
      { key: 'cat-1', label: 'Housing', primary: 2000, formattedPrimary: '$2,000.00' },
      { key: 'cat-2', label: 'Food', primary: 600, formattedPrimary: '$600.00' },
    ];
    document.body.appendChild(chart);
    mounted.push(chart);
    await chart.updateComplete;

    const catRows = chart.renderRoot.querySelectorAll<HTMLButtonElement>('.cat-row');
    expect(catRows.length).toBe(2);

    const drilldowns: Array<{ key: string; label: string }> = [];
    chart.addEventListener('chart-drilldown', (e: Event) => {
      drilldowns.push((e as CustomEvent<{ key: string; label: string }>).detail);
    });
    catRows[0].click();
    expect(drilldowns).toEqual([{ key: 'cat-1', label: 'Housing' }]);

    // Donut ('ring') mode renders SVG paths + legend rows
    chart.mode = 'ring';
    await chart.updateComplete;

    expect(chart.renderRoot.querySelector('[data-testid="chart-pie-view"]')).not.toBeNull();
    expect(chart.renderRoot.querySelectorAll('.pie-slice').length).toBe(2);
    const legendRows = chart.renderRoot.querySelectorAll<HTMLButtonElement>('.pie-legend-row');
    expect(legendRows.length).toBe(2);
    legendRows[1].click();
    expect(drilldowns).toEqual([
      { key: 'cat-1', label: 'Housing' },
      { key: 'cat-2', label: 'Food' },
    ]);
  });
});
