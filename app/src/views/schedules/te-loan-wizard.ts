// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Amortized Loan & Payment Schedule Wizard (`<te-loan-wizard>`) dispatching atomic
 * `create-amortized-loan` commands that link `loan.scheduleId` and optionally record
 * initial loan disbursement.
 */

import {
  STANDARD_ACCOUNT_IDS,
  ZERO_RATIONAL,
  computeLoanPeriodicPayment,
  currencySpecForCommodity,
  formatAccountPath,
  formatMoney,
  isCategoryAccountType,
  isStandardRootAccountId,
  isValidIsoDate,
  parseAmountExpression,
  smallestFractionForCommodity,
  type IsoDate,
  type LedgerState,
} from '@twinentry/core';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { emitLedgerCommand } from '../../state/command-event.js';

@customElement('te-loan-wizard')
export class TeLoanWizard extends LitElement {
  static styles = [
    teTokensCss,
    css`
      :host {
        display: block;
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
    `,
  ];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ type: String })
  public referenceDate: IsoDate = '';

  @state()
  private loanName = '';

  @state()
  private loanPrincipalInput = '250000';

  @state()
  private loanRateInput = '5.75';

  @state()
  private loanTermMonthsInput = '360';

  @state()
  private loanPaymentAccountId = '';

  @state()
  private loanInterestCategoryId = '';

  @state()
  private loanDisbursementAccountId = '';

  @state()
  private loanFirstDueDate: IsoDate = '';

  @state()
  private formError = '';

  protected willUpdate(): void {
    if (!this.ledgerState) return;
    if (!this.loanFirstDueDate && this.referenceDate) {
      this.loanFirstDueDate = this.referenceDate;
    }
    if (!this.loanPaymentAccountId) {
      const firstPay = Object.values(this.ledgerState.accounts).find(
        (a) => !isStandardRootAccountId(a.id) && !isCategoryAccountType(a.type) && !a.closed
      );
      if (firstPay) this.loanPaymentAccountId = firstPay.id;
    }
    if (!this.loanInterestCategoryId) {
      const intCat = Object.values(this.ledgerState.accounts).find(
        (a) => a.type === 'expense' && a.name.toLowerCase().includes('interest')
      );
      this.loanInterestCategoryId =
        intCat?.id ??
        Object.values(this.ledgerState.accounts).find((a) => a.type === 'expense')?.id ??
        STANDARD_ACCOUNT_IDS.expense;
    }
  }

  private handleSubmit(ev: Event): void {
    ev.preventDefault();
    this.formError = '';

    if (!this.loanName.trim() || !isValidIsoDate(this.loanFirstDueDate)) {
      this.formError = 'Enter a loan account name and valid first payment date.';
      return;
    }
    const principal = parseAmountExpression(this.loanPrincipalInput);
    const rate = parseAmountExpression(this.loanRateInput);
    const termMonths = Math.max(1, parseInt(this.loanTermMonthsInput, 10) || 360);
    if (!principal || principal.num <= 0n || !rate || rate.num < 0n) {
      this.formError = 'Enter a positive principal amount and non-negative interest rate.';
      return;
    }

    const payAcct = this.ledgerState.accounts[this.loanPaymentAccountId];
    const ccy = payAcct?.currencyId ?? this.ledgerState.fileMeta.baseCurrencyId;

    const outcome = emitLedgerCommand(this, {
      type: 'create-amortized-loan',
      spec: {
        name: this.loanName.trim(),
        currencyId: ccy,
        openingDate: this.referenceDate || this.loanFirstDueDate,
        principalAmount: principal,
        annualRatePercent: rate,
        termMonths,
        firstDueDate: this.loanFirstDueDate,
        paymentAccountId: this.loanPaymentAccountId,
        interestCategoryId: this.loanInterestCategoryId || STANDARD_ACCOUNT_IDS.expense,
        disbursementAccountId: this.loanDisbursementAccountId || undefined,
      },
    });

    if (!outcome.ok) {
      this.formError = outcome.error;
      return;
    }

    this.loanName = '';
    this.dispatchEvent(new CustomEvent('loan-created', { bubbles: true, composed: true }));
  }

  protected render() {
    if (!this.ledgerState) return nothing;
    const payAcct = this.ledgerState.accounts[this.loanPaymentAccountId];
    const ccy = payAcct?.currencyId ?? this.ledgerState.fileMeta.baseCurrencyId;
    const ccySpec = currencySpecForCommodity(this.ledgerState, ccy);
    const sf = smallestFractionForCommodity(this.ledgerState, ccy);

    const paymentAccounts = Object.values(this.ledgerState.accounts)
      .filter(
        (a) => !isStandardRootAccountId(a.id) && !isCategoryAccountType(a.type) && !a.closed
      )
      .sort((a, b) => a.name.localeCompare(b.name));

    const expenseCategories = Object.values(this.ledgerState.accounts)
      .filter((a) => a.type === 'expense' && !a.closed)
      .sort((a, b) =>
        formatAccountPath(this.ledgerState.accounts, a.id).localeCompare(
          formatAccountPath(this.ledgerState.accounts, b.id)
        )
      );

    const previewP = parseAmountExpression(this.loanPrincipalInput) ?? ZERO_RATIONAL;
    const previewR = parseAmountExpression(this.loanRateInput) ?? ZERO_RATIONAL;
    const previewTerm = Math.max(1, parseInt(this.loanTermMonthsInput, 10) || 360);
    const previewPmt =
      previewP.num > 0n
        ? computeLoanPeriodicPayment(previewP, previewR, previewTerm, 12, sf)
        : ZERO_RATIONAL;

    return html`
      <section class="card" data-doc-region="loan-wizard">
        <div class="card-head">
          <h2 class="card-title">New Amortized Loan & Payment Schedule</h2>
          <span class="te-badge te-badge-ok">
            Calculated Monthly Payment: ${formatMoney(previewPmt, ccySpec, sf)}
          </span>
        </div>
        <form class="form-grid" @submit=${(e: Event) => this.handleSubmit(e)}>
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
                this.loanPaymentAccountId = (
                  e.currentTarget as HTMLSelectElement
                ).value;
              }}
            >
              ${paymentAccounts.map(
                (a) =>
                  html`<option
                    value=${a.id}
                    ?selected=${a.id === this.loanPaymentAccountId}
                  >
                    ${a.name}
                  </option>`
              )}
            </select>
          </label>
          <label class="field-label">
            Interest Category
            <select
              class="te-select"
              .value=${this.loanInterestCategoryId}
              @change=${(e: Event) => {
                this.loanInterestCategoryId = (
                  e.currentTarget as HTMLSelectElement
                ).value;
              }}
            >
              ${expenseCategories.map(
                (c) =>
                  html`<option
                    value=${c.id}
                    ?selected=${c.id === this.loanInterestCategoryId}
                  >
                    ${formatAccountPath(this.ledgerState.accounts, c.id)}
                  </option>`
              )}
            </select>
          </label>
          <label class="field-label">
            Deposit Principal Into (Optional)
            <select
              class="te-select"
              .value=${this.loanDisbursementAccountId}
              @change=${(e: Event) => {
                this.loanDisbursementAccountId = (
                  e.currentTarget as HTMLSelectElement
                ).value;
              }}
            >
              <option value="" ?selected=${!this.loanDisbursementAccountId}>
                None (skip opening tx)
              </option>
              ${paymentAccounts.map(
                (a) =>
                  html`<option
                    value=${a.id}
                    ?selected=${a.id === this.loanDisbursementAccountId}
                  >
                    ${a.name}
                  </option>`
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
        ${this.formError
          ? html`<div
              role="alert"
              style="padding:0 14px 12px;color:var(--_te-negative);font-size:12px"
            >
              ${this.formError}
            </div>`
          : nothing}
      </section>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-loan-wizard': TeLoanWizard;
  }
}
