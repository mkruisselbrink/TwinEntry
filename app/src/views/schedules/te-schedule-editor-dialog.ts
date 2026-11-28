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
  ZERO_RATIONAL,
  absRational,
  currencySpecForCommodity,
  formatAccountPath,
  formatDecimal,
  formatMoney,
  isCategoryAccountType,
  isKmyAutoCalcSentinel,
  isStandardRootAccountId,
  isValidIsoDate,
  negRational,
  parseAmountExpression,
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
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { emitLedgerCommand } from '../../state/command-event.js';
import { teModalFormCss } from '../../styles/modal-form.css.js';

interface DraftCounterSplit {
  id?: string;
  accountId: string;
  amountInput: string;
  direction: 'out' | 'in';
  memo: string;
}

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

@customElement('te-schedule-editor-dialog')
export class TeScheduleEditorDialog extends LitElement {
  static styles = [
    teTokensCss,
    teModalFormCss,
    css`
      .section-box {
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-sm);
        padding: 10px 12px;
        background: var(--_te-bg-subtle);
        display: flex;
        flex-direction: column;
        gap: 8px;
      }

      .section-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        font-size: 12px;
        font-weight: 700;
      }

      .split-row {
        display: grid;
        grid-template-columns: 1.5fr 0.7fr 0.8fr 1.1fr auto;
        gap: 6px;
        align-items: center;
      }

      @media (max-width: 680px) {
        .split-row {
          grid-template-columns: 1fr 1fr;
        }
      }

      .checks-row {
        display: flex;
        flex-wrap: wrap;
        gap: 14px;
        align-items: center;
        font-size: 12px;
      }

      .check-lbl {
        display: inline-flex;
        align-items: center;
        gap: 5px;
      }
    `,
  ];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ type: String })
  public referenceDate: IsoDate = '';

  @state()
  private open = false;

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
  private counterSplits: DraftCounterSplit[] = [];

  @state()
  private formError = '';

  private get defaultDate(): IsoDate {
    return this.referenceDate || todayIsoDate();
  }

  private firstPaymentAccountId(): string {
    if (!this.ledgerState) return '';
    return (
      Object.values(this.ledgerState.accounts).find(
        (a) => !isStandardRootAccountId(a.id) && !isCategoryAccountType(a.type) && !a.closed
      )?.id ?? ''
    );
  }

  private firstCategoryAccountId(): string {
    if (!this.ledgerState) return '';
    return (
      Object.values(this.ledgerState.accounts).find(
        (a) => !isStandardRootAccountId(a.id) && isCategoryAccountType(a.type) && !a.closed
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
        accountId: this.firstCategoryAccountId(),
        amountInput: '',
        direction: 'out',
        memo: '',
      },
    ];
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
    this.payeeId =
      primarySplit?.payeeId || splits.find((sp) => Boolean(sp.payeeId))?.payeeId || '';

    const others = splits.filter((sp) => sp.id !== primarySplit?.id);
    this.counterSplits =
      others.length > 0
        ? others.map((sp) => ({
            id: sp.id,
            accountId: sp.accountId,
            amountInput: isKmyAutoCalcSentinel(sp.value)
              ? ''
              : formatDecimal(absRational(sp.value), 2),
            // Positive counter-split means primary account paid money out
            direction: sp.value.num >= 0n ? 'out' : 'in',
            memo: sp.memo ?? '',
          }))
        : [
            {
              accountId: this.firstCategoryAccountId(),
              amountInput: '',
              direction: sch.type === 'deposit' ? 'in' : 'out',
              memo: '',
            },
          ];

    this.formError = '';
    this.open = true;
  }

  private handleAddCounterSplit(): void {
    this.counterSplits = [
      ...this.counterSplits,
      {
        accountId: this.firstCategoryAccountId(),
        amountInput: '',
        direction: this.schType === 'deposit' ? 'in' : 'out',
        memo: '',
      },
    ];
  }

  private computePrimarySignedTotal() {
    const counterVals = this.counterSplits.map((row) => {
      const parsed = parseAmountExpression(row.amountInput);
      if (!parsed || parsed.num === 0n) return ZERO_RATIONAL;
      const abs = absRational(parsed);
      return row.direction === 'out' ? abs : negRational(abs);
    });
    return negRational(sumRationals(counterVals));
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

    const builtCounters: Split[] = [];
    for (let i = 0; i < this.counterSplits.length; i++) {
      const row = this.counterSplits[i];
      const parsed = parseAmountExpression(row.amountInput);
      if (!row.accountId || !parsed || parsed.num === 0n) continue;
      const abs = absRational(parsed);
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

    const existing = this.editingId ? this.ledgerState.schedules[this.editingId] : undefined;
    const primaryAcct = this.ledgerState.accounts[this.primaryAccountId];
    const ccy =
      primaryAcct?.currencyId ??
      existing?.templateTransaction.commodity ??
      this.ledgerState.fileMeta.baseCurrencyId;
    const primarySigned = negRational(sumRationals(builtCounters.map((s) => s.value)));

    const existingPrimary = existing?.templateTransaction.splits.find(
      (s) => s.accountId === this.primaryAccountId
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
    const payees = Object.values(this.ledgerState.payees).sort((a, b) =>
      a.name.localeCompare(b.name)
    );

    const primaryAcct = this.ledgerState.accounts[this.primaryAccountId];
    const ccy = primaryAcct?.currencyId ?? this.ledgerState.fileMeta.baseCurrencyId;
    const ccySpec = currencySpecForCommodity(this.ledgerState, ccy);
    const sf = smallestFractionForCommodity(this.ledgerState, ccy);
    const netPrimary = this.computePrimarySignedTotal();

    return html`
      <te-modal
        .open=${this.open}
        .modalTitle=${this.editingId
          ? `Edit Schedule — ${this.schName}`
          : 'New Scheduled Transaction'}
        maxWidth="780px"
        dialogTestId="schedule-editor-dialog"
        @close-modal=${() => {
          this.open = false;
        }}
      >
        <form
          id="schedule-editor-form"
          class="dlg-form"
          @submit=${this.handleSubmit}
        >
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
                  this.schType = (e.currentTarget as HTMLSelectElement)
                    .value as ScheduleType;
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
              <label class="field-label" for="se-primary-acct">Primary Account</label>
              <select
                id="se-primary-acct"
                class="te-select"
                .value=${this.primaryAccountId}
                @change=${(e: Event) => {
                  this.primaryAccountId = (e.currentTarget as HTMLSelectElement).value;
                }}
              >
                ${paymentAccounts.map(
                  (a) =>
                    html`<option value=${a.id} ?selected=${a.id === this.primaryAccountId}>
                      ${a.name}
                    </option>`
                )}
              </select>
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
                    </option>`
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
              <label class="field-label" for="se-start">Start Date</label>
              <input
                id="se-start"
                type="date"
                class="te-input"
                required
                .value=${this.startDate}
                @input=${(e: Event) => {
                  this.startDate = (e.currentTarget as HTMLInputElement).value;
                }}
              />
            </div>
            <div class="field">
              <label class="field-label" for="se-next">Next Due Date</label>
              <input
                id="se-next"
                type="date"
                class="te-input"
                required
                .value=${this.nextDueDate}
                @input=${(e: Event) => {
                  this.nextDueDate = (e.currentTarget as HTMLInputElement).value;
                }}
              />
            </div>
            <div class="field">
              <label class="field-label" for="se-end">End Date (Optional)</label>
              <input
                id="se-end"
                type="date"
                class="te-input"
                .value=${this.endDate}
                @input=${(e: Event) => {
                  this.endDate = (e.currentTarget as HTMLInputElement).value;
                }}
              />
            </div>
          </div>

          <div class="grid-2">
            <div class="field">
              <label class="field-label" for="se-payee">Payee (Optional)</label>
              <select
                id="se-payee"
                class="te-select"
                .value=${this.payeeId}
                @change=${(e: Event) => {
                  this.payeeId = (e.currentTarget as HTMLSelectElement).value;
                }}
              >
                <option value="">(None)</option>
                ${payees.map(
                  (p) =>
                    html`<option value=${p.id} ?selected=${p.id === this.payeeId}>
                      ${p.name}
                    </option>`
                )}
              </select>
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

          <div class="section-box">
            <div class="section-head">
              <span>
                Template Splits · Net on Primary Account:
                <strong class="te-num">${formatMoney(netPrimary, ccySpec, sf)}</strong>
              </span>
              <button
                type="button"
                class="te-btn te-btn-sm"
                data-testid="se-add-split-btn"
                @click=${this.handleAddCounterSplit}
              >
                + Add Split
              </button>
            </div>

            ${this.counterSplits.map(
              (row, idx) => html`
                <div class="split-row">
                  <select
                    class="te-select"
                    aria-label="Split category or account"
                    .value=${row.accountId}
                    @change=${(e: Event) => {
                      const next = [...this.counterSplits];
                      next[idx] = {
                        ...next[idx],
                        accountId: (e.currentTarget as HTMLSelectElement).value,
                      };
                      this.counterSplits = next;
                    }}
                  >
                    ${allCounterAccounts.map(
                      (c) =>
                        html`<option value=${c.id} ?selected=${c.id === row.accountId}>
                          ${formatAccountPath(this.ledgerState.accounts, c.id)}
                        </option>`
                    )}
                  </select>
                  <select
                    class="te-select"
                    aria-label="Split direction"
                    .value=${row.direction}
                    @change=${(e: Event) => {
                      const next = [...this.counterSplits];
                      next[idx] = {
                        ...next[idx],
                        direction: (e.currentTarget as HTMLSelectElement).value as
                          | 'out'
                          | 'in',
                      };
                      this.counterSplits = next;
                    }}
                  >
                    <option value="out" ?selected=${row.direction === 'out'}>Out</option>
                    <option value="in" ?selected=${row.direction === 'in'}>In</option>
                  </select>
                  <input
                    class="te-input te-num"
                    placeholder="Amount"
                    aria-label="Split amount"
                    .value=${row.amountInput}
                    @input=${(e: Event) => {
                      const next = [...this.counterSplits];
                      next[idx] = {
                        ...next[idx],
                        amountInput: (e.currentTarget as HTMLInputElement).value,
                      };
                      this.counterSplits = next;
                    }}
                  />
                  <input
                    class="te-input"
                    placeholder="Split memo"
                    aria-label="Split memo"
                    .value=${row.memo}
                    @input=${(e: Event) => {
                      const next = [...this.counterSplits];
                      next[idx] = {
                        ...next[idx],
                        memo: (e.currentTarget as HTMLInputElement).value,
                      };
                      this.counterSplits = next;
                    }}
                  />
                  <button
                    type="button"
                    class="te-btn te-btn-sm"
                    aria-label="Remove split"
                    ?disabled=${this.counterSplits.length <= 1}
                    @click=${() => {
                      if (this.counterSplits.length <= 1) return;
                      this.counterSplits = this.counterSplits.filter((_, i) => i !== idx);
                    }}
                  >
                    ×
                  </button>
                </div>
              `
            )}
          </div>

          ${this.formError
            ? html`<div class="te-neg" style="font-size:12px">${this.formError}</div>`
            : nothing}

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
            <button
              type="submit"
              class="te-btn te-btn-primary"
              data-testid="se-save-btn"
            >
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
