// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Interactive SVG financial chart component (`<te-financial-chart>`) supporting
 * `'net-worth'`, `'income-expense'`, `'category-bars'`, `'pie'`, and `'ring'`.
 */

import { teTokensCss } from '@twinentry/ui';
import { LitElement, html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { renderCartesianChart } from './render-cartesian.js';
import { renderCategoryBarsChart, renderPieOrRingChart } from './render-categorical.js';
import type { ChartDatum } from './scale.js';
import { teFinancialChartCss } from './te-financial-chart.css.js';

export {
  computeNiceAxisBound,
  computeNiceAxisScale,
  selectAxisLabelIndices,
  type ChartDatum,
  type NiceAxisScale,
} from './scale.js';

@customElement('te-financial-chart')
export class TeFinancialChart extends LitElement {
  static styles = [teTokensCss, teFinancialChartCss];

  @property({ type: String })
  public chartTitle = '';

  @property({ type: String })
  public mode: 'net-worth' | 'income-expense' | 'category-bars' | 'pie' | 'ring' = 'income-expense';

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
      }),
    );
  }

  private handleSvgItemKeyDown(ev: KeyboardEvent, item: ChartDatum): void {
    if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      this.emitDrilldown(item);
    }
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
          ${
            hovered && this.mode !== 'category-bars' && !isPieMode
              ? html`<span class="hud-pill">
                  ${hovered.label}: ${hovered.formattedPrimary}
                  ${hovered.formattedSecondary ? ` · ${hovered.formattedSecondary}` : ''}
                  ${hovered.formattedNet ? ` · Net ${hovered.formattedNet}` : ''}
                </span>`
              : nothing
          }
          <div class="legend">
            ${
              this.mode === 'income-expense'
                ? html`
                    <span
                      ><i class="legend-dot" style="background:var(--_te-positive)"></i>Income</span
                    >
                    <span
                      ><i class="legend-dot" style="background:var(--_te-negative)"></i
                      >Expense</span
                    >
                    <span
                      ><i class="legend-dot" style="background:var(--_te-accent-strong)"></i
                      >Net</span
                    >
                  `
                : this.mode === 'net-worth'
                  ? html`
                      <span
                        ><i class="legend-dot" style="background:var(--_te-positive)"></i
                        >Assets</span
                      >
                      <span
                        ><i class="legend-dot" style="background:var(--_te-negative)"></i
                        >Liabilities</span
                      >
                      <span
                        ><i class="legend-dot" style="background:var(--_te-accent-strong)"></i>Net
                        Worth</span
                      >
                    `
                  : html`<span
                      >Click any ${isPieMode ? 'slice' : 'bar'} to inspect transactions</span
                    >`
            }
          </div>
        </div>
        ${
          this.mode === 'category-bars'
            ? renderCategoryBarsChart(this.data, (d) => this.emitDrilldown(d))
            : this.mode === 'pie' || this.mode === 'ring'
              ? renderPieOrRingChart({
                  chartTitle: this.chartTitle,
                  data: this.data,
                  isRing: this.mode === 'ring',
                  hoveredIndex: this.hoveredIndex,
                  onHover: (idx) => {
                    this.hoveredIndex = idx;
                  },
                  onDrilldown: (d) => this.emitDrilldown(d),
                })
              : renderCartesianChart({
                  mode: this.mode,
                  chartTitle: this.chartTitle,
                  data: this.data,
                  hoveredIndex: this.hoveredIndex,
                  onHover: (idx) => {
                    this.hoveredIndex = idx;
                  },
                  onDrilldown: (d) => this.emitDrilldown(d),
                  onItemKeyDown: (e, d) => this.handleSvgItemKeyDown(e, d),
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
