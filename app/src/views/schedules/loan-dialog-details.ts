// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure Lit form-template renderer for the Loan Details tab of `<te-loan-dialog>`.
 */

import {
  ZERO_RATIONAL,
  formatMoney,
  parseAmountExpression,
  type Account,
  type CurrencyFormatSpec,
  type Institution,
  type IsoDate,
  type LedgerState,
  type Rational,
  type ScheduleFrequency,
} from '@twinentry/core';
import { buildAccountPickerOptions, buildPayeePickerOptions } from '@twinentry/ui';
import { html, nothing, type TemplateResult } from 'lit';
import { LOAN_FREQUENCIES, type DraftAdditionalSplit } from '@twinentry/core';

export interface LoanDetailsFormParams {
  readonly ledgerState: LedgerState;
  readonly mode: 'create' | 'edit';
  readonly accountType: 'loan' | 'asset-loan';
  readonly loanName: string;
  readonly institutionId: string;
  readonly borrower: string;
  readonly principalInput: string;
  readonly rateInput: string;
  readonly termMonthsInput: string;
  readonly finalPaymentInput: string;
  readonly periodicPaymentInput: string;
  readonly calculatedPmt: Rational;
  readonly ccySpec: CurrencyFormatSpec;
  readonly sf: number;
  readonly frequency: ScheduleFrequency;
  readonly interestRateType: 'fixed' | 'variable';
  readonly paymentAccountId: string;
  readonly interestCategoryId: string;
  readonly firstDueDate: IsoDate;
  readonly openingDate: IsoDate;
  readonly disbursementAccountId: string;
  readonly rateHistory: Readonly<Record<IsoDate, Rational>>;
  readonly newRateDate: IsoDate;
  readonly newRateInput: string;
  readonly additionalSplits: readonly DraftAdditionalSplit[];
  readonly institutions: readonly Institution[];
  readonly paymentAccounts: readonly Account[];
  readonly allOpenAccounts: readonly Account[];
  readonly formError: string;
  readonly onSubmit: (ev: Event) => void;
  readonly onAccountTypeChange: (type: 'loan' | 'asset-loan') => void;
  readonly onLoanNameInput: (value: string) => void;
  readonly onInstitutionPick: (institutionId: string) => void;
  readonly onBorrowerInput: (name: string) => void;
  readonly onPrincipalInput: (value: string) => void;
  readonly onRateInput: (value: string) => void;
  readonly onTermMonthsInput: (value: string) => void;
  readonly onFinalPaymentInput: (value: string) => void;
  readonly onPeriodicPaymentInput: (value: string) => void;
  readonly onRecalcPayment: () => void;
  readonly onFrequencyChange: (freq: ScheduleFrequency) => void;
  readonly onRateTypeChange: (rateType: 'fixed' | 'variable') => void;
  readonly onPaymentAccountPick: (accountId: string) => void;
  readonly onInterestCategoryPick: (accountId: string) => void;
  readonly onFirstDueDateInput: (date: IsoDate) => void;
  readonly onOpeningDateInput: (date: IsoDate) => void;
  readonly onDisbursementAccountPick: (accountId: string) => void;
  readonly onRemoveRateDate: (date: IsoDate) => void;
  readonly onNewRateDateInput: (value: IsoDate) => void;
  readonly onNewRateInput: (value: string) => void;
  readonly onAddRateChange: () => void;
  readonly onAdditionalSplitsChange: (rows: readonly DraftAdditionalSplit[]) => void;
}

export function renderLoanDetailsForm(p: LoanDetailsFormParams): TemplateResult {
  return html`
    <form id="loan-dialog-form" class="dlg-form" @submit=${p.onSubmit}>
      ${
        p.mode === 'create'
          ? html`
              <fieldset class="dir-fieldset">
                <legend class="field-label">Loan Direction</legend>
                <div class="seg-group">
                  <label class="seg-opt">
                    <input
                      type="radio"
                      name="loan-direction"
                      value="loan"
                      .checked=${p.accountType === 'loan'}
                      @change=${() => p.onAccountTypeChange('loan')}
                    />
                    <span>Borrowing (Liability Loan)</span>
                  </label>
                  <label class="seg-opt">
                    <input
                      type="radio"
                      name="loan-direction"
                      value="asset-loan"
                      .checked=${p.accountType === 'asset-loan'}
                      @change=${() => p.onAccountTypeChange('asset-loan')}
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
                    p.accountType === 'asset-loan'
                      ? 'Asset Loan (Lending)'
                      : 'Liability Loan (Borrowing)'
                  }
                </strong>
                · Current Unpaid Principal:
                <strong class="te-num">
                  ${formatMoney(
                    parseAmountExpression(p.principalInput) ?? ZERO_RATIONAL,
                    p.ccySpec,
                    p.sf,
                  )}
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
            .value=${p.loanName}
            @input=${(e: Event) => p.onLoanNameInput((e.currentTarget as HTMLInputElement).value)}
          />
        </div>
        <div class="field">
          <span class="field-label">Institution</span>
          <te-institution-picker
            ariaLabel="Institution"
            .options=${[
              { id: '', label: '(None)', searchText: 'none clear' },
              ...p.institutions.map((inst) => ({
                id: inst.id,
                label: inst.name,
                searchText: `${inst.name} ${inst.routingCode ?? ''}`.toLowerCase(),
              })),
            ]}
            .value=${p.institutionId}
            @institution-pick=${(e: CustomEvent<{ institutionId: string }>) =>
              p.onInstitutionPick(e.detail.institutionId)}
          ></te-institution-picker>
        </div>
        <div class="field">
          <span class="field-label">
            ${p.accountType === 'asset-loan' ? 'Borrower' : 'Lender / Payee'}
          </span>
          <te-payee-input
            ariaLabel=${p.accountType === 'asset-loan' ? 'Borrower' : 'Lender or payee'}
            placeholder="Optional"
            .options=${buildPayeePickerOptions(p.ledgerState)}
            .value=${p.borrower}
            @payee-input=${(e: CustomEvent<{ name: string }>) => p.onBorrowerInput(e.detail.name)}
          ></te-payee-input>
        </div>
      </div>

      <div class="grid-3">
        ${
          p.mode === 'create'
            ? html`
                <div class="field">
                  <label class="field-label" for="loan-principal">Initial Principal</label>
                  <input
                    id="loan-principal"
                    class="te-input te-num"
                    data-testid="loan-principal-input"
                    required
                    .value=${p.principalInput}
                    @input=${(e: Event) =>
                      p.onPrincipalInput((e.currentTarget as HTMLInputElement).value)}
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
            .value=${p.rateInput}
            @input=${(e: Event) => p.onRateInput((e.currentTarget as HTMLInputElement).value)}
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
            .value=${p.termMonthsInput}
            @input=${(e: Event) => p.onTermMonthsInput((e.currentTarget as HTMLInputElement).value)}
          />
        </div>
        <div class="field">
          <label class="field-label" for="loan-balloon">Balloon / Final Payment</label>
          <input
            id="loan-balloon"
            class="te-input te-num"
            data-testid="loan-balloon-input"
            placeholder="0.00 (optional)"
            .value=${p.finalPaymentInput}
            @input=${(e: Event) =>
              p.onFinalPaymentInput((e.currentTarget as HTMLInputElement).value)}
          />
        </div>
      </div>

      <div class="grid-3">
        <div class="field">
          <div class="field-head">
            <label class="field-label" for="loan-periodic-pmt">Periodic P&I Payment</label>
            <button
              type="button"
              class="te-btn te-btn-sm"
              style="padding:1px 6px;font-size:10px"
              @click=${p.onRecalcPayment}
            >
              Calc (${formatMoney(p.calculatedPmt, p.ccySpec, p.sf)})
            </button>
          </div>
          <input
            id="loan-periodic-pmt"
            class="te-input te-num"
            data-testid="loan-payment-input"
            required
            .value=${p.periodicPaymentInput}
            @input=${(e: Event) =>
              p.onPeriodicPaymentInput((e.currentTarget as HTMLInputElement).value)}
          />
        </div>

        <div class="field">
          <label class="field-label" for="loan-freq">Payment Frequency</label>
          <select
            id="loan-freq"
            class="te-select"
            .value=${p.frequency}
            @change=${(e: Event) =>
              p.onFrequencyChange(
                (e.currentTarget as HTMLSelectElement).value as ScheduleFrequency,
              )}
          >
            ${LOAN_FREQUENCIES.map(
              (f) =>
                html`<option value=${f.value} ?selected=${f.value === p.frequency}>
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
            .value=${p.interestRateType}
            @change=${(e: Event) =>
              p.onRateTypeChange(
                (e.currentTarget as HTMLSelectElement).value as 'fixed' | 'variable',
              )}
          >
            <option value="fixed" ?selected=${p.interestRateType === 'fixed'}>Fixed Rate</option>
            <option value="variable" ?selected=${p.interestRateType === 'variable'}>
              Variable / ARM
            </option>
          </select>
        </div>
      </div>

      <div class="grid-3">
        <div class="field">
          <span class="field-label">Payment Account</span>
          <te-account-picker
            .options=${buildAccountPickerOptions(p.ledgerState, {
              mode: 'payment-accounts',
              accounts: p.paymentAccounts,
              selectedAccountId: p.paymentAccountId,
            })}
            .value=${p.paymentAccountId}
            ariaLabel="Payment account"
            inputTestId="loan-pay-acct"
            placeholder="Type to search payment account…"
            @account-pick=${(e: CustomEvent<{ value: string }>) =>
              p.onPaymentAccountPick(e.detail.value)}
          ></te-account-picker>
        </div>
        <div class="field">
          <span class="field-label">
            ${
              p.accountType === 'asset-loan'
                ? 'Interest Income Category'
                : 'Interest Expense Category'
            }
          </span>
          <te-account-picker
            .options=${buildAccountPickerOptions(p.ledgerState, {
              mode: p.accountType === 'asset-loan' ? 'income-categories' : 'expense-categories',
              selectedAccountId: p.interestCategoryId,
            })}
            .value=${p.interestCategoryId}
            ariaLabel="Interest category"
            inputTestId="loan-int-cat"
            placeholder="Type to search category…"
            @account-pick=${(e: CustomEvent<{ value: string }>) =>
              p.onInterestCategoryPick(e.detail.value)}
          ></te-account-picker>
        </div>
        <div class="field">
          <label class="field-label" for="loan-next-due">
            ${p.mode === 'create' ? 'First Due Date' : 'Next Due Date'}
          </label>
          <te-date-input
            id="loan-next-due"
            ariaLabel=${p.mode === 'create' ? 'First Due Date' : 'Next Due Date'}
            .value=${p.firstDueDate}
            @date-change=${(e: CustomEvent<{ date: string }>) =>
              p.onFirstDueDateInput(e.detail.date)}
          ></te-date-input>
        </div>
      </div>

      ${
        p.mode === 'create'
          ? html`
              <div class="grid-2">
                <div class="field">
                  <label class="field-label" for="loan-open-date">Opening Date</label>
                  <te-date-input
                    id="loan-open-date"
                    ariaLabel="Opening Date"
                    .value=${p.openingDate}
                    @date-change=${(e: CustomEvent<{ date: string }>) =>
                      p.onOpeningDateInput(e.detail.date)}
                  ></te-date-input>
                </div>
                <div class="field">
                  <span class="field-label">Initial Disbursement Account (optional)</span>
                  <te-account-picker
                    .options=${buildAccountPickerOptions(p.ledgerState, {
                      mode: 'payment-accounts',
                      accounts: p.paymentAccounts,
                      selectedAccountId: p.disbursementAccountId,
                      allowEmpty: true,
                      emptyLabel: '(None — record principal later)',
                    })}
                    .value=${p.disbursementAccountId}
                    ariaLabel="Initial disbursement account"
                    inputTestId="loan-disb-acct"
                    placeholder="(None — record principal later)"
                    @account-pick=${(e: CustomEvent<{ value: string }>) =>
                      p.onDisbursementAccountPick(e.detail.value)}
                  ></te-account-picker>
                </div>
              </div>
            `
          : html`
              <te-loan-rate-history-editor
                .rateHistory=${p.rateHistory}
                .newRateDate=${p.newRateDate}
                .newRateInput=${p.newRateInput}
                @remove-rate-date=${(e: CustomEvent<{ date: IsoDate }>) =>
                  p.onRemoveRateDate(e.detail.date)}
                @new-rate-date-input=${(e: CustomEvent<{ value: string }>) =>
                  p.onNewRateDateInput(e.detail.value)}
                @new-rate-input=${(e: CustomEvent<{ value: string }>) =>
                  p.onNewRateInput(e.detail.value)}
                @add-rate-change=${p.onAddRateChange}
              ></te-loan-rate-history-editor>
            `
      }

      <te-splits-editor
        .rows=${p.additionalSplits.map((r) => ({
          accountId: r.accountId,
          amountInput: r.amountInput,
          direction: 'out' as const,
          memo: r.memo,
        }))}
        .options=${buildAccountPickerOptions(p.ledgerState, {
          mode: 'categories-and-transfers',
          accounts: p.allOpenAccounts,
        })}
        .showDirection=${false}
        .allowEmpty=${true}
        addButtonLabel="+ Add Escrow / Fee"
        addButtonTestId="loan-add-escrow-btn"
        memoPlaceholder="Memo (e.g. Property Tax)"
        emptyMessage="Optional: bundle property tax, insurance, or PMI splits into each scheduled loan payment."
        .defaultAccountId=${p.allOpenAccounts[0]?.id ?? ''}
        @rows-change=${(
          e: CustomEvent<{
            rows: readonly { accountId: string; amountInput: string; memo: string }[];
          }>,
        ) => {
          p.onAdditionalSplitsChange(
            e.detail.rows.map((r) => ({
              accountId: r.accountId,
              amountInput: r.amountInput,
              memo: r.memo,
            })),
          );
        }}
      >
        <span slot="header">Escrow & Additional Recurring Fees</span>
      </te-splits-editor>

      ${p.formError ? html`<div class="te-neg" style="font-size:12px">${p.formError}</div>` : nothing}
    </form>
  `;
}
