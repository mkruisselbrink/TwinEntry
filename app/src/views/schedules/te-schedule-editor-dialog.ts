// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Full In-Place Schedule Create / Edit Dialog (`<te-schedule-editor-dialog>`).
 *
 * Supports every KMyMoney `ScheduledTransaction` field: name, type (`bill`, `deposit`,
 * `transfer`, `loan-payment`), frequency + multiplier, start/next/end dates,
 * `lastDayInMonth`, `weekendOption`, `fixed`, `autoEnter`, payee, memo, and full
 * multi-split template editing.
 */

import {
  absRational,
  decimalsForSmallestFraction,
  formatDecimal,
  isCategoryAccountType,
  isKmyAutoCalcSentinel,
  isStandardRootAccountId,
  isValidIsoDate,
  negRational,
  parseAmountExpression,
  quantizeRational,
  smallestFractionForCommodity,
  sumRationals,
  todayIsoDate,
  type IsoDate,
  type LedgerState,
  type ScheduleFrequency,
  type ScheduleType,
  type Split,
  type WeekendOption,
} from '@twinentry/core';
import '@twinentry/ui';
import {
  TeDialogBase,
  buildAccountPickerOptions,
  buildPayeePickerOptions,
  teTokensCss,
  type EditableSplitRow,
  type TeSplitTotalBar,
} from '@twinentry/ui';
import { html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { emitLedgerCommand } from '../../state/command-event.js';
import { teModalFormCss } from '../../styles/modal-form.css.js';
import {
  defaultScheduleCounterCategoryId,
  initialExpectedNetDraft,
  renderScheduleSplitsSection,
  validateMultiSplitExpectedNet,
  validateScheduleSplitRowAmounts,
  type ExpectedNetDraft,
} from './schedule-splits-section.js';
import { teScheduleEditorDialogCss } from './te-schedule-editor-dialog.css.js';

const FREQUENCIES: ReadonlyArray<{ value: ScheduleFrequency; label: string }> = [
  { value: 'once', label: 'Once' },
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'every-other-week', label: 'Every 2 weeks' },
  { value: 'every-half-month', label: 'Twice a month' },
  { value: 'every-three-weeks', label: 'Every 3 weeks' },
  { value: 'every-thirty-days', label: 'Every 30 days' },
  { value: 'every-four-weeks', label: 'Every 4 weeks' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'every-eight-weeks', label: 'Every 8 weeks' },
  { value: 'every-two-months', label: 'Every 2 months' },
  { value: 'every-three-months', label: 'Quarterly (3 months)' },
  { value: 'every-four-months', label: 'Every 4 months' },
  { value: 'twice-yearly', label: 'Twice a year' },
  { value: 'yearly', label: 'Yearly' },
  { value: 'every-other-year', label: 'Every 2 years' },
];

/** Modal dialog (`<te-schedule-editor-dialog>`) for creating and editing recurring scheduled transactions. */
@customElement('te-schedule-editor-dialog')
export class TeScheduleEditorDialog extends TeDialogBase {
  static styles = [teTokensCss, teModalFormCss, teScheduleEditorDialogCss];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ type: String })
  public referenceDate: IsoDate = '';

  @state()
  private editingId = '';

  @state()
  private schName = '';

  @state()
  private schType: ScheduleType = 'bill';

  @state()
  private occurrence: ScheduleFrequency = 'monthly';

  @state()
  private occurrenceMultiplier = 1;

  @state()
  private startDate: IsoDate = '';

  @state()
  private nextDueDate: IsoDate = '';

  @state()
  private endDate: IsoDate = '';

  @state()
  private weekendOption: WeekendOption = 'move-after';

  @state()
  private lastDayInMonth = false;

  @state()
  private fixed = true;

  @state()
  private autoEnter = false;

  @state()
  private primaryAccountId = '';

  @state()
  private payeeId = '';

  @state()
  private memo = '';

  @state()
  private counterSplits: EditableSplitRow[] = [];

  @state()
  private expectedNet: ExpectedNetDraft = {
    direction: 'decrease',
    amountInput: '',
    touched: false,
    invalid: false,
  };

  private get defaultDate(): IsoDate {
    return this.referenceDate || todayIsoDate();
  }

  private firstPaymentAccountId(): string {
    if (!this.ledgerState) return '';
    return (
      Object.values(this.ledgerState.accounts).find(
        (a) => !isStandardRootAccountId(a.id) && !isCategoryAccountType(a.type) && !a.closed,
      )?.id ?? ''
    );
  }

  public openCreate(): void {
    this.editingId = '';
    this.schName = '';
    this.schType = 'bill';
    this.occurrence = 'monthly';
    this.occurrenceMultiplier = 1;
    this.startDate = this.defaultDate;
    this.nextDueDate = this.defaultDate;
    this.endDate = '';
    this.weekendOption = 'move-after';
    this.lastDayInMonth = false;
    this.fixed = true;
    this.autoEnter = false;
    this.primaryAccountId = this.firstPaymentAccountId();
    this.payeeId = '';
    this.memo = '';
    this.counterSplits = [
      {
        key: 'se-0',
        accountId: defaultScheduleCounterCategoryId(this.ledgerState, 'bill'),
        amountInput: '',
        direction: 'out',
        memo: '',
      },
    ];
    this.expectedNet = {
      direction: 'decrease',
      amountInput: '',
      touched: false,
      invalid: false,
    };
    this.formError = '';
    this.open = true;
  }

  public openEdit(scheduleId: string): void {
    const sch = this.ledgerState?.schedules[scheduleId];
    if (!sch) return;

    this.editingId = sch.id;
    this.schName = sch.name;
    this.schType = sch.type;
    this.occurrence = sch.occurrence;
    this.occurrenceMultiplier = Math.max(1, sch.occurrenceMultiplier || 1);
    this.startDate = sch.startDate;
    this.nextDueDate = sch.nextDueDate;
    this.endDate = sch.endDate ?? '';
    this.weekendOption = sch.weekendOption;
    this.lastDayInMonth = Boolean(sch.lastDayInMonth);
    this.fixed = sch.fixed;
    this.autoEnter = sch.autoEnter;
    this.memo = sch.templateTransaction.memo ?? '';

    const splits = sch.templateTransaction.splits;
    const primarySplit =
      splits.find((sp) => {
        const acct = this.ledgerState.accounts[sp.accountId];
        return acct ? !isCategoryAccountType(acct.type) : true;
      }) ?? splits[0];

    this.primaryAccountId = primarySplit?.accountId ?? this.firstPaymentAccountId();
    this.payeeId = primarySplit?.payeeId || splits.find((sp) => Boolean(sp.payeeId))?.payeeId || '';

    const primaryAcct = this.ledgerState.accounts[this.primaryAccountId];
    const ccy =
      primaryAcct?.currencyId ??
      sch.templateTransaction.commodity ??
      this.ledgerState.fileMeta.baseCurrencyId;
    const dec = decimalsForSmallestFraction(smallestFractionForCommodity(this.ledgerState, ccy));

    const others = splits.filter((sp) => sp.id !== primarySplit?.id);
    this.counterSplits =
      others.length > 0
        ? others.map((sp, i) => ({
            id: sp.id,
            key: `se-${i}-${sp.id}`,
            accountId: sp.accountId,
            amountInput: isKmyAutoCalcSentinel(sp.value)
              ? ''
              : formatDecimal(absRational(sp.value), dec, { groupThousands: false }),
            // Positive counter-split means primary account paid money out
            direction: sp.value.num >= 0n ? 'out' : 'in',
            directionTouched: true,
            memo: sp.memo ?? '',
          }))
        : [
            {
              key: 'se-0',
              accountId: defaultScheduleCounterCategoryId(this.ledgerState, sch.type),
              amountInput: '',
              direction: sch.type === 'deposit' ? 'in' : 'out',
              memo: '',
            },
          ];

    this.expectedNet = initialExpectedNetDraft({
      ledgerState: this.ledgerState,
      currencyId: ccy,
      scheduleType: sch.type,
      primarySplitValue:
        primarySplit && !isKmyAutoCalcSentinel(primarySplit.value) ? primarySplit.value : undefined,
      counterRowCount: this.counterSplits.length,
    });
    this.formError = '';
    this.open = true;
  }

  private handleSubmit(ev: Event): void {
    ev.preventDefault();
    this.formError = '';

    const name = this.schName.trim();
    if (!name) {
      this.formError = 'Schedule name is required.';
      return;
    }
    if (!this.primaryAccountId) {
      this.formError = 'Select a primary account.';
      return;
    }
    if (!isValidIsoDate(this.startDate) || !isValidIsoDate(this.nextDueDate)) {
      this.formError = 'Enter valid Start and Next Due dates.';
      return;
    }
    if (this.endDate.trim() && !isValidIsoDate(this.endDate)) {
      this.formError = 'End Date must be a valid YYYY-MM-DD date or left blank.';
      return;
    }

    const existing = this.editingId ? this.ledgerState.schedules[this.editingId] : undefined;
    const primaryAcct = this.ledgerState.accounts[this.primaryAccountId];
    const ccy =
      primaryAcct?.currencyId ??
      existing?.templateTransaction.commodity ??
      this.ledgerState.fileMeta.baseCurrencyId;
    const sf = smallestFractionForCommodity(this.ledgerState, ccy);
    const rowAmtErr = validateScheduleSplitRowAmounts(this.counterSplits);
    if (rowAmtErr) {
      this.formError = rowAmtErr;
      return;
    }
    const totalErr = validateMultiSplitExpectedNet({
      rows: this.counterSplits,
      expected: this.expectedNet,
      ledgerState: this.ledgerState,
      currencyId: ccy,
    });
    if (totalErr) {
      this.expectedNet = { ...this.expectedNet, invalid: true };
      this.formError = totalErr;
      this.renderRoot.querySelector<TeSplitTotalBar>('te-split-total-bar')?.focusExpectedInput();
      return;
    }

    const builtCounters: Split[] = [];
    for (let i = 0; i < this.counterSplits.length; i++) {
      const row = this.counterSplits[i];
      const parsed = parseAmountExpression(row.amountInput);
      if (!parsed) continue;
      const abs = quantizeRational(absRational(parsed), sf);
      if (abs.num === 0n) continue;
      if (!row.accountId) {
        this.formError = 'Select a category or counter account for every non-zero split.';
        return;
      }
      const signedVal = row.direction === 'out' ? abs : negRational(abs);
      builtCounters.push({
        id: row.id || `S${String(i + 2).padStart(4, '0')}`,
        accountId: row.accountId,
        payeeId: this.payeeId || undefined,
        tagIds: [],
        reconcileState: 'not-reconciled',
        value: signedVal,
        shares: signedVal,
        memo: row.memo.trim() || undefined,
      });
    }

    if (builtCounters.length === 0) {
      this.formError = 'Add at least one split with a non-zero amount.';
      return;
    }

    const primarySigned = negRational(sumRationals(builtCounters.map((s) => s.value)));

    const existingPrimary = existing?.templateTransaction.splits.find(
      (s) => s.accountId === this.primaryAccountId,
    );

    const outcome = emitLedgerCommand(this, {
      type: 'upsert-schedule',
      schedule: {
        ...(existing ?? {}),
        id: existing?.id,
        uuid: existing?.uuid,
        name,
        type: this.schType,
        occurrence: this.occurrence,
        occurrenceMultiplier: Math.max(1, Math.trunc(this.occurrenceMultiplier || 1)),
        startDate: this.startDate,
        nextDueDate: this.nextDueDate,
        endDate: this.endDate.trim() || undefined,
        weekendOption: this.weekendOption,
        lastDayInMonth: this.lastDayInMonth,
        fixed: this.fixed,
        autoEnter: this.autoEnter,
        finished: existing?.finished ?? false,
        recordedDates: existing?.recordedDates ?? [],
        templateTransaction: {
          ...(existing?.templateTransaction ?? { id: '', uuid: '' }),
          postDate: this.nextDueDate,
          commodity: ccy,
          memo: this.memo.trim() || undefined,
          splits: [
            {
              id: existingPrimary?.id ?? 'S0001',
              accountId: this.primaryAccountId,
              payeeId: this.payeeId || undefined,
              tagIds: existingPrimary?.tagIds ?? [],
              reconcileState: 'not-reconciled',
              value: primarySigned,
              shares: primarySigned,
              memo: existingPrimary?.memo,
              kmyMeta: existingPrimary?.kmyMeta,
            },
            ...builtCounters,
          ],
        },
      },
    });

    if (!outcome.ok) {
      this.formError = outcome.error;
      return;
    }
    this.open = false;
  }

  protected render() {
    if (!this.ledgerState) return nothing;
    if (!this.open) {
      return html`<te-modal
        .open=${false}
        modalTitle="Scheduled Transaction"
        maxWidth="780px"
        dialogTestId="schedule-editor-dialog"
      ></te-modal>`;
    }

    const paymentOptions = buildAccountPickerOptions(this.ledgerState, {
      mode: 'payment-accounts',
      selectedAccountId: this.primaryAccountId,
    });
    const counterOptions = buildAccountPickerOptions(this.ledgerState, {
      mode: 'categories-and-transfers',
      excludeAccountId: this.primaryAccountId,
    });

    const primaryAcct = this.ledgerState.accounts[this.primaryAccountId];
    const ccy = primaryAcct?.currencyId ?? this.ledgerState.fileMeta.baseCurrencyId;

    return html`
      <te-modal
        .open=${this.open}
        .modalTitle=${
          this.editingId ? `Edit Schedule — ${this.schName}` : 'New Scheduled Transaction'
        }
        maxWidth="780px"
        dialogTestId="schedule-editor-dialog"
        @close-modal=${() => {
          this.open = false;
        }}
      >
        <form id="schedule-editor-form" class="dlg-form" @submit=${this.handleSubmit}>
          <div class="grid-3">
            <div class="field">
              <label class="field-label" for="se-name">Schedule Name</label>
              <input
                id="se-name"
                class="te-input"
                data-testid="se-name-input"
                required
                placeholder="e.g. Monthly Rent"
                .value=${this.schName}
                @input=${(e: Event) => {
                  this.schName = (e.currentTarget as HTMLInputElement).value;
                }}
              />
            </div>

            <div class="field">
              <label class="field-label" for="se-type">Type</label>
              <select
                id="se-type"
                class="te-select"
                .value=${this.schType}
                @change=${(e: Event) => {
                  const nextType = (e.currentTarget as HTMLSelectElement).value as ScheduleType;
                  this.schType = nextType;
                  if (!this.expectedNet.touched && !this.expectedNet.amountInput.trim()) {
                    this.expectedNet = {
                      ...this.expectedNet,
                      direction: nextType === 'deposit' ? 'increase' : 'decrease',
                    };
                  }
                }}
              >
                <option value="bill" ?selected=${this.schType === 'bill'}>Bill</option>
                <option value="deposit" ?selected=${this.schType === 'deposit'}>Deposit</option>
                <option value="transfer" ?selected=${this.schType === 'transfer'}>Transfer</option>
                <option value="loan-payment" ?selected=${this.schType === 'loan-payment'}>
                  Loan Payment
                </option>
              </select>
            </div>

            <div class="field">
              <label class="field-label">Primary Account</label>
              <te-account-picker
                .options=${paymentOptions}
                .value=${this.primaryAccountId}
                placeholder="Search account…"
                ariaLabel="Primary account"
                @account-pick=${(e: CustomEvent<{ value: string }>) => {
                  this.primaryAccountId = e.detail.value;
                }}
              ></te-account-picker>
            </div>
          </div>

          <div class="grid-3">
            <div class="field">
              <label class="field-label" for="se-freq">Frequency</label>
              <select
                id="se-freq"
                class="te-select"
                .value=${this.occurrence}
                @change=${(e: Event) => {
                  this.occurrence = (e.currentTarget as HTMLSelectElement)
                    .value as ScheduleFrequency;
                }}
              >
                ${FREQUENCIES.map(
                  (f) =>
                    html`<option value=${f.value} ?selected=${f.value === this.occurrence}>
                      ${f.label}
                    </option>`,
                )}
              </select>
            </div>

            <div class="field">
              <label class="field-label" for="se-mult">Repeat Every (Multiplier)</label>
              <input
                id="se-mult"
                type="number"
                min="1"
                max="100"
                class="te-input te-num"
                .value=${String(this.occurrenceMultiplier)}
                @input=${(e: Event) => {
                  this.occurrenceMultiplier =
                    parseInt((e.currentTarget as HTMLInputElement).value, 10) || 1;
                }}
              />
            </div>

            <div class="field">
              <label class="field-label" for="se-weekend">Weekend Rule</label>
              <select
                id="se-weekend"
                class="te-select"
                .value=${this.weekendOption}
                @change=${(e: Event) => {
                  this.weekendOption = (e.currentTarget as HTMLSelectElement)
                    .value as WeekendOption;
                }}
              >
                <option value="move-after" ?selected=${this.weekendOption === 'move-after'}>
                  Move After Weekend (Monday)
                </option>
                <option value="move-before" ?selected=${this.weekendOption === 'move-before'}>
                  Move Before Weekend (Friday)
                </option>
                <option value="move-nothing" ?selected=${this.weekendOption === 'move-nothing'}>
                  Keep Exact Date
                </option>
              </select>
            </div>
          </div>

          <div class="grid-3">
            <div class="field">
              <span class="field-label">Start Date</span>
              <te-date-input
                ariaLabel="Start Date"
                ?required=${true}
                .value=${this.startDate}
                .referenceDate=${this.defaultDate}
                @date-change=${(e: CustomEvent<{ date: IsoDate }>) => {
                  this.startDate = e.detail.date;
                }}
              ></te-date-input>
            </div>
            <div class="field">
              <span class="field-label">Next Due Date</span>
              <te-date-input
                ariaLabel="Next Due Date"
                ?required=${true}
                .value=${this.nextDueDate}
                .referenceDate=${this.defaultDate}
                @date-change=${(e: CustomEvent<{ date: IsoDate }>) => {
                  this.nextDueDate = e.detail.date;
                }}
              ></te-date-input>
            </div>
            <div class="field">
              <span class="field-label">End Date (Optional)</span>
              <te-date-input
                ariaLabel="End Date"
                .value=${this.endDate}
                .referenceDate=${this.defaultDate}
                @date-change=${(e: CustomEvent<{ date: IsoDate }>) => {
                  this.endDate = e.detail.date;
                }}
              ></te-date-input>
            </div>
          </div>

          <div class="grid-2">
            <div class="field">
              <label class="field-label">Payee (Optional)</label>
              <te-payee-picker
                .options=${buildPayeePickerOptions(this.ledgerState, { allowEmpty: true })}
                .value=${this.payeeId}
                placeholder="Search payee…"
                ariaLabel="Payee"
                @payee-pick=${(e: CustomEvent<{ payeeId: string }>) => {
                  this.payeeId = e.detail.payeeId;
                }}
              ></te-payee-picker>
            </div>
            <div class="field">
              <label class="field-label" for="se-memo">Template Memo</label>
              <input
                id="se-memo"
                class="te-input"
                placeholder="Optional memo"
                .value=${this.memo}
                @input=${(e: Event) => {
                  this.memo = (e.currentTarget as HTMLInputElement).value;
                }}
              />
            </div>
          </div>

          <div class="checks-row">
            <label class="check-lbl">
              <input
                type="checkbox"
                data-testid="se-fixed-checkbox"
                .checked=${this.fixed}
                @change=${(e: Event) => {
                  this.fixed = (e.currentTarget as HTMLInputElement).checked;
                }}
              />
              Fixed amount (uncheck to prompt for exact amount when entering)
            </label>
            <label class="check-lbl">
              <input
                type="checkbox"
                data-testid="se-autoenter-checkbox"
                .checked=${this.autoEnter}
                @change=${(e: Event) => {
                  this.autoEnter = (e.currentTarget as HTMLInputElement).checked;
                }}
              />
              Auto-enter eligible (shows overdue banner on open)
            </label>
            <label class="check-lbl">
              <input
                type="checkbox"
                .checked=${this.lastDayInMonth}
                @change=${(e: Event) => {
                  this.lastDayInMonth = (e.currentTarget as HTMLInputElement).checked;
                }}
              />
              Last day of month
            </label>
          </div>

          ${renderScheduleSplitsSection({
            ledgerState: this.ledgerState,
            primaryAccount: primaryAcct,
            currencyId: ccy,
            scheduleType: this.schType,
            rows: this.counterSplits,
            counterOptions,
            expected: this.expectedNet,
            defaultCategoryId: defaultScheduleCounterCategoryId(this.ledgerState, this.schType),
            headerLabel: 'Template Splits',
            testIdPrefix: 'se-',
            addButtonTestId: 'se-add-split-btn',
            accountTestIdPrefix: 'se-split-account-',
            amountTestIdPrefix: 'se-split-amount-',
            onExpectedChange: (next) => {
              this.expectedNet = next;
              this.formError = '';
            },
            onRowsChange: (rows, nextExpected) => {
              this.counterSplits = [...rows];
              this.expectedNet = nextExpected;
              this.formError = '';
            },
          })}
          ${
            this.formError
              ? html`<div
                  class="te-neg"
                  role="alert"
                  data-testid="se-form-error"
                  style="font-size:12px"
                >
                  ${this.formError}
                </div>`
              : nothing
          }

          <div class="modal-footer">
            <button
              type="button"
              class="te-btn"
              @click=${() => {
                this.open = false;
              }}
            >
              Cancel
            </button>
            <button type="submit" class="te-btn te-btn-primary" data-testid="se-save-btn">
              ${this.editingId ? 'Save Schedule' : 'Create Schedule'}
            </button>
          </div>
        </form>
      </te-modal>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-schedule-editor-dialog': TeScheduleEditorDialog;
  }
}
