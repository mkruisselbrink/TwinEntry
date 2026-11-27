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
  ZERO_RATIONAL,
  absRational,
  classifyLoanTemplateSplits,
  computeAccountBalances,
  computeLoanPeriodicPayment,
  currencySpecForCommodity,
  formatDecimal,
  formatMoney,
  generateAmortizationSchedule,
  isCategoryAccountType,
  isStandardRootAccountId,
  isValidIsoDate,
  parseAmountExpression,
  paymentsPerYearForFrequency,
  resolveLoanInterestRate,
  smallestFractionForCommodity,
  subRational,
  sumRationals,
  todayIsoDate,
  type IsoDate,
  type LedgerState,
  type LoanInterestCalculation,
  type Rational,
  type ScheduleFrequency,
} from '@twinentry/core';
import '@twinentry/ui';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { emitLedgerCommand } from '../../state/command-event.js';
import { teModalFormCss } from '../../styles/modal-form.css.js';

interface DraftAdditionalSplit {
  accountId: string;
  amountInput: string;
  memo: string;
}

const LOAN_FREQUENCIES: ReadonlyArray<{ value: ScheduleFrequency; label: string }> = [
  { value: 'monthly', label: 'Monthly' },
  { value: 'every-other-week', label: 'Bi-weekly (every 2 weeks)' },
  { value: 'every-half-month', label: 'Semi-monthly (twice/month)' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'every-three-months', label: 'Quarterly' },
  { value: 'yearly', label: 'Yearly' },
];

@customElement('te-loan-dialog')
export class TeLoanDialog extends LitElement {
  static styles = [
    teTokensCss,
    teModalFormCss,
    css`
      .tab-bar {
        display: flex;
        gap: 6px;
        border-bottom: 1px solid var(--_te-border);
        padding-bottom: 8px;
      }

      .tab-btn {
        padding: 5px 12px;
        border: 1px solid var(--_te-border-strong);
        border-radius: var(--_te-radius-sm);
        background: var(--_te-bg-subtle);
        color: var(--_te-text-muted);
        font: inherit;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
      }

      .tab-btn[aria-selected='true'] {
        background: var(--_te-accent);
        border-color: var(--_te-accent);
        color: #fff;
      }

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

      .sub-row {
        display: grid;
        grid-template-columns: 1.4fr 0.8fr 1.2fr auto;
        gap: 6px;
        align-items: center;
      }

      .rate-row {
        display: grid;
        grid-template-columns: 1fr 0.8fr auto;
        gap: 8px;
        align-items: center;
        font-size: 12px;
      }

      .kpi-strip {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(135px, 1fr));
        gap: 8px;
      }

      .kpi-tile {
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-sm);
        padding: 8px 10px;
        background: var(--_te-bg-surface);
      }

      .kpi-lbl {
        font-size: 10px;
        font-weight: 600;
        text-transform: uppercase;
        color: var(--_te-text-muted);
      }

      .kpi-val {
        margin-top: 3px;
        font-size: 14px;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
      }

      .savings-banner {
        padding: 8px 10px;
        border-radius: var(--_te-radius-sm);
        background: color-mix(in srgb, var(--_te-positive) 12%, transparent);
        border: 1px solid color-mix(in srgb, var(--_te-positive) 40%, transparent);
        font-size: 12px;
        display: flex;
        flex-wrap: wrap;
        gap: 12px;
        align-items: center;
      }

      .amort-wrap {
        max-block-size: min(340px, 50vh);
        overflow: auto;
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-sm);
      }

      table.amort-table {
        width: 100%;
        border-collapse: separate;
        border-spacing: 0;
        font-size: 12px;
      }

      table.amort-table thead th {
        position: sticky;
        inset-block-start: 0;
        z-index: 1;
        padding: 6px 10px;
        background: var(--_te-bg-subtle);
        border-bottom: 1px solid var(--_te-border-strong);
        color: var(--_te-text-muted);
        font-weight: 600;
        text-align: left;
        white-space: nowrap;
      }

      table.amort-table thead th.te-num,
      table.amort-table tbody td.te-num {
        text-align: right;
      }

      table.amort-table tbody td {
        padding: 5px 10px;
        border-bottom: 1px solid var(--_te-border);
        white-space: nowrap;
      }

      table.amort-table tbody tr:last-child td {
        border-bottom: none;
      }

      .hint-note {
        font-size: 11px;
        color: var(--_te-text-muted);
        line-height: 1.4;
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
  private mode: 'create' | 'edit' = 'create';

  @state()
  private editingAccountId = '';

  @state()
  private activeTab: 'details' | 'amortization' = 'details';

  @state()
  private accountType: 'loan' | 'asset-loan' = 'loan';

  @state()
  private loanName = '';

  @state()
  private institutionId = '';

  @state()
  private borrower = '';

  @state()
  private openingDate: IsoDate = '';

  @state()
  private firstDueDate: IsoDate = '';

  @state()
  private principalInput = '250000';

  @state()
  private rateInput = '6.00';

  @state()
  private interestRateType: 'fixed' | 'variable' = 'fixed';

  @state()
  private rateHistory: Record<IsoDate, Rational> = {};

  @state()
  private newRateDate: IsoDate = '';

  @state()
  private newRateInput = '';

  @state()
  private termMonthsInput = '360';

  @state()
  private finalPaymentInput = '';

  @state()
  private periodicPaymentInput = '';

  @state()
  private manualPaymentOverride = false;

  @state()
  private frequency: ScheduleFrequency = 'monthly';

  @state()
  private interestCalculation: LoanInterestCalculation = 'payment-received';

  @state()
  private paymentAccountId = '';

  @state()
  private interestCategoryId = '';

  @state()
  private disbursementAccountId = '';

  @state()
  private additionalSplits: DraftAdditionalSplit[] = [];

  @state()
  private whatIfExtraPrincipalInput = '';

  @state()
  private formError = '';

  private get defaultDate(): IsoDate {
    return this.referenceDate || todayIsoDate();
  }

  private defaultPaymentAccountId(): string {
    if (!this.ledgerState) return '';
    const firstPay = Object.values(this.ledgerState.accounts).find(
      (a) =>
        !isStandardRootAccountId(a.id) &&
        !isCategoryAccountType(a.type) &&
        a.type !== 'loan' &&
        a.type !== 'asset-loan' &&
        !a.closed
    );
    return firstPay?.id ?? '';
  }

  private defaultInterestCategoryId(type: 'loan' | 'asset-loan'): string {
    if (!this.ledgerState) return '';
    const targetType = type === 'asset-loan' ? 'income' : 'expense';
    const preferred = Object.values(this.ledgerState.accounts).find(
      (a) =>
        !isStandardRootAccountId(a.id) &&
        a.type === targetType &&
        a.name.toLowerCase().includes('interest') &&
        !a.closed
    );
    const fallback = Object.values(this.ledgerState.accounts).find(
      (a) => !isStandardRootAccountId(a.id) && a.type === targetType && !a.closed
    );
    return preferred?.id ?? fallback?.id ?? '';
  }

  public openCreate(defaultType: 'loan' | 'asset-loan' = 'loan'): void {
    this.mode = 'create';
    this.editingAccountId = '';
    this.activeTab = 'details';
    this.accountType = defaultType;
    this.loanName = '';
    this.institutionId = '';
    this.borrower = '';
    this.openingDate = this.defaultDate;
    this.firstDueDate = this.defaultDate;
    this.principalInput = '250000';
    this.rateInput = '6.00';
    this.interestRateType = 'fixed';
    this.rateHistory = {};
    this.newRateDate = this.defaultDate;
    this.newRateInput = '';
    this.termMonthsInput = '360';
    this.finalPaymentInput = '';
    this.periodicPaymentInput = '';
    this.manualPaymentOverride = false;
    this.frequency = 'monthly';
    this.interestCalculation = 'payment-received';
    this.paymentAccountId = this.defaultPaymentAccountId();
    this.interestCategoryId = this.defaultInterestCategoryId(defaultType);
    this.disbursementAccountId = '';
    this.additionalSplits = [];
    this.whatIfExtraPrincipalInput = '';
    this.formError = '';
    this.recomputePeriodicPayment(true);
    this.open = true;
  }

  public openEdit(accountId: string, initialTab: 'details' | 'amortization' = 'details'): void {
    const acct = this.ledgerState?.accounts[accountId];
    if (!acct) return;

    this.mode = 'edit';
    this.editingAccountId = accountId;
    this.activeTab = initialTab;
    this.accountType = acct.type === 'asset-loan' ? 'asset-loan' : 'loan';
    this.loanName = acct.name;
    this.institutionId = acct.institutionId ?? '';
    this.borrower = acct.loan?.borrower ?? '';
    this.openingDate = acct.openingDate ?? this.defaultDate;

    const linkedSchedule = acct.loan?.scheduleId
      ? this.ledgerState.schedules[acct.loan.scheduleId]
      : Object.values(this.ledgerState.schedules).find(
          (sch) =>
            sch.type === 'loan-payment' &&
            sch.templateTransaction.splits.some((sp) => sp.accountId === acct.id)
        );

    this.frequency = linkedSchedule?.occurrence ?? 'monthly';
    this.firstDueDate = linkedSchedule?.nextDueDate ?? this.defaultDate;

    const balances = computeAccountBalances(this.ledgerState, this.defaultDate);
    const unpaid = absRational(balances.byAccount[acct.id]?.nativeTotal ?? ZERO_RATIONAL);
    this.principalInput = formatDecimal(unpaid, 2);

    const loan = acct.loan;
    const activeRate = loan
      ? resolveLoanInterestRate(loan, this.defaultDate)
      : ZERO_RATIONAL;
    this.rateInput = formatDecimal(activeRate, 4).replace(/(\.\d{2})0+$/, '$1');
    this.interestRateType = loan?.interestRateType ?? 'fixed';
    this.rateHistory = loan?.interestRateHistory
      ? { ...loan.interestRateHistory }
      : { [this.openingDate]: activeRate };
    this.newRateDate = this.defaultDate;
    this.newRateInput = '';
    this.termMonthsInput = String(loan?.termMonths ?? 360);
    this.finalPaymentInput =
      loan?.finalPayment && loan.finalPayment.num > 0n
        ? formatDecimal(loan.finalPayment, 2)
        : '';
    this.periodicPaymentInput = loan?.periodicPayment
      ? formatDecimal(absRational(loan.periodicPayment), 2)
      : '';
    this.manualPaymentOverride = true;
    this.interestCalculation = loan?.interestCalculation ?? 'payment-received';
    this.interestCategoryId =
      loan?.interestCategoryId ?? this.defaultInterestCategoryId(this.accountType);

    if (linkedSchedule) {
      const classified = classifyLoanTemplateSplits(
        this.ledgerState,
        linkedSchedule,
        acct.id,
        loan?.interestCategoryId
      );
      this.paymentAccountId =
        classified.paySplit?.accountId ?? this.defaultPaymentAccountId();
      this.additionalSplits = classified.additionalSplits.map((sp) => ({
        accountId: sp.accountId,
        amountInput: formatDecimal(absRational(sp.value), 2),
        memo: sp.memo ?? '',
      }));
    } else {
      this.paymentAccountId = this.defaultPaymentAccountId();
      this.additionalSplits = [];
    }

    this.disbursementAccountId = '';
    this.whatIfExtraPrincipalInput = '';
    this.formError = '';
    this.open = true;
  }

  private get activeCurrencyId(): string {
    if (this.mode === 'edit' && this.editingAccountId) {
      return (
        this.ledgerState?.accounts[this.editingAccountId]?.currencyId ??
        this.ledgerState?.fileMeta.baseCurrencyId ??
        'USD'
      );
    }
    return this.ledgerState?.fileMeta.baseCurrencyId ?? 'USD';
  }

  private computeRemainingTermMonths(): number {
    const fullTerm = Math.max(1, parseInt(this.termMonthsInput, 10) || 360);
    if (this.mode !== 'edit' || !this.editingAccountId) return fullTerm;
    const acct = this.ledgerState?.accounts[this.editingAccountId];
    const sch = acct?.loan?.scheduleId
      ? this.ledgerState.schedules[acct.loan.scheduleId]
      : undefined;
    const py = paymentsPerYearForFrequency(this.frequency);
    const recordedCount = sch?.recordedDates.length ?? 0;
    const elapsedMonths = Math.round((recordedCount * 12) / Math.max(1, py));
    return Math.max(1, fullTerm - elapsedMonths);
  }

  private computeCalculatedPeriodicPayment(): Rational {
    const principal = parseAmountExpression(this.principalInput);
    const rate = parseAmountExpression(this.rateInput) ?? ZERO_RATIONAL;
    const term = this.computeRemainingTermMonths();
    const balloon = parseAmountExpression(this.finalPaymentInput) ?? undefined;
    if (!principal || principal.num <= 0n || !this.ledgerState) return ZERO_RATIONAL;
    const sf = smallestFractionForCommodity(this.ledgerState, this.activeCurrencyId);
    const py = paymentsPerYearForFrequency(this.frequency);
    return computeLoanPeriodicPayment(principal, rate, term, py, sf, balloon);
  }

  private recomputePeriodicPayment(force: boolean = false): void {
    if (!force && this.manualPaymentOverride) return;
    const calc = this.computeCalculatedPeriodicPayment();
    if (calc.num > 0n) {
      this.periodicPaymentInput = formatDecimal(calc, 2);
    }
  }

  private handleAddRateChange(): void {
    const parsedRate = parseAmountExpression(this.newRateInput);
    if (!isValidIsoDate(this.newRateDate) || !parsedRate || parsedRate.num < 0n) {
      this.formError = 'Enter a valid effective date and non-negative interest rate %.';
      return;
    }
    this.formError = '';
    const nextHistory: Record<IsoDate, Rational> = {
      ...this.rateHistory,
      [this.newRateDate]: absRational(parsedRate),
    };
    this.rateHistory = nextHistory;
    this.interestRateType = 'variable';
    const latestDate = Object.keys(nextHistory).sort().at(-1)!;
    this.rateInput = formatDecimal(nextHistory[latestDate], 4).replace(
      /(\.\d{2})0+$/,
      '$1'
    );
    this.newRateInput = '';
    // Automatically recalculate periodic payment from current unpaid principal + remaining term
    this.manualPaymentOverride = false;
    this.recomputePeriodicPayment(true);
  }

  private handleRemoveRateDate(dateKey: IsoDate): void {
    const keys = Object.keys(this.rateHistory);
    if (keys.length <= 1) return;
    const nextHistory = { ...this.rateHistory };
    delete nextHistory[dateKey];
    this.rateHistory = nextHistory;
    const latestDate = Object.keys(nextHistory).sort().at(-1)!;
    this.rateInput = formatDecimal(nextHistory[latestDate], 4).replace(
      /(\.\d{2})0+$/,
      '$1'
    );
    this.recomputePeriodicPayment(true);
  }

  private handleAddEscrowSplit(): void {
    const firstCat = Object.values(this.ledgerState.accounts).find(
      (a) => !isStandardRootAccountId(a.id) && isCategoryAccountType(a.type) && !a.closed
    );
    this.additionalSplits = [
      ...this.additionalSplits,
      { accountId: firstCat?.id ?? '', amountInput: '', memo: '' },
    ];
  }

  private handleSubmit(ev: Event): void {
    ev.preventDefault();
    this.formError = '';

    const name = this.loanName.trim();
    const rate = parseAmountExpression(this.rateInput);
    const term = parseInt(this.termMonthsInput, 10);
    const payment = parseAmountExpression(this.periodicPaymentInput);
    const balloon = this.finalPaymentInput.trim()
      ? parseAmountExpression(this.finalPaymentInput)
      : null;

    if (!name) {
      this.formError = 'Loan name is required.';
      return;
    }
    if (!rate || rate.num < 0n) {
      this.formError = 'Enter a valid non-negative annual interest rate.';
      return;
    }
    if (!Number.isFinite(term) || term < 1) {
      this.formError = 'Term must be at least 1 month.';
      return;
    }
    if (!this.paymentAccountId || !this.interestCategoryId) {
      this.formError = 'Select both a Payment Account and an Interest Category.';
      return;
    }
    if (this.finalPaymentInput.trim() && (!balloon || balloon.num < 0n)) {
      this.formError = 'Final balloon payment must be a valid non-negative amount.';
      return;
    }

    const parsedAdditional = this.additionalSplits
      .map((row) => ({
        accountId: row.accountId,
        amount: parseAmountExpression(row.amountInput) ?? ZERO_RATIONAL,
        memo: row.memo.trim() || undefined,
      }))
      .filter((row) => row.accountId && row.amount.num > 0n);

    if (this.mode === 'create') {
      const principal = parseAmountExpression(this.principalInput);
      if (!principal || principal.num <= 0n) {
        this.formError = 'Enter a positive initial principal amount.';
        return;
      }
      if (!isValidIsoDate(this.openingDate) || !isValidIsoDate(this.firstDueDate)) {
        this.formError = 'Enter valid Opening and First Due dates.';
        return;
      }

      const outcome = emitLedgerCommand(this, {
        type: 'create-amortized-loan',
        spec: {
          name,
          accountType: this.accountType,
          institutionId: this.institutionId || null,
          openingDate: this.openingDate,
          principalAmount: principal,
          annualRatePercent: rate,
          interestRateType: this.interestRateType,
          termMonths: term,
          finalPayment: balloon && balloon.num > 0n ? balloon : undefined,
          periodicPaymentOverride:
            this.manualPaymentOverride && payment && payment.num > 0n ? payment : undefined,
          interestCalculation: this.interestCalculation,
          paymentFrequency: this.frequency,
          paymentsPerYear: paymentsPerYearForFrequency(this.frequency),
          firstDueDate: this.firstDueDate,
          paymentAccountId: this.paymentAccountId,
          interestCategoryId: this.interestCategoryId,
          disbursementAccountId: this.disbursementAccountId || undefined,
          additionalSplits: parsedAdditional,
          borrower: this.borrower.trim() || undefined,
        },
      });
      if (!outcome.ok) {
        this.formError = outcome.error;
        return;
      }
      this.open = false;
      return;
    }

    // Edit mode
    if (!payment || payment.num <= 0n) {
      this.formError = 'Periodic P&I payment must be positive.';
      return;
    }
    const nextHistory = { ...this.rateHistory };
    const sortedDates = Object.keys(nextHistory).sort();
    if (sortedDates.length === 0) {
      nextHistory[this.openingDate || this.defaultDate] = rate;
    } else {
      const latest = sortedDates[sortedDates.length - 1];
      nextHistory[latest] = rate;
    }

    const outcome = emitLedgerCommand(this, {
      type: 'update-amortized-loan',
      spec: {
        accountId: this.editingAccountId,
        name,
        institutionId: this.institutionId || null,
        annualRatePercent: rate,
        interestRateType: this.interestRateType,
        interestRateHistory: nextHistory,
        termMonths: term,
        periodicPayment: payment,
        finalPayment: balloon && balloon.num > 0n ? balloon : undefined,
        compoundingFrequency: paymentsPerYearForFrequency(this.frequency),
        interestCalculation: this.interestCalculation,
        interestCategoryId: this.interestCategoryId,
        paymentAccountId: this.paymentAccountId,
        paymentFrequency: this.frequency,
        nextDueDate: isValidIsoDate(this.firstDueDate) ? this.firstDueDate : undefined,
        additionalSplits: parsedAdditional,
        borrower: this.borrower.trim() || undefined,
      },
    });
    if (!outcome.ok) {
      this.formError = outcome.error;
      return;
    }
    this.open = false;
  }

  private renderAmortizationTab() {
    const ccySpec = currencySpecForCommodity(this.ledgerState, this.activeCurrencyId);
    const sf = smallestFractionForCommodity(this.ledgerState, this.activeCurrencyId);
    const principal = parseAmountExpression(this.principalInput) ?? ZERO_RATIONAL;
    const rate = parseAmountExpression(this.rateInput) ?? ZERO_RATIONAL;
    const payment =
      parseAmountExpression(this.periodicPaymentInput) ??
      this.computeCalculatedPeriodicPayment();
    const balloon = parseAmountExpression(this.finalPaymentInput) ?? undefined;
    const extra = parseAmountExpression(this.whatIfExtraPrincipalInput) ?? ZERO_RATIONAL;
    const escrowTotal = sumRationals(
      this.additionalSplits.map((s) => absRational(parseAmountExpression(s.amountInput) ?? ZERO_RATIONAL))
    );
    const term = this.computeRemainingTermMonths();
    const startDate = isValidIsoDate(this.firstDueDate) ? this.firstDueDate : this.defaultDate;

    const baseline = generateAmortizationSchedule({
      startingPrincipal: principal,
      annualRatePercent: rate,
      interestRateHistory:
        Object.keys(this.rateHistory).length > 0 ? this.rateHistory : undefined,
      periodicPayment: payment,
      finalPayment: balloon && balloon.num > 0n ? balloon : undefined,
      startDate,
      frequency: this.frequency,
      smallestFraction: sf,
      termMonths: term,
      escrowPerPeriod: escrowTotal,
    });

    const active =
      extra.num > 0n
        ? generateAmortizationSchedule({
            startingPrincipal: principal,
            annualRatePercent: rate,
            interestRateHistory:
              Object.keys(this.rateHistory).length > 0 ? this.rateHistory : undefined,
            periodicPayment: payment,
            finalPayment: balloon && balloon.num > 0n ? balloon : undefined,
            startDate,
            frequency: this.frequency,
            smallestFraction: sf,
            termMonths: term,
            escrowPerPeriod: escrowTotal,
            extraPrincipalPerPeriod: extra,
          })
        : baseline;

    const interestSaved = subRational(baseline.totalInterest, active.totalInterest);
    const paymentsSaved = Math.max(0, baseline.paymentCount - active.paymentCount);

    return html`
      <div class="dlg-form">
        <div class="grid-3">
          <div class="field">
            <label class="field-label" for="loan-amort-principal">
              Starting Principal
            </label>
            <input
              id="loan-amort-principal"
              class="te-input te-num"
              data-testid="loan-amort-principal-input"
              .value=${this.principalInput}
              @input=${(e: Event) => {
                this.principalInput = (e.currentTarget as HTMLInputElement).value;
              }}
            />
          </div>
          <div class="field">
            <label class="field-label" for="loan-extra-principal">
              What-If Extra Principal / Payment
            </label>
            <input
              id="loan-extra-principal"
              class="te-input te-num"
              data-testid="loan-whatif-extra-input"
              placeholder="0.00"
              .value=${this.whatIfExtraPrincipalInput}
              @input=${(e: Event) => {
                this.whatIfExtraPrincipalInput = (e.currentTarget as HTMLInputElement).value;
              }}
            />
          </div>
          <div class="hint-note" style="align-self:center">
            Simulates adding extra principal to every future payment using exact
            <code>Rational</code> math. Does not modify your loan schedule.
          </div>
        </div>

        <div class="kpi-strip">
          <div class="kpi-tile">
            <div class="kpi-lbl">Payoff Date</div>
            <div class="kpi-val">${active.payoffDate ?? '—'}</div>
          </div>
          <div class="kpi-tile">
            <div class="kpi-lbl">Payments</div>
            <div class="kpi-val">${active.paymentCount}</div>
          </div>
          <div class="kpi-tile">
            <div class="kpi-lbl">Total Interest</div>
            <div class="kpi-val">${formatMoney(active.totalInterest, ccySpec, sf)}</div>
          </div>
          <div class="kpi-tile">
            <div class="kpi-lbl">Total Paid</div>
            <div class="kpi-val">${formatMoney(active.totalPaid, ccySpec, sf)}</div>
          </div>
        </div>

        ${extra.num > 0n && (interestSaved.num > 0n || paymentsSaved > 0)
          ? html`
              <div class="savings-banner" data-testid="loan-payoff-savings">
                <span>
                  Interest Saved:
                  <strong class="te-num">${formatMoney(interestSaved, ccySpec, sf)}</strong>
                </span>
                <span>
                  Payments Saved:
                  <strong class="te-num">${paymentsSaved}</strong>
                </span>
              </div>
            `
          : nothing}

        <div class="amort-wrap">
          <table class="amort-table">
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">Date</th>
                <th scope="col" class="te-num">Rate</th>
                <th scope="col" class="te-num">Payment</th>
                <th scope="col" class="te-num">Principal</th>
                <th scope="col" class="te-num">Interest</th>
                ${escrowTotal.num > 0n
                  ? html`<th scope="col" class="te-num">Escrow</th>`
                  : nothing}
                <th scope="col" class="te-num">Balance</th>
              </tr>
            </thead>
            <tbody>
              ${active.rows.map(
                (row) => html`
                  <tr>
                    <td class="te-num">${row.paymentNumber}</td>
                    <td class="te-num">${row.date}</td>
                    <td class="te-num">
                      ${formatDecimal(row.annualRatePercent, 3).replace(/(\.\d{2})0+$/, '$1')}%
                    </td>
                    <td class="te-num">${formatMoney(row.payment, ccySpec, sf)}</td>
                    <td class="te-num">${formatMoney(row.principal, ccySpec, sf)}</td>
                    <td class="te-num">${formatMoney(row.interest, ccySpec, sf)}</td>
                    ${escrowTotal.num > 0n
                      ? html`<td class="te-num">${formatMoney(row.escrow, ccySpec, sf)}</td>`
                      : nothing}
                    <td class="te-num">${formatMoney(row.endingBalance, ccySpec, sf)}</td>
                  </tr>
                `
              )}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  protected render() {
    if (!this.ledgerState) return nothing;

    const allOpenAccounts = Object.values(this.ledgerState.accounts)
      .filter((a) => !isStandardRootAccountId(a.id) && !a.closed)
      .sort((a, b) => a.name.localeCompare(b.name));
    const paymentAccounts = allOpenAccounts.filter(
      (a) => !isCategoryAccountType(a.type) && a.type !== 'loan' && a.type !== 'asset-loan'
    );
    const interestCategories = allOpenAccounts.filter((a) =>
      this.accountType === 'asset-loan' ? a.type === 'income' : a.type === 'expense'
    );
    const institutions = Object.values(this.ledgerState.institutions).sort((a, b) =>
      a.name.localeCompare(b.name)
    );

    const ccySpec = currencySpecForCommodity(this.ledgerState, this.activeCurrencyId);
    const sf = smallestFractionForCommodity(this.ledgerState, this.activeCurrencyId);
    const calculatedPmt = this.computeCalculatedPeriodicPayment();
    const sortedRateDates = Object.keys(this.rateHistory).sort();

    const title =
      this.mode === 'create'
        ? 'New Amortized Loan'
        : `Loan Details — ${this.loanName || 'Loan'}`;

    return html`
      <te-modal-dialog
        ?open=${this.open}
        title=${title}
        maxWidth="820px"
        data-testid="loan-dialog"
        @dialog-close=${() => {
          this.open = false;
        }}
      >
        <div class="dlg-form">
          <div class="tab-bar" role="tablist">
            <button
              type="button"
              role="tab"
              class="tab-btn"
              data-testid="loan-tab-details"
              aria-selected=${this.activeTab === 'details' ? 'true' : 'false'}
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
              @click=${() => {
                this.activeTab = 'amortization';
              }}
            >
              Amortization & Payoff
            </button>
          </div>

          ${this.activeTab === 'amortization'
            ? this.renderAmortizationTab()
            : html`
                <form
                  id="loan-dialog-form"
                  class="dlg-form"
                  @submit=${this.handleSubmit}
                >
                  ${this.mode === 'create'
                    ? html`
                        <fieldset class="dir-fieldset">
                          <legend class="field-label">Loan Direction</legend>
                          <div class="seg-group">
                            <label class="seg-opt">
                              <input
                                type="radio"
                                name="loan-direction"
                                value="loan"
                                .checked=${this.accountType === 'loan'}
                                @change=${() => {
                                  this.accountType = 'loan';
                                  this.interestCategoryId =
                                    this.defaultInterestCategoryId('loan');
                                }}
                              />
                              <span>Borrowing (Liability Loan)</span>
                            </label>
                            <label class="seg-opt">
                              <input
                                type="radio"
                                name="loan-direction"
                                value="asset-loan"
                                .checked=${this.accountType === 'asset-loan'}
                                @change=${() => {
                                  this.accountType = 'asset-loan';
                                  this.interestCategoryId =
                                    this.defaultInterestCategoryId('asset-loan');
                                }}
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
                            ${this.accountType === 'asset-loan'
                              ? 'Asset Loan (Lending)'
                              : 'Liability Loan (Borrowing)'}
                          </strong>
                          · Current Unpaid Principal:
                          <strong class="te-num">
                            ${formatMoney(
                              parseAmountExpression(this.principalInput) ?? ZERO_RATIONAL,
                              ccySpec,
                              sf
                            )}
                          </strong>
                          · Changes apply to future payments only (posted transactions are
                          untouched).
                        </div>
                      `}

                  <div class="grid-3">
                    <div class="field">
                      <label class="field-label" for="loan-name">Loan Name</label>
                      <input
                        id="loan-name"
                        class="te-input"
                        data-testid="loan-name-input"
                        placeholder="e.g. Primary Mortgage"
                        required
                        .value=${this.loanName}
                        @input=${(e: Event) => {
                          this.loanName = (e.currentTarget as HTMLInputElement).value;
                        }}
                      />
                    </div>
                    <div class="field">
                      <label class="field-label" for="loan-institution">Institution</label>
                      <select
                        id="loan-institution"
                        class="te-select"
                        .value=${this.institutionId}
                        @change=${(e: Event) => {
                          this.institutionId = (e.currentTarget as HTMLSelectElement).value;
                        }}
                      >
                        <option value="">(None)</option>
                        ${institutions.map(
                          (inst) =>
                            html`<option value=${inst.id} ?selected=${inst.id === this.institutionId}>
                              ${inst.name}
                            </option>`
                        )}
                      </select>
                    </div>
                    <div class="field">
                      <label class="field-label" for="loan-borrower">
                        ${this.accountType === 'asset-loan' ? 'Borrower' : 'Lender / Payee'}
                      </label>
                      <input
                        id="loan-borrower"
                        class="te-input"
                        placeholder="Optional"
                        .value=${this.borrower}
                        @input=${(e: Event) => {
                          this.borrower = (e.currentTarget as HTMLInputElement).value;
                        }}
                      />
                    </div>
                  </div>

                  <div class="grid-3">
                    ${this.mode === 'create'
                      ? html`
                          <div class="field">
                            <label class="field-label" for="loan-principal">
                              Initial Principal
                            </label>
                            <input
                              id="loan-principal"
                              class="te-input te-num"
                              data-testid="loan-principal-input"
                              required
                              .value=${this.principalInput}
                              @input=${(e: Event) => {
                                this.principalInput = (
                                  e.currentTarget as HTMLInputElement
                                ).value;
                                this.recomputePeriodicPayment();
                              }}
                            />
                          </div>
                        `
                      : nothing}
                    <div class="field">
                      <label class="field-label" for="loan-rate">
                        Annual Interest Rate (%)
                      </label>
                      <input
                        id="loan-rate"
                        class="te-input te-num"
                        data-testid="loan-rate-input"
                        required
                        .value=${this.rateInput}
                        @input=${(e: Event) => {
                          this.rateInput = (e.currentTarget as HTMLInputElement).value;
                          this.recomputePeriodicPayment();
                        }}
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
                        .value=${this.termMonthsInput}
                        @input=${(e: Event) => {
                          this.termMonthsInput = (e.currentTarget as HTMLInputElement).value;
                          this.recomputePeriodicPayment();
                        }}
                      />
                    </div>
                    <div class="field">
                      <label class="field-label" for="loan-balloon">
                        Balloon / Final Payment
                      </label>
                      <input
                        id="loan-balloon"
                        class="te-input te-num"
                        data-testid="loan-balloon-input"
                        placeholder="0.00 (optional)"
                        .value=${this.finalPaymentInput}
                        @input=${(e: Event) => {
                          this.finalPaymentInput = (
                            e.currentTarget as HTMLInputElement
                          ).value;
                          this.recomputePeriodicPayment();
                        }}
                      />
                    </div>
                  </div>

                  <div class="grid-3">
                    <div class="field">
                      <div class="field-head">
                        <label class="field-label" for="loan-periodic-pmt">
                          Periodic P&I Payment
                        </label>
                        <button
                          type="button"
                          class="te-btn te-btn-sm"
                          style="padding:1px 6px;font-size:10px"
                          @click=${() => {
                            this.manualPaymentOverride = false;
                            this.recomputePeriodicPayment(true);
                          }}
                        >
                          Calc (${formatMoney(calculatedPmt, ccySpec, sf)})
                        </button>
                      </div>
                      <input
                        id="loan-periodic-pmt"
                        class="te-input te-num"
                        data-testid="loan-payment-input"
                        required
                        .value=${this.periodicPaymentInput}
                        @input=${(e: Event) => {
                          this.periodicPaymentInput = (
                            e.currentTarget as HTMLInputElement
                          ).value;
                          this.manualPaymentOverride = true;
                        }}
                      />
                    </div>

                    <div class="field">
                      <label class="field-label" for="loan-freq">Payment Frequency</label>
                      <select
                        id="loan-freq"
                        class="te-select"
                        .value=${this.frequency}
                        @change=${(e: Event) => {
                          this.frequency = (e.currentTarget as HTMLSelectElement)
                            .value as ScheduleFrequency;
                          this.recomputePeriodicPayment();
                        }}
                      >
                        ${LOAN_FREQUENCIES.map(
                          (f) =>
                            html`<option value=${f.value} ?selected=${f.value === this.frequency}>
                              ${f.label}
                            </option>`
                        )}
                      </select>
                    </div>

                    <div class="field">
                      <label class="field-label" for="loan-rate-type">Rate Type</label>
                      <select
                        id="loan-rate-type"
                        class="te-select"
                        .value=${this.interestRateType}
                        @change=${(e: Event) => {
                          this.interestRateType = (e.currentTarget as HTMLSelectElement)
                            .value as 'fixed' | 'variable';
                        }}
                      >
                        <option value="fixed" ?selected=${this.interestRateType === 'fixed'}>
                          Fixed Rate
                        </option>
                        <option
                          value="variable"
                          ?selected=${this.interestRateType === 'variable'}
                        >
                          Variable / ARM
                        </option>
                      </select>
                    </div>
                  </div>

                  <div class="grid-3">
                    <div class="field">
                      <label class="field-label" for="loan-pay-acct">Payment Account</label>
                      <select
                        id="loan-pay-acct"
                        class="te-select"
                        .value=${this.paymentAccountId}
                        @change=${(e: Event) => {
                          this.paymentAccountId = (
                            e.currentTarget as HTMLSelectElement
                          ).value;
                        }}
                      >
                        ${paymentAccounts.map(
                          (a) =>
                            html`<option
                              value=${a.id}
                              ?selected=${a.id === this.paymentAccountId}
                            >
                              ${a.name}
                            </option>`
                        )}
                      </select>
                    </div>
                    <div class="field">
                      <label class="field-label" for="loan-int-cat">
                        ${this.accountType === 'asset-loan'
                          ? 'Interest Income Category'
                          : 'Interest Expense Category'}
                      </label>
                      <select
                        id="loan-int-cat"
                        class="te-select"
                        .value=${this.interestCategoryId}
                        @change=${(e: Event) => {
                          this.interestCategoryId = (
                            e.currentTarget as HTMLSelectElement
                          ).value;
                        }}
                      >
                        ${interestCategories.map(
                          (a) =>
                            html`<option
                              value=${a.id}
                              ?selected=${a.id === this.interestCategoryId}
                            >
                              ${a.name}
                            </option>`
                        )}
                      </select>
                    </div>
                    <div class="field">
                      <label class="field-label" for="loan-next-due">
                        ${this.mode === 'create' ? 'First Due Date' : 'Next Due Date'}
                      </label>
                      <input
                        id="loan-next-due"
                        type="date"
                        class="te-input"
                        .value=${this.firstDueDate}
                        @input=${(e: Event) => {
                          this.firstDueDate = (e.currentTarget as HTMLInputElement).value;
                        }}
                      />
                    </div>
                  </div>

                  ${this.mode === 'create'
                    ? html`
                        <div class="grid-2">
                          <div class="field">
                            <label class="field-label" for="loan-open-date">
                              Opening Date
                            </label>
                            <input
                              id="loan-open-date"
                              type="date"
                              class="te-input"
                              .value=${this.openingDate}
                              @input=${(e: Event) => {
                                this.openingDate = (
                                  e.currentTarget as HTMLInputElement
                                ).value;
                              }}
                            />
                          </div>
                          <div class="field">
                            <label class="field-label" for="loan-disb-acct">
                              Initial Disbursement Account (optional)
                            </label>
                            <select
                              id="loan-disb-acct"
                              class="te-select"
                              .value=${this.disbursementAccountId}
                              @change=${(e: Event) => {
                                this.disbursementAccountId = (
                                  e.currentTarget as HTMLSelectElement
                                ).value;
                              }}
                            >
                              <option value="">(None — record principal later)</option>
                              ${paymentAccounts.map(
                                (a) =>
                                  html`<option
                                    value=${a.id}
                                    ?selected=${a.id === this.disbursementAccountId}
                                  >
                                    ${a.name}
                                  </option>`
                              )}
                            </select>
                          </div>
                        </div>
                      `
                    : html`
                        <div class="section-box">
                          <div class="section-head">
                            <span>Interest Rate History (ir-YYYY-MM-DD)</span>
                            <span class="field-hint">
                              Adding a rate change recalculates P&I from remaining balance
                            </span>
                          </div>
                          ${sortedRateDates.map(
                            (d) => html`
                              <div class="rate-row">
                                <span class="te-num">Effective ${d}</span>
                                <strong class="te-num">
                                  ${formatDecimal(this.rateHistory[d], 4).replace(
                                    /(\.\d{2})0+$/,
                                    '$1'
                                  )}%
                                </strong>
                                ${sortedRateDates.length > 1
                                  ? html`
                                      <button
                                        type="button"
                                        class="te-btn te-btn-sm"
                                        @click=${() => this.handleRemoveRateDate(d)}
                                      >
                                        Remove
                                      </button>
                                    `
                                  : html`<span></span>`}
                              </div>
                            `
                          )}
                          <div class="rate-row">
                            <input
                              type="date"
                              class="te-input"
                              aria-label="New rate effective date"
                              data-testid="loan-new-rate-date"
                              .value=${this.newRateDate}
                              @input=${(e: Event) => {
                                this.newRateDate = (
                                  e.currentTarget as HTMLInputElement
                                ).value;
                              }}
                            />
                            <input
                              class="te-input te-num"
                              aria-label="New annual interest rate percent"
                              data-testid="loan-new-rate-input"
                              placeholder="New rate %"
                              .value=${this.newRateInput}
                              @input=${(e: Event) => {
                                this.newRateInput = (
                                  e.currentTarget as HTMLInputElement
                                ).value;
                              }}
                            />
                            <button
                              type="button"
                              class="te-btn te-btn-sm"
                              data-testid="loan-add-rate-btn"
                              @click=${this.handleAddRateChange}
                            >
                              + Record Rate Change
                            </button>
                          </div>
                        </div>
                      `}

                  <div class="section-box">
                    <div class="section-head">
                      <span>Escrow & Additional Recurring Fees</span>
                      <button
                        type="button"
                        class="te-btn te-btn-sm"
                        data-testid="loan-add-escrow-btn"
                        @click=${this.handleAddEscrowSplit}
                      >
                        + Add Escrow / Fee
                      </button>
                    </div>
                    ${this.additionalSplits.length === 0
                      ? html`<div class="hint-note">
                          Optional: bundle property tax, insurance, or PMI splits into each
                          scheduled loan payment.
                        </div>`
                      : this.additionalSplits.map(
                          (row, idx) => html`
                            <div class="sub-row">
                              <select
                                class="te-select"
                                aria-label="Escrow or fee category"
                                .value=${row.accountId}
                                @change=${(e: Event) => {
                                  const next = [...this.additionalSplits];
                                  next[idx] = {
                                    ...next[idx],
                                    accountId: (e.currentTarget as HTMLSelectElement).value,
                                  };
                                  this.additionalSplits = next;
                                }}
                              >
                                ${allOpenAccounts.map(
                                  (a) =>
                                    html`<option
                                      value=${a.id}
                                      ?selected=${a.id === row.accountId}
                                    >
                                      ${a.name}
                                    </option>`
                                )}
                              </select>
                              <input
                                class="te-input te-num"
                                placeholder="Amount"
                                aria-label="Escrow or fee amount"
                                .value=${row.amountInput}
                                @input=${(e: Event) => {
                                  const next = [...this.additionalSplits];
                                  next[idx] = {
                                    ...next[idx],
                                    amountInput: (e.currentTarget as HTMLInputElement).value,
                                  };
                                  this.additionalSplits = next;
                                }}
                              />
                              <input
                                class="te-input"
                                placeholder="Memo (e.g. Property Tax)"
                                aria-label="Escrow or fee memo"
                                .value=${row.memo}
                                @input=${(e: Event) => {
                                  const next = [...this.additionalSplits];
                                  next[idx] = {
                                    ...next[idx],
                                    memo: (e.currentTarget as HTMLInputElement).value,
                                  };
                                  this.additionalSplits = next;
                                }}
                              />
                              <button
                                type="button"
                                class="te-btn te-btn-sm"
                                aria-label="Remove escrow split"
                                @click=${() => {
                                  this.additionalSplits = this.additionalSplits.filter(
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

                  ${this.formError
                    ? html`<div class="te-neg" style="font-size:12px">
                        ${this.formError}
                      </div>`
                    : nothing}
                </form>
              `}
        </div>

        <div slot="footer" style="display:flex;justify-content:flex-end;gap:8px;width:100%">
          <button
            type="button"
            class="te-btn"
            @click=${() => {
              this.open = false;
            }}
          >
            ${this.activeTab === 'amortization' ? 'Close' : 'Cancel'}
          </button>
          ${this.activeTab === 'details'
            ? html`
                <button
                  type="submit"
                  form="loan-dialog-form"
                  class="te-btn te-btn-primary"
                  data-testid="create-loan-submit-btn"
                >
                  ${this.mode === 'create'
                    ? 'Create Loan & Schedule'
                    : 'Save Loan Changes'}
                </button>
              `
            : nothing}
        </div>
      </te-modal-dialog>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-loan-dialog': TeLoanDialog;
  }
}
