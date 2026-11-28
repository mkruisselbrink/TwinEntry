// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Interactive SVG financial chart component (`<te-financial-chart>`) supporting:
 * - `'net-worth'`: Assets, Liabilities, and Net Worth line/area timeline
 * - `'income-expense'`: Grouped Income vs. Expense bars with Net Savings line
 * - `'category-bars'`: Horizontal ranked category share bars
 *
 * Emits `chart-drilldown` (`{ key, label }`) when any bar or point is clicked so
 * reports open filtered underlying transactions in a Ledger tab.
 */

import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing, svg } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';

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
  targetSteps: number = 5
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
    // Multiply integer step index to avoid floating-point drift near zero
    ticks.push(i === 0 ? 0 : Number((i * step).toPrecision(12)));
  }

  return { yMin, yMax, step, ticks };
}

function formatCompactAxisTick(tv: number): string {
  const abs = Math.abs(tv);
  if (abs >= 1_000_000) {
    const m = tv / 1_000_000;
    return `${Number.isInteger(m) ? m.toFixed(0) : m.toFixed(1)}M`;
  }
  if (abs >= 1_000) {
    const k = tv / 1_000;
    return `${Math.abs(k) < 10 && !Number.isInteger(k) ? k.toFixed(1) : k.toFixed(0)}k`;
  }
  return tv.toFixed(0);
}

export function selectAxisLabelIndices(totalPoints: number, maxLabels: number = 10): ReadonlySet<number> {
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

@customElement('te-financial-chart')
export class TeFinancialChart extends LitElement {
  static styles = [
    teTokensCss,
    css`
      :host {
        display: block;
        container-type: inline-size;
      }

      .chart-card {
        position: relative;
        background: var(--_te-bg-surface);
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-md);
        padding: 12px 14px;
      }

      .chart-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        height: 28px;
        margin-bottom: 6px;
        overflow: hidden;
        white-space: nowrap;
      }

      .chart-title {
        font-size: 13px;
        font-weight: 700;
      }

      .legend {
        display: flex;
        align-items: center;
        gap: 12px;
        font-size: 11px;
        color: var(--_te-text-muted);
      }

      .legend-dot {
        display: inline-block;
        width: 9px;
        height: 9px;
        border-radius: 2px;
        margin-right: 4px;
        vertical-align: middle;
      }

      svg {
        display: block;
        width: 100%;
        height: 230px;
        overflow: visible;
      }

      .hit-target {
        cursor: pointer;
        transition: opacity 120ms ease;
      }

      .hit-target:hover,
      .hit-target:focus-visible {
        opacity: 0.84;
        outline: 2px solid var(--_te-accent);
        outline-offset: 2px;
      }

      .hud-pill {
        font-size: 11px;
        font-variant-numeric: tabular-nums;
        color: var(--_te-text-muted);
      }

      .cat-list {
        display: flex;
        flex-direction: column;
        gap: 7px;
      }

      .cat-row {
        display: grid;
        grid-template-columns: minmax(140px, 220px) 1fr 110px;
        align-items: center;
        gap: 10px;
        padding: 4px 6px;
        border-radius: var(--_te-radius-sm);
        border: none;
        background: transparent;
        text-align: left;
        cursor: pointer;
        font-size: 12px;
      }

      .cat-row:hover {
        background: var(--_te-bg-hover);
      }

      .cat-track {
        height: 12px;
        border-radius: 999px;
        background: var(--_te-bg-subtle);
        overflow: hidden;
      }

      .cat-fill {
        height: 100%;
        border-radius: 999px;
        background: var(--_te-accent-strong);
      }
      .pie-wrap {
        display: grid;
        grid-template-columns: minmax(200px, 240px) minmax(0, 1fr);
        gap: 16px;
        align-items: center;
      }

      @media (max-width: 600px) {
        .pie-wrap {
          grid-template-columns: 1fr;
        }
      }

      .pie-svg {
        width: 220px;
        height: 220px;
        margin: 0 auto;
        display: block;
      }

      .pie-slice {
        cursor: pointer;
        transition: opacity 0.12s ease;
      }

      .pie-slice:hover {
        opacity: 0.85;
      }

      .pie-legend {
        display: flex;
        flex-direction: column;
        gap: 4px;
        max-height: 220px;
        overflow-y: auto;
      }

      .pie-legend-row {
        display: grid;
        grid-template-columns: 10px minmax(0, 1fr) 52px 92px;
        align-items: center;
        gap: 8px;
        padding: 4px 6px;
        border: none;
        border-radius: var(--_te-radius-sm);
        background: transparent;
        color: var(--_te-text);
        font: inherit;
        font-size: 12px;
        text-align: left;
        cursor: pointer;
      }

      .pie-legend-row:hover,
      .pie-legend-row.hovered {
        background: var(--_te-bg-hover);
      }

      .pie-swatch {
        width: 10px;
        height: 10px;
        border-radius: 2px;
      }
    `,
  ];

  @property({ type: String })
  public chartTitle = '';

  @property({ type: String })
  public mode: 'net-worth' | 'income-expense' | 'category-bars' | 'pie' | 'ring' =
    'income-expense';

  @property({ attribute: false })
  public data: readonly ChartDatum[] = [];

  @state()
  private hoveredIndex = -1;

  private emitDrilldown(item: ChartDatum): void {
    this.dispatchEvent(
      new CustomEvent('chart-drilldown', {
        detail: { key: item.key, label: item.label },
        bubbles: true,
        composed: true,
      })
    );
  }

  private handleSvgItemKeyDown(ev: KeyboardEvent, item: ChartDatum): void {
    if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      this.emitDrilldown(item);
    }
  }

  private renderCategoryBars() {
    const maxVal = Math.max(1, ...this.data.map((d) => Math.abs(d.primary)));
    return html`
      <div class="cat-list">
        ${this.data.map((d) => {
          const pct = Math.min(100, Math.max(2, (Math.abs(d.primary) / maxVal) * 100));
          return html`
            <button
              type="button"
              class="cat-row"
              @click=${() => this.emitDrilldown(d)}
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

  private renderCartesianSvg() {
    const W = 760;
    const H = 220;
    const padL = 68;
    const padR = 18;
    const padT = 14;
    const padB = 28;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    if (this.data.length === 0) {
      return html`<div style="padding:32px;text-align:center;color:var(--_te-text-muted)">
        No data in selected date range.
      </div>`;
    }

    const values: number[] = [0];
    for (const d of this.data) {
      values.push(d.primary);
      if (d.secondary !== undefined) {
        values.push(this.mode === 'income-expense' ? Math.abs(d.secondary) : d.secondary);
      }
      if (d.net !== undefined) values.push(d.net);
    }
    const rawMin = Math.min(...values);
    const rawMax = Math.max(...values);
    const { yMin, yMax, ticks: gridTicks } = computeNiceAxisScale(rawMin, rawMax, 5);
    const ySpan = yMax - yMin || 1;

    const yToPx = (v: number) => padT + plotH - ((v - yMin) / ySpan) * plotH;
    const zeroY = yToPx(0);
    const n = this.data.length;
    const slotW = plotW / n;
    const visibleLabelIndices = selectAxisLabelIndices(n, 10);

    const netCoords = this.data.map((d, i) => ({
      cx: padL + slotW * (i + 0.5),
      cy: yToPx(d.net ?? d.primary),
    }));
    const netPoints = netCoords
      .map((pt) => `${pt.cx.toFixed(1)},${pt.cy.toFixed(1)}`)
      .join(' ');
    const netAreaPoints =
      this.mode === 'net-worth' && netCoords.length >= 2
        ? `${netCoords[0].cx.toFixed(1)},${zeroY.toFixed(1)} ${netPoints} ${netCoords[
            netCoords.length - 1
          ].cx.toFixed(1)},${zeroY.toFixed(1)}`
        : '';
    const dotRadius = n > 60 ? 0 : n > 24 ? 2.5 : 4;
    const activeHoverIdx =
      this.hoveredIndex >= 0 && this.hoveredIndex < n ? this.hoveredIndex : -1;

    return html`
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label=${this.chartTitle || 'Financial chart'}>
        ${gridTicks.map((tv) => {
          const y = yToPx(tv);
          const compact = formatCompactAxisTick(tv);
          return svg`
            <line
              x1=${padL}
              x2=${W - padR}
              y1=${y}
              y2=${y}
              stroke="var(--_te-border)"
              stroke-dasharray=${tv === 0 ? 'none' : '3 3'}
            />
            <text
              x=${padL - 8}
              y=${y + 4}
              text-anchor="end"
              fill="var(--_te-text-muted)"
              font-size="10"
            >
              ${compact}
            </text>
          `;
        })}

        ${netAreaPoints
          ? svg`<polygon
              points=${netAreaPoints}
              fill="color-mix(in srgb, var(--_te-accent-strong) 12%, transparent)"
            />`
          : nothing}

        ${this.data.map((d, i) => {
          const cx = padL + slotW * (i + 0.5);
          const slotLeft = padL + slotW * i;
          const showLabel = visibleLabelIndices.has(i);

          if (this.mode === 'income-expense') {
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
                aria-label="${d.label}: ${d.formattedPrimary}${d.formattedSecondary
                  ? `, ${d.formattedSecondary}`
                  : ''}${d.formattedNet ? `, Net ${d.formattedNet}` : ''}"
                @mouseenter=${() => {
                  this.hoveredIndex = i;
                }}
                @focus=${() => {
                  this.hoveredIndex = i;
                }}
                @click=${() => this.emitDrilldown(d)}
                @keydown=${(e: KeyboardEvent) => this.handleSvgItemKeyDown(e, d)}
              >
                <rect
                  x=${slotLeft}
                  y=${padT}
                  width=${slotW}
                  height=${plotH}
                  fill="transparent"
                />
                <rect
                  x=${cx - barW - pairGap / 2}
                  y=${incTop}
                  width=${barW}
                  height=${incH}
                  rx=${barW >= 4 ? 2 : 0}
                  fill="var(--_te-positive)"
                />
                <rect
                  x=${cx + pairGap / 2}
                  y=${expTop}
                  width=${barW}
                  height=${expH}
                  rx=${barW >= 4 ? 2 : 0}
                  fill="var(--_te-negative)"
                />
                ${showLabel
                  ? svg`<text
                      x=${cx}
                      y=${H - 8}
                      text-anchor="middle"
                      fill="var(--_te-text-muted)"
                      font-size="10"
                    >
                      ${d.label}
                    </text>`
                  : nothing}
              </g>
            `;
          }

          // Net worth mode: asset positive bar + liability negative bar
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
              aria-label="${d.label}: ${d.formattedPrimary}${d.formattedSecondary
                ? `, ${d.formattedSecondary}`
                : ''}${d.formattedNet ? `, Net ${d.formattedNet}` : ''}"
              @mouseenter=${() => {
                this.hoveredIndex = i;
              }}
              @focus=${() => {
                this.hoveredIndex = i;
              }}
              @click=${() => this.emitDrilldown(d)}
              @keydown=${(e: KeyboardEvent) => this.handleSvgItemKeyDown(e, d)}
            >
              <rect
                x=${slotLeft}
                y=${padT}
                width=${slotW}
                height=${plotH}
                fill="transparent"
              />
              <rect
                x=${cx - barW / 2}
                y=${assetY}
                width=${barW}
                height=${assetH}
                rx=${barW >= 4 ? 2 : 0}
                fill="color-mix(in srgb, var(--_te-positive) 38%, transparent)"
              />
              ${liabVal !== 0
                ? svg`<rect
                    x=${cx - barW / 2}
                    y=${liabY}
                    width=${barW}
                    height=${liabH}
                    rx=${barW >= 4 ? 2 : 0}
                    fill="color-mix(in srgb, var(--_te-negative) 38%, transparent)"
                  />`
                : nothing}
              ${showLabel
                ? svg`<text
                    x=${cx}
                    y=${H - 8}
                    text-anchor="middle"
                    fill="var(--_te-text-muted)"
                    font-size="10"
                  >
                    ${d.label}
                  </text>`
                : nothing}
            </g>
          `;
        })}

        <polyline
          fill="none"
          stroke="var(--_te-accent-strong)"
          stroke-width=${n > 72 ? '1.9' : '2.4'}
          stroke-linejoin="round"
          points=${netPoints}
          style="pointer-events:none"
        />
        ${dotRadius > 0
          ? this.data.map((d, i) => {
              const { cx, cy } = netCoords[i];
              return svg`
                <circle
                  class="hit-target"
                  cx=${cx}
                  cy=${cy}
                  r=${dotRadius}
                  fill="var(--_te-accent-strong)"
                  @mouseenter=${() => {
                    this.hoveredIndex = i;
                  }}
                  @click=${() => this.emitDrilldown(d)}
                />
              `;
            })
          : nothing}
        ${activeHoverIdx >= 0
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
          : nothing}
      </svg>
    `;
  }

  private renderPieOrRing(isRing: boolean) {
    const palette = [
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
    ];
    const items = this.data
      .map((d) => ({ datum: d, value: Math.abs(d.primary) }))
      .filter((x) => x.value > 0);
    const total = items.reduce((acc, x) => acc + x.value, 0);
    if (items.length === 0 || total <= 0) {
      return html`<div style="padding:20px;text-align:center;color:var(--_te-text-muted);font-size:12px">
        No positive category totals in this date range.
      </div>`;
    }

    const cx = 110;
    const cy = 110;
    const rOuter = 96;
    const rInner = isRing ? 52 : 0;
    let angle = -Math.PI / 2;

    const slices = items.map((item, idx) => {
      const share = item.value / total;
      const sweep = share * Math.PI * 2;
      const start = angle;
      const end = angle + sweep;
      angle = end;
      const color = palette[idx % palette.length];

      let pathD: string;
      if (share >= 0.9999) {
        pathD = isRing
          ? `M ${cx} ${cy - rOuter} A ${rOuter} ${rOuter} 0 1 1 ${cx - 0.01} ${cy - rOuter} Z M ${cx} ${cy - rInner} A ${rInner} ${rInner} 0 1 0 ${cx - 0.01} ${cy - rInner} Z`
          : `M ${cx} ${cy - rOuter} A ${rOuter} ${rOuter} 0 1 1 ${cx - 0.01} ${cy - rOuter} Z`;
      } else {
        const largeArc = sweep > Math.PI ? 1 : 0;
        const x1 = cx + rOuter * Math.cos(start);
        const y1 = cy + rOuter * Math.sin(start);
        const x2 = cx + rOuter * Math.cos(end);
        const y2 = cy + rOuter * Math.sin(end);
        if (isRing) {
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
        <svg class="pie-svg" viewBox="0 0 220 220" role="img" aria-label=${this.chartTitle}>
          ${slices.map(
            (s) => svg`
              <path
                class="pie-slice"
                d=${s.pathD}
                fill=${s.color}
                fill-rule="evenodd"
                stroke="var(--_te-bg-surface)"
                stroke-width="1.5"
                @mouseenter=${() => {
                  this.hoveredIndex = s.idx;
                }}
                @mouseleave=${() => {
                  this.hoveredIndex = -1;
                }}
                @click=${() => this.emitDrilldown(s.datum)}
              >
                <title>${s.datum.label}: ${s.datum.formattedPrimary} (${(s.share * 100).toFixed(1)}%)</title>
              </path>
            `
          )}
        </svg>
        <div class="pie-legend">
          ${slices.map(
            (s) => html`
              <button
                type="button"
                class="pie-legend-row ${this.hoveredIndex === s.idx ? 'hovered' : ''}"
                @mouseenter=${() => {
                  this.hoveredIndex = s.idx;
                }}
                @mouseleave=${() => {
                  this.hoveredIndex = -1;
                }}
                @click=${() => this.emitDrilldown(s.datum)}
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
            `
          )}
        </div>
      </div>
    `;
  }

  protected render() {
    const hovered =
      this.hoveredIndex >= 0 && this.hoveredIndex < this.data.length
        ? this.data[this.hoveredIndex]
        : this.data[this.data.length - 1];
    const isPieMode = this.mode === 'pie' || this.mode === 'ring';

    return html`
      <div class="chart-card">
        <div class="chart-head">
          <span class="chart-title">${this.chartTitle}</span>
          ${hovered && this.mode !== 'category-bars' && !isPieMode
            ? html`<span class="hud-pill">
                ${hovered.label}: ${hovered.formattedPrimary}
                ${hovered.formattedSecondary ? ` · ${hovered.formattedSecondary}` : ''}
                ${hovered.formattedNet ? ` · Net ${hovered.formattedNet}` : ''}
              </span>`
            : nothing}
          <div class="legend">
            ${this.mode === 'income-expense'
              ? html`
                  <span><i class="legend-dot" style="background:var(--_te-positive)"></i>Income</span>
                  <span><i class="legend-dot" style="background:var(--_te-negative)"></i>Expense</span>
                  <span><i class="legend-dot" style="background:var(--_te-accent-strong)"></i>Net</span>
                `
              : this.mode === 'net-worth'
                ? html`
                    <span><i class="legend-dot" style="background:var(--_te-positive)"></i>Assets</span>
                    <span><i class="legend-dot" style="background:var(--_te-negative)"></i>Liabilities</span>
                    <span><i class="legend-dot" style="background:var(--_te-accent-strong)"></i>Net Worth</span>
                  `
                : html`<span>Click any ${isPieMode ? 'slice' : 'bar'} to inspect transactions</span>`}
          </div>
        </div>
        ${this.mode === 'category-bars'
          ? this.renderCategoryBars()
          : isPieMode
            ? this.renderPieOrRing(this.mode === 'ring')
            : this.renderCartesianSvg()}
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-financial-chart': TeFinancialChart;
  }
}
