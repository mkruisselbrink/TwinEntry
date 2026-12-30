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
  suggestTransactionMemos,
  todayIsoDate,
  type IsoDate,
  type LedgerState,
  type ScheduleFrequency,
  type ScheduleType,
  type ScheduledTransaction,
  type WeekendOption,
} from '@twinentry/core';
import '@twinentry/ui/define/te-account-picker';
import '@twinentry/ui/define/te-date-input';
import '@twinentry/ui/define/te-memo-input';
import '@twinentry/ui/define/te-modal';
import '@twinentry/ui/define/te-payee-picker';
import {
  TeDialogBase,
  buildAccountPickerOptions,
  buildMemoSuggestionOptions,
  buildPayeePickerOptions,
  teTokensCss,
  type EditableSplitRow,
} from '@twinentry/ui';
import { html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { emitLedgerCommand } from '../state/command-event.js';
import {
  SCHEDULE_FREQUENCIES,
  createEmptyScheduleEditorDraft,
  hydrateScheduleEditorDraft,
  hydrateScheduleEditorDraftFromRecord,
  validateAndBuildUpsertScheduleCommand,
  type ScheduleEditorDraft,
} from './schedule-editor-commands.js';
import { defaultScheduleCounterCategoryId, type ExpectedNetDraft } from './schedule-splits.js';
import { teModalFormCss } from './styles/modal-form.css.js';
import { teScheduleEditorDialogCss } from './te-schedule-editor-dialog.css.js';
import './te-schedule-splits-editor.js';
import type { TeScheduleSplitsEditor } from './te-schedule-splits-editor.js';

/**
 * Modal dialog (`<te-schedule-editor-dialog>`) for creating and editing recurring scheduled transactions.
 *
 * @fires schedule-saved - Emitted with `{ name, isNew }` after a schedule is created or updated.
 */
@customElement('te-schedule-editor-dialog')
export class TeScheduleEditorDialog extends TeDialogBase {
  static styles = [teTokensCss, teModalFormCss, teScheduleEditorDialogCss];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ type: String })
  public referenceDate: IsoDate = '';

  @state()
  private draft: ScheduleEditorDraft = createEmptyScheduleEditorDraft(undefined, '');

  private get defaultDate(): IsoDate {
    return this.referenceDate || todayIsoDate();
  }

  /** Opens the schedule editor modal in create mode with default values. */
  public openCreate(): void {
    this.draft = createEmptyScheduleEditorDraft(this.ledgerState, this.defaultDate);
    this.formError = '';
    this.open = true;
  }

  /** Opens the schedule editor modal in create mode pre-populated from a transaction-derived draft. */
  public openFromDraft(draft: Omit<ScheduledTransaction, 'id' | 'uuid'>): void {
    const hydrated = hydrateScheduleEditorDraftFromRecord(this.ledgerState, draft);
    if (!hydrated) return;
    this.draft = hydrated;
    this.formError = '';
    this.open = true;
  }

  /** Opens the schedule editor modal in edit mode hydrated from `scheduleId`. */
  public openEdit(scheduleId: string): void {
    const next = hydrateScheduleEditorDraft(this.ledgerState, scheduleId);
    if (!next) return;
    this.draft = next;
    this.formError = '';
    this.open = true;
  }

  private patchDraft(patch: Partial<ScheduleEditorDraft>): void {
    this.draft = { ...this.draft, ...patch };
  }

  private handleSubmit(ev: Event): void {
    ev.preventDefault();
    this.formError = '';

    const result = validateAndBuildUpsertScheduleCommand(this.ledgerState, this.draft);
    if (!result.ok) {
      if (result.focusExpectedNet) {
        this.patchDraft({ expectedNet: { ...this.draft.expectedNet, invalid: true } });
        this.renderRoot
          .querySelector<TeScheduleSplitsEditor>('te-schedule-splits-editor')
          ?.focusExpectedInput();
      }
      this.formError = result.error;
      return;
    }

    const outcome = emitLedgerCommand(this, result.command);
    if (!outcome.ok) {
      this.formError = outcome.error;
      return;
    }
    this.dispatchEvent(
      new CustomEvent<{ name: string; isNew: boolean }>('schedule-saved', {
        detail: { name: this.draft.schName.trim(), isNew: !this.draft.editingId },
        bubbles: true,
        composed: true,
      }),
    );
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

    const d = this.draft;
    const paymentOptions = buildAccountPickerOptions(this.ledgerState, {
      mode: 'payment-accounts',
      selectedAccountId: d.primaryAccountId,
    });
    const counterOptions = buildAccountPickerOptions(this.ledgerState, {
      mode: 'categories-and-transfers',
      excludeAccountId: d.primaryAccountId,
    });

    const primaryAcct = this.ledgerState.accounts[d.primaryAccountId];
    const ccy = primaryAcct?.currencyId ?? this.ledgerState.fileMeta.baseCurrencyId;

    return html`
      <te-modal
        .open=${this.open}
        .modalTitle=${d.editingId ? `Edit Schedule — ${d.schName}` : 'New Scheduled Transaction'}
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
          @memo-submit=${(e: Event) => {
            e.stopPropagation();
            (e.currentTarget as HTMLFormElement).requestSubmit();
          }}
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
                .value=${d.schName}
                @input=${(e: Event) =>
                  this.patchDraft({ schName: (e.currentTarget as HTMLInputElement).value })}
              />
            </div>

            <div class="field">
              <label class="field-label" for="se-type">Type</label>
              <select
                id="se-type"
                class="te-select"
                .value=${d.schType}
                @change=${(e: Event) => {
                  const nextType = (e.currentTarget as HTMLSelectElement).value as ScheduleType;
                  const nextExpected =
                    !d.expectedNet.touched && !d.expectedNet.amountInput.trim()
                      ? {
                          ...d.expectedNet,
                          direction: (nextType === 'deposit' ? 'increase' : 'decrease') as
                            'increase' | 'decrease',
                        }
                      : d.expectedNet;
                  this.patchDraft({ schType: nextType, expectedNet: nextExpected });
                }}
              >
                <option value="bill" ?selected=${d.schType === 'bill'}>Bill</option>
                <option value="deposit" ?selected=${d.schType === 'deposit'}>Deposit</option>
                <option value="transfer" ?selected=${d.schType === 'transfer'}>Transfer</option>
                <option value="loan-payment" ?selected=${d.schType === 'loan-payment'}>
                  Loan Payment
                </option>
              </select>
            </div>

            <div class="field">
              <label class="field-label">Primary Account</label>
              <te-account-picker
                .options=${paymentOptions}
                .value=${d.primaryAccountId}
                placeholder="Search account…"
                ariaLabel="Primary account"
                @account-pick=${(e: CustomEvent<{ value: string }>) => {
                  e.stopPropagation();
                  this.patchDraft({ primaryAccountId: e.detail.value });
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
                .value=${d.occurrence}
                @change=${(e: Event) =>
                  this.patchDraft({
                    occurrence: (e.currentTarget as HTMLSelectElement).value as ScheduleFrequency,
                  })}
              >
                ${SCHEDULE_FREQUENCIES.map(
                  (f) =>
                    html`<option value=${f.value} ?selected=${f.value === d.occurrence}>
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
                .value=${String(d.occurrenceMultiplier)}
                @input=${(e: Event) =>
                  this.patchDraft({
                    occurrenceMultiplier:
                      parseInt((e.currentTarget as HTMLInputElement).value, 10) || 1,
                  })}
              />
            </div>

            <div class="field">
              <label class="field-label" for="se-weekend">Weekend Rule</label>
              <select
                id="se-weekend"
                class="te-select"
                .value=${d.weekendOption}
                @change=${(e: Event) =>
                  this.patchDraft({
                    weekendOption: (e.currentTarget as HTMLSelectElement).value as WeekendOption,
                  })}
              >
                <option value="move-after" ?selected=${d.weekendOption === 'move-after'}>
                  Move After Weekend (Monday)
                </option>
                <option value="move-before" ?selected=${d.weekendOption === 'move-before'}>
                  Move Before Weekend (Friday)
                </option>
                <option value="move-nothing" ?selected=${d.weekendOption === 'move-nothing'}>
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
                .value=${d.startDate}
                .referenceDate=${this.defaultDate}
                @date-change=${(e: CustomEvent<{ date: IsoDate }>) => {
                  e.stopPropagation();
                  this.patchDraft({ startDate: e.detail.date });
                }}
              ></te-date-input>
            </div>
            <div class="field">
              <span class="field-label">Next Due Date</span>
              <te-date-input
                ariaLabel="Next Due Date"
                ?required=${true}
                .value=${d.nextDueDate}
                .referenceDate=${this.defaultDate}
                @date-change=${(e: CustomEvent<{ date: IsoDate }>) => {
                  e.stopPropagation();
                  this.patchDraft({ nextDueDate: e.detail.date });
                }}
              ></te-date-input>
            </div>
            <div class="field">
              <span class="field-label">End Date (Optional)</span>
              <te-date-input
                ariaLabel="End Date"
                .value=${d.endDate}
                .referenceDate=${this.defaultDate}
                @date-change=${(e: CustomEvent<{ date: IsoDate }>) => {
                  e.stopPropagation();
                  this.patchDraft({ endDate: e.detail.date });
                }}
              ></te-date-input>
            </div>
          </div>

          <div class="grid-2">
            <div class="field">
              <label class="field-label">Payee (Optional)</label>
              <te-payee-picker
                .options=${buildPayeePickerOptions(this.ledgerState, { allowEmpty: true })}
                .value=${d.payeeId}
                placeholder="Search payee…"
                ariaLabel="Payee"
                @payee-pick=${(e: CustomEvent<{ payeeId: string }>) => {
                  e.stopPropagation();
                  this.patchDraft({ payeeId: e.detail.payeeId });
                }}
              ></te-payee-picker>
            </div>
            <div class="field">
              <span class="field-label">Template Memo</span>
              <te-memo-input
                inputId="se-memo"
                ariaLabel="Template Memo"
                placeholder="Optional memo"
                .value=${d.memo}
                .suggestions=${buildMemoSuggestionOptions(
                  suggestTransactionMemos(this.ledgerState, {
                    payeeId: d.payeeId || undefined,
                    categoryOrAccountId:
                      d.counterSplits.length === 1
                        ? d.counterSplits[0].accountId || undefined
                        : undefined,
                  }),
                )}
                @memo-input=${(e: CustomEvent<{ value: string }>) => {
                  e.stopPropagation();
                  this.patchDraft({ memo: e.detail.value });
                }}
              ></te-memo-input>
            </div>
          </div>

          <div class="checks-row">
            <label class="check-lbl">
              <input
                type="checkbox"
                data-testid="se-fixed-checkbox"
                .checked=${d.fixed}
                @change=${(e: Event) =>
                  this.patchDraft({ fixed: (e.currentTarget as HTMLInputElement).checked })}
              />
              Fixed amount (uncheck to prompt for exact amount when entering)
            </label>
            <label class="check-lbl">
              <input
                type="checkbox"
                data-testid="se-autoenter-checkbox"
                .checked=${d.autoEnter}
                @change=${(e: Event) =>
                  this.patchDraft({ autoEnter: (e.currentTarget as HTMLInputElement).checked })}
              />
              Auto-enter eligible (shows overdue banner on open)
            </label>
            <label class="check-lbl">
              <input
                type="checkbox"
                .checked=${d.lastDayInMonth}
                @change=${(e: Event) =>
                  this.patchDraft({
                    lastDayInMonth: (e.currentTarget as HTMLInputElement).checked,
                  })}
              />
              Last day of month
            </label>
          </div>

          <te-schedule-splits-editor
            .ledgerState=${this.ledgerState}
            .primaryAccount=${primaryAcct}
            currencyId=${ccy}
            scheduleType=${d.schType}
            .payeeId=${d.payeeId}
            .rows=${d.counterSplits}
            .counterOptions=${counterOptions}
            .expected=${d.expectedNet}
            defaultCategoryId=${defaultScheduleCounterCategoryId(this.ledgerState, d.schType)}
            headerLabel="Template Splits"
            testIdPrefix="se-"
            addButtonTestId="se-add-split-btn"
            accountTestIdPrefix="se-split-account-"
            amountTestIdPrefix="se-split-amount-"
            @expected-change=${(e: CustomEvent<{ expected: ExpectedNetDraft }>) => {
              e.stopPropagation();
              this.patchDraft({ expectedNet: e.detail.expected });
              this.formError = '';
            }}
            @splits-change=${(
              e: CustomEvent<{ rows: readonly EditableSplitRow[]; expected: ExpectedNetDraft }>,
            ) => {
              e.stopPropagation();
              this.patchDraft({
                counterSplits: [...e.detail.rows],
                expectedNet: e.detail.expected,
              });
              this.formError = '';
            }}
          ></te-schedule-splits-editor>
          ${
            this.formError
              ? html`<div class="te-neg form-error" role="alert" data-testid="se-form-error">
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
              ${d.editingId ? 'Save Schedule' : 'Create Schedule'}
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
