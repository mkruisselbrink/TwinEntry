// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure multi-series SVG Cartesian renderer (`line`, `stacked-bar`, and grouped `bar`)
 * for KMyMoney `PivotTable::drawChart` reports (`detail="all"` / `detail="top"`).
 */

import { html, nothing, svg, type TemplateResult } from 'lit';
import { CHART_SERIES_PALETTE } from './render-categorical.js';
import {
  computeNiceAxisScale,
  formatCompactAxisTick,
  selectAxisLabelIndices,
  type CartesianChartStyle,
  type ChartSeries,
} from './scale.js';

export interface MultiSeriesRenderParams {
  readonly chartTitle: string;
  readonly chartStyle: CartesianChartStyle;
  readonly skipZero?: boolean;
  readonly xKeys: readonly string[];
  readonly xLabels: readonly string[];
  readonly series: readonly ChartSeries[];
  readonly hoveredIndex: number;
  readonly onHover: (index: number) => void;
  readonly onDrilldownColumn: (colIndex: number) => void;
  readonly onColumnKeyDown: (ev: KeyboardEvent, colIndex: number) => void;
}

function seriesColor(s: ChartSeries, idx: number): string {
  return s.color ?? CHART_SERIES_PALETTE[idx % CHART_SERIES_PALETTE.length];
}

function buildSegments(
  coords: ReadonlyArray<{ readonly cx: number; readonly cy: number; readonly val: number }>,
  skipZero: boolean,
): string[] {
  if (!skipZero) {
    return coords.length > 0
      ? [coords.map((pt) => `${pt.cx.toFixed(1)},${pt.cy.toFixed(1)}`).join(' ')]
      : [];
  }
  const out: string[] = [];
  let cur: string[] = [];
  for (const pt of coords) {
    if (pt.val === 0) {
      if (cur.length > 0) {
        out.push(cur.join(' '));
        cur = [];
      }
    } else {
      cur.push(`${pt.cx.toFixed(1)},${pt.cy.toFixed(1)}`);
    }
  }
  if (cur.length > 0) out.push(cur.join(' '));
  return out;
}

export function renderMultiSeriesChart(p: MultiSeriesRenderParams): TemplateResult {
  const W = 760;
  const H = 228;
  const padL = 68;
  const padR = 18;
  const padT = 14;
  const padB = 28;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const n = p.xLabels.length;

  if (n === 0 || p.series.length === 0) {
    return html`<div style="padding:32px;text-align:center;color:var(--_te-text-muted)">
      No data in selected date range.
    </div>`;
  }

  const axisValues: number[] = [0];
  if (p.chartStyle === 'stacked-bar') {
    for (let c = 0; c < n; c++) {
      let posSum = 0;
      let negSum = 0;
      for (const s of p.series) {
        const v = s.values[c] ?? 0;
        if (v >= 0) posSum += v;
        else negSum += v;
      }
      axisValues.push(posSum, negSum);
    }
  } else {
    for (const s of p.series) {
      for (let c = 0; c < n; c++) {
        axisValues.push(s.values[c] ?? 0);
      }
    }
  }

  const {
    yMin,
    yMax,
    ticks: gridTicks,
  } = computeNiceAxisScale(Math.min(...axisValues), Math.max(...axisValues), 5);
  const ySpan = yMax - yMin || 1;
  const yToPx = (v: number) => padT + plotH - ((v - yMin) / ySpan) * plotH;
  const zeroY = yToPx(0);
  const slotW = plotW / n;
  const visibleLabelIndices = selectAxisLabelIndices(n, 10);
  const dotRadius = n > 60 ? 0 : n > 24 ? 2.2 : 3.5;
  const activeHoverIdx = p.hoveredIndex >= 0 && p.hoveredIndex < n ? p.hoveredIndex : -1;
  const skipZero = Boolean(p.skipZero);

  return html`
    <svg
      viewBox="0 0 ${W} ${H}"
      role="img"
      aria-label=${p.chartTitle || 'Multi-series financial chart'}
      data-testid="multi-series-svg"
    >
      ${gridTicks.map((tv) => {
        const y = yToPx(tv);
        return svg`
          <line
            x1=${padL}
            x2=${W - padR}
            y1=${y}
            y2=${y}
            stroke="var(--_te-border)"
            stroke-dasharray=${tv === 0 ? 'none' : '3 3'}
          />
          <text x=${padL - 8} y=${y + 4} text-anchor="end" fill="var(--_te-text-muted)" font-size="10">
            ${formatCompactAxisTick(tv)}
          </text>
        `;
      })}
      ${p.xLabels.map((lbl, c) => {
        const cx = padL + slotW * (c + 0.5);
        const slotLeft = padL + slotW * c;
        const showLabel = visibleLabelIndices.has(c);
        const summary = p.series
          .slice(0, 4)
          .map((s) => `${s.label} ${s.formattedValues[c] ?? ''}`)
          .join(', ');

        let barsNode: unknown = nothing;
        if (p.chartStyle === 'stacked-bar') {
          const barW = Math.min(30, Math.max(1.5, slotW * 0.62));
          let posAcc = 0;
          let negAcc = 0;
          barsNode = p.series.map((s, sIdx) => {
            const val = s.values[c] ?? 0;
            if (val === 0) return nothing;
            const color = seriesColor(s, sIdx);
            if (val > 0) {
              const yBottom = yToPx(posAcc);
              posAcc += val;
              const yTop = yToPx(posAcc);
              return svg`<rect x=${cx - barW / 2} y=${yTop} width=${barW} height=${Math.max(1, yBottom - yTop)} fill=${color} />`;
            }
            const yTop = yToPx(negAcc);
            negAcc += val;
            const yBottom = yToPx(negAcc);
            return svg`<rect x=${cx - barW / 2} y=${yTop} width=${barW} height=${Math.max(1, yBottom - yTop)} fill=${color} />`;
          });
        } else if (p.chartStyle === 'bar') {
          const k = p.series.length;
          const groupW = Math.min(44, Math.max(2, slotW * 0.76));
          const barW = Math.max(1, groupW / k);
          const groupLeft = cx - groupW / 2;
          barsNode = p.series.map((s, sIdx) => {
            const val = s.values[c] ?? 0;
            if (val === 0) return nothing;
            const top = Math.min(zeroY, yToPx(val));
            const h = Math.max(1.5, Math.abs(zeroY - yToPx(val)));
            return svg`<rect x=${groupLeft + sIdx * barW} y=${top} width=${Math.max(1, barW - 0.5)} height=${h} fill=${seriesColor(s, sIdx)} />`;
          });
        }

        return svg`
          <g
            class="hit-target"
            tabindex="0"
            role="button"
            aria-label="${lbl}: ${summary}"
            @mouseenter=${() => p.onHover(c)}
            @focus=${() => p.onHover(c)}
            @click=${() => p.onDrilldownColumn(c)}
            @keydown=${(e: KeyboardEvent) => p.onColumnKeyDown(e, c)}
          >
            <rect x=${slotLeft} y=${padT} width=${slotW} height=${plotH} fill="transparent" />
            ${barsNode}
            ${
              showLabel
                ? svg`<text x=${cx} y=${H - 8} text-anchor="middle" fill="var(--_te-text-muted)" font-size="10">${lbl}</text>`
                : nothing
            }
          </g>
        `;
      })}
      ${
        p.chartStyle === 'line'
          ? p.series.map((s, sIdx) => {
              const color = seriesColor(s, sIdx);
              const coords = p.xLabels.map((_, c) => {
                const val = s.values[c] ?? 0;
                return { cx: padL + slotW * (c + 0.5), cy: yToPx(val), val };
              });
              const segs = buildSegments(coords, skipZero);
              return svg`
                <g data-series-key=${s.key} style="pointer-events:none">
                  ${segs.map(
                    (pts) =>
                      svg`<polyline fill="none" stroke=${color} stroke-width="2" points=${pts} />`,
                  )}
                  ${
                    dotRadius > 0
                      ? coords.map((pt) =>
                          skipZero && pt.val === 0
                            ? nothing
                            : svg`<circle cx=${pt.cx} cy=${pt.cy} r=${dotRadius} fill=${color} />`,
                        )
                      : nothing
                  }
                </g>
              `;
            })
          : nothing
      }
      ${
        activeHoverIdx >= 0
          ? svg`
              <line
                x1=${padL + slotW * (activeHoverIdx + 0.5)}
                x2=${padL + slotW * (activeHoverIdx + 0.5)}
                y1=${padT}
                y2=${padT + plotH}
                stroke="var(--_te-accent)"
                stroke-dasharray="2 2"
                style="pointer-events:none"
              />
            `
          : nothing
      }
    </svg>
  `;
}
