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
  buildLoanPaymentSplits,
  currencySpecForCommodity,
  formatAccountPath,
  formatMoney,
  isValidIsoDate,
  parseAmountExpression,
  smallestFractionForCommodity,
  suggestTransactionMemos,
  type IsoDate,
  type LedgerState,
} from '@twinentry/core';
import '@twinentry/ui/define/te-account-picker';
import '@twinentry/ui/define/te-date-input';
import '@twinentry/ui/define/te-memo-input';
import '@twinentry/ui/define/te-modal';
import {
  TeDialogBase,
  buildAccountPickerOptions,
  buildMemoSuggestionOptions,
  teTokensCss,
  type EditableSplitRow,
} from '@twinentry/ui';
import { html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { emitLedgerCommand } from '../../state/command-event.js';
import { teModalFormCss } from '../../shared/styles/modal-form.css.js';
import {
  computeShiftedNextDue,
  createEmptyEnterScheduleDraft,
  hydrateEnterScheduleDraft,
  snapshotCounterRows,
  validateAndBuildEnterScheduleCommand,
  type EnterScheduleDialogTarget,
  type EnterScheduleDraft,
} from './enter-schedule-commands.js';
import {
  defaultScheduleCounterCategoryId,
  type ExpectedNetDraft,
} from '../../shared/schedule-splits.js';
import { teEnterScheduleDialogCss } from './te-enter-schedule-dialog.css.js';
import '../../shared/te-schedule-splits-editor.js';
import type { TeScheduleSplitsEditor } from '../../shared/te-schedule-splits-editor.js';

export type { EnterScheduleDialogTarget };

/** Modal dialog (`<te-enter-schedule-dialog>`) for reviewing, adjusting, and posting a due scheduled transaction. */
@customElement('te-enter-schedule-dialog')
export class TeEnterScheduleDialog extends TeDialogBase {
  static styles = [teTokensCss, teModalFormCss, teEnterScheduleDialogCss];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @state()
  private draft: EnterScheduleDraft = createEmptyEnterScheduleDraft();

  /** Opens the dialog hydrated for the specified schedule occurrence `target`. */
  public openForOccurrence(target: EnterScheduleDialogTarget): void {
    const next = hydrateEnterScheduleDraft(this.ledgerState, target);
    if (!next) return;
    this.draft = next;
    this.formError = '';
    this.open = true;
  }

  private patchDraft(patch: Partial<EnterScheduleDraft>): void {
    this.draft = { ...this.draft, ...patch };
  }

  private handleSubmit(ev: Event): void {
    ev.preventDefault();
    this.formError = '';

    const result = validateAndBuildEnterScheduleCommand(this.ledgerState, this.draft);
    if (!result) return;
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
    this.open = false;
  }

  protected render() {
    if (!this.ledgerState) return nothing;
    if (!this.open) {
      return html`<te-modal
        .open=${false}
        modalTitle="Enter Scheduled Transaction"
        maxWidth="780px"
        dialogTestId="enter-schedule-dialog"
      ></te-modal>`;
    }

    const d = this.draft;
    const sch = this.ledgerState.schedules[d.scheduleId];
    if (!sch) return nothing;

    const primaryAcct = this.ledgerState.accounts[d.primaryAccountId];
    const ccy =
      primaryAcct?.currencyId ??
      sch.templateTransaction.commodity ??
      this.ledgerState.fileMeta.baseCurrencyId;
    const ccySpec = currencySpecForCommodity(this.ledgerState, ccy);
    const sf = smallestFractionForCommodity(this.ledgerState, ccy);

    const paymentOptions = buildAccountPickerOptions(this.ledgerState, {
      mode: 'payment-accounts',
      selectedAccountId: d.primaryAccountId,
    });
    const counterOptions = buildAccountPickerOptions(this.ledgerState, {
      mode: 'categories-and-transfers',
      excludeAccountId: d.primaryAccountId,
      primaryCurrencyId: ccy,
    });

    const extra = parseAmountExpression(d.extraPrincipalInput) ?? undefined;
    const loanPreviewSplits =
      sch.type === 'loan-payment' && isValidIsoDate(d.postDate)
        ? buildLoanPaymentSplits(
            this.ledgerState,
            sch,
            d.postDate,
            extra && extra.num > 0n ? extra : undefined,
          )
        : null;

    const dateChanged =
      isValidIsoDate(d.postDate) &&
      d.postDate !== d.initialAdjustedDueDate &&
      sch.occurrence !== 'once';
    const templateChanged =
      sch.type === 'loan-payment'
        ? d.memo.trim() !== d.initialMemo.trim()
        : d.primaryAccountId !== d.initialPrimaryAccountId ||
          d.memo.trim() !== d.initialMemo.trim() ||
          snapshotCounterRows(d.counterRows) !== d.initialCounterSnapshot;
    const shiftedPreview = dateChanged ? computeShiftedNextDue(sch, d.postDate) : null;
    const schedulePayeeId = sch.templateTransaction.splits.find((s) => s.payeeId)?.payeeId ?? '';

    return html`
      <te-modal
        .open=${this.open}
        .modalTitle=${`Enter Scheduled Transaction — ${sch.name}`}
        maxWidth="780px"
        dialogTestId="enter-schedule-dialog"
        @close-modal=${() => {
          this.open = false;
        }}
      >
        <form
          id="enter-schedule-form"
          class="dlg-form"
          @submit=${this.handleSubmit}
          @memo-submit=${(e: Event) => {
            e.stopPropagation();
            (e.currentTarget as HTMLFormElement).requestSubmit();
          }}
        >
          <div class=${sch.type === 'loan-payment' ? 'grid-2' : 'grid-3'}>
            <div class="field">
              <span class="field-label">Post Date</span>
              <te-date-input
                testId="es-post-date-input"
                ariaLabel="Post Date"
                ?required=${true}
                .value=${d.postDate}
                .referenceDate=${d.initialAdjustedDueDate}
                @date-change=${(e: CustomEvent<{ date: IsoDate }>) => {
                  e.stopPropagation();
                  this.patchDraft({ postDate: e.detail.date });
                }}
              ></te-date-input>
            </div>

            ${
              sch.type !== 'loan-payment'
                ? html`
                    <div class="field">
                      <label class="field-label">Account</label>
                      <te-account-picker
                        .options=${paymentOptions}
                        .value=${d.primaryAccountId}
                        placeholder="Search account…"
                        ariaLabel="Primary account"
                        inputTestId="es-primary-account-select"
                        @account-pick=${(e: CustomEvent<{ value: string }>) => {
                          e.stopPropagation();
                          this.patchDraft({ primaryAccountId: e.detail.value });
                        }}
                      ></te-account-picker>
                    </div>
                  `
                : nothing
            }

            <div class="field">
              <span class="field-label">Memo</span>
              <te-memo-input
                inputId="es-memo"
                ariaLabel="Memo"
                inputTestId="es-memo-input"
                .value=${d.memo}
                .suggestions=${buildMemoSuggestionOptions(
                  suggestTransactionMemos(this.ledgerState, {
                    payeeId: schedulePayeeId || undefined,
                    categoryOrAccountId:
                      d.counterRows.length === 1
                        ? d.counterRows[0].accountId || undefined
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

          ${
            sch.type === 'loan-payment'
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
                      .value=${d.extraPrincipalInput}
                      @input=${(e: Event) =>
                        this.patchDraft({
                          extraPrincipalInput: (e.currentTarget as HTMLInputElement).value,
                        })}
                    />
                  </div>

                  ${
                    loanPreviewSplits
                      ? html`
                          <div class="preview-box" data-testid="es-loan-preview">
                            <strong>Calculated Payment Splits</strong>
                            ${loanPreviewSplits.map(
                              (sp) => html`
                                <div class="preview-row">
                                  <span>
                                    ${formatAccountPath(this.ledgerState.accounts, sp.accountId)}
                                    ${sp.memo ? ` — ${sp.memo}` : ''}
                                  </span>
                                  <strong class="te-num">
                                    ${formatMoney(sp.value, ccySpec, sf)}
                                  </strong>
                                </div>
                              `,
                            )}
                          </div>
                        `
                      : nothing
                  }
                `
              : html`
                  <te-schedule-splits-editor
                    .ledgerState=${this.ledgerState}
                    .primaryAccount=${primaryAcct}
                    currencyId=${ccy}
                    scheduleType=${sch.type}
                    .payeeId=${schedulePayeeId}
                    .rows=${d.counterRows}
                    .counterOptions=${counterOptions}
                    .expected=${d.expectedNet}
                    defaultCategoryId=${defaultScheduleCounterCategoryId(this.ledgerState, sch.type)}
                    headerLabel="Adjust Accounts & Amounts for This Occurrence"
                    testIdPrefix="es-"
                    addButtonTestId="es-add-split-btn"
                    accountTestIdPrefix="es-split-account-"
                    amountTestIdPrefix="es-split-amount-"
                    memoPlaceholder="Memo"
                    @expected-change=${(e: CustomEvent<{ expected: ExpectedNetDraft }>) => {
                      e.stopPropagation();
                      this.patchDraft({ expectedNet: e.detail.expected });
                      this.formError = '';
                    }}
                    @splits-change=${(
                      e: CustomEvent<{
                        rows: readonly EditableSplitRow[];
                        expected: ExpectedNetDraft;
                      }>,
                    ) => {
                      e.stopPropagation();
                      this.patchDraft({
                        counterRows: [...e.detail.rows],
                        expectedNet: e.detail.expected,
                      });
                      this.formError = '';
                    }}
                  ></te-schedule-splits-editor>
                `
          }
          ${
            templateChanged || dateChanged
              ? html`
                  <div class="update-box" data-testid="es-update-schedule-box">
                    <strong>Apply Adjustments to Recurring Schedule?</strong>
                    ${
                      templateChanged
                        ? html`
                            <label class="update-check">
                              <input
                                type="checkbox"
                                data-testid="es-update-template-checkbox"
                                .checked=${d.updateScheduleTemplate}
                                @change=${(e: Event) =>
                                  this.patchDraft({
                                    updateScheduleTemplate: (e.currentTarget as HTMLInputElement)
                                      .checked,
                                  })}
                              />
                              <span>
                                Update the recurring schedule template with these
                                ${
                                  sch.type === 'loan-payment'
                                    ? 'memo changes'
                                    : 'accounts, amounts, and memo'
                                }
                              </span>
                            </label>
                          `
                        : nothing
                    }
                    ${
                      dateChanged
                        ? html`
                            <label class="update-check">
                              <input
                                type="checkbox"
                                data-testid="es-update-dates-checkbox"
                                .checked=${d.updateScheduleDates}
                                @change=${(e: Event) =>
                                  this.patchDraft({
                                    updateScheduleDates: (e.currentTarget as HTMLInputElement)
                                      .checked,
                                  })}
                              />
                              <span>
                                Shift future schedule dates to match ${d.postDate}
                                ${
                                  shiftedPreview
                                    ? html`<div class="update-hint">
                                        ${
                                          shiftedPreview.finished
                                            ? 'Schedule will finish after this occurrence (past end date).'
                                            : `Re-anchors schedule so the next due date becomes ${shiftedPreview.nextDueDate}.`
                                        }
                                      </div>`
                                    : nothing
                                }
                              </span>
                            </label>
                          `
                        : nothing
                    }
                  </div>
                `
              : nothing
          }
          ${
            this.formError
              ? html`<div class="te-neg form-error" role="alert" data-testid="es-form-error">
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
            <button type="submit" class="te-btn te-btn-primary" data-testid="es-confirm-btn">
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
