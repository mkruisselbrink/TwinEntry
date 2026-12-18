// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Report date-range, fiscal/calendar year stepper, and interval toolbar
 * (`<te-report-period-bar>`), extracted from `<te-reports-view>`.
 */

import {
  fiscalYearStartForDate,
  parseIsoDateParts,
  type IsoDate,
  type ReportInterval,
  type ReportRangePresetId,
} from '@twinentry/core';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';

const MONTH_SHORT_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

/** Shared report date-range, calendar/fiscal year stepper, and interval selector bar (`<te-report-period-bar>`). */
@customElement('te-report-period-bar')
export class TeReportPeriodBar extends LitElement {
  static styles = [
    teTokensCss,
    css`
      :host {
        display: block;
      }

      .period-panel {
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding: 10px 12px;
        background: var(--_te-bg-surface);
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-md);
        font-size: 12px;
      }

      .period-row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 8px 12px;
      }

      .quick-pills,
      .year-stepper {
        display: inline-flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px;
      }

      .custom-dates {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 10px;
        color: var(--_te-text-muted);
      }

      .custom-dates label {
        display: inline-flex;
        align-items: center;
        gap: 5px;
      }

      .divider {
        width: 1px;
        height: 20px;
        background: var(--_te-border);
      }

      .inline-select-label {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        color: var(--_te-text-muted);
      }

      .interval-select-label {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        color: var(--_te-text-muted);
      }

      @media print {
        :host {
          display: none !important;
        }
      }
    `,
  ];

  @property({ type: String }) public activePreset: ReportRangePresetId = 'ytd';
  @property({ attribute: false }) public selectedYearStart: number | null = null;
  @property({ type: Number }) public fiscalStartMonth = 1;
  @property({ attribute: false }) public availableYears: readonly number[] = [];
  @property({ type: String }) public startDate: IsoDate = '';
  @property({ type: String }) public endDate: IsoDate = '';
  @property({ type: String }) public referenceDate: IsoDate = '';
  @property({ type: Boolean }) public showsInterval = false;
  @property({ type: String }) public intervalChoice: 'auto' | ReportInterval = 'auto';
  @property({ type: String }) public resolvedInterval: ReportInterval = 'month';

  private emit(name: string, detail: unknown): void {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }

  private formatYearLabel(startYear: number): string {
    if (this.fiscalStartMonth === 1) return `${startYear}`;
    const endYear = startYear + 1;
    const startM = MONTH_SHORT_NAMES[this.fiscalStartMonth - 1];
    const endM = MONTH_SHORT_NAMES[(this.fiscalStartMonth + 10) % 12];
    return `FY ${startYear}–${String(endYear % 100).padStart(2, '0')} (${startM} ${startYear} – ${endM} ${endYear})`;
  }

  protected render() {
    const rangePresets: ReadonlyArray<{
      id: Exclude<ReportRangePresetId, 'year' | 'custom'>;
      label: string;
    }> = [
      { id: 'this-month', label: 'This Month' },
      { id: 'this-quarter', label: 'This Quarter' },
      { id: 'ytd', label: this.fiscalStartMonth === 1 ? 'YTD' : 'FYTD' },
      { id: 'last-12m', label: 'Last 12M' },
      { id: '3y', label: '3Y' },
      { id: '5y', label: '5Y' },
      { id: 'all-time', label: 'All Time' },
    ];

    const minYear = this.availableYears[this.availableYears.length - 1] ?? 2026;
    const maxYear = this.availableYears[0] ?? 2026;
    const currentEffectiveYear =
      this.selectedYearStart ??
      parseIsoDateParts(
        fiscalYearStartForDate(this.endDate || this.referenceDate, this.fiscalStartMonth),
      )?.year ??
      maxYear;
    const resolvedIntervalName =
      this.resolvedInterval === 'year'
        ? 'Yearly'
        : this.resolvedInterval === 'quarter'
          ? 'Quarterly'
          : this.resolvedInterval === 'bimonth'
            ? 'Bi-Monthly'
            : this.resolvedInterval === 'week'
              ? 'Weekly'
              : this.resolvedInterval === 'day'
                ? 'Daily'
                : this.resolvedInterval === 'none'
                  ? 'Single Column'
                  : 'Monthly';

    return html`
      <div class="period-panel">
        <div class="period-row">
          <div class="quick-pills" role="group" aria-label="Quick date range presets">
            ${rangePresets.map(
              (rp) => html`
                <button
                  type="button"
                  class="te-btn te-btn-sm ${this.activePreset === rp.id ? 'te-btn-primary' : ''}"
                  data-testid="report-range-${rp.id}"
                  @click=${() => this.emit('select-preset', { preset: rp.id })}
                >
                  ${rp.label}
                </button>
              `,
            )}
          </div>

          <div class="year-stepper">
            <button
              type="button"
              class="te-btn te-btn-sm"
              data-testid="report-prev-year-btn"
              aria-label="Previous year"
              title="Previous year"
              ?disabled=${currentEffectiveYear <= minYear && this.activePreset === 'year'}
              @click=${() => this.emit('step-year', { delta: -1 })}
            >
              ‹
            </button>
            <select
              class="te-select"
              aria-label="Select specific year or fiscal year"
              data-testid="report-year-select"
              .value=${
                this.activePreset === 'year' && this.selectedYearStart !== null
                  ? String(this.selectedYearStart)
                  : ''
              }
              @change=${(e: Event) => {
                const val = Number((e.currentTarget as HTMLSelectElement).value);
                if (Number.isInteger(val) && val > 0) {
                  this.emit('select-year', { startYear: val });
                }
              }}
            >
              <option
                value=""
                ?selected=${this.activePreset !== 'year' || this.selectedYearStart === null}
              >
                ${this.fiscalStartMonth === 1 ? 'Pick Year…' : 'Pick Fiscal Year…'}
              </option>
              ${this.availableYears.map(
                (y) =>
                  html`<option
                    value=${String(y)}
                    ?selected=${this.activePreset === 'year' && this.selectedYearStart === y}
                  >
                    ${this.formatYearLabel(y)}
                  </option>`,
              )}
            </select>
            <button
              type="button"
              class="te-btn te-btn-sm"
              data-testid="report-next-year-btn"
              aria-label="Next year"
              title="Next year"
              ?disabled=${currentEffectiveYear >= maxYear && this.activePreset === 'year'}
              @click=${() => this.emit('step-year', { delta: 1 })}
            >
              ›
            </button>

            <span class="divider" aria-hidden="true"></span>

            <label class="inline-select-label">
              Year Starts:
              <select
                class="te-select"
                aria-label="Fiscal year start month"
                data-testid="report-fy-month-select"
                .value=${String(this.fiscalStartMonth)}
                @change=${(e: Event) => {
                  const month = Number((e.currentTarget as HTMLSelectElement).value) || 1;
                  this.emit('fiscal-month-change', { month });
                }}
              >
                ${MONTH_SHORT_NAMES.map(
                  (name, idx) =>
                    html`<option
                      value=${String(idx + 1)}
                      ?selected=${this.fiscalStartMonth === idx + 1}
                    >
                      ${idx === 0 ? 'Jan (Calendar)' : `${name} (Fiscal)`}
                    </option>`,
                )}
              </select>
            </label>
          </div>
        </div>

        <div class="period-row">
          <div class="custom-dates">
            <label>
              From:
              <input
                type="date"
                class="te-input"
                data-testid="report-start-date-input"
                .value=${this.startDate}
                @input=${(e: Event) =>
                  this.emit('custom-date-change', {
                    startDate: (e.currentTarget as HTMLInputElement).value as IsoDate,
                    endDate: this.endDate,
                  })}
              />
            </label>
            <label>
              To:
              <input
                type="date"
                class="te-input"
                data-testid="report-end-date-input"
                .value=${this.endDate}
                @input=${(e: Event) =>
                  this.emit('custom-date-change', {
                    startDate: this.startDate,
                    endDate: (e.currentTarget as HTMLInputElement).value as IsoDate,
                  })}
              />
            </label>
          </div>

          ${
            this.showsInterval
              ? html`<label class="interval-select-label">
                  Interval:
                  <select
                    class="te-select"
                    aria-label="Report bucketing interval"
                    data-testid="report-interval-select"
                    .value=${this.intervalChoice}
                    @change=${(e: Event) =>
                      this.emit('interval-change', {
                        interval: (e.currentTarget as HTMLSelectElement).value as
                          'auto' | ReportInterval,
                      })}
                  >
                    <option value="auto" ?selected=${this.intervalChoice === 'auto'}>
                      Auto (${resolvedIntervalName})
                    </option>
                    <option value="month" ?selected=${this.intervalChoice === 'month'}>
                      Monthly
                    </option>
                    <option value="bimonth" ?selected=${this.intervalChoice === 'bimonth'}>
                      Bi-Monthly
                    </option>
                    <option value="quarter" ?selected=${this.intervalChoice === 'quarter'}>
                      Quarterly
                    </option>
                    <option value="year" ?selected=${this.intervalChoice === 'year'}>Yearly</option>
                    <option value="week" ?selected=${this.intervalChoice === 'week'}>Weekly</option>
                    <option value="day" ?selected=${this.intervalChoice === 'day'}>Daily</option>
                    <option value="none" ?selected=${this.intervalChoice === 'none'}>
                      Single Column
                    </option>
                  </select>
                </label>`
              : nothing
          }
        </div>
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-report-period-bar': TeReportPeriodBar;
  }
}
