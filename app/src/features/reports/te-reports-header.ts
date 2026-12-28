// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Header action bar component (`<te-reports-header>`) for `<te-reports-view>`,
 * providing catalog sidebar toggle, active title/subtitle, active filter pill,
 * chart toggle, favorite pin, Configure, Save As, CSV export, and Print / PDF actions.
 */

import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';

/**
 * Reports Hub header bar (`<te-reports-header>`) with title, filter status pill, and report actions.
 *
 * @fires toggle-catalog - Emitted when the catalog sidebar toggle button is clicked.
 * @fires clear-filters - Emitted when the active filter pill clear button is clicked.
 * @fires toggle-chart - Emitted when the Chart visibility toggle button is clicked.
 * @fires toggle-favorite - Emitted when the Favorite pin/unpin button is clicked.
 * @fires configure-report - Emitted when the Configure button is clicked.
 * @fires save-as-report - Emitted when the Save As button is clicked.
 * @fires export-csv - Emitted when the CSV export button is clicked.
 * @fires print-report - Emitted when the Print / PDF button is clicked.
 */
@customElement('te-reports-header')
export class TeReportsHeader extends LitElement {
  static styles = [
    teTokensCss,
    css`
      :host {
        display: block;
      }

      .report-header {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 10px 14px;
        padding-bottom: 10px;
        border-bottom: 1px solid var(--_te-border);
      }

      .report-title-group {
        display: flex;
        align-items: center;
        gap: 10px;
        min-width: 0;
      }

      .report-title-text {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
      }

      .report-title-text h2 {
        margin: 0;
        font-size: 17px;
        font-weight: 800;
        letter-spacing: -0.01em;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .report-subtitle {
        font-size: 12px;
        color: var(--_te-text-muted);
      }

      .report-actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px;
      }

      .filter-pill {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 2px 8px;
        border-radius: 999px;
        background: var(--_te-bg-selected);
        border: 1px solid var(--_te-accent);
        font-size: 11px;
        font-weight: 600;
      }

      .filter-pill button {
        border: none;
        background: transparent;
        color: inherit;
        font: inherit;
        cursor: pointer;
        padding: 0 2px;
      }

      @media print {
        .report-actions,
        .catalog-toggle-btn {
          display: none !important;
        }
      }
    `,
  ];

  @property({ type: String }) public activeTitle = '';
  @property({ type: String }) public subtitle = '';
  @property({ type: Boolean }) public isFavorite = false;
  @property({ type: Boolean }) public catalogCollapsed = false;
  @property({ type: Boolean }) public showFilterBadge = false;
  @property({ type: Boolean }) public chartCapable = false;
  @property({ type: Boolean }) public isChartShown = false;
  @property({ type: Boolean }) public canExportCsv = false;

  private emit(name: string): void {
    this.dispatchEvent(new CustomEvent(name, { bubbles: true, composed: true }));
  }

  protected render() {
    return html`
      <header class="report-header" data-testid="report-header">
        <div class="report-title-group">
          <button
            type="button"
            class="te-btn te-btn-sm catalog-toggle-btn"
            data-testid="reports-catalog-toggle"
            title=${this.catalogCollapsed ? 'Show reports catalog' : 'Hide reports catalog'}
            aria-label="Toggle reports catalog"
            @click=${() => this.emit('toggle-catalog')}
          >
            ☰
          </button>
          <div class="report-title-text">
            <h2 data-testid="report-active-title">${this.activeTitle}</h2>
            ${this.subtitle ? html`<span class="report-subtitle">${this.subtitle}</span>` : nothing}
          </div>
          ${
            this.showFilterBadge
              ? html`
                  <span class="filter-pill" data-testid="report-active-filter-pill">
                    Filtered
                    <button
                      type="button"
                      title="Clear report filters"
                      aria-label="Clear report filters"
                      @click=${() => this.emit('clear-filters')}
                    >
                      ×
                    </button>
                  </span>
                `
              : nothing
          }
        </div>

        <div class="report-actions">
          ${
            this.chartCapable
              ? html`
                  <button
                    type="button"
                    class="te-btn te-btn-sm ${this.isChartShown ? 'te-btn-primary' : ''}"
                    data-testid="report-toggle-chart-btn"
                    aria-pressed=${this.isChartShown ? 'true' : 'false'}
                    title=${this.isChartShown ? 'Hide chart' : 'Show chart'}
                    @click=${() => this.emit('toggle-chart')}
                  >
                    Chart
                  </button>
                `
              : nothing
          }
          <button
            type="button"
            class="te-btn te-btn-sm"
            data-testid="report-favorite-btn"
            title=${this.isFavorite ? 'Unpin favorite' : 'Pin to Favorites'}
            @click=${() => this.emit('toggle-favorite')}
          >
            ${this.isFavorite ? '★ Favorited' : '☆ Favorite'}
          </button>
          <button
            type="button"
            class="te-btn te-btn-sm"
            data-testid="report-configure-btn"
            @click=${() => this.emit('configure-report')}
          >
            Configure…
          </button>
          <button
            type="button"
            class="te-btn te-btn-sm"
            data-testid="report-save-as-btn"
            @click=${() => this.emit('save-as-report')}
          >
            Save As…
          </button>
          ${
            this.canExportCsv
              ? html`<button
                  type="button"
                  class="te-btn te-btn-sm"
                  data-testid="report-export-csv-btn"
                  @click=${() => this.emit('export-csv')}
                >
                  CSV
                </button>`
              : nothing
          }
          <button
            type="button"
            class="te-btn te-btn-sm"
            data-testid="report-print-btn"
            @click=${() => this.emit('print-report')}
          >
            Print / PDF
          </button>
        </div>
      </header>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-reports-header': TeReportsHeader;
  }
}
