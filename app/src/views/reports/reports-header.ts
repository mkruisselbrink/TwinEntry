// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Header action bar and `<te-report-period-bar>` template helper for `<te-reports-view>`.
 */

import {
  fiscalYearStartForDate,
  parseIsoDateParts,
  resolveFiscalOrCalendarYearRange,
  resolveReportRangePreset,
  type IsoDate,
  type LedgerDateBounds,
  type ReportInterval,
  type ReportKind,
  type ReportRangePresetId,
  type ResolvedReportDateRange,
  type SavedReportConfig,
} from '@twinentry/core';
import { html, nothing } from 'lit';
import './te-report-period-bar.js';

export interface ReportsHeaderParams {
  readonly activeTitle: string;
  readonly saved: SavedReportConfig | undefined;
  readonly catalogCollapsed: boolean;
  readonly showFilterBadge: boolean;
  readonly chartCapable: boolean;
  readonly isChartShown: boolean;
  readonly canExportCsv: boolean;
  readonly onToggleCatalog: () => void;
  readonly onClearFilters: () => void;
  readonly onToggleChart: () => void;
  readonly onToggleFavorite: () => void;
  readonly onConfigure: () => void;
  readonly onSaveAs: () => void;
  readonly onExportCsv: () => void;
  readonly onPrint: () => void;
}

export function renderReportsHeader(p: ReportsHeaderParams) {
  return html`
    <header class="report-header" data-testid="report-header">
      <div class="report-title-group">
        <button
          type="button"
          class="te-btn te-btn-sm catalog-toggle-btn"
          title=${p.catalogCollapsed ? 'Show reports catalog' : 'Hide reports catalog'}
          aria-label="Toggle reports catalog"
          @click=${p.onToggleCatalog}
        >
          ☰
        </button>
        <div class="report-title-text">
          <h2 data-testid="report-active-title">${p.activeTitle}</h2>
          ${
            p.saved?.comment
              ? html`<span class="report-subtitle">${p.saved.comment}</span>`
              : nothing
          }
        </div>
        ${
          p.showFilterBadge
            ? html`
                <span class="filter-pill" data-testid="report-active-filter-pill">
                  Filtered
                  <button
                    type="button"
                    title="Clear report filters"
                    aria-label="Clear report filters"
                    @click=${p.onClearFilters}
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
          p.chartCapable
            ? html`
                <button
                  type="button"
                  class="te-btn te-btn-sm ${p.isChartShown ? 'te-btn-primary' : ''}"
                  data-testid="report-toggle-chart-btn"
                  aria-pressed=${p.isChartShown ? 'true' : 'false'}
                  title=${p.isChartShown ? 'Hide chart' : 'Show chart'}
                  @click=${p.onToggleChart}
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
          title=${p.saved?.favorite ? 'Unpin favorite' : 'Pin to Favorites'}
          @click=${p.onToggleFavorite}
        >
          ${p.saved?.favorite ? '★ Favorited' : '☆ Favorite'}
        </button>
        <button
          type="button"
          class="te-btn te-btn-sm"
          data-testid="report-configure-btn"
          @click=${p.onConfigure}
        >
          Configure…
        </button>
        <button
          type="button"
          class="te-btn te-btn-sm"
          data-testid="report-save-as-btn"
          @click=${p.onSaveAs}
        >
          Save As…
        </button>
        ${
          p.canExportCsv
            ? html`<button
                type="button"
                class="te-btn te-btn-sm"
                data-testid="report-export-csv-btn"
                @click=${p.onExportCsv}
              >
                CSV
              </button>`
            : nothing
        }
        <button
          type="button"
          class="te-btn te-btn-sm"
          data-testid="report-print-btn"
          @click=${p.onPrint}
        >
          Print / PDF
        </button>
      </div>
    </header>
  `;
}

export interface ReportsPeriodBarParams {
  readonly reportKind: ReportKind;
  readonly activePreset: ReportRangePresetId;
  readonly selectedYearStart: number | null;
  readonly fiscalStartMonth: number;
  readonly availableYears: readonly number[];
  readonly bounds: LedgerDateBounds;
  readonly startDate: IsoDate;
  readonly endDate: IsoDate;
  readonly referenceDate: IsoDate;
  readonly intervalChoice: 'auto' | ReportInterval;
  readonly resolvedInterval: ReportInterval;
  readonly onApplyRange: (range: ResolvedReportDateRange) => void;
  readonly onFiscalMonthChange: (month: number) => void;
  readonly onIntervalChange: (interval: 'auto' | ReportInterval) => void;
}

export function renderReportsPeriodBar(p: ReportsPeriodBarParams) {
  if (p.reportKind === 'reconciliation' || p.reportKind === 'budget-vs-actual') {
    return nothing;
  }
  return html`
    <te-report-period-bar
      .activePreset=${p.activePreset}
      .selectedYearStart=${p.selectedYearStart}
      .fiscalStartMonth=${p.fiscalStartMonth}
      .availableYears=${p.availableYears}
      .startDate=${p.startDate}
      .endDate=${p.endDate}
      .referenceDate=${p.referenceDate}
      .showsInterval=${p.reportKind === 'income-expense' || p.reportKind === 'net-worth'}
      .intervalChoice=${p.intervalChoice}
      .resolvedInterval=${p.resolvedInterval}
      @select-preset=${(
        e: CustomEvent<{ preset: Exclude<ReportRangePresetId, 'year' | 'custom'> }>,
      ) =>
        p.onApplyRange(
          resolveReportRangePreset(e.detail.preset, p.referenceDate, p.fiscalStartMonth, p.bounds),
        )}
      @select-year=${(e: CustomEvent<{ startYear: number }>) =>
        p.onApplyRange(
          resolveFiscalOrCalendarYearRange(e.detail.startYear, p.fiscalStartMonth, p.referenceDate),
        )}
      @step-year=${(e: CustomEvent<{ delta: -1 | 1 }>) => {
        if (p.availableYears.length === 0) return;
        const currentRefStart =
          p.selectedYearStart ??
          parseIsoDateParts(
            fiscalYearStartForDate(p.endDate || p.referenceDate, p.fiscalStartMonth),
          )?.year ??
          p.availableYears[0];
        const clamped = Math.min(
          p.availableYears[0],
          Math.max(p.availableYears[p.availableYears.length - 1], currentRefStart + e.detail.delta),
        );
        p.onApplyRange(
          resolveFiscalOrCalendarYearRange(clamped, p.fiscalStartMonth, p.referenceDate),
        );
      }}
      @fiscal-month-change=${(e: CustomEvent<{ month: number }>) => {
        p.onFiscalMonthChange(e.detail.month);
      }}
      @custom-date-change=${(e: CustomEvent<{ startDate: IsoDate; endDate: IsoDate }>) =>
        p.onApplyRange({
          startDate: e.detail.startDate,
          endDate: e.detail.endDate,
          preset: 'custom',
          selectedYearStart: null,
        })}
      @interval-change=${(e: CustomEvent<{ interval: 'auto' | ReportInterval }>) => {
        p.onIntervalChange(e.detail.interval);
      }}
    ></te-report-period-bar>
  `;
}
