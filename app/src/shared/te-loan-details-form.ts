// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Loan Details form custom element (`<te-loan-details-form>`) rendered inside
 * the Details tab of `<te-loan-dialog>`.
 */

import {
  LOAN_FREQUENCIES,
  ZERO_RATIONAL,
  formatMoney,
  parseAmountExpression,
  suggestTransactionMemos,
  type IsoDate,
  type LedgerState,
  type ScheduleFrequency,
} from '@twinentry/core';
import '@twinentry/ui/define/te-account-picker';
import '@twinentry/ui/define/te-date-input';
import '@twinentry/ui/define/te-institution-picker';
import '@twinentry/ui/define/te-payee-input';
import '@twinentry/ui/define/te-splits-editor';
import {
  buildAccountPickerOptions,
  buildMemoSuggestionOptions,
  buildPayeePickerOptions,
  teTokensCss,
} from '@twinentry/ui';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { resolveLoanFormContext, type LoanFormDraft } from './loan-form-draft.js';
import { teModalFormCss } from './styles/modal-form.css.js';
import { teLoanDialogCss } from './te-loan-dialog.css.js';
import './te-loan-rate-history-editor.js';

/**
 * Loan details and escrow split editor form (`<te-loan-details-form>`).
 *
 * @fires loan-submit - Dispatched when the loan details `<form>` passes validation and submits.
 * @fires loan-draft-patch - Dispatched with `{ patch, recomputePayment? }` when loan fields or escrow rows change.
 * @fires account-type-change - Dispatched with `{ accountType }` when the borrowing/lending direction changes.
 * @fires recalc-payment - Dispatched when the user requests recalculating periodic P&I payment.
 * @fires add-rate-change - Dispatched when the user records a new `ir-YYYY-MM-DD` interest rate change.
 * @fires remove-rate-date - Dispatched with `{ date }` when removing an `ir-YYYY-MM-DD` rate entry.
 */
@customElement('te-loan-details-form')
export class TeLoanDetailsForm extends LitElement {
  static styles = [
    teTokensCss,
    teModalFormCss,
    teLoanDialogCss,
    css`
      :host {
        display: block;
      }
    `,
  ];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ attribute: false })
  public draft!: LoanFormDraft;

  /** Requests native HTML constraint validation and submission of the loan form. */
  public requestSubmit(): void {
    this.renderRoot.querySelector<HTMLFormElement>('#loan-dialog-form')?.requestSubmit();
  }

  private emitPatch(patch: Partial<LoanFormDraft>, recomputePayment = false): void {
    this.dispatchEvent(
      new CustomEvent<{ patch: Partial<LoanFormDraft>; recomputePayment: boolean }>(
        'loan-draft-patch',
        { detail: { patch, recomputePayment }, bubbles: true, composed: true },
      ),
    );
  }

  private emitSimple(name: string, detail?: unknown): void {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }

  private inputVal = (e: Event): string => (e.currentTarget as HTMLInputElement).value;

  private handleFormSubmit(ev: Event): void {
    ev.preventDefault();
    this.emitSimple('loan-submit');
  }

  private renderRateHistoryOrOpening(
    d: LoanFormDraft,
    paymentAccounts: ReturnType<typeof resolveLoanFormContext>['paymentAccounts'],
  ) {
    if (d.mode === 'create') {
      return html`
        <div class="grid-2">
          <div class="field">
            <span class="field-label">Opening Date</span>
            <te-date-input
              ariaLabel="Opening Date"
              .value=${d.openingDate}
              @date-change=${(e: CustomEvent<{ date: string }>) => {
                e.stopPropagation();
                this.emitPatch({ openingDate: e.detail.date });
              }}
            ></te-date-input>
          </div>
          <div class="field">
            <span class="field-label">Initial Disbursement Account (optional)</span>
            <te-account-picker
              .options=${buildAccountPickerOptions(this.ledgerState, {
                mode: 'payment-accounts',
                accounts: paymentAccounts,
                selectedAccountId: d.disbursementAccountId,
                allowEmpty: true,
                emptyLabel: '(None — record principal later)',
              })}
              .value=${d.disbursementAccountId}
              ariaLabel="Initial disbursement account"
              inputTestId="loan-disb-acct"
              placeholder="(None — record principal later)"
              @account-pick=${(e: CustomEvent<{ value: string }>) => {
                e.stopPropagation();
                this.emitPatch({ disbursementAccountId: e.detail.value });
              }}
            ></te-account-picker>
          </div>
        </div>
      `;
    }
    return html`
      <te-loan-rate-history-editor
        .rateHistory=${d.rateHistory}
        .newRateDate=${d.newRateDate}
        .newRateInput=${d.newRateInput}
        @remove-rate-date=${(e: CustomEvent<{ date: IsoDate }>) => {
          e.stopPropagation();
          this.emitSimple('remove-rate-date', { date: e.detail.date });
        }}
        @new-rate-date-input=${(e: CustomEvent<{ value: string }>) => {
          e.stopPropagation();
          this.emitPatch({ newRateDate: e.detail.value });
        }}
        @new-rate-input=${(e: CustomEvent<{ value: string }>) => {
          e.stopPropagation();
          this.emitPatch({ newRateInput: e.detail.value });
        }}
        @add-rate-change=${(e: Event) => {
          e.stopPropagation();
          this.emitSimple('add-rate-change');
        }}
      ></te-loan-rate-history-editor>
    `;
  }

  protected render() {
    if (!this.ledgerState || !this.draft) return nothing;
    const d = this.draft;
    const {
      allOpenAccounts,
      paymentAccounts,
      institutionOptions,
      ccySpec,
      sf,
      calculatedPmt,
      borrowerPayeeId,
    } = resolveLoanFormContext(this.ledgerState, d);

    return html`
      <form
        id="loan-dialog-form"
        class="dlg-form"
        @submit=${this.handleFormSubmit}
        @memo-submit=${(e: Event) => {
          e.stopPropagation();
          (e.currentTarget as HTMLFormElement).requestSubmit();
        }}
      >
        <button type="submit" class="sr-only" tabindex="-1" aria-hidden="true">Submit</button>
        ${
          d.mode === 'create'
            ? html`
                <fieldset class="dir-fieldset">
                  <legend class="field-label">Loan Direction</legend>
                  <div class="seg-group">
                    <label class="seg-opt">
                      <input
                        type="radio"
                        name="loan-direction"
                        value="loan"
                        .checked=${d.accountType === 'loan'}
                        @change=${() =>
                          this.emitSimple('account-type-change', { accountType: 'loan' })}
                      />
                      <span>Borrowing (Liability Loan)</span>
                    </label>
                    <label class="seg-opt">
                      <input
                        type="radio"
                        name="loan-direction"
                        value="asset-loan"
                        .checked=${d.accountType === 'asset-loan'}
                        @change=${() =>
                          this.emitSimple('account-type-change', { accountType: 'asset-loan' })}
                      />
                      <span>Lending (Asset Loan)</span>
                    </label>
                  </div>
                </fieldset>
              `
            : html`
                <div class="hint-note">
                  Type:
                  <strong>
                    ${
                      d.accountType === 'asset-loan'
                        ? 'Asset Loan (Lending)'
                        : 'Liability Loan (Borrowing)'
                    }
                  </strong>
                  · Current Unpaid Principal:
                  <strong class="te-num">
                    ${formatMoney(parseAmountExpression(d.principalInput) ?? ZERO_RATIONAL, ccySpec, sf)}
                  </strong>
                  · Changes apply to future payments only (posted transactions are untouched).
                </div>
              `
        }

        <div class="grid-3">
          <div class="field">
            <label class="field-label" for="loan-name">Loan Name</label>
            <input
              id="loan-name"
              class="te-input"
              data-testid="loan-name-input"
              placeholder="e.g. Primary Mortgage"
              required
              .value=${d.loanName}
              @input=${(e: Event) => this.emitPatch({ loanName: this.inputVal(e) })}
            />
          </div>
          <div class="field">
            <span class="field-label">Institution</span>
            <te-institution-picker
              ariaLabel="Institution"
              .options=${institutionOptions}
              .value=${d.institutionId}
              @institution-pick=${(e: CustomEvent<{ institutionId: string }>) => {
                e.stopPropagation();
                this.emitPatch({ institutionId: e.detail.institutionId });
              }}
            ></te-institution-picker>
          </div>
          <div class="field">
            <span class="field-label">
              ${d.accountType === 'asset-loan' ? 'Borrower' : 'Lender / Payee'}
            </span>
            <te-payee-input
              ariaLabel=${d.accountType === 'asset-loan' ? 'Borrower' : 'Lender or payee'}
              placeholder="Optional"
              .options=${buildPayeePickerOptions(this.ledgerState)}
              .value=${d.borrower}
              @payee-input=${(e: CustomEvent<{ name: string }>) => {
                e.stopPropagation();
                this.emitPatch({ borrower: e.detail.name });
              }}
            ></te-payee-input>
          </div>
        </div>

        <div class="grid-3">
          ${
            d.mode === 'create'
              ? html`
                  <div class="field">
                    <label class="field-label" for="loan-principal">Initial Principal</label>
                    <input
                      id="loan-principal"
                      class="te-input te-num"
                      data-testid="loan-principal-input"
                      required
                      .value=${d.principalInput}
                      @input=${(e: Event) =>
                        this.emitPatch({ principalInput: this.inputVal(e) }, true)}
                    />
                  </div>
                `
              : nothing
          }
          <div class="field">
            <label class="field-label" for="loan-rate">Annual Interest Rate (%)</label>
            <input
              id="loan-rate"
              class="te-input te-num"
              data-testid="loan-rate-input"
              required
              .value=${d.rateInput}
              @input=${(e: Event) => this.emitPatch({ rateInput: this.inputVal(e) }, true)}
            />
          </div>
          <div class="field">
            <label class="field-label" for="loan-term">Term (Months)</label>
            <input
              id="loan-term"
              type="number"
              min="1"
              max="600"
              class="te-input te-num"
              data-testid="loan-term-input"
              required
              .value=${d.termMonthsInput}
              @input=${(e: Event) => this.emitPatch({ termMonthsInput: this.inputVal(e) }, true)}
            />
          </div>
          <div class="field">
            <label class="field-label" for="loan-balloon">Balloon / Final Payment</label>
            <input
              id="loan-balloon"
              class="te-input te-num"
              data-testid="loan-balloon-input"
              placeholder="0.00 (optional)"
              .value=${d.finalPaymentInput}
              @input=${(e: Event) => this.emitPatch({ finalPaymentInput: this.inputVal(e) }, true)}
            />
          </div>
        </div>

        <div class="grid-3">
          <div class="field">
            <div class="field-head">
              <label class="field-label" for="loan-periodic-pmt">Periodic P&I Payment</label>
              <button
                type="button"
                class="te-btn te-btn-sm calc-btn"
                @click=${() => this.emitSimple('recalc-payment')}
              >
                Calc (${formatMoney(calculatedPmt, ccySpec, sf)})
              </button>
            </div>
            <input
              id="loan-periodic-pmt"
              class="te-input te-num"
              data-testid="loan-payment-input"
              required
              .value=${d.periodicPaymentInput}
              @input=${(e: Event) =>
                this.emitPatch({
                  periodicPaymentInput: this.inputVal(e),
                  manualPaymentOverride: true,
                })}
            />
          </div>

          <div class="field">
            <label class="field-label" for="loan-freq">Payment Frequency</label>
            <select
              id="loan-freq"
              class="te-select"
              .value=${d.frequency}
              @change=${(e: Event) =>
                this.emitPatch(
                  { frequency: (e.currentTarget as HTMLSelectElement).value as ScheduleFrequency },
                  true,
                )}
            >
              ${LOAN_FREQUENCIES.map(
                (f) =>
                  html`<option value=${f.value} ?selected=${f.value === d.frequency}>
                    ${f.label}
                  </option>`,
              )}
            </select>
          </div>

          <div class="field">
            <label class="field-label" for="loan-rate-type">Rate Type</label>
            <select
              id="loan-rate-type"
              class="te-select"
              .value=${d.interestRateType}
              @change=${(e: Event) =>
                this.emitPatch({
                  interestRateType: (e.currentTarget as HTMLSelectElement).value as
                    'fixed' | 'variable',
                })}
            >
              <option value="fixed" ?selected=${d.interestRateType === 'fixed'}>Fixed Rate</option>
              <option value="variable" ?selected=${d.interestRateType === 'variable'}>
                Variable / ARM
              </option>
            </select>
          </div>
        </div>

        <div class="grid-3">
          <div class="field">
            <span class="field-label">Payment Account</span>
            <te-account-picker
              .options=${buildAccountPickerOptions(this.ledgerState, {
                mode: 'payment-accounts',
                accounts: paymentAccounts,
                selectedAccountId: d.paymentAccountId,
              })}
              .value=${d.paymentAccountId}
              ariaLabel="Payment account"
              inputTestId="loan-pay-acct"
              placeholder="Type to search payment account…"
              @account-pick=${(e: CustomEvent<{ value: string }>) => {
                e.stopPropagation();
                this.emitPatch({ paymentAccountId: e.detail.value });
              }}
            ></te-account-picker>
          </div>
          <div class="field">
            <span class="field-label">
              ${
                d.accountType === 'asset-loan'
                  ? 'Interest Income Category'
                  : 'Interest Expense Category'
              }
            </span>
            <te-account-picker
              .options=${buildAccountPickerOptions(this.ledgerState, {
                mode: d.accountType === 'asset-loan' ? 'income-categories' : 'expense-categories',
                selectedAccountId: d.interestCategoryId,
              })}
              .value=${d.interestCategoryId}
              ariaLabel="Interest category"
              inputTestId="loan-int-cat"
              placeholder="Type to search category…"
              @account-pick=${(e: CustomEvent<{ value: string }>) => {
                e.stopPropagation();
                this.emitPatch({ interestCategoryId: e.detail.value });
              }}
            ></te-account-picker>
          </div>
          <div class="field">
            <span class="field-label">
              ${d.mode === 'create' ? 'First Due Date' : 'Next Due Date'}
            </span>
            <te-date-input
              ariaLabel=${d.mode === 'create' ? 'First Due Date' : 'Next Due Date'}
              .value=${d.firstDueDate}
              @date-change=${(e: CustomEvent<{ date: string }>) => {
                e.stopPropagation();
                this.emitPatch({ firstDueDate: e.detail.date });
              }}
            ></te-date-input>
          </div>
        </div>

        ${this.renderRateHistoryOrOpening(d, paymentAccounts)}

        <te-splits-editor
          .rows=${d.additionalSplits.map((r) => ({
            accountId: r.accountId,
            amountInput: r.amountInput,
            direction: 'out' as const,
            memo: r.memo,
            memoSuggestions: buildMemoSuggestionOptions(
              suggestTransactionMemos(this.ledgerState, {
                payeeId: borrowerPayeeId,
                categoryOrAccountId: r.accountId || undefined,
              }),
            ),
          }))}
          .options=${buildAccountPickerOptions(this.ledgerState, {
            mode: 'categories-and-transfers',
            accounts: allOpenAccounts,
          })}
          .showDirection=${false}
          .allowEmpty=${true}
          addButtonLabel="+ Add Escrow / Fee"
          addButtonTestId="loan-add-escrow-btn"
          memoPlaceholder="Memo (e.g. Property Tax)"
          emptyMessage="Optional: bundle property tax, insurance, or PMI splits into each scheduled loan payment."
          .defaultAccountId=${allOpenAccounts[0]?.id ?? ''}
          @rows-change=${(
            e: CustomEvent<{
              rows: readonly { accountId: string; amountInput: string; memo: string }[];
            }>,
          ) => {
            e.stopPropagation();
            this.emitPatch({
              additionalSplits: e.detail.rows.map((r) => ({
                accountId: r.accountId,
                amountInput: r.amountInput,
                memo: r.memo,
              })),
            });
          }}
        >
          <span slot="header">Escrow & Additional Recurring Fees</span>
        </te-splits-editor>

        ${d.formError ? html`<div class="te-neg form-error">${d.formError}</div>` : nothing}
      </form>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-loan-details-form': TeLoanDetailsForm;
  }
}
