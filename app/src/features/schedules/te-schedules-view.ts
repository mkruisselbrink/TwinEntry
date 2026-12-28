// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Scheduled Transactions & Amortized Loans workspace (`<te-schedules-view>`).
 */

import {
  ZERO_RATIONAL,
  absRational,
  computeAccountBalances,
  computeLoanAmortizationBreakdown,
  computeLoanPeriodicPayment,
  currencySpecForCommodity,
  extractSchedulePrimaryDisplay,
  formatDecimal,
  formatMoney,
  getUpcomingScheduleOccurrences,
  isKmyAutoCalcSentinel,
  isNegativeRational,
  isScheduleFinished,
  resolveLoanInterestRate,
  smallestFractionForCommodity,
  type HolidayCalendarRegion,
  type IsoDate,
  type LedgerState,
  type ScheduleType,
  type UpcomingScheduleOccurrence,
} from '@twinentry/core';
import { teDataTableCss, teSurfaceCss, teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import '../../shared/te-upcoming-occurrences.js';
import { loadAppSettings, subscribeAppSettings } from '../../state/app-settings.js';
import { emitLedgerCommand, requestActionConfirmation } from '../../state/command-event.js';
import '../../shared/te-loan-dialog.js';
import type { TeLoanDialog } from '../../shared/te-loan-dialog.js';
import './te-schedule-calendar.js';
import '../../shared/te-schedule-editor-dialog.js';
import type { TeScheduleEditorDialog } from '../../shared/te-schedule-editor-dialog.js';

/** Scheduled Transactions workspace view (`<te-schedules-view>`) with Upcoming, All Schedules, and Calendar tabs. */
@customElement('te-schedules-view')
export class TeSchedulesView extends LitElement {
  static styles = [
    teTokensCss,
    teSurfaceCss,
    teDataTableCss,
    css`
      :host {
        display: block;
        height: 100%;
        overflow-y: auto;
        padding: 16px 20px 28px;
      }

      .wrap {
        max-width: 1280px;
        margin: 0 auto;
        display: flex;
        flex-direction: column;
        gap: 16px;
      }

      .head-row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
      }

      .head-title {
        margin: 0;
        font-size: 16px;
        font-weight: 700;
      }

      .filter-pills {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }

      .card {
        background: var(--_te-bg-surface);
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-md);
        overflow: hidden;
      }

      .card-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 10px 14px;
        background: var(--_te-bg-subtle);
        border-bottom: 1px solid var(--_te-border);
      }

      .card-title {
        margin: 0;
        font-size: 13px;
        font-weight: 700;
      }

      table {
        width: 100%;
        border-collapse: collapse;
        font-size: 12px;
      }

      th {
        padding: 7px 12px;
        text-align: left;
        font-weight: 600;
        color: var(--_te-text-muted);
        border-bottom: 1px solid var(--_te-border-strong);
        background: var(--_te-bg-surface);
      }

      th.te-num {
        text-align: right;
      }

      td {
        padding: 7px 12px;
        border-bottom: 1px solid var(--_te-border);
      }

      tr:last-child td {
        border-bottom: none;
      }

      .badge-gap {
        margin-left: 6px;
      }

      .badge-gap-sm {
        margin-left: 4px;
      }

      .actions-cell {
        white-space: nowrap;
      }

      .show-finished-toggle {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        font-size: 12px;
      }
    `,
  ];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ type: String })
  public referenceDate: IsoDate = '';

  @state()
  private typeFilter: 'all' | ScheduleType = 'all';

  @state()
  private viewMode: 'list' | 'calendar' = 'list';

  @state()
  private showFinishedSchedules = false;

  @state()
  private holidayRegion: HolidayCalendarRegion = loadAppSettings().holidayRegion;

  private unsubSettings?: () => void;

  public override connectedCallback(): void {
    super.connectedCallback();
    this.holidayRegion = loadAppSettings().holidayRegion;
    this.unsubSettings = subscribeAppSettings((next) => {
      this.holidayRegion = next.holidayRegion;
    });
  }

  public override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.unsubSettings?.();
    this.unsubSettings = undefined;
  }

  protected render() {
    if (!this.ledgerState) return nothing;

    const upcoming = getUpcomingScheduleOccurrences(
      this.ledgerState,
      this.referenceDate,
      60,
      this.holidayRegion,
    ).filter((u) => this.typeFilter === 'all' || u.type === this.typeFilter);

    const matchingTypeSchedules = Object.values(this.ledgerState.schedules).filter(
      (s) => this.typeFilter === 'all' || s.type === this.typeFilter,
    );
    const finishedCount = matchingTypeSchedules.filter((s) => isScheduleFinished(s)).length;
    const allSchedules = matchingTypeSchedules
      .filter((s) => this.showFinishedSchedules || !isScheduleFinished(s))
      .sort((a, b) => a.nextDueDate.localeCompare(b.nextDueDate));

    const summary = computeAccountBalances(this.ledgerState, this.referenceDate);
    const loanAccounts = Object.values(this.ledgerState.accounts).filter(
      (a) => !a.closed && (a.type === 'loan' || a.type === 'asset-loan'),
    );

    return html`
      <div class="wrap">
        <div class="head-row">
          <h1 class="head-title">Scheduled Transactions & Amortized Loans</h1>
          <div class="filter-pills">
            <button
              type="button"
              class="te-btn te-btn-sm ${this.viewMode === 'list' ? 'te-btn-primary' : ''}"
              data-testid="sched-view-list-btn"
              @click=${() => {
                this.viewMode = 'list';
              }}
            >
              List
            </button>
            <button
              type="button"
              class="te-btn te-btn-sm ${this.viewMode === 'calendar' ? 'te-btn-primary' : ''}"
              data-testid="sched-view-calendar-btn"
              @click=${() => {
                this.viewMode = 'calendar';
              }}
            >
              Calendar
            </button>
            ${(['all', 'bill', 'deposit', 'transfer', 'loan-payment'] as const).map(
              (f) => html`
                <button
                  type="button"
                  class="te-btn te-btn-sm ${this.typeFilter === f ? 'te-btn-primary' : ''}"
                  @click=${() => {
                    this.typeFilter = f;
                  }}
                >
                  ${
                    f === 'all'
                      ? 'All'
                      : f === 'loan-payment'
                        ? 'Loans'
                        : f.charAt(0).toUpperCase() + f.slice(1) + 's'
                  }
                </button>
              `,
            )}
            <button
              type="button"
              class="te-btn te-btn-primary te-btn-sm"
              data-testid="open-schedule-editor-btn"
              @click=${() => {
                this.renderRoot
                  .querySelector<TeScheduleEditorDialog>('te-schedule-editor-dialog')
                  ?.openCreate();
              }}
            >
              + New Schedule
            </button>
            <button
              type="button"
              class="te-btn te-btn-sm"
              data-testid="open-loan-wizard-btn"
              @click=${() => {
                this.renderRoot.querySelector<TeLoanDialog>('te-loan-dialog')?.openCreate();
              }}
            >
              + New Loan
            </button>
          </div>
        </div>

        ${
          this.viewMode === 'calendar'
            ? html`
                <te-schedule-calendar
                  .ledgerState=${this.ledgerState}
                  .referenceDate=${this.referenceDate}
                  .typeFilter=${this.typeFilter}
                ></te-schedule-calendar>
              `
            : html`
                <section class="card" data-doc-region="schedules-upcoming">
                  <div class="card-head">
                    <h2 class="card-title">Due & Upcoming Occurrences (Next 60 Days)</h2>
                  </div>
                  <te-upcoming-occurrences
                    .ledgerState=${this.ledgerState}
                    .occurrences=${upcoming}
                    .showCounterAccount=${true}
                    enterButtonLabel="Post Now"
                    enterTestIdPrefix="sched-enter-"
                    emptyMessage="No scheduled occurrences due in the next 60 days."
                    @skip-schedule=${(e: CustomEvent<UpcomingScheduleOccurrence>) => {
                      e.stopPropagation();
                      emitLedgerCommand(this, {
                        type: 'skip-schedule-occurrence',
                        scheduleId: e.detail.scheduleId,
                        rawDueDate: e.detail.rawDueDate,
                      });
                    }}
                  ></te-upcoming-occurrences>
                </section>
              `
        }
        ${
          loanAccounts.length > 0
            ? html`
                <section class="card" data-doc-region="loans-summary">
                  <div class="card-head">
                    <h2 class="card-title">Amortized Loans & Next Payment Split</h2>
                  </div>
                  <table>
                    <thead>
                      <tr>
                        <th scope="col">Loan Account</th>
                        <th scope="col" class="te-num">Unpaid Principal</th>
                        <th scope="col" class="te-num">Annual Rate</th>
                        <th scope="col" class="te-num">Periodic Payment</th>
                        <th scope="col" class="te-num">Next Principal</th>
                        <th scope="col" class="te-num">Next Interest</th>
                        <th scope="col" class="te-num">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${loanAccounts.map((la) => {
                        const ccySpec = currencySpecForCommodity(this.ledgerState, la.currencyId);
                        const sf = smallestFractionForCommodity(this.ledgerState, la.currencyId);
                        const bal = summary.byAccount[la.id]?.nativeTotal ?? ZERO_RATIONAL;
                        const rate = la.loan
                          ? resolveLoanInterestRate(la.loan, this.referenceDate)
                          : ZERO_RATIONAL;
                        const rawPmt = la.loan?.periodicPayment;
                        const pmt =
                          rawPmt && !isKmyAutoCalcSentinel(rawPmt)
                            ? rawPmt
                            : la.loan?.termMonths && la.loan.termMonths > 0
                              ? computeLoanPeriodicPayment(
                                  absRational(bal),
                                  rate,
                                  la.loan.termMonths,
                                  la.loan.compoundingFrequency ?? 12,
                                  sf,
                                  la.loan.finalPayment,
                                )
                              : ZERO_RATIONAL;
                        const split = computeLoanAmortizationBreakdown(
                          bal,
                          rate,
                          pmt,
                          la.loan?.compoundingFrequency ?? 12,
                          sf,
                        );
                        return html`
                          <tr>
                            <td>
                              <strong>${la.name}</strong>
                              ${
                                la.type === 'asset-loan'
                                  ? html`<span class="te-badge badge-gap">Lending</span>`
                                  : nothing
                              }
                            </td>
                            <td class="te-num ${isNegativeRational(bal) ? 'te-neg' : 'te-pos'}">
                              ${formatMoney(bal, ccySpec, sf)}
                            </td>
                            <td class="te-num">${formatDecimal(rate, 2)}%</td>
                            <td class="te-num">${formatMoney(pmt, ccySpec, sf)}</td>
                            <td class="te-num te-pos">
                              ${formatMoney(split.principalPortion, ccySpec, sf)}
                            </td>
                            <td class="te-num te-neg">
                              ${formatMoney(split.interestPortion, ccySpec, sf)}
                            </td>
                            <td class="te-num actions-cell">
                              <button
                                type="button"
                                class="te-btn te-btn-sm"
                                data-testid="edit-loan-btn-${la.id}"
                                @click=${() =>
                                  this.renderRoot
                                    .querySelector<TeLoanDialog>('te-loan-dialog')
                                    ?.openEdit(la.id, 'details')}
                              >
                                Edit Loan
                              </button>
                              <button
                                type="button"
                                class="te-btn te-btn-sm"
                                data-testid="amortization-loan-btn-${la.id}"
                                @click=${() =>
                                  this.renderRoot
                                    .querySelector<TeLoanDialog>('te-loan-dialog')
                                    ?.openEdit(la.id, 'amortization')}
                              >
                                Amortization
                              </button>
                            </td>
                          </tr>
                        `;
                      })}
                    </tbody>
                  </table>
                </section>
              `
            : nothing
        }

        <section class="card" data-doc-region="schedules-directory">
          <div class="card-head">
            <h2 class="card-title">Recurring Schedule Definitions (${allSchedules.length})</h2>
            ${
              finishedCount > 0
                ? html`<label class="show-finished-toggle">
                    <input
                      type="checkbox"
                      .checked=${this.showFinishedSchedules}
                      @change=${(e: Event) => {
                        this.showFinishedSchedules = (e.currentTarget as HTMLInputElement).checked;
                      }}
                    />
                    Show finished (${finishedCount})
                  </label>`
                : nothing
            }
          </div>

          <table>
            <thead>
              <tr>
                <th scope="col">Schedule</th>
                <th scope="col">Type</th>
                <th scope="col">Frequency</th>
                <th scope="col">Weekend Rule</th>
                <th scope="col">Next Due</th>
                <th scope="col" class="te-num">Amount</th>
                <th scope="col" class="te-num">Actions</th>
              </tr>
            </thead>
            <tbody>
              ${allSchedules.map((sch) => {
                const disp = extractSchedulePrimaryDisplay(this.ledgerState, sch);
                const ccySpec = currencySpecForCommodity(this.ledgerState, disp.currencyId);
                const sf = smallestFractionForCommodity(this.ledgerState, disp.currencyId);
                return html`
                  <tr>
                    <td>
                      <strong>${sch.name}</strong>
                      ${
                        !sch.fixed
                          ? html`<span class="te-badge badge-gap">Variable</span>`
                          : nothing
                      }
                      ${
                        sch.autoEnter
                          ? html`<span class="te-badge te-badge-ok badge-gap-sm"> Auto </span>`
                          : nothing
                      }
                    </td>
                    <td><span class="te-badge">${sch.type}</span></td>
                    <td>
                      ${
                        sch.occurrenceMultiplier > 1
                          ? `${sch.occurrenceMultiplier}× ${sch.occurrence}`
                          : sch.occurrence
                      }
                    </td>
                    <td>${sch.weekendOption}</td>
                    <td>
                      ${
                        isScheduleFinished(sch)
                          ? html`<span class="te-badge te-badge-ok">Finished</span>`
                          : sch.nextDueDate
                      }
                    </td>
                    <td class="te-num ${isNegativeRational(disp.amount) ? 'te-neg' : 'te-pos'}">
                      ${formatMoney(disp.amount, ccySpec, sf)}
                    </td>
                    <td class="te-num actions-cell">
                      <button
                        type="button"
                        class="te-btn te-btn-sm"
                        data-testid="edit-schedule-btn-${sch.id}"
                        @click=${() => {
                          this.renderRoot
                            .querySelector<TeScheduleEditorDialog>('te-schedule-editor-dialog')
                            ?.openEdit(sch.id);
                        }}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        class="te-btn te-btn-danger te-btn-sm"
                        @click=${() =>
                          requestActionConfirmation(this, {
                            title: 'Delete Schedule',
                            message: `Delete recurring schedule "${sch.name}"? Existing ledger transactions already entered will be kept.`,
                            confirmLabel: 'Delete Schedule',
                            onConfirm: () => {
                              emitLedgerCommand(this, {
                                type: 'delete-schedule',
                                scheduleId: sch.id,
                              });
                            },
                          })}
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                `;
              })}
            </tbody>
          </table>
        </section>
      </div>

      <te-loan-dialog
        .ledgerState=${this.ledgerState}
        .referenceDate=${this.referenceDate}
      ></te-loan-dialog>
      <te-schedule-editor-dialog
        .ledgerState=${this.ledgerState}
        .referenceDate=${this.referenceDate}
      ></te-schedule-editor-dialog>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-schedules-view': TeSchedulesView;
  }
}
