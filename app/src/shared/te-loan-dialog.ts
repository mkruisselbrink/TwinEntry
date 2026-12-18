// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Unified Amortized Loan Create / Edit & Amortization Calculator Dialog (`<te-loan-dialog>`).
 *
 * Accessible from Accounts (`+ New Loan`, `Loan Details`), Loan Ledger headers (`Loan Details…`),
 * and Scheduled (`+ New Loan`, `Edit Loan`). Supports:
 * - Borrowing (`loan`) and Lending (`asset-loan`),
 * - Fixed & Variable interest rate history (`ir-YYYY-MM-DD`) with automatic periodic payment
 *   recalculation from current unpaid principal + remaining term (with manual override),
 * - Escrow / Additional Recurring Fee splits preserved across dynamic loan payment entries,
 * - Balloon / Final Payment (`final-payment`) solver & `interest-calculation` timing, and
 * - Full exact-`Rational` Amortization Schedule & Extra-Principal Payoff Calculator tab.
 */

import {
  addLoanRateHistoryEntry,
  isValidIsoDate,
  parseAmountExpression,
  removeLoanRateHistoryEntry,
  resolveDefaultLoanInterestCategoryId,
  todayIsoDate,
  validateAndBuildLoanCommand,
  type IsoDate,
  type LedgerState,
} from '@twinentry/core';
import '@twinentry/ui/define/te-modal';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { handleTablistKeydown } from 'stagebus/ui/keyboard';
import { emitLedgerCommand } from '../state/command-event.js';
import {
  computeDraftPeriodicPayment,
  computeDraftRemainingTermMonths,
  computeLoanActiveCurrencyId,
  computeLoanEscrowTotal,
  createEmptyLoanDraft,
  hydrateLoanDraftFromAccount,
  withRecomputedPeriodicPayment,
  type LoanFormDraft,
} from './loan-form-draft.js';
import { teModalFormCss } from './styles/modal-form.css.js';
import './te-loan-amortization-panel.js';
import './te-loan-details-form.js';
import type { TeLoanDetailsForm } from './te-loan-details-form.js';
import { teLoanDialogCss } from './te-loan-dialog.css.js';

/** Modal dialog (`<te-loan-dialog>`) for creating and editing amortized loans, escrow splits, and rate history. */
@customElement('te-loan-dialog')
export class TeLoanDialog extends LitElement {
  static styles = [teTokensCss, teModalFormCss, teLoanDialogCss];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ type: String })
  public referenceDate: IsoDate = '';

  @state()
  private open = false;

  @state()
  private activeTab: 'details' | 'amortization' = 'details';

  @state()
  private draft: LoanFormDraft = createEmptyLoanDraft(undefined, '');

  private get defaultDate(): IsoDate {
    return this.referenceDate || todayIsoDate();
  }

  /** Opens the dialog in create mode for a new borrowing (`loan`) or lending (`asset-loan`) account. */
  public openCreate(defaultType: 'loan' | 'asset-loan' = 'loan'): void {
    this.activeTab = 'details';
    this.draft = createEmptyLoanDraft(this.ledgerState, this.defaultDate, defaultType);
    this.open = true;
  }

  /** Opens the dialog in edit mode for an existing loan account on the requested tab. */
  public openEdit(accountId: string, initialTab: 'details' | 'amortization' = 'details'): void {
    const next = hydrateLoanDraftFromAccount(this.ledgerState, accountId, this.defaultDate);
    if (!next) return;
    this.activeTab = initialTab;
    this.draft = next;
    this.open = true;
  }

  private handleDraftPatch(patch: Partial<LoanFormDraft>, recomputePayment: boolean): void {
    const next: LoanFormDraft = { ...this.draft, ...patch };
    this.draft = recomputePayment ? withRecomputedPeriodicPayment(this.ledgerState, next) : next;
  }

  private handleAccountTypeChange(accountType: 'loan' | 'asset-loan'): void {
    this.draft = {
      ...this.draft,
      accountType,
      interestCategoryId: resolveDefaultLoanInterestCategoryId(this.ledgerState, accountType),
    };
  }

  private handleRecalcPayment(): void {
    this.draft = withRecomputedPeriodicPayment(
      this.ledgerState,
      { ...this.draft, manualPaymentOverride: false },
      true,
    );
  }

  private handleAddRateChange(): void {
    const res = addLoanRateHistoryEntry(
      this.draft.rateHistory,
      this.draft.newRateDate,
      this.draft.newRateInput,
      this.defaultDate,
    );
    if (!res.ok) {
      this.draft = { ...this.draft, formError: res.error };
      return;
    }
    const next: LoanFormDraft = {
      ...this.draft,
      formError: '',
      rateHistory: res.nextHistory,
      interestRateType: 'variable',
      rateInput: res.latestRateDisplay ?? this.draft.rateInput,
      newRateInput: '',
      manualPaymentOverride: false,
    };
    this.draft = withRecomputedPeriodicPayment(this.ledgerState, next, true);
  }

  private handleRemoveRateDate(dateKey: IsoDate): void {
    const res = removeLoanRateHistoryEntry(this.draft.rateHistory, dateKey, this.defaultDate);
    if (!res) return;
    const next: LoanFormDraft = {
      ...this.draft,
      rateHistory: res.nextHistory,
      rateInput: res.latestRateDisplay ?? this.draft.rateInput,
    };
    this.draft = withRecomputedPeriodicPayment(this.ledgerState, next, true);
  }

  private handleSubmit(): void {
    this.draft = { ...this.draft, formError: '' };

    const validated = validateAndBuildLoanCommand({
      mode: this.draft.mode,
      editingAccountId: this.draft.editingAccountId,
      accountType: this.draft.accountType,
      loanName: this.draft.loanName,
      institutionId: this.draft.institutionId,
      borrower: this.draft.borrower,
      openingDate: this.draft.openingDate,
      firstDueDate: this.draft.firstDueDate,
      defaultDate: this.defaultDate,
      principalInput: this.draft.principalInput,
      rateInput: this.draft.rateInput,
      interestRateType: this.draft.interestRateType,
      rateHistory: this.draft.rateHistory,
      termMonthsInput: this.draft.termMonthsInput,
      finalPaymentInput: this.draft.finalPaymentInput,
      periodicPaymentInput: this.draft.periodicPaymentInput,
      manualPaymentOverride: this.draft.manualPaymentOverride,
      frequency: this.draft.frequency,
      interestCalculation: this.draft.interestCalculation,
      paymentAccountId: this.draft.paymentAccountId,
      interestCategoryId: this.draft.interestCategoryId,
      disbursementAccountId: this.draft.disbursementAccountId,
      additionalSplits: this.draft.additionalSplits,
    });
    if (!validated.ok) {
      this.draft = { ...this.draft, formError: validated.error };
      return;
    }

    const outcome = emitLedgerCommand(this, validated.command);
    if (!outcome.ok) {
      this.draft = { ...this.draft, formError: outcome.error };
      return;
    }
    this.open = false;
  }

  private renderAmortizationTab() {
    const d = this.draft;
    const payment =
      parseAmountExpression(d.periodicPaymentInput) ??
      computeDraftPeriodicPayment(this.ledgerState, d);
    const balloon = parseAmountExpression(d.finalPaymentInput) ?? undefined;
    const escrowTotal = computeLoanEscrowTotal(d.additionalSplits);
    const startDate = isValidIsoDate(d.firstDueDate) ? d.firstDueDate : this.defaultDate;
    const activeCcyId = computeLoanActiveCurrencyId(this.ledgerState, d.mode, d.editingAccountId);

    return html`
      <te-loan-amortization-panel
        .ledgerState=${this.ledgerState}
        currencyId=${activeCcyId}
        principalInput=${d.principalInput}
        rateInput=${d.rateInput}
        .rateHistory=${d.rateHistory}
        .periodicPayment=${payment}
        .finalPayment=${balloon}
        .escrowPerPeriod=${escrowTotal}
        startDate=${startDate}
        frequency=${d.frequency}
        .termMonths=${computeDraftRemainingTermMonths(this.ledgerState, d)}
        whatIfExtraPrincipalInput=${d.whatIfExtraPrincipalInput}
        @principal-input-change=${(e: CustomEvent<string>) => {
          e.stopPropagation();
          this.draft = { ...this.draft, principalInput: e.detail };
        }}
        @extra-input-change=${(e: CustomEvent<string>) => {
          e.stopPropagation();
          this.draft = { ...this.draft, whatIfExtraPrincipalInput: e.detail };
        }}
      ></te-loan-amortization-panel>
    `;
  }

  protected render() {
    if (!this.ledgerState) return nothing;
    if (!this.open) {
      return html`<te-modal
        .open=${false}
        modalTitle="Amortized Loan"
        maxWidth="820px"
        dialogTestId="loan-dialog"
      ></te-modal>`;
    }

    const title =
      this.draft.mode === 'create'
        ? 'New Amortized Loan'
        : `Loan Details — ${this.draft.loanName || 'Loan'}`;

    return html`
      <te-modal
        .open=${this.open}
        .modalTitle=${title}
        maxWidth="820px"
        dialogTestId="loan-dialog"
        @close-modal=${() => {
          this.open = false;
        }}
      >
        <div class="dlg-form">
          <div
            class="tab-bar"
            role="tablist"
            aria-label="Loan sections"
            @keydown=${(e: KeyboardEvent) => {
              handleTablistKeydown(e, {
                tabs: ['details', 'amortization'] as const,
                activeTab: this.activeTab,
                onSelect: (tab) => {
                  this.activeTab = tab;
                },
                focusTab: (_tab, index) => {
                  this.renderRoot
                    .querySelectorAll<HTMLButtonElement>('.tab-bar button[role="tab"]')
                    [index]?.focus();
                },
              });
            }}
          >
            <button
              type="button"
              role="tab"
              class="tab-btn"
              data-testid="loan-tab-details"
              aria-selected=${this.activeTab === 'details' ? 'true' : 'false'}
              tabindex=${this.activeTab === 'details' ? '0' : '-1'}
              @click=${() => {
                this.activeTab = 'details';
              }}
            >
              Loan Details
            </button>
            <button
              type="button"
              role="tab"
              class="tab-btn"
              data-testid="loan-tab-amortization"
              aria-selected=${this.activeTab === 'amortization' ? 'true' : 'false'}
              tabindex=${this.activeTab === 'amortization' ? '0' : '-1'}
              @click=${() => {
                this.activeTab = 'amortization';
              }}
            >
              Amortization & Payoff
            </button>
          </div>

          ${
            this.activeTab === 'amortization'
              ? this.renderAmortizationTab()
              : html`
                  <te-loan-details-form
                    .ledgerState=${this.ledgerState}
                    .draft=${this.draft}
                    @loan-draft-patch=${(
                      e: CustomEvent<{ patch: Partial<LoanFormDraft>; recomputePayment: boolean }>,
                    ) => {
                      e.stopPropagation();
                      this.handleDraftPatch(e.detail.patch, e.detail.recomputePayment);
                    }}
                    @account-type-change=${(
                      e: CustomEvent<{ accountType: 'loan' | 'asset-loan' }>,
                    ) => {
                      e.stopPropagation();
                      this.handleAccountTypeChange(e.detail.accountType);
                    }}
                    @recalc-payment=${(e: Event) => {
                      e.stopPropagation();
                      this.handleRecalcPayment();
                    }}
                    @add-rate-change=${(e: Event) => {
                      e.stopPropagation();
                      this.handleAddRateChange();
                    }}
                    @remove-rate-date=${(e: CustomEvent<{ date: IsoDate }>) => {
                      e.stopPropagation();
                      this.handleRemoveRateDate(e.detail.date);
                    }}
                    @loan-submit=${(e: Event) => {
                      e.stopPropagation();
                      this.handleSubmit();
                    }}
                  ></te-loan-details-form>
                `
          }
        </div>

        ${
          this.activeTab === 'details'
            ? html`
                <div class="modal-footer modal-footer-spaced">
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
                    type="button"
                    class="te-btn te-btn-primary"
                    data-testid="create-loan-submit-btn"
                    @click=${() => {
                      this.renderRoot
                        .querySelector<TeLoanDetailsForm>('te-loan-details-form')
                        ?.requestSubmit();
                    }}
                  >
                    ${this.draft.mode === 'create' ? 'Create Loan & Schedule' : 'Save Loan Changes'}
                  </button>
                </div>
              `
            : nothing
        }
      </te-modal>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-loan-dialog': TeLoanDialog;
  }
}
