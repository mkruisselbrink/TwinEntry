// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure SVG Cartesian renderer for `'income-expense'` and `'net-worth'` modes.
 */

import { html, nothing, svg, type TemplateResult } from 'lit';
import {
  computeNiceAxisScale,
  formatCompactAxisTick,
  selectAxisLabelIndices,
  type ChartDatum,
} from './scale.js';

export interface CartesianRenderParams {
  readonly mode: 'net-worth' | 'income-expense';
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

  if (p.data.length === 0) {
    return html`<div style="padding:32px;text-align:center;color:var(--_te-text-muted)">
      No data in selected date range.
    </div>`;
  }

  const values: number[] = [0];
  for (const d of p.data) {
    values.push(d.primary);
    if (d.secondary !== undefined) {
      values.push(p.mode === 'income-expense' ? Math.abs(d.secondary) : d.secondary);
    }
    if (d.net !== undefined) values.push(d.net);
  }
  const {
    yMin,
    yMax,
    ticks: gridTicks,
  } = computeNiceAxisScale(Math.min(...values), Math.max(...values), 5);
  const ySpan = yMax - yMin || 1;
  const yToPx = (v: number) => padT + plotH - ((v - yMin) / ySpan) * plotH;
  const zeroY = yToPx(0);
  const n = p.data.length;
  const slotW = plotW / n;
  const visibleLabelIndices = selectAxisLabelIndices(n, 10);

  const netCoords = p.data.map((d, i) => ({
    cx: padL + slotW * (i + 0.5),
    cy: yToPx(d.net ?? d.primary),
  }));
  const netPoints = netCoords.map((pt) => `${pt.cx.toFixed(1)},${pt.cy.toFixed(1)}`).join(' ');
  const netAreaPoints =
    p.mode === 'net-worth' && netCoords.length >= 2
      ? `${netCoords[0].cx.toFixed(1)},${zeroY.toFixed(1)} ${netPoints} ${netCoords[
          netCoords.length - 1
        ].cx.toFixed(1)},${zeroY.toFixed(1)}`
      : '';
  const dotRadius = n > 60 ? 0 : n > 24 ? 2.5 : 4;
  const activeHoverIdx = p.hoveredIndex >= 0 && p.hoveredIndex < n ? p.hoveredIndex : -1;

  return html`
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label=${p.chartTitle || 'Financial chart'}>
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
        const ariaLabel = `${d.label}: ${d.formattedPrimary}${
          d.formattedSecondary ? `, ${d.formattedSecondary}` : ''
        }${d.formattedNet ? `, Net ${d.formattedNet}` : ''}`;

        if (p.mode === 'income-expense') {
          const pairGap = slotW > 14 ? 2 : 0.5;
          const barW = Math.min(26, Math.max(1.2, slotW * 0.36));
          const incTop = Math.min(zeroY, yToPx(d.primary));
          const incH = Math.max(1.5, Math.abs(zeroY - yToPx(d.primary)));
          const expVal = Math.abs(d.secondary ?? 0);
          const expTop = Math.min(zeroY, yToPx(expVal));
          const expH = Math.max(1.5, Math.abs(zeroY - yToPx(expVal)));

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
              <rect x=${cx - barW - pairGap / 2} y=${incTop} width=${barW} height=${incH} rx=${barW >= 4 ? 2 : 0} fill="var(--_te-positive)" />
              <rect x=${cx + pairGap / 2} y=${expTop} width=${barW} height=${expH} rx=${barW >= 4 ? 2 : 0} fill="var(--_te-negative)" />
              ${
                showLabel
                  ? svg`<text x=${cx} y=${H - 8} text-anchor="middle" fill="var(--_te-text-muted)" font-size="10">${d.label}</text>`
                  : nothing
              }
            </g>
          `;
        }

        const barW = Math.min(26, Math.max(1.2, slotW * 0.56));
        const assetY = Math.min(zeroY, yToPx(d.primary));
        const assetH = Math.max(1.5, Math.abs(zeroY - yToPx(d.primary)));
        const liabVal = d.secondary ?? 0;
        const liabY = Math.min(zeroY, yToPx(liabVal));
        const liabH = Math.max(1.5, Math.abs(zeroY - yToPx(liabVal)));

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
            <rect x=${cx - barW / 2} y=${assetY} width=${barW} height=${assetH} rx=${barW >= 4 ? 2 : 0} fill="color-mix(in srgb, var(--_te-positive) 38%, transparent)" />
            ${
              liabVal !== 0
                ? svg`<rect x=${cx - barW / 2} y=${liabY} width=${barW} height=${liabH} rx=${barW >= 4 ? 2 : 0} fill="color-mix(in srgb, var(--_te-negative) 38%, transparent)" />`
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

      <polyline
        fill="none"
        stroke="var(--_te-accent-strong)"
        stroke-width="2.2"
        points=${netPoints}
        style="pointer-events:none"
      />
      ${
        dotRadius > 0
          ? p.data.map((d, i) => {
              const { cx, cy } = netCoords[i];
              return svg`
              <circle
                class="hit-target"
                cx=${cx}
                cy=${cy}
                r=${dotRadius}
                fill="var(--_te-accent-strong)"
                @mouseenter=${() => p.onHover(i)}
                @click=${() => p.onDrilldown(d)}
              />
            `;
            })
          : nothing
      }
      ${
        activeHoverIdx >= 0
          ? svg`
            <line
              x1=${netCoords[activeHoverIdx].cx}
              x2=${netCoords[activeHoverIdx].cx}
              y1=${padT}
              y2=${padT + plotH}
              stroke="var(--_te-accent)"
              stroke-dasharray="2 2"
              style="pointer-events:none"
            />
            <circle
              cx=${netCoords[activeHoverIdx].cx}
              cy=${netCoords[activeHoverIdx].cy}
              r="4.5"
              fill="var(--_te-accent-strong)"
              stroke="var(--_te-bg-surface)"
              stroke-width="1.5"
              style="pointer-events:none"
            />
          `
          : nothing
      }
    </svg>
  `;
}
