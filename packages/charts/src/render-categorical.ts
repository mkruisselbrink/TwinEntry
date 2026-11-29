// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure categorical chart renderers (`category-bars`, `pie`, and `ring`) for `@twinentry/charts`.
 */

import { html, svg, type TemplateResult } from 'lit';
import type { ChartDatum } from './scale.js';

export const CHART_SERIES_PALETTE = [
  '#2563eb',
  '#10b981',
  '#f59e0b',
  '#ef4444',
  '#8b5cf6',
  '#06b6d4',
  '#ec4899',
  '#84cc16',
  '#f97316',
  '#6366f1',
  '#14b8a6',
  '#a855f7',
] as const;

export function renderCategoryBarsChart(
  data: readonly ChartDatum[],
  onDrilldown: (item: ChartDatum) => void,
): TemplateResult {
  const maxVal = Math.max(1, ...data.map((d) => Math.abs(d.primary)));
  return html`
    <div class="cat-list">
      ${data.map((d) => {
        const pct = Math.min(100, Math.max(2, (Math.abs(d.primary) / maxVal) * 100));
        return html`
          <button
            type="button"
            class="cat-row"
            @click=${() => onDrilldown(d)}
            title="Click to inspect transactions for ${d.label}"
          >
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">
              ${d.label}
            </span>
            <span class="cat-track">
              <span class="cat-fill" style="display:block;width:${pct.toFixed(1)}%"></span>
            </span>
            <span class="te-num">${d.formattedPrimary}</span>
          </button>
        `;
      })}
    </div>
  `;
}

export interface PieChartRenderParams {
  readonly chartTitle: string;
  readonly data: readonly ChartDatum[];
  readonly isRing: boolean;
  readonly hoveredIndex: number;
  readonly onHover: (index: number) => void;
  readonly onDrilldown: (item: ChartDatum) => void;
}

export function renderPieOrRingChart(p: PieChartRenderParams): TemplateResult {
  const items = p.data
    .map((d) => ({ datum: d, value: Math.abs(d.primary) }))
    .filter((x) => x.value > 0);
  const total = items.reduce((acc, x) => acc + x.value, 0);
  if (items.length === 0 || total <= 0) {
    return html`<div
      style="padding:20px;text-align:center;color:var(--_te-text-muted);font-size:12px"
    >
      No positive totals in this date range.
    </div>`;
  }

  const cx = 110;
  const cy = 110;
  const rOuter = 96;
  const rInner = p.isRing ? 52 : 0;
  let angle = -Math.PI / 2;

  const slices = items.map((item, idx) => {
    const share = item.value / total;
    const sweep = share * Math.PI * 2;
    const start = angle;
    const end = angle + sweep;
    angle = end;
    const color = CHART_SERIES_PALETTE[idx % CHART_SERIES_PALETTE.length];

    let pathD: string;
    if (share >= 0.9999) {
      const outerCircle = `M ${cx} ${cy - rOuter} A ${rOuter} ${rOuter} 0 1 1 ${cx} ${cy + rOuter} A ${rOuter} ${rOuter} 0 1 1 ${cx} ${cy - rOuter} Z`;
      const innerCircle = `M ${cx} ${cy - rInner} A ${rInner} ${rInner} 0 1 0 ${cx} ${cy + rInner} A ${rInner} ${rInner} 0 1 0 ${cx} ${cy - rInner} Z`;
      pathD = p.isRing ? `${outerCircle} ${innerCircle}` : outerCircle;
    } else {
      const largeArc = sweep > Math.PI ? 1 : 0;
      const x1 = cx + rOuter * Math.cos(start);
      const y1 = cy + rOuter * Math.sin(start);
      const x2 = cx + rOuter * Math.cos(end);
      const y2 = cy + rOuter * Math.sin(end);
      if (p.isRing) {
        const ix1 = cx + rInner * Math.cos(end);
        const iy1 = cy + rInner * Math.sin(end);
        const ix2 = cx + rInner * Math.cos(start);
        const iy2 = cy + rInner * Math.sin(start);
        pathD = `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${rOuter} ${rOuter} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} L ${ix1.toFixed(2)} ${iy1.toFixed(2)} A ${rInner} ${rInner} 0 ${largeArc} 0 ${ix2.toFixed(2)} ${iy2.toFixed(2)} Z`;
      } else {
        pathD = `M ${cx} ${cy} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${rOuter} ${rOuter} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`;
      }
    }
    return { ...item, share, color, pathD, idx };
  });

  return html`
    <div class="pie-wrap" data-testid="chart-pie-view">
      <svg class="pie-svg" viewBox="0 0 220 220" role="img" aria-label=${p.chartTitle}>
        ${slices.map(
          (s) => svg`
            <path
              class="pie-slice"
              d=${s.pathD}
              fill=${s.color}
              fill-rule="evenodd"
              stroke="var(--_te-bg-surface)"
              stroke-width="1.5"
              @mouseenter=${() => p.onHover(s.idx)}
              @mouseleave=${() => p.onHover(-1)}
              @click=${() => p.onDrilldown(s.datum)}
            >
              <title>${s.datum.label}: ${s.datum.formattedPrimary} (${(s.share * 100).toFixed(1)}%)</title>
            </path>
          `,
        )}
      </svg>
      <div class="pie-legend">
        ${slices.map(
          (s) => html`
            <button
              type="button"
              class="pie-legend-row ${p.hoveredIndex === s.idx ? 'hovered' : ''}"
              @mouseenter=${() => p.onHover(s.idx)}
              @mouseleave=${() => p.onHover(-1)}
              @click=${() => p.onDrilldown(s.datum)}
            >
              <span class="pie-swatch" style="background:${s.color}"></span>
              <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">
                ${s.datum.label}
              </span>
              <span class="te-num" style="text-align:right;color:var(--_te-text-muted)">
                ${(s.share * 100).toFixed(1)}%
              </span>
              <span class="te-num" style="text-align:right;font-weight:600">
                ${s.datum.formattedPrimary}
              </span>
            </button>
          `,
        )}
      </div>
    </div>
  `;
}
