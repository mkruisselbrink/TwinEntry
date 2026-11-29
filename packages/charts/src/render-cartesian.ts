// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure SVG Cartesian renderer for `'income-expense'` and `'net-worth'` modes,
 * supporting grouped `'bar'`, `'stacked-bar'`, and `'line'` styles plus automatic
 * single-sided series detection (omitting `0` counter-bars and negative mirror `Net` lines).
 */

import { html, nothing, svg, type TemplateResult } from 'lit';
import {
  buildPolylineSegments,
  computeNiceAxisScale,
  formatCompactAxisTick,
  selectAxisLabelIndices,
  type CartesianChartStyle,
  type ChartDatum,
} from './scale.js';

export interface CartesianSeriesSummary {
  readonly hasPrimary: boolean;
  readonly hasSecondary: boolean;
  readonly showNet: boolean;
}

export function describeCartesianSeries(
  mode: 'net-worth' | 'income-expense',
  data: readonly ChartDatum[],
): CartesianSeriesSummary {
  const hasPrimary = data.some((d) => d.primary !== 0);
  const hasSecondary = data.some((d) => (d.secondary ?? 0) !== 0);
  if (!hasPrimary && hasSecondary) {
    return { hasPrimary: false, hasSecondary: true, showNet: false };
  }
  if (hasPrimary && !hasSecondary) {
    return { hasPrimary: true, hasSecondary: false, showNet: mode === 'net-worth' };
  }
  return { hasPrimary: true, hasSecondary: true, showNet: true };
}

export interface CartesianRenderParams {
  readonly mode: 'net-worth' | 'income-expense';
  readonly chartStyle?: CartesianChartStyle;
  readonly skipZero?: boolean;
  readonly chartTitle: string;
  readonly data: readonly ChartDatum[];
  readonly hoveredIndex: number;
  readonly onHover: (index: number) => void;
  readonly onDrilldown: (item: ChartDatum) => void;
  readonly onItemKeyDown: (ev: KeyboardEvent, item: ChartDatum) => void;
}

export function renderCartesianChart(p: CartesianRenderParams): TemplateResult {
  const W = 760;
  const H = 220;
  const padL = 68;
  const padR = 18;
  const padT = 14;
  const padB = 28;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const style: CartesianChartStyle = p.chartStyle ?? 'bar';
  const skipZero = Boolean(p.skipZero);

  if (p.data.length === 0) {
    return html`<div style="padding:32px;text-align:center;color:var(--_te-text-muted)">
      No data in selected date range.
    </div>`;
  }

  const sides = describeCartesianSeries(p.mode, p.data);
  const singleSecondaryOnly = !sides.hasPrimary && sides.hasSecondary;
  const singlePrimaryOnly = sides.hasPrimary && !sides.hasSecondary;
  const drawNetLine = sides.showNet && !(singlePrimaryOnly && style === 'line');

  const secondaryPlotValue = (d: ChartDatum): number =>
    p.mode === 'income-expense' ? Math.abs(d.secondary ?? 0) : (d.secondary ?? 0);

  let rawMin = 0;
  let rawMax = 0;
  const trackBound = (v: number) => {
    if (v < rawMin) rawMin = v;
    if (v > rawMax) rawMax = v;
  };
  for (const d of p.data) {
    if (singleSecondaryOnly) {
      trackBound(secondaryPlotValue(d));
      continue;
    }
    if (sides.hasPrimary) trackBound(d.primary);
    if (sides.hasSecondary && d.secondary !== undefined) {
      const secVal =
        p.mode === 'income-expense' && style === 'stacked-bar'
          ? -Math.abs(d.secondary)
          : secondaryPlotValue(d);
      trackBound(secVal);
    }
    if (drawNetLine && d.net !== undefined) trackBound(d.net);
  }

  const { yMin, yMax, ticks: gridTicks } = computeNiceAxisScale(rawMin, rawMax, 5);
  const ySpan = yMax - yMin || 1;
  const yToPx = (v: number) => padT + plotH - ((v - yMin) / ySpan) * plotH;
  const zeroY = yToPx(0);
  const n = p.data.length;
  const slotW = plotW / n;
  const visibleLabelIndices = selectAxisLabelIndices(n, 10);
  const dotRadius = n > 60 ? 0 : n > 24 ? 2.5 : 4;
  const activeHoverIdx = p.hoveredIndex >= 0 && p.hoveredIndex < n ? p.hoveredIndex : -1;

  const primaryCoords = p.data.map((d, i) => ({
    cx: padL + slotW * (i + 0.5),
    cy: yToPx(d.primary),
    val: d.primary,
  }));
  const secondaryCoords = p.data.map((d, i) => {
    const val = secondaryPlotValue(d);
    return { cx: padL + slotW * (i + 0.5), cy: yToPx(val), val };
  });
  const trendCoords = p.data.map((d, i) => {
    const val = singleSecondaryOnly
      ? secondaryPlotValue(d)
      : singlePrimaryOnly
        ? d.primary
        : (d.net ?? d.primary);
    return { cx: padL + slotW * (i + 0.5), cy: yToPx(val), val };
  });

  const netSegments = drawNetLine ? buildPolylineSegments(trendCoords, skipZero) : [];
  const netAreaPoints =
    p.mode === 'net-worth' && drawNetLine && style !== 'line' && trendCoords.length >= 2
      ? `${trendCoords[0].cx.toFixed(1)},${zeroY.toFixed(1)} ${trendCoords
          .map((pt) => `${pt.cx.toFixed(1)},${pt.cy.toFixed(1)}`)
          .join(' ')} ${trendCoords[trendCoords.length - 1].cx.toFixed(1)},${zeroY.toFixed(1)}`
      : '';

  const hasVisibleLine = drawNetLine || style === 'line';
  const lineDotFill = singleSecondaryOnly
    ? 'var(--_te-negative)'
    : singlePrimaryOnly && !drawNetLine
      ? 'var(--_te-positive)'
      : 'var(--_te-accent-strong)';

  return html`
    <svg viewBox="0 0 ${W} ${H}" role="group" aria-label=${p.chartTitle || 'Financial chart'}>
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
      ${
        netAreaPoints
          ? svg`<polygon
            points=${netAreaPoints}
            fill="color-mix(in srgb, var(--_te-accent-strong) 12%, transparent)"
          />`
          : nothing
      }
      ${p.data.map((d, i) => {
        const cx = padL + slotW * (i + 0.5);
        const slotLeft = padL + slotW * i;
        const showLabel = visibleLabelIndices.has(i);
        const ariaLabel = singleSecondaryOnly
          ? `${d.label}: ${d.formattedSecondary ?? d.formattedPrimary}`
          : singlePrimaryOnly
            ? `${d.label}: ${d.formattedPrimary}`
            : `${d.label}: ${d.formattedPrimary}${
                d.formattedSecondary ? `, ${d.formattedSecondary}` : ''
              }${d.formattedNet ? `, Net ${d.formattedNet}` : ''}`;

        if (style === 'line') {
          return svg`
            <g
              class="hit-target"
              tabindex="0"
              role="button"
              aria-label=${ariaLabel}
              @mouseenter=${() => p.onHover(i)}
              @focus=${() => p.onHover(i)}
              @click=${() => p.onDrilldown(d)}
              @keydown=${(e: KeyboardEvent) => p.onItemKeyDown(e, d)}
            >
              <rect x=${slotLeft} y=${padT} width=${slotW} height=${plotH} fill="transparent" />
              ${
                showLabel
                  ? svg`<text x=${cx} y=${H - 8} text-anchor="middle" fill="var(--_te-text-muted)" font-size="10">${d.label}</text>`
                  : nothing
              }
            </g>
          `;
        }

        if (singleSecondaryOnly || (singlePrimaryOnly && p.mode === 'income-expense')) {
          const val = singleSecondaryOnly ? secondaryPlotValue(d) : d.primary;
          const barW = Math.min(28, Math.max(1.5, slotW * 0.56));
          const top = Math.min(zeroY, yToPx(val));
          const h = val !== 0 ? Math.max(1.5, Math.abs(zeroY - yToPx(val))) : 0;
          const fill = singleSecondaryOnly
            ? p.mode === 'net-worth'
              ? 'color-mix(in srgb, var(--_te-negative) 55%, transparent)'
              : 'var(--_te-negative)'
            : 'var(--_te-positive)';
          return svg`
            <g
              class="hit-target"
              tabindex="0"
              role="button"
              aria-label=${ariaLabel}
              @mouseenter=${() => p.onHover(i)}
              @focus=${() => p.onHover(i)}
              @click=${() => p.onDrilldown(d)}
              @keydown=${(e: KeyboardEvent) => p.onItemKeyDown(e, d)}
            >
              <rect x=${slotLeft} y=${padT} width=${slotW} height=${plotH} fill="transparent" />
              ${
                h > 0
                  ? svg`<rect x=${cx - barW / 2} y=${top} width=${barW} height=${h} rx=${barW >= 4 ? 2 : 0} fill=${fill} />`
                  : nothing
              }
              ${
                showLabel
                  ? svg`<text x=${cx} y=${H - 8} text-anchor="middle" fill="var(--_te-text-muted)" font-size="10">${d.label}</text>`
                  : nothing
              }
            </g>
          `;
        }

        if (p.mode === 'income-expense' && style === 'bar') {
          const pairGap = slotW > 14 ? 2 : 0.5;
          const barW = Math.min(26, Math.max(1.2, slotW * 0.36));
          const incTop = Math.min(zeroY, yToPx(d.primary));
          const incH = d.primary !== 0 ? Math.max(1.5, Math.abs(zeroY - yToPx(d.primary))) : 0;
          const expVal = Math.abs(d.secondary ?? 0);
          const expTop = Math.min(zeroY, yToPx(expVal));
          const expH = expVal !== 0 ? Math.max(1.5, Math.abs(zeroY - yToPx(expVal))) : 0;

          return svg`
            <g
              class="hit-target"
              tabindex="0"
              role="button"
              aria-label=${ariaLabel}
              @mouseenter=${() => p.onHover(i)}
              @focus=${() => p.onHover(i)}
              @click=${() => p.onDrilldown(d)}
              @keydown=${(e: KeyboardEvent) => p.onItemKeyDown(e, d)}
            >
              <rect x=${slotLeft} y=${padT} width=${slotW} height=${plotH} fill="transparent" />
              ${
                incH > 0
                  ? svg`<rect x=${cx - barW - pairGap / 2} y=${incTop} width=${barW} height=${incH} rx=${barW >= 4 ? 2 : 0} fill="var(--_te-positive)" />`
                  : nothing
              }
              ${
                expH > 0
                  ? svg`<rect x=${cx + pairGap / 2} y=${expTop} width=${barW} height=${expH} rx=${barW >= 4 ? 2 : 0} fill="var(--_te-negative)" />`
                  : nothing
              }
              ${
                showLabel
                  ? svg`<text x=${cx} y=${H - 8} text-anchor="middle" fill="var(--_te-text-muted)" font-size="10">${d.label}</text>`
                  : nothing
              }
            </g>
          `;
        }

        const barW = Math.min(26, Math.max(1.2, slotW * 0.56));
        const posTop = Math.min(zeroY, yToPx(d.primary));
        const posH = d.primary !== 0 ? Math.max(1.5, Math.abs(zeroY - yToPx(d.primary))) : 0;
        const negVal =
          p.mode === 'income-expense' ? -Math.abs(d.secondary ?? 0) : (d.secondary ?? 0);
        const negTop = Math.min(zeroY, yToPx(negVal));
        const negH = negVal !== 0 ? Math.max(1.5, Math.abs(zeroY - yToPx(negVal))) : 0;
        const posFill =
          p.mode === 'net-worth'
            ? 'color-mix(in srgb, var(--_te-positive) 38%, transparent)'
            : 'var(--_te-positive)';
        const negFill =
          p.mode === 'net-worth'
            ? 'color-mix(in srgb, var(--_te-negative) 38%, transparent)'
            : 'var(--_te-negative)';

        return svg`
          <g
            class="hit-target"
            tabindex="0"
            role="button"
            aria-label=${ariaLabel}
            @mouseenter=${() => p.onHover(i)}
            @focus=${() => p.onHover(i)}
            @click=${() => p.onDrilldown(d)}
            @keydown=${(e: KeyboardEvent) => p.onItemKeyDown(e, d)}
          >
            <rect x=${slotLeft} y=${padT} width=${slotW} height=${plotH} fill="transparent" />
            ${
              posH > 0
                ? svg`<rect x=${cx - barW / 2} y=${posTop} width=${barW} height=${posH} rx=${barW >= 4 ? 2 : 0} fill=${posFill} />`
                : nothing
            }
            ${
              negH > 0
                ? svg`<rect x=${cx - barW / 2} y=${negTop} width=${barW} height=${negH} rx=${barW >= 4 ? 2 : 0} fill=${negFill} />`
                : nothing
            }
            ${
              showLabel
                ? svg`<text x=${cx} y=${H - 8} text-anchor="middle" fill="var(--_te-text-muted)" font-size="10">${d.label}</text>`
                : nothing
            }
          </g>
        `;
      })}
      ${
        style === 'line'
          ? svg`
              ${
                sides.hasPrimary
                  ? buildPolylineSegments(primaryCoords, skipZero).map(
                      (pts) =>
                        svg`<polyline fill="none" stroke="var(--_te-positive)" stroke-width="2" points=${pts} style="pointer-events:none" />`,
                    )
                  : nothing
              }
              ${
                sides.hasSecondary
                  ? buildPolylineSegments(secondaryCoords, skipZero).map(
                      (pts) =>
                        svg`<polyline fill="none" stroke="var(--_te-negative)" stroke-width="2" points=${pts} style="pointer-events:none" />`,
                    )
                  : nothing
              }
            `
          : nothing
      }
      ${netSegments.map(
        (pts) => svg`
          <polyline
            fill="none"
            stroke="var(--_te-accent-strong)"
            stroke-width="2.2"
            points=${pts}
            style="pointer-events:none"
          />
        `,
      )}
      ${
        dotRadius > 0 && hasVisibleLine
          ? p.data.map((d, i) => {
              const pt = singleSecondaryOnly ? secondaryCoords[i] : trendCoords[i];
              if (skipZero && pt.val === 0) return nothing;
              return svg`
                <circle
                  class="hit-target"
                  cx=${pt.cx}
                  cy=${pt.cy}
                  r=${dotRadius}
                  fill=${lineDotFill}
                  @mouseenter=${() => p.onHover(i)}
                  @click=${() => p.onDrilldown(d)}
                />
              `;
            })
          : nothing
      }
      ${
        activeHoverIdx >= 0
          ? (() => {
              const hPt = (singleSecondaryOnly ? secondaryCoords : trendCoords)[activeHoverIdx];
              const showHoverDot = hasVisibleLine && !(skipZero && hPt.val === 0);
              return svg`
                <line
                  x1=${hPt.cx}
                  x2=${hPt.cx}
                  y1=${padT}
                  y2=${padT + plotH}
                  stroke="var(--_te-accent)"
                  stroke-dasharray="2 2"
                  style="pointer-events:none"
                />
                ${
                  showHoverDot
                    ? svg`
                        <circle
                          cx=${hPt.cx}
                          cy=${hPt.cy}
                          r="4.5"
                          fill=${lineDotFill}
                          stroke="var(--_te-bg-surface)"
                          stroke-width="1.5"
                          style="pointer-events:none"
                        />
                      `
                    : nothing
                }
              `;
            })()
          : nothing
      }
    </svg>
  `;
}
