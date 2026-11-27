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
  currencySpecForCommodity,
  extractSchedulePrimaryDisplay,
  formatAccountPath,
  formatDecimal,
  formatMoney,
  getUpcomingScheduleOccurrences,
  isCategoryAccountType,
  isNegativeRational,
  isScheduleFinished,
  isStandardRootAccountId,
  isValidIsoDate,
  negRational,
  parseAmountExpression,
  quantizeRational,
  resolveLoanInterestRate,
  smallestFractionForCommodity,
  type IsoDate,
  type LedgerState,
  type ScheduleFrequency,
  type ScheduleType,
  type UpcomingScheduleOccurrence,
  type WeekendOption,
} from '@twinentry/core';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import '../components/te-upcoming-occurrences.js';
import {
  emitLedgerCommand,
  requestActionConfirmation,
} from '../state/command-event.js';
import './schedules/te-loan-dialog.js';
import type { TeLoanDialog } from './schedules/te-loan-dialog.js';
import './schedules/te-schedule-calendar.js';
import './schedules/te-schedule-editor-dialog.js';
import type { TeScheduleEditorDialog } from './schedules/te-schedule-editor-dialog.js';

@customElement('te-schedules-view')
export class TeSchedulesView extends LitElement {
  static styles = [
    teTokensCss,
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

      .form-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
        gap: 8px;
        padding: 12px 14px;
        background: var(--_te-bg-subtle);
        border-bottom: 1px solid var(--_te-border);
        align-items: end;
      }

      .field-label {
        display: flex;
        flex-direction: column;
        gap: 4px;
        font-size: 11px;
        font-weight: 600;
        color: var(--_te-text-muted);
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
  private schName = '';

  @state()
  private schType: ScheduleType = 'bill';

  @state()
  private schFrequency: ScheduleFrequency = 'monthly';

  @state()
  private schNextDate: IsoDate = '';

  @state()
  private schWeekend: WeekendOption = 'move-after';

  @state()
  private schPrimaryAccountId = '';

  @state()
  private schCounterAccountId = '';

  @state()
  private schAmount = '';

  protected willUpdate(): void {
    if (!this.schNextDate && this.referenceDate) {
      this.schNextDate = this.referenceDate;
    }
    if (!this.schPrimaryAccountId && this.ledgerState) {
      const firstPay = Object.values(this.ledgerState.accounts).find(
        (a) => !isStandardRootAccountId(a.id) && !isCategoryAccountType(a.type) && !a.closed
      );
      if (firstPay) this.schPrimaryAccountId = firstPay.id;
    }
  }

  private handleCreateSchedule(ev: Event): void {
    ev.preventDefault();
    if (!this.schName.trim() || !this.schPrimaryAccountId || !this.schCounterAccountId) {
      return;
    }
    const parsedAmt = parseAmountExpression(this.schAmount);
    if (!parsedAmt || parsedAmt.num === 0n || !isValidIsoDate(this.schNextDate)) return;

    const primaryAcct = this.ledgerState.accounts[this.schPrimaryAccountId];
    const ccy = primaryAcct?.currencyId ?? this.ledgerState.fileMeta.baseCurrencyId;
    const sf = smallestFractionForCommodity(this.ledgerState, ccy);
    const absAmt = quantizeRational(absRational(parsedAmt), sf);
    const signedPrimary = this.schType === 'deposit' ? absAmt : negRational(absAmt);

    const outcome = emitLedgerCommand(this, {
      type: 'upsert-schedule',
      schedule: {
        name: this.schName.trim(),
        type: this.schType,
        occurrence: this.schFrequency,
        occurrenceMultiplier: 1,
        startDate: this.schNextDate,
        nextDueDate: this.schNextDate,
        weekendOption: this.schWeekend,
        fixed: true,
        autoEnter: false,
        finished: false,
        recordedDates: [],
        templateTransaction: {
          id: '',
          uuid: '',
          postDate: this.schNextDate,
          commodity: ccy,
          memo: this.schName.trim(),
          splits: [
            {
              id: 'S0001',
              accountId: this.schPrimaryAccountId,
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: signedPrimary,
              shares: signedPrimary,
            },
            {
              id: 'S0002',
              accountId: this.schCounterAccountId,
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: negRational(signedPrimary),
              shares: negRational(signedPrimary),
            },
          ],
        },
      },
    });

    if (outcome.ok) {
      this.schName = '';
      this.schAmount = '';
    }
  }

  protected render() {
    if (!this.ledgerState) return nothing;

    const upcoming = getUpcomingScheduleOccurrences(
      this.ledgerState,
      this.referenceDate,
      60
    ).filter((u) => this.typeFilter === 'all' || u.type === this.typeFilter);

    const matchingTypeSchedules = Object.values(this.ledgerState.schedules).filter(
      (s) => this.typeFilter === 'all' || s.type === this.typeFilter
    );
    const finishedCount = matchingTypeSchedules.filter((s) =>
      isScheduleFinished(s)
    ).length;
    const allSchedules = matchingTypeSchedules
      .filter((s) => this.showFinishedSchedules || !isScheduleFinished(s))
      .sort((a, b) => a.nextDueDate.localeCompare(b.nextDueDate));

    const paymentAccounts = Object.values(this.ledgerState.accounts)
      .filter(
        (a) => !isStandardRootAccountId(a.id) && !isCategoryAccountType(a.type) && !a.closed
      )
      .sort((a, b) => a.name.localeCompare(b.name));

    const allCounterAccounts = Object.values(this.ledgerState.accounts)
      .filter((a) => !isStandardRootAccountId(a.id) && !a.closed)
      .sort((a, b) =>
        formatAccountPath(this.ledgerState.accounts, a.id).localeCompare(
          formatAccountPath(this.ledgerState.accounts, b.id)
        )
      );

    const summary = computeAccountBalances(this.ledgerState, this.referenceDate);
    const loanAccounts = Object.values(this.ledgerState.accounts).filter(
      (a) => !a.closed && (a.type === 'loan' || a.type === 'asset-loan')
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
                  ${f === 'all'
                    ? 'All'
                    : f === 'loan-payment'
                      ? 'Loans'
                      : f.charAt(0).toUpperCase() + f.slice(1) + 's'}
                </button>
              `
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

        ${this.viewMode === 'calendar'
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
                  enterButtonLabel="Enter Now"
                  enterTestIdPrefix="sched-enter-"
                  emptyMessage="No scheduled occurrences due in the next 60 days."
                  @skip-schedule=${(e: CustomEvent<UpcomingScheduleOccurrence>) => {
                    emitLedgerCommand(this, {
                      type: 'skip-schedule-occurrence',
                      scheduleId: e.detail.scheduleId,
                      rawDueDate: e.detail.rawDueDate,
                    });
                  }}
                ></te-upcoming-occurrences>
              </section>
            `}

        ${loanAccounts.length > 0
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
                      const ccySpec = currencySpecForCommodity(
                        this.ledgerState,
                        la.currencyId
                      );
                      const sf = smallestFractionForCommodity(
                        this.ledgerState,
                        la.currencyId
                      );
                      const bal = summary.byAccount[la.id]?.nativeTotal ?? ZERO_RATIONAL;
                      const rate = la.loan
                        ? resolveLoanInterestRate(la.loan, this.referenceDate)
                        : ZERO_RATIONAL;
                      const pmt = la.loan?.periodicPayment ?? ZERO_RATIONAL;
                      const split = computeLoanAmortizationBreakdown(
                        bal,
                        rate,
                        pmt,
                        la.loan?.compoundingFrequency ?? 12,
                        sf
                      );
                      return html`
                        <tr>
                          <td>
                            <strong>${la.name}</strong>
                            ${la.type === 'asset-loan'
                              ? html`<span class="te-badge" style="margin-left:6px">Lending</span>`
                              : nothing}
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
                          <td class="te-num" style="white-space:nowrap">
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
          : nothing}

        <section class="card" data-doc-region="schedules-directory">
          <div class="card-head">
            <h2 class="card-title">
              Recurring Schedule Definitions (${allSchedules.length})
            </h2>
            ${finishedCount > 0
              ? html`<label
                  style="display:inline-flex;align-items:center;gap:5px;font-size:12px"
                >
                  <input
                    type="checkbox"
                    .checked=${this.showFinishedSchedules}
                    @change=${(e: Event) => {
                      this.showFinishedSchedules = (
                        e.currentTarget as HTMLInputElement
                      ).checked;
                    }}
                  />
                  Show finished (${finishedCount})
                </label>`
              : nothing}
          </div>

          <form class="form-grid" @submit=${(e: Event) => this.handleCreateSchedule(e)}>
            <label class="field-label">
              Schedule Name
              <input
                type="text"
                class="te-input"
                placeholder="Water Bill / Rent…"
                data-testid="new-schedule-name"
                .value=${this.schName}
                @input=${(e: Event) => {
                  this.schName = (e.currentTarget as HTMLInputElement).value;
                }}
              />
            </label>
            <label class="field-label">
              Type
              <select
                class="te-select"
                .value=${this.schType}
                @change=${(e: Event) => {
                  this.schType = (e.currentTarget as HTMLSelectElement)
                    .value as ScheduleType;
                }}
              >
                <option value="bill" ?selected=${this.schType === 'bill'}>Bill</option>
                <option value="deposit" ?selected=${this.schType === 'deposit'}>
                  Deposit
                </option>
                <option value="transfer" ?selected=${this.schType === 'transfer'}>
                  Transfer
                </option>
              </select>
            </label>
            <label class="field-label">
              Frequency
              <select
                class="te-select"
                .value=${this.schFrequency}
                @change=${(e: Event) => {
                  this.schFrequency = (e.currentTarget as HTMLSelectElement)
                    .value as ScheduleFrequency;
                }}
              >
                <option value="weekly" ?selected=${this.schFrequency === 'weekly'}>
                  Weekly
                </option>
                <option
                  value="every-other-week"
                  ?selected=${this.schFrequency === 'every-other-week'}
                >
                  Every 2 Weeks
                </option>
                <option
                  value="every-half-month"
                  ?selected=${this.schFrequency === 'every-half-month'}
                >
                  Semi-Monthly
                </option>
                <option value="monthly" ?selected=${this.schFrequency === 'monthly'}>
                  Monthly
                </option>
                <option
                  value="every-three-months"
                  ?selected=${this.schFrequency === 'every-three-months'}
                >
                  Quarterly
                </option>
                <option value="yearly" ?selected=${this.schFrequency === 'yearly'}>
                  Yearly
                </option>
                <option value="once" ?selected=${this.schFrequency === 'once'}>
                  Once
                </option>
              </select>
            </label>
            <label class="field-label">
              Weekend Rule
              <select
                class="te-select"
                .value=${this.schWeekend}
                @change=${(e: Event) => {
                  this.schWeekend = (e.currentTarget as HTMLSelectElement)
                    .value as WeekendOption;
                }}
              >
                <option
                  value="move-after"
                  ?selected=${this.schWeekend === 'move-after'}
                >
                  Move After
                </option>
                <option
                  value="move-before"
                  ?selected=${this.schWeekend === 'move-before'}
                >
                  Move Before
                </option>
                <option
                  value="move-nothing"
                  ?selected=${this.schWeekend === 'move-nothing'}
                >
                  Keep Date
                </option>
              </select>
            </label>
            <label class="field-label">
              Next Due Date
              <input
                type="date"
                class="te-input"
                .value=${this.schNextDate}
                @input=${(e: Event) => {
                  this.schNextDate = (e.currentTarget as HTMLInputElement).value;
                }}
              />
            </label>
            <label class="field-label">
              Account
              <select
                class="te-select"
                .value=${this.schPrimaryAccountId}
                @change=${(e: Event) => {
                  this.schPrimaryAccountId = (
                    e.currentTarget as HTMLSelectElement
                  ).value;
                }}
              >
                ${paymentAccounts.map(
                  (a) =>
                    html`<option
                      value=${a.id}
                      ?selected=${a.id === this.schPrimaryAccountId}
                    >
                      ${a.name}
                    </option>`
                )}
              </select>
            </label>
            <label class="field-label">
              Category / Transfer
              <select
                class="te-select"
                data-testid="new-schedule-category"
                .value=${this.schCounterAccountId}
                @change=${(e: Event) => {
                  this.schCounterAccountId = (
                    e.currentTarget as HTMLSelectElement
                  ).value;
                }}
              >
                <option value="" ?selected=${!this.schCounterAccountId}>
                  Select category…
                </option>
                ${allCounterAccounts.map(
                  (c) =>
                    html`<option
                      value=${c.id}
                      ?selected=${c.id === this.schCounterAccountId}
                    >
                      ${formatAccountPath(this.ledgerState.accounts, c.id)}
                    </option>`
                )}
              </select>
            </label>
            <label class="field-label">
              Amount
              <input
                type="text"
                class="te-input te-num"
                placeholder="0.00"
                data-testid="new-schedule-amount"
                .value=${this.schAmount}
                @input=${(e: Event) => {
                  this.schAmount = (e.currentTarget as HTMLInputElement).value;
                }}
              />
            </label>
            <button
              type="submit"
              class="te-btn te-btn-primary"
              data-testid="add-schedule-btn"
            >
              + Add Schedule
            </button>
          </form>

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
                const ccySpec = currencySpecForCommodity(
                  this.ledgerState,
                  disp.currencyId
                );
                const sf = smallestFractionForCommodity(
                  this.ledgerState,
                  disp.currencyId
                );
                return html`
                  <tr>
                    <td>
                      <strong>${sch.name}</strong>
                      ${!sch.fixed
                        ? html`<span class="te-badge" style="margin-left:6px">Variable</span>`
                        : nothing}
                      ${sch.autoEnter
                        ? html`<span class="te-badge te-badge-ok" style="margin-left:4px">
                            Auto
                          </span>`
                        : nothing}
                    </td>
                    <td><span class="te-badge">${sch.type}</span></td>
                    <td>
                      ${sch.occurrenceMultiplier > 1
                        ? `${sch.occurrenceMultiplier}× ${sch.occurrence}`
                        : sch.occurrence}
                    </td>
                    <td>${sch.weekendOption}</td>
                    <td>
                      ${isScheduleFinished(sch)
                        ? html`<span class="te-badge te-badge-ok">Finished</span>`
                        : sch.nextDueDate}
                    </td>
                    <td class="te-num ${isNegativeRational(disp.amount) ? 'te-neg' : 'te-pos'}">
                      ${formatMoney(disp.amount, ccySpec, sf)}
                    </td>
                    <td class="te-num" style="white-space:nowrap">
                      <button
                        type="button"
                        class="te-btn te-btn-sm"
                        data-testid="edit-schedule-btn-${sch.id}"
                        @click=${() => {
                          this.renderRoot
                            .querySelector<TeScheduleEditorDialog>(
                              'te-schedule-editor-dialog'
                            )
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
