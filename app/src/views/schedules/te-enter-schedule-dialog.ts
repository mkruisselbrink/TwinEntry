// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Enter Schedule Occurrence Confirmation Dialog (`<te-enter-schedule-dialog>`).
 *
 * Shown automatically when entering a variable (`fixed === false`) schedule or when
 * clicking "Adjust & Post…" on any schedule. Allows adjusting the post date, memo,
 * primary & counter accounts, and split amounts (or an optional one-time Extra Principal
 * on `loan-payment` schedules), with contextual checkboxes to propagate template or
 * schedule-date adjustments back to the recurring schedule in a single undoable batch.
 */

import {
  absRational,
  advanceScheduleDate,
  buildLoanPaymentSplits,
  compareIsoDates,
  computeNextScheduleDueDate,
  currencySpecForCommodity,
  formatAccountPath,
  formatDecimal,
  formatMoney,
  isCategoryAccountType,
  isKmyAutoCalcSentinel,
  isStandardRootAccountId,
  isValidIsoDate,
  negRational,
  normalizeSplits,
  parseAmountExpression,
  smallestFractionForCommodity,
  sumRationals,
  type IsoDate,
  type LedgerCommandInput,
  type LedgerState,
  type ScheduledTransaction,
  type SplitInput,
} from '@twinentry/core';
import '@twinentry/ui';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { emitLedgerCommand } from '../../state/command-event.js';
import { teModalFormCss } from '../../styles/modal-form.css.js';

export interface EnterScheduleDialogTarget {
  readonly scheduleId: string;
  readonly rawDueDate: IsoDate;
  readonly adjustedDueDate: IsoDate;
}

interface EditableCounterRow {
  id?: string;
  accountId: string;
  payeeId?: string;
  tagIds: readonly string[];
  amountInput: string;
  direction: 'out' | 'in';
  memo: string;
}

function snapshotCounterRows(rows: readonly EditableCounterRow[]): string {
  return JSON.stringify(
    rows.map((r) => ({
      accountId: r.accountId,
      amountInput: r.amountInput.trim(),
      direction: r.direction,
      memo: r.memo.trim(),
    }))
  );
}

@customElement('te-enter-schedule-dialog')
export class TeEnterScheduleDialog extends LitElement {
  static styles = [
    teTokensCss,
    teModalFormCss,
    css`
      .preview-box {
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-sm);
        padding: 10px 12px;
        background: var(--_te-bg-subtle);
        display: flex;
        flex-direction: column;
        gap: 8px;
        font-size: 12px;
      }

      .preview-head {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 8px;
      }

      .preview-row {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 10px;
      }

      .split-edit-row {
        display: grid;
        grid-template-columns: 1.5fr 0.6fr 0.75fr 1fr auto;
        gap: 6px;
        align-items: center;
      }

      .update-box {
        border: 1px solid var(--_te-border-strong);
        border-radius: var(--_te-radius-sm);
        padding: 10px 12px;
        background: var(--_te-bg-subtle);
        display: flex;
        flex-direction: column;
        gap: 6px;
        font-size: 12px;
      }

      .update-check {
        display: flex;
        align-items: flex-start;
        gap: 7px;
        cursor: pointer;
      }

      .update-check input {
        margin-top: 2px;
      }

      .update-hint {
        color: var(--_te-text-muted);
        font-size: 11px;
      }
    `,
  ];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @state() private open = false;
  @state() private scheduleId = '';
  @state() private rawDueDate: IsoDate = '';
  @state() private initialAdjustedDueDate: IsoDate = '';
  @state() private postDate: IsoDate = '';
  @state() private memo = '';
  @state() private initialMemo = '';
  @state() private extraPrincipalInput = '';
  @state() private primaryAccountId = '';
  @state() private initialPrimaryAccountId = '';
  @state() private primarySplitId = 'S0001';
  @state() private primaryPayeeId = '';
  @state() private counterRows: EditableCounterRow[] = [];
  @state() private initialCounterSnapshot = '';
  @state() private updateScheduleTemplate = false;
  @state() private updateScheduleDates = false;
  @state() private formError = '';

  public openForOccurrence(target: EnterScheduleDialogTarget): void {
    const sch = this.ledgerState?.schedules[target.scheduleId];
    if (!sch) return;

    this.scheduleId = sch.id;
    this.rawDueDate = target.rawDueDate;
    this.initialAdjustedDueDate = target.adjustedDueDate;
    this.postDate = target.adjustedDueDate;
    this.memo = sch.templateTransaction.memo ?? '';
    this.initialMemo = this.memo;
    this.extraPrincipalInput = '';
    this.updateScheduleTemplate = false;
    this.updateScheduleDates = false;
    this.formError = '';

    const splits = sch.templateTransaction.splits;
    const primarySplit =
      splits.find((sp) => {
        const acct = this.ledgerState.accounts[sp.accountId];
        return acct ? !isCategoryAccountType(acct.type) : true;
      }) ?? splits[0];

    this.primaryAccountId = primarySplit?.accountId ?? '';
    this.initialPrimaryAccountId = this.primaryAccountId;
    this.primarySplitId = primarySplit?.id ?? 'S0001';
    this.primaryPayeeId = primarySplit?.payeeId ?? '';
    this.counterRows = splits
      .filter((sp) => sp.id !== primarySplit?.id)
      .map((sp) => ({
        id: sp.id,
        accountId: sp.accountId,
        payeeId: sp.payeeId,
        tagIds: sp.tagIds,
        amountInput: isKmyAutoCalcSentinel(sp.value)
          ? ''
          : formatDecimal(absRational(sp.value), 2),
        direction: sp.value.num >= 0n ? 'out' : 'in',
        memo: sp.memo ?? '',
      }));
    this.initialCounterSnapshot = snapshotCounterRows(this.counterRows);
    this.open = true;
  }

  private firstCategoryAccountId(): string {
    return (
      Object.values(this.ledgerState?.accounts ?? {}).find(
        (a) => !isStandardRootAccountId(a.id) && isCategoryAccountType(a.type) && !a.closed
      )?.id ?? ''
    );
  }

  private computeShiftedNextDue(sch: ScheduledTransaction): {
    readonly nextDueDate: IsoDate;
    readonly finished: boolean;
  } {
    const next = advanceScheduleDate(
      this.postDate,
      sch.occurrence,
      sch.occurrenceMultiplier,
      this.postDate,
      Boolean(sch.lastDayInMonth)
    );
    if (!next || (sch.endDate && compareIsoDates(next, sch.endDate) > 0)) {
      return { nextDueDate: this.postDate, finished: true };
    }
    return { nextDueDate: next, finished: false };
  }

  private buildScheduleUpdateCommand(
    sch: ScheduledTransaction,
    overrideSplits?: readonly SplitInput[]
  ): LedgerCommandInput | null {
    const applyTemplate = this.updateScheduleTemplate;
    const applyDates =
      this.updateScheduleDates &&
      sch.occurrence !== 'once' &&
      this.postDate !== this.initialAdjustedDueDate;

    if (!applyTemplate && !applyDates) return null;

    const recordedDates = sch.recordedDates.includes(this.rawDueDate)
      ? sch.recordedDates
      : [...sch.recordedDates, this.rawDueDate];
    const baseNext = applyDates
      ? this.computeShiftedNextDue(sch)
      : computeNextScheduleDueDate(sch, this.rawDueDate);

    const nextTemplateSplits =
      applyTemplate && overrideSplits && sch.type !== 'loan-payment'
        ? normalizeSplits(overrideSplits)
        : sch.templateTransaction.splits;
    const nextTemplateMemo = applyTemplate
      ? this.memo.trim() || undefined
      : sch.templateTransaction.memo;

    return {
      type: 'upsert-schedule',
      schedule: {
        ...sch,
        startDate: applyDates ? this.postDate : sch.startDate,
        nextDueDate: baseNext.nextDueDate,
        lastPaymentDate: this.postDate,
        finished: baseNext.finished,
        recordedDates,
        templateTransaction: {
          ...sch.templateTransaction,
          postDate: applyDates ? baseNext.nextDueDate : sch.templateTransaction.postDate,
          memo: nextTemplateMemo,
          splits: nextTemplateSplits,
        },
      },
    };
  }

  private handleSubmit(ev: Event): void {
    ev.preventDefault();
    this.formError = '';

    const sch = this.ledgerState?.schedules[this.scheduleId];
    if (!sch) return;
    if (!isValidIsoDate(this.postDate)) {
      this.formError = 'Enter a valid post date.';
      return;
    }

    if (sch.type === 'loan-payment') {
      const extra = this.extraPrincipalInput.trim()
        ? parseAmountExpression(this.extraPrincipalInput)
        : null;
      if (this.extraPrincipalInput.trim() && (!extra || extra.num < 0n)) {
        this.formError = 'Extra principal must be a non-negative amount.';
        return;
      }
      const enterCmd: LedgerCommandInput = {
        type: 'enter-schedule-occurrence',
        scheduleId: sch.id,
        rawDueDate: this.rawDueDate,
        postDate: this.postDate,
        overrideMemo: this.memo.trim() || undefined,
        extraPrincipal: extra && extra.num > 0n ? extra : undefined,
      };
      const updateSchCmd = this.buildScheduleUpdateCommand(sch);
      const outcome = emitLedgerCommand(
        this,
        updateSchCmd
          ? {
              type: 'batch',
              label: `Enter "${sch.name}" & update schedule`,
              commands: [enterCmd, updateSchCmd],
            }
          : enterCmd
      );
      if (!outcome.ok) {
        this.formError = outcome.error;
        return;
      }
      this.open = false;
      return;
    }

    if (!this.primaryAccountId) {
      this.formError = 'Select a primary account.';
      return;
    }

    const builtCounters: SplitInput[] = [];
    for (const row of this.counterRows) {
      const parsed = parseAmountExpression(row.amountInput);
      if (!parsed || parsed.num === 0n) continue;
      if (!row.accountId) {
        this.formError = 'Select a category or counter account for every non-zero split.';
        return;
      }
      const abs = absRational(parsed);
      const signed = row.direction === 'out' ? abs : negRational(abs);
      builtCounters.push({
        id: row.id,
        accountId: row.accountId,
        payeeId: row.payeeId,
        tagIds: row.tagIds,
        reconcileState: 'not-reconciled',
        value: signed,
        shares: signed,
        memo: row.memo.trim() || undefined,
      });
    }

    if (builtCounters.length === 0) {
      this.formError = 'At least one split must have a non-zero amount.';
      return;
    }

    const primarySigned = negRational(sumRationals(builtCounters.map((s) => s.value)));
    const overrideSplits: SplitInput[] = [
      {
        id: this.primarySplitId,
        accountId: this.primaryAccountId,
        payeeId: this.primaryPayeeId || undefined,
        tagIds: [],
        reconcileState: 'not-reconciled',
        value: primarySigned,
        shares: primarySigned,
      },
      ...builtCounters,
    ];

    const enterCmd: LedgerCommandInput = {
      type: 'enter-schedule-occurrence',
      scheduleId: sch.id,
      rawDueDate: this.rawDueDate,
      postDate: this.postDate,
      overrideSplits,
      overrideMemo: this.memo.trim() || undefined,
    };
    const updateSchCmd = this.buildScheduleUpdateCommand(sch, overrideSplits);
    const outcome = emitLedgerCommand(
      this,
      updateSchCmd
        ? {
            type: 'batch',
            label: `Enter "${sch.name}" & update schedule`,
            commands: [enterCmd, updateSchCmd],
          }
        : enterCmd
    );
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
        modalTitle="Enter Scheduled Transaction"
        maxWidth="700px"
        dialogTestId="enter-schedule-dialog"
      ></te-modal>`;
    }

    const sch = this.ledgerState.schedules[this.scheduleId];
    if (!sch) return nothing;

    const primaryAcct = this.ledgerState.accounts[this.primaryAccountId];
    const ccy =
      primaryAcct?.currencyId ??
      sch.templateTransaction.commodity ??
      this.ledgerState.fileMeta.baseCurrencyId;
    const ccySpec = currencySpecForCommodity(this.ledgerState, ccy);
    const sf = smallestFractionForCommodity(this.ledgerState, ccy);

    const paymentAccounts = Object.values(this.ledgerState.accounts)
      .filter(
        (a) =>
          !isStandardRootAccountId(a.id) &&
          !isCategoryAccountType(a.type) &&
          (!a.closed || a.id === this.primaryAccountId)
      )
      .sort((a, b) => a.name.localeCompare(b.name));

    const allCounterAccounts = Object.values(this.ledgerState.accounts)
      .filter(
        (a) =>
          !isStandardRootAccountId(a.id) &&
          (!a.closed || this.counterRows.some((r) => r.accountId === a.id))
      )
      .sort((a, b) =>
        formatAccountPath(this.ledgerState.accounts, a.id).localeCompare(
          formatAccountPath(this.ledgerState.accounts, b.id)
        )
      );

    const extra = parseAmountExpression(this.extraPrincipalInput) ?? undefined;
    const loanPreviewSplits =
      sch.type === 'loan-payment' && isValidIsoDate(this.postDate)
        ? buildLoanPaymentSplits(
            this.ledgerState,
            sch,
            this.postDate,
            extra && extra.num > 0n ? extra : undefined
          )
        : null;

    const dateChanged =
      isValidIsoDate(this.postDate) &&
      this.postDate !== this.initialAdjustedDueDate &&
      sch.occurrence !== 'once';
    const templateChanged =
      sch.type === 'loan-payment'
        ? this.memo.trim() !== this.initialMemo.trim()
        : this.primaryAccountId !== this.initialPrimaryAccountId ||
          this.memo.trim() !== this.initialMemo.trim() ||
          snapshotCounterRows(this.counterRows) !== this.initialCounterSnapshot;
    const shiftedPreview = dateChanged ? this.computeShiftedNextDue(sch) : null;

    return html`
      <te-modal
        .open=${this.open}
        .modalTitle=${`Enter Scheduled Transaction — ${sch.name}`}
        maxWidth="700px"
        dialogTestId="enter-schedule-dialog"
        @close-modal=${() => {
          this.open = false;
        }}
      >
        <form
          id="enter-schedule-form"
          class="dlg-form"
          @submit=${this.handleSubmit}
        >
          <div class=${sch.type === 'loan-payment' ? 'grid-2' : 'grid-3'}>
            <div class="field">
              <label class="field-label" for="es-post-date">Post Date</label>
              <input
                id="es-post-date"
                type="date"
                class="te-input"
                data-testid="es-post-date-input"
                required
                .value=${this.postDate}
                @input=${(e: Event) => {
                  this.postDate = (e.currentTarget as HTMLInputElement).value;
                }}
              />
            </div>

            ${sch.type !== 'loan-payment'
              ? html`
                  <div class="field">
                    <label class="field-label" for="es-primary-acct">Account</label>
                    <select
                      id="es-primary-acct"
                      class="te-select"
                      data-testid="es-primary-account-select"
                      .value=${this.primaryAccountId}
                      @change=${(e: Event) => {
                        this.primaryAccountId = (
                          e.currentTarget as HTMLSelectElement
                        ).value;
                      }}
                    >
                      ${paymentAccounts.map(
                        (a) =>
                          html`<option
                            value=${a.id}
                            ?selected=${a.id === this.primaryAccountId}
                          >
                            ${a.name}
                          </option>`
                      )}
                    </select>
                  </div>
                `
              : nothing}

            <div class="field">
              <label class="field-label" for="es-memo">Memo</label>
              <input
                id="es-memo"
                class="te-input"
                data-testid="es-memo-input"
                .value=${this.memo}
                @input=${(e: Event) => {
                  this.memo = (e.currentTarget as HTMLInputElement).value;
                }}
              />
            </div>
          </div>

          ${sch.type === 'loan-payment'
            ? html`
                <div class="field">
                  <label class="field-label" for="es-extra-principal">
                    One-Time Extra Principal (Optional)
                  </label>
                  <input
                    id="es-extra-principal"
                    class="te-input te-num"
                    data-testid="es-extra-principal-input"
                    placeholder="0.00"
                    .value=${this.extraPrincipalInput}
                    @input=${(e: Event) => {
                      this.extraPrincipalInput = (
                        e.currentTarget as HTMLInputElement
                      ).value;
                    }}
                  />
                </div>

                ${loanPreviewSplits
                  ? html`
                      <div class="preview-box" data-testid="es-loan-preview">
                        <strong>Calculated Payment Splits</strong>
                        ${loanPreviewSplits.map(
                          (sp) => html`
                            <div class="preview-row">
                              <span>
                                ${formatAccountPath(
                                  this.ledgerState.accounts,
                                  sp.accountId
                                )}
                                ${sp.memo ? ` — ${sp.memo}` : ''}
                              </span>
                              <strong class="te-num">
                                ${formatMoney(sp.value, ccySpec, sf)}
                              </strong>
                            </div>
                          `
                        )}
                      </div>
                    `
                  : nothing}
              `
            : html`
                <div class="preview-box">
                  <div class="preview-head">
                    <strong>Adjust Accounts & Amounts for This Occurrence</strong>
                    <button
                      type="button"
                      class="te-btn te-btn-sm"
                      data-testid="es-add-split-btn"
                      @click=${() => {
                        this.counterRows = [
                          ...this.counterRows,
                          {
                            accountId: this.firstCategoryAccountId(),
                            tagIds: [],
                            amountInput: '',
                            direction: sch.type === 'deposit' ? 'in' : 'out',
                            memo: '',
                          },
                        ];
                      }}
                    >
                      + Add Split
                    </button>
                  </div>

                  ${this.counterRows.map(
                    (row, idx) => html`
                      <div class="split-edit-row">
                        <select
                          class="te-select"
                          aria-label="Occurrence split account"
                          data-testid="es-split-account-${idx}"
                          .value=${row.accountId}
                          @change=${(e: Event) => {
                            const next = [...this.counterRows];
                            next[idx] = {
                              ...next[idx],
                              accountId: (e.currentTarget as HTMLSelectElement).value,
                            };
                            this.counterRows = next;
                          }}
                        >
                          ${allCounterAccounts.map(
                            (a) =>
                              html`<option
                                value=${a.id}
                                ?selected=${a.id === row.accountId}
                              >
                                ${formatAccountPath(this.ledgerState.accounts, a.id)}
                              </option>`
                          )}
                        </select>
                        <select
                          class="te-select"
                          aria-label="Occurrence split direction"
                          .value=${row.direction}
                          @change=${(e: Event) => {
                            const next = [...this.counterRows];
                            next[idx] = {
                              ...next[idx],
                              direction: (e.currentTarget as HTMLSelectElement)
                                .value as 'out' | 'in',
                            };
                            this.counterRows = next;
                          }}
                        >
                          <option value="out" ?selected=${row.direction === 'out'}>
                            Out
                          </option>
                          <option value="in" ?selected=${row.direction === 'in'}>
                            In
                          </option>
                        </select>
                        <input
                          class="te-input te-num"
                          data-testid="es-split-amount-${idx}"
                          aria-label="Occurrence split amount"
                          .value=${row.amountInput}
                          @input=${(e: Event) => {
                            const next = [...this.counterRows];
                            next[idx] = {
                              ...next[idx],
                              amountInput: (e.currentTarget as HTMLInputElement).value,
                            };
                            this.counterRows = next;
                          }}
                        />
                        <input
                          class="te-input"
                          placeholder="Memo"
                          aria-label="Occurrence split memo"
                          .value=${row.memo}
                          @input=${(e: Event) => {
                            const next = [...this.counterRows];
                            next[idx] = {
                              ...next[idx],
                              memo: (e.currentTarget as HTMLInputElement).value,
                            };
                            this.counterRows = next;
                          }}
                        />
                        <button
                          type="button"
                          class="te-btn te-btn-sm"
                          aria-label="Remove split"
                          ?disabled=${this.counterRows.length <= 1}
                          @click=${() => {
                            if (this.counterRows.length <= 1) return;
                            this.counterRows = this.counterRows.filter(
                              (_, i) => i !== idx
                            );
                          }}
                        >
                          ×
                        </button>
                      </div>
                    `
                  )}
                </div>
              `}

          ${templateChanged || dateChanged
            ? html`
                <div class="update-box" data-testid="es-update-schedule-box">
                  <strong>Apply Adjustments to Recurring Schedule?</strong>
                  ${templateChanged
                    ? html`
                        <label class="update-check">
                          <input
                            type="checkbox"
                            data-testid="es-update-template-checkbox"
                            .checked=${this.updateScheduleTemplate}
                            @change=${(e: Event) => {
                              this.updateScheduleTemplate = (
                                e.currentTarget as HTMLInputElement
                              ).checked;
                            }}
                          />
                          <span>
                            Update the recurring schedule template with these
                            ${sch.type === 'loan-payment'
                              ? 'memo changes'
                              : 'accounts, amounts, and memo'}
                          </span>
                        </label>
                      `
                    : nothing}
                  ${dateChanged
                    ? html`
                        <label class="update-check">
                          <input
                            type="checkbox"
                            data-testid="es-update-dates-checkbox"
                            .checked=${this.updateScheduleDates}
                            @change=${(e: Event) => {
                              this.updateScheduleDates = (
                                e.currentTarget as HTMLInputElement
                              ).checked;
                            }}
                          />
                          <span>
                            Shift future schedule dates to match ${this.postDate}
                            ${shiftedPreview
                              ? html`<div class="update-hint">
                                  ${shiftedPreview.finished
                                    ? 'Schedule will finish after this occurrence (past end date).'
                                    : `Re-anchors schedule so the next due date becomes ${shiftedPreview.nextDueDate}.`}
                                </div>`
                              : nothing}
                          </span>
                        </label>
                      `
                    : nothing}
                </div>
              `
            : nothing}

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
              data-testid="es-confirm-btn"
            >
              Enter Transaction
            </button>
          </div>
        </form>
      </te-modal>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-enter-schedule-dialog': TeEnterScheduleDialog;
  }
}
