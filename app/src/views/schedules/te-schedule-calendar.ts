// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Monthly Scheduled Transactions Calendar Grid (`<te-schedule-calendar>`).
 *
 * Displays all projected unrecorded occurrences in the selected month via
 * `getScheduleOccurrencesInRange`, with Prev/Today/Next navigation, daily net
 * cash impact, and click-to-inspect inline Enter / Edit / Skip popover actions.
 */

import {
  addMonthsIso,
  currencySpecForCommodity,
  dayOfWeekIso,
  daysInMonth,
  endOfMonthIso,
  formatIsoDateParts,
  formatMoney,
  getScheduleOccurrencesInRange,
  isNegativeRational,
  parseIsoDateParts,
  smallestFractionForCommodity,
  startOfMonthIso,
  sumRationals,
  todayIsoDate,
  type IsoDate,
  type LedgerState,
  type ScheduleType,
  type ScheduledCalendarOccurrence,
} from '@twinentry/core';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

@customElement('te-schedule-calendar')
export class TeScheduleCalendar extends LitElement {
  static styles = [
    teTokensCss,
    css`
      :host {
        display: block;
      }

      .cal-card {
        background: var(--_te-bg-surface);
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-md);
        overflow: hidden;
      }

      .cal-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 10px 14px;
        background: var(--_te-bg-subtle);
        border-bottom: 1px solid var(--_te-border);
        gap: 10px;
      }

      .cal-title {
        margin: 0;
        font-size: 14px;
        font-weight: 700;
      }

      .cal-nav {
        display: flex;
        align-items: center;
        gap: 6px;
      }

      .weekdays {
        display: grid;
        grid-template-columns: repeat(7, 1fr);
        border-bottom: 1px solid var(--_te-border-strong);
        background: var(--_te-bg-subtle);
      }

      .weekday {
        padding: 6px 8px;
        font-size: 11px;
        font-weight: 600;
        color: var(--_te-text-muted);
        text-align: center;
      }

      .grid {
        display: grid;
        grid-template-columns: repeat(7, minmax(0, 1fr));
      }

      .cell {
        min-height: 92px;
        padding: 6px;
        border-right: 1px solid var(--_te-border);
        border-bottom: 1px solid var(--_te-border);
        display: flex;
        flex-direction: column;
        gap: 4px;
        min-width: 0;
      }

      .cell:nth-child(7n) {
        border-right: none;
      }

      .cell.empty {
        background: var(--_te-bg-subtle);
        opacity: 0.45;
      }

      .cell.today {
        background: color-mix(in srgb, var(--_te-accent) 7%, var(--_te-bg-surface));
      }

      .day-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 4px;
        font-size: 11px;
      }

      .day-num {
        font-weight: 700;
        color: var(--_te-text-muted);
      }

      .cell.today .day-num {
        color: var(--_te-accent);
      }

      .day-net {
        font-size: 10px;
        font-variant-numeric: tabular-nums;
      }

      .occ-pill {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 4px;
        width: 100%;
        padding: 3px 6px;
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-sm);
        background: var(--_te-bg-subtle);
        color: inherit;
        font: inherit;
        font-size: 11px;
        text-align: left;
        cursor: pointer;
        overflow: hidden;
      }

      .occ-pill:hover {
        border-color: var(--_te-accent);
      }

      .occ-pill.overdue {
        border-color: color-mix(in srgb, var(--_te-negative) 55%, var(--_te-border));
        background: color-mix(in srgb, var(--_te-negative) 10%, var(--_te-bg-surface));
      }

      .occ-pill.deposit {
        border-color: color-mix(in srgb, var(--_te-positive) 45%, var(--_te-border));
      }

      .occ-name {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        font-weight: 600;
      }

      .detail-bar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 10px 14px;
        border-top: 1px solid var(--_te-border-strong);
        background: var(--_te-bg-subtle);
        font-size: 12px;
      }

      .detail-actions {
        display: flex;
        align-items: center;
        gap: 6px;
      }
    `,
  ];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ type: String })
  public referenceDate: IsoDate = '';

  @property({ type: String })
  public typeFilter: 'all' | ScheduleType = 'all';

  @state()
  private monthAnchor: IsoDate = '';

  @state()
  private selectedOcc: ScheduledCalendarOccurrence | null = null;

  protected willUpdate(): void {
    if (!this.monthAnchor) {
      this.monthAnchor = startOfMonthIso(this.referenceDate || todayIsoDate());
    }
  }

  private shiftMonth(delta: number): void {
    this.monthAnchor = startOfMonthIso(addMonthsIso(this.monthAnchor, delta, 1));
    this.selectedOcc = null;
  }

  protected render() {
    if (!this.ledgerState) return nothing;

    const refDate = this.referenceDate || todayIsoDate();
    const anchor = this.monthAnchor || startOfMonthIso(refDate);
    const parts = parseIsoDateParts(anchor);
    if (!parts) return nothing;

    const monthStart = startOfMonthIso(anchor);
    const monthEnd = endOfMonthIso(anchor);
    const firstDow = dayOfWeekIso(monthStart);
    const totalDays = daysInMonth(parts.year, parts.month);

    const occurrences = getScheduleOccurrencesInRange(
      this.ledgerState,
      monthStart,
      monthEnd,
      refDate
    ).filter((o) => this.typeFilter === 'all' || o.type === this.typeFilter);

    const byDate = new Map<IsoDate, ScheduledCalendarOccurrence[]>();
    for (const occ of occurrences) {
      const list = byDate.get(occ.adjustedDueDate) ?? [];
      list.push(occ);
      byDate.set(occ.adjustedDueDate, list);
    }

    const baseCcy = this.ledgerState.fileMeta.baseCurrencyId;
    const baseSpec = currencySpecForCommodity(this.ledgerState, baseCcy);
    const baseSf = smallestFractionForCommodity(this.ledgerState, baseCcy);

    const leadingBlanks = Array.from({ length: firstDow }, () => null);
    const days = Array.from({ length: totalDays }, (_, i) => i + 1);
    const trailingCount = (7 - ((leadingBlanks.length + days.length) % 7)) % 7;
    const trailingBlanks = Array.from({ length: trailingCount }, () => null);

    return html`
      <section class="cal-card" data-testid="schedule-calendar">
        <div class="cal-head">
          <h2 class="cal-title">${MONTH_NAMES[parts.month - 1]} ${parts.year}</h2>
          <div class="cal-nav">
            <button
              type="button"
              class="te-btn te-btn-sm"
              data-testid="cal-prev-month"
              @click=${() => this.shiftMonth(-1)}
            >
              ‹ Prev
            </button>
            <button
              type="button"
              class="te-btn te-btn-sm"
              @click=${() => {
                this.monthAnchor = startOfMonthIso(refDate);
                this.selectedOcc = null;
              }}
            >
              Today
            </button>
            <button
              type="button"
              class="te-btn te-btn-sm"
              data-testid="cal-next-month"
              @click=${() => this.shiftMonth(1)}
            >
              Next ›
            </button>
          </div>
        </div>

        <div class="weekdays">
          ${WEEKDAYS.map((w) => html`<div class="weekday">${w}</div>`)}
        </div>

        <div class="grid">
          ${leadingBlanks.map(() => html`<div class="cell empty"></div>`)}
          ${days.map((dayNum) => {
            const iso = formatIsoDateParts({
              year: parts.year,
              month: parts.month,
              day: dayNum,
            });
            const dayOccs = byDate.get(iso) ?? [];
            const dayNet =
              dayOccs.length > 0 ? sumRationals(dayOccs.map((o) => o.amount)) : null;

            return html`
              <div class="cell ${iso === refDate ? 'today' : ''}">
                <div class="day-head">
                  <span class="day-num">${dayNum}</span>
                  ${dayNet
                    ? html`
                        <span
                          class="day-net ${isNegativeRational(dayNet)
                            ? 'te-neg'
                            : 'te-pos'}"
                        >
                          ${formatMoney(dayNet, baseSpec, baseSf)}
                        </span>
                      `
                    : nothing}
                </div>
                ${dayOccs.map((occ) => {
                  const spec = currencySpecForCommodity(
                    this.ledgerState,
                    occ.currencyId
                  );
                  const sf = smallestFractionForCommodity(
                    this.ledgerState,
                    occ.currencyId
                  );
                  return html`
                    <button
                      type="button"
                      class="occ-pill ${occ.isOverdue ? 'overdue' : ''} ${occ.type}"
                      data-testid="cal-occ-${occ.scheduleId}-${occ.rawDueDate}"
                      @click=${() => {
                        this.selectedOcc = occ;
                      }}
                    >
                      <span class="occ-name">${occ.name}</span>
                      <span class="te-num">${formatMoney(occ.amount, spec, sf)}</span>
                    </button>
                  `;
                })}
              </div>
            `;
          })}
          ${trailingBlanks.map(() => html`<div class="cell empty"></div>`)}
        </div>

        ${this.selectedOcc
          ? (() => {
              const occ = this.selectedOcc;
              const spec = currencySpecForCommodity(this.ledgerState, occ.currencyId);
              const sf = smallestFractionForCommodity(this.ledgerState, occ.currencyId);
              const acctName =
                this.ledgerState.accounts[occ.primaryAccountId]?.name ??
                occ.primaryAccountId;
              return html`
                <div class="detail-bar" data-testid="cal-selected-detail">
                  <div>
                    <strong>${occ.name}</strong>
                    · ${occ.adjustedDueDate} · ${acctName}
                    ${occ.counterAccountLabel ? ` → ${occ.counterAccountLabel}` : ''}
                    ·
                    <strong
                      class="te-num ${isNegativeRational(occ.amount)
                        ? 'te-neg'
                        : 'te-pos'}"
                    >
                      ${formatMoney(occ.amount, spec, sf)}
                    </strong>
                  </div>
                  <div class="detail-actions">
                    <button
                      type="button"
                      class="te-btn te-btn-primary te-btn-sm"
                      data-testid="cal-enter-btn"
                      @click=${() => {
                        this.dispatchEvent(
                          new CustomEvent('enter-schedule', {
                            detail: occ,
                            bubbles: true,
                            composed: true,
                          })
                        );
                        this.selectedOcc = null;
                      }}
                    >
                      ${occ.fixed ? 'Enter Now' : 'Enter…'}
                    </button>
                    ${occ.fixed
                      ? html`
                          <button
                            type="button"
                            class="te-btn te-btn-sm"
                            @click=${() => {
                              this.dispatchEvent(
                                new CustomEvent('enter-schedule-edit', {
                                  detail: occ,
                                  bubbles: true,
                                  composed: true,
                                })
                              );
                              this.selectedOcc = null;
                            }}
                          >
                            Edit…
                          </button>
                        `
                      : nothing}
                    <button
                      type="button"
                      class="te-btn te-btn-sm"
                      data-testid="cal-skip-btn"
                      @click=${() => {
                        this.dispatchEvent(
                          new CustomEvent('skip-schedule', {
                            detail: occ,
                            bubbles: true,
                            composed: true,
                          })
                        );
                        this.selectedOcc = null;
                      }}
                    >
                      Skip
                    </button>
                  </div>
                </div>
              `;
            })()
          : nothing}
      </section>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-schedule-calendar': TeScheduleCalendar;
  }
}
