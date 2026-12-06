// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Interactive SVG financial chart component (`<te-financial-chart>`) supporting
 * `'net-worth'`, `'income-expense'`, `'multi-series'`, `'category-bars'`, `'pie'`, and `'ring'`.
 */

import { teTokensCss } from '@twinentry/ui';
import { LitElement, html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { describeCartesianSeries, renderCartesianChart } from './render-cartesian.js';
import {
  CHART_SERIES_PALETTE,
  renderCategoryBarsChart,
  renderPieOrRingChart,
} from './render-categorical.js';
import { renderMultiSeriesChart } from './render-multi-series.js';
import type { CartesianChartStyle, ChartDatum, ChartSeries } from './scale.js';
import { teFinancialChartCss } from './te-financial-chart.css.js';

export {
  computeNiceAxisBound,
  computeNiceAxisScale,
  selectAxisLabelIndices,
  type CartesianChartStyle,
  type ChartDatum,
  type ChartSeries,
  type NiceAxisScale,
} from './scale.js';

/** Interactive SVG line, bar, stacked-bar, pie, and ring chart component (`<te-financial-chart>`). */
@customElement('te-financial-chart')
export class TeFinancialChart extends LitElement {
  static styles = [teTokensCss, teFinancialChartCss];

  @property({ type: String })
  public chartTitle = '';

  @property({ type: String })
  public mode: 'net-worth' | 'income-expense' | 'multi-series' | 'category-bars' | 'pie' | 'ring' =
    'income-expense';

  @property({ type: String })
  public chartStyle: CartesianChartStyle = 'bar';

  @property({ type: Boolean })
  public skipZero = false;

  @property({ attribute: false })
  public data: readonly ChartDatum[] = [];

  @property({ attribute: false })
  public series: readonly ChartSeries[] = [];

  @property({ attribute: false })
  public xLabels: readonly string[] = [];

  @property({ attribute: false })
  public xKeys: readonly string[] = [];

  @state()
  private hoveredIndex = -1;

  private emitDrilldown(key: string, label: string): void {
    this.dispatchEvent(
      new CustomEvent('chart-drilldown', {
        detail: { key, label },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private handleSvgItemKeyDown(ev: KeyboardEvent, key: string, label: string): void {
    if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      this.emitDrilldown(key, label);
    }
  }

  private renderCartesianHud(hovered: ChartDatum | undefined) {
    if (!hovered) return nothing;
    if (this.mode !== 'income-expense' && this.mode !== 'net-worth') return nothing;
    const sides = describeCartesianSeries(this.mode, this.data);
    if (!sides.hasPrimary && sides.hasSecondary) {
      return html`<span class="hud-pill">
        ${hovered.label}: ${hovered.formattedSecondary ?? hovered.formattedPrimary}
      </span>`;
    }
    if (sides.hasPrimary && !sides.hasSecondary) {
      return html`<span class="hud-pill">${hovered.label}: ${hovered.formattedPrimary}</span>`;
    }
    return html`<span class="hud-pill">
      ${hovered.label}: ${hovered.formattedPrimary}
      ${hovered.formattedSecondary ? ` · ${hovered.formattedSecondary}` : ''}
      ${hovered.formattedNet ? ` · Net ${hovered.formattedNet}` : ''}
    </span>`;
  }

  private renderMultiSeriesHud() {
    const n = this.xLabels.length;
    if (n === 0 || this.series.length === 0) return nothing;
    const idx = this.hoveredIndex >= 0 && this.hoveredIndex < n ? this.hoveredIndex : n - 1;
    const parts = this.series
      .slice(0, 4)
      .map((s) => `${s.label} ${s.formattedValues[idx] ?? ''}`)
      .join(' · ');
    return html`<span class="hud-pill">${this.xLabels[idx]}: ${parts}</span>`;
  }

  private renderLegend() {
    const isPieMode = this.mode === 'pie' || this.mode === 'ring';
    if (this.mode === 'multi-series') {
      return html`${this.series.map(
        (s, idx) => html`
          <span>
            <i
              class="legend-dot"
              style="background:${s.color ?? CHART_SERIES_PALETTE[idx % CHART_SERIES_PALETTE.length]}"
            ></i
            >${s.label}
          </span>
        `,
      )}`;
    }
    if (this.mode === 'income-expense') {
      const sides = describeCartesianSeries('income-expense', this.data);
      return html`
        ${
          sides.hasPrimary
            ? html`<span
                ><i class="legend-dot" style="background:var(--_te-positive)"></i>Income</span
              >`
            : nothing
        }
        ${
          sides.hasSecondary
            ? html`<span
                ><i class="legend-dot" style="background:var(--_te-negative)"></i>Expense</span
              >`
            : nothing
        }
        ${
          sides.showNet
            ? html`<span
                ><i class="legend-dot" style="background:var(--_te-accent-strong)"></i>Net</span
              >`
            : nothing
        }
      `;
    }
    if (this.mode === 'net-worth') {
      const sides = describeCartesianSeries('net-worth', this.data);
      return html`
        ${
          sides.hasPrimary
            ? html`<span
                ><i class="legend-dot" style="background:var(--_te-positive)"></i>Assets</span
              >`
            : nothing
        }
        ${
          sides.hasSecondary
            ? html`<span
                ><i class="legend-dot" style="background:var(--_te-negative)"></i>Liabilities</span
              >`
            : nothing
        }
        ${
          sides.showNet && sides.hasSecondary
            ? html`<span
                ><i class="legend-dot" style="background:var(--_te-accent-strong)"></i>Net
                Worth</span
              >`
            : nothing
        }
      `;
    }
    return html`<span>Click any ${isPieMode ? 'slice' : 'bar'} to inspect transactions</span>`;
  }

  protected render() {
    const hovered =
      this.hoveredIndex >= 0 && this.hoveredIndex < this.data.length
        ? this.data[this.hoveredIndex]
        : this.data[this.data.length - 1];

    return html`
      <div class="chart-card">
        <div class="chart-head">
          <span class="chart-title">${this.chartTitle}</span>
          ${
            this.mode === 'multi-series'
              ? this.renderMultiSeriesHud()
              : this.renderCartesianHud(hovered)
          }
          <div class="legend">${this.renderLegend()}</div>
        </div>
        ${
          this.mode === 'category-bars'
            ? renderCategoryBarsChart(this.data, (d) => this.emitDrilldown(d.key, d.label))
            : this.mode === 'pie' || this.mode === 'ring'
              ? renderPieOrRingChart({
                  chartTitle: this.chartTitle,
                  data: this.data,
                  isRing: this.mode === 'ring',
                  hoveredIndex: this.hoveredIndex,
                  onHover: (idx) => {
                    this.hoveredIndex = idx;
                  },
                  onDrilldown: (d) => this.emitDrilldown(d.key, d.label),
                })
              : this.mode === 'multi-series'
                ? renderMultiSeriesChart({
                    chartTitle: this.chartTitle,
                    chartStyle: this.chartStyle,
                    skipZero: this.skipZero,
                    xKeys: this.xKeys,
                    xLabels: this.xLabels,
                    series: this.series,
                    hoveredIndex: this.hoveredIndex,
                    onHover: (idx) => {
                      this.hoveredIndex = idx;
                    },
                    onDrilldownColumn: (colIdx) =>
                      this.emitDrilldown(
                        this.xKeys[colIdx] ?? this.xLabels[colIdx] ?? '',
                        this.xLabels[colIdx] ?? '',
                      ),
                    onColumnKeyDown: (e, colIdx) =>
                      this.handleSvgItemKeyDown(
                        e,
                        this.xKeys[colIdx] ?? this.xLabels[colIdx] ?? '',
                        this.xLabels[colIdx] ?? '',
                      ),
                  })
                : renderCartesianChart({
                    mode: this.mode,
                    chartStyle: this.chartStyle,
                    skipZero: this.skipZero,
                    chartTitle: this.chartTitle,
                    data: this.data,
                    hoveredIndex: this.hoveredIndex,
                    onHover: (idx) => {
                      this.hoveredIndex = idx;
                    },
                    onDrilldown: (d) => this.emitDrilldown(d.key, d.label),
                    onItemKeyDown: (e, d) => this.handleSvgItemKeyDown(e, d.key, d.label),
                  })
        }
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-financial-chart': TeFinancialChart;
  }
}
