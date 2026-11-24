// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Scheduled / Recurring Transactions & Amortized Loan workspace (`<te-schedules-view>`).
 *
 * Provides:
 * - Overdue & upcoming 60-day schedule occurrence queue with 1-click Enter / Skip,
 * - Master schedule directory (`All` / `Bills` / `Deposits` / `Transfers` / `Loans`) + Schedule CRUD,
 * - Amortized Loan / Mortgage overview & wizard computing exact periodic annuity payments
 *   and live Principal vs. Interest breakdowns.
 */

import {
  STANDARD_ACCOUNT_IDS,
  ZERO_RATIONAL,
  absRational,
  computeAccountBalances,
  computeLoanAmortizationBreakdown,
  computeLoanPeriodicPayment,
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
  type IsoDate,
  type LedgerCommand,
  type LedgerState,
  type ScheduleFrequency,
  type ScheduleType,
  type UpcomingScheduleOccurrence,
  type WeekendOption,
} from '@twinentry/core';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';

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
        grid-template-columns: repeat(auto-fit, minmax(165px, 1fr));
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
  public referenceDate: IsoDate = '2026-04-15';

  @state()
  private typeFilter: 'all' | ScheduleType = 'all';

  @state()
  private showFinishedSchedules = false;

  // Schedule creation state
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
  private schPrimaryAccountId = 'A000001';

  @state()
  private schCounterAccountId = '';

  @state()
  private schPayeeId = '';

  @state()
  private schAmount = '';

  // Loan builder state
  @state()
  private loanOpen = false;

  @state()
  private loanName = '';

  @state()
  private loanPrincipalInput = '250000';

  @state()
  private loanRateInput = '5.75';

  @state()
  private loanTermMonthsInput = '360';

  @state()
  private loanPaymentAccountId = 'A000001';

  @state()
  private loanInterestCategoryId = '';

  @state()
  private loanFirstDueDate: IsoDate = '';

  protected willUpdate(): void {
    if (!this.schNextDate) this.schNextDate = this.referenceDate;
    if (!this.loanFirstDueDate) this.loanFirstDueDate = this.referenceDate;
  }

  private emitCommand(command: LedgerCommand): void {
    this.dispatchEvent(
      new CustomEvent('ledger-command', {
        detail: command,
        bubbles: true,
        composed: true,
      })
    );
  }

  private emitEnterOccurrence(occ: UpcomingScheduleOccurrence): void {
    this.dispatchEvent(
      new CustomEvent('enter-schedule', {
        detail: occ,
        bubbles: true,
        composed: true,
      })
    );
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
    const absAmt = quantizeRational(absRational(parsedAmt), 100);
    // Deposits add to primary account (+absAmt); bills/transfers/loans deduct (-absAmt)
    const signedPrimary = this.schType === 'deposit' ? absAmt : negRational(absAmt);

    this.emitCommand({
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
          uuid: `tmpl-${Date.now()}`,
          postDate: this.schNextDate,
          commodity: ccy,
          memo: this.schName.trim(),
          splits: [
            {
              id: 'S0001',
              accountId: this.schPrimaryAccountId,
              payeeId: this.schPayeeId || undefined,
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: signedPrimary,
              shares: signedPrimary,
            },
            {
              id: 'S0002',
              accountId: this.schCounterAccountId,
              payeeId: this.schPayeeId || undefined,
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: negRational(signedPrimary),
              shares: negRational(signedPrimary),
            },
          ],
        },
      },
    });
    this.schName = '';
    this.schAmount = '';
  }

  private handleCreateAmortizedLoan(ev: Event): void {
    ev.preventDefault();
    if (!this.loanName.trim() || !isValidIsoDate(this.loanFirstDueDate)) return;
    const principal = parseAmountExpression(this.loanPrincipalInput);
    const rate = parseAmountExpression(this.loanRateInput);
    const termMonths = Math.max(1, parseInt(this.loanTermMonthsInput, 10) || 360);
    if (!principal || !rate) return;

    const periodicPayment = computeLoanPeriodicPayment(principal, rate, termMonths, 12);
    const firstBreakdown = computeLoanAmortizationBreakdown(
      principal,
      rate,
      periodicPayment,
      12
    );

    const interestCatId =
      this.loanInterestCategoryId ||
      Object.values(this.ledgerState.accounts).find((a) => a.type === 'expense')?.id ||
      STANDARD_ACCOUNT_IDS.expense;

    this.emitCommand({
      type: 'upsert-account',
      account: {
        name: this.loanName.trim(),
        type: 'loan',
        parentId: STANDARD_ACCOUNT_IDS.liability,
        institutionId: null,
        currencyId: this.ledgerState.fileMeta.baseCurrencyId,
        openingDate: this.referenceDate,
        closed: false,
        favorite: false,
        loan: {
          interestRatePercent: rate,
          interestRateType: 'fixed',
          termMonths,
          periodicPayment,
          compoundingFrequency: 12,
          interestCategoryId: interestCatId,
        },
      },
    });

    // Find the newly created loan account ID from updated state on next microtask or predict ID
    const createdLoan = Object.values(this.ledgerState.accounts).find(
      (a) => a.name === this.loanName.trim() && a.type === 'loan'
    );
    if (createdLoan) {
      this.emitCommand({
        type: 'upsert-schedule',
        schedule: {
          name: `${this.loanName.trim()} Payment`,
          type: 'loan-payment',
          occurrence: 'monthly',
          occurrenceMultiplier: 1,
          startDate: this.loanFirstDueDate,
          nextDueDate: this.loanFirstDueDate,
          weekendOption: 'move-after',
          fixed: true,
          autoEnter: false,
          finished: false,
          recordedDates: [],
          templateTransaction: {
            id: '',
            uuid: `tmpl-loan-${Date.now()}`,
            postDate: this.loanFirstDueDate,
            commodity: createdLoan.currencyId,
            memo: 'Scheduled loan payment',
            splits: [
              {
                id: 'S0001',
                accountId: this.loanPaymentAccountId,
                tagIds: [],
                reconcileState: 'not-reconciled',
                value: negRational(firstBreakdown.totalPayment),
                shares: negRational(firstBreakdown.totalPayment),
              },
              {
                id: 'S0002',
                accountId: createdLoan.id,
                action: 'amortization',
                tagIds: [],
                reconcileState: 'not-reconciled',
                value: firstBreakdown.principalPortion,
                shares: firstBreakdown.principalPortion,
              },
              {
                id: 'S0003',
                accountId: interestCatId,
                action: 'interest',
                tagIds: [],
                reconcileState: 'not-reconciled',
                value: firstBreakdown.interestPortion,
                shares: firstBreakdown.interestPortion,
              },
            ],
          },
        },
      });
    }

    this.loanName = '';
    this.loanOpen = false;
  }

  protected render() {
    if (!this.ledgerState) return nothing;

    const upcoming = getUpcomingScheduleOccurrences(this.ledgerState, this.referenceDate, 60).filter(
      (u) => this.typeFilter === 'all' || u.type === this.typeFilter
    );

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
      .filter((a) => !isStandardRootAccountId(a.id) && !isCategoryAccountType(a.type) && !a.closed)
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
      (a) => a.type === 'loan' || a.type === 'asset-loan'
    );

    // Live preview for loan wizard
    const previewP = parseAmountExpression(this.loanPrincipalInput) ?? ZERO_RATIONAL;
    const previewR = parseAmountExpression(this.loanRateInput) ?? ZERO_RATIONAL;
    const previewTerm = Math.max(1, parseInt(this.loanTermMonthsInput, 10) || 360);
    const previewPmt =
      previewP.num > 0n
        ? computeLoanPeriodicPayment(previewP, previewR, previewTerm, 12)
        : ZERO_RATIONAL;

    return html`
      <div class="wrap">
        <div class="head-row">
          <h1 class="head-title">Scheduled Transactions & Amortized Loans</h1>
          <div class="filter-pills">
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
              class="te-btn te-btn-sm"
              data-testid="open-loan-wizard-btn"
              @click=${() => {
                this.loanOpen = !this.loanOpen;
              }}
            >
              + Amortized Loan Wizard
            </button>
          </div>
        </div>

        ${this.loanOpen
          ? html`
              <section class="card" data-doc-region="loan-wizard">
                <div class="card-head">
                  <h2 class="card-title">New Amortized Loan & Payment Schedule</h2>
                  <span class="te-badge te-badge-ok">
                    Calculated Monthly Payment: ${formatMoney(previewPmt, 'USD')}
                  </span>
                </div>
                <form class="form-grid" @submit=${(e: Event) => this.handleCreateAmortizedLoan(e)}>
                  <label class="field-label">
                    Loan Account Name
                    <input
                      type="text"
                      class="te-input"
                      placeholder="Auto Loan / Mortgage"
                      data-testid="loan-name-input"
                      .value=${this.loanName}
                      @input=${(e: Event) => {
                        this.loanName = (e.currentTarget as HTMLInputElement).value;
                      }}
                    />
                  </label>
                  <label class="field-label">
                    Principal Amount
                    <input
                      type="text"
                      class="te-input te-num"
                      .value=${this.loanPrincipalInput}
                      @input=${(e: Event) => {
                        this.loanPrincipalInput = (e.currentTarget as HTMLInputElement).value;
                      }}
                    />
                  </label>
                  <label class="field-label">
                    Annual Rate (%)
                    <input
                      type="text"
                      class="te-input te-num"
                      .value=${this.loanRateInput}
                      @input=${(e: Event) => {
                        this.loanRateInput = (e.currentTarget as HTMLInputElement).value;
                      }}
                    />
                  </label>
                  <label class="field-label">
                    Term (Months)
                    <input
                      type="number"
                      class="te-input te-num"
                      .value=${this.loanTermMonthsInput}
                      @input=${(e: Event) => {
                        this.loanTermMonthsInput = (e.currentTarget as HTMLInputElement).value;
                      }}
                    />
                  </label>
                  <label class="field-label">
                    Pay From Account
                    <select
                      class="te-select"
                      .value=${this.loanPaymentAccountId}
                      @change=${(e: Event) => {
                        this.loanPaymentAccountId = (e.currentTarget as HTMLSelectElement).value;
                      }}
                    >
                      ${paymentAccounts.map(
                        (a) => html`<option value=${a.id}>${a.name}</option>`
                      )}
                    </select>
                  </label>
                  <label class="field-label">
                    First Payment Date
                    <input
                      type="date"
                      class="te-input"
                      .value=${this.loanFirstDueDate}
                      @input=${(e: Event) => {
                        this.loanFirstDueDate = (e.currentTarget as HTMLInputElement).value;
                      }}
                    />
                  </label>
                  <button
                    type="submit"
                    class="te-btn te-btn-primary"
                    data-testid="create-loan-submit-btn"
                  >
                    Create Loan & Schedule
                  </button>
                </form>
              </section>
            `
          : nothing}

        <!-- Upcoming 60-day Queue -->
        <section class="card" data-doc-region="schedules-upcoming">
          <div class="card-head">
            <h2 class="card-title">Due & Upcoming Occurrences (Next 60 Days)</h2>
          </div>
          <table>
            <thead>
              <tr>
                <th>Adjusted Date</th>
                <th>Status</th>
                <th>Schedule</th>
                <th>Account → Counter</th>
                <th class="te-num">Amount</th>
                <th class="te-num">Actions</th>
              </tr>
            </thead>
            <tbody>
              ${upcoming.map((occ) => {
                const primaryName =
                  this.ledgerState.accounts[occ.primaryAccountId]?.name ?? occ.primaryAccountId;
                return html`
                  <tr>
                    <td>${occ.adjustedDueDate}</td>
                    <td>
                      ${occ.isOverdue
                        ? html`<span class="te-badge te-badge-danger">
                              Overdue ${Math.abs(occ.daysFromReference)}d
                            </span>
                            ${occ.overdueCount > 1
                              ? html`<span class="te-badge te-badge-warn">
                                  ${occ.overdueCount} transactions
                                </span>`
                              : nothing}`
                        : occ.daysFromReference === 0
                          ? html`<span class="te-badge te-badge-warn">Due today</span>`
                          : html`<span class="te-badge">In ${occ.daysFromReference}d</span>`}
                    </td>
                    <td><strong>${occ.name}</strong></td>
                    <td>${primaryName} → ${occ.counterAccountLabel}</td>
                    <td class="te-num ${isNegativeRational(occ.amount) ? 'te-neg' : 'te-pos'}">
                      ${formatMoney(occ.amount, occ.currencyId)}
                    </td>
                    <td class="te-num">
                      <button
                        type="button"
                        class="te-btn te-btn-primary te-btn-sm"
                        @click=${() => this.emitEnterOccurrence(occ)}
                      >
                        Enter Now
                      </button>
                      <button
                        type="button"
                        class="te-btn te-btn-sm"
                        @click=${() =>
                          this.emitCommand({
                            type: 'skip-schedule-occurrence',
                            scheduleId: occ.scheduleId,
                            rawDueDate: occ.rawDueDate,
                          })}
                      >
                        Skip
                      </button>
                    </td>
                  </tr>
                `;
              })}
            </tbody>
          </table>
        </section>

        <!-- Active Amortized Loans -->
        ${loanAccounts.length > 0
          ? html`
              <section class="card" data-doc-region="loans-summary">
                <div class="card-head">
                  <h2 class="card-title">Amortized Loans & Next Payment Split</h2>
                </div>
                <table>
                  <thead>
                    <tr>
                      <th>Loan Account</th>
                      <th class="te-num">Unpaid Principal</th>
                      <th class="te-num">Annual Rate</th>
                      <th class="te-num">Periodic Payment</th>
                      <th class="te-num">Next Principal</th>
                      <th class="te-num">Next Interest</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${loanAccounts.map((la) => {
                      const bal = summary.byAccount[la.id]?.nativeTotal ?? ZERO_RATIONAL;
                      const rate = la.loan?.interestRatePercent ?? ZERO_RATIONAL;
                      const pmt = la.loan?.periodicPayment ?? ZERO_RATIONAL;
                      const split = computeLoanAmortizationBreakdown(
                        bal,
                        rate,
                        pmt,
                        la.loan?.compoundingFrequency ?? 12
                      );
                      return html`
                        <tr>
                          <td><strong>${la.name}</strong></td>
                          <td class="te-num te-neg">${formatMoney(bal, la.currencyId)}</td>
                          <td class="te-num">${formatDecimal(rate, 2)}%</td>
                          <td class="te-num">${formatMoney(pmt, la.currencyId)}</td>
                          <td class="te-num te-pos">
                            ${formatMoney(split.principalPortion, la.currencyId)}
                          </td>
                          <td class="te-num te-neg">
                            ${formatMoney(split.interestPortion, la.currencyId)}
                          </td>
                        </tr>
                      `;
                    })}
                  </tbody>
                </table>
              </section>
            `
          : nothing}

        <!-- Master Schedule Directory + Create Recurring Schedule -->
        <section class="card" data-doc-region="schedules-directory">
          <div class="card-head">
            <h2 class="card-title">Recurring Schedule Definitions (${allSchedules.length})</h2>
            ${finishedCount > 0
              ? html`<label style="display:inline-flex;align-items:center;gap:5px;font-size:12px">
                  <input
                    type="checkbox"
                    .checked=${this.showFinishedSchedules}
                    @change=${(e: Event) => {
                      this.showFinishedSchedules = (e.currentTarget as HTMLInputElement).checked;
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
                  this.schType = (e.currentTarget as HTMLSelectElement).value as ScheduleType;
                }}
              >
                <option value="bill">Bill</option>
                <option value="deposit">Deposit</option>
                <option value="transfer">Transfer</option>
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
                <option value="weekly">Weekly</option>
                <option value="every-other-week">Every 2 Weeks</option>
                <option value="monthly">Monthly</option>
                <option value="every-three-months">Quarterly</option>
                <option value="yearly">Yearly</option>
                <option value="once">Once</option>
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
                  this.schPrimaryAccountId = (e.currentTarget as HTMLSelectElement).value;
                }}
              >
                ${paymentAccounts.map(
                  (a) => html`<option value=${a.id}>${a.name}</option>`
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
                  this.schCounterAccountId = (e.currentTarget as HTMLSelectElement).value;
                }}
              >
                <option value="">Select category…</option>
                ${allCounterAccounts.map(
                  (c) =>
                    html`<option value=${c.id}>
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
                <th>Schedule</th>
                <th>Type</th>
                <th>Frequency</th>
                <th>Weekend Rule</th>
                <th>Next Due</th>
                <th class="te-num">Amount</th>
                <th class="te-num">Actions</th>
              </tr>
            </thead>
            <tbody>
              ${allSchedules.map((sch) => {
                const disp = extractSchedulePrimaryDisplay(this.ledgerState, sch);
                return html`
                  <tr>
                    <td><strong>${sch.name}</strong></td>
                    <td><span class="te-badge">${sch.type}</span></td>
                    <td>${sch.occurrence}</td>
                    <td>${sch.weekendOption}</td>
                    <td>
                      ${isScheduleFinished(sch)
                        ? html`<span class="te-badge te-badge-ok">Finished</span>`
                        : sch.nextDueDate}
                    </td>
                    <td class="te-num ${isNegativeRational(disp.amount) ? 'te-neg' : 'te-pos'}">
                      ${formatMoney(disp.amount, disp.currencyId)}
                    </td>
                    <td class="te-num">
                      <button
                        type="button"
                        class="te-btn te-btn-danger te-btn-sm"
                        @click=${() =>
                          this.emitCommand({
                            type: 'delete-schedule',
                            scheduleId: sch.id,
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
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-schedules-view': TeSchedulesView;
  }
}
