// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure draft state, hydration, and payment calculation helpers for `<te-loan-dialog>`
 * and `<te-loan-details-form>`.
 */

import {
  ZERO_RATIONAL,
  absRational,
  classifyLoanTemplateSplits,
  computeAccountBalances,
  computeLoanPeriodicPayment,
  computeRemainingLoanTermMonths,
  currencySpecForCommodity,
  findPayeeByName,
  formatDecimal,
  isCategoryAccountType,
  isKmyAutoCalcSentinel,
  isStandardRootAccountId,
  parseAmountExpression,
  paymentsPerYearForFrequency,
  resolveDefaultLoanInterestCategoryId,
  resolveDefaultLoanPaymentAccountId,
  resolveLoanInterestRate,
  smallestFractionForCommodity,
  sumRationals,
  type Account,
  type CurrencyFormatSpec,
  type DraftAdditionalSplit,
  type IsoDate,
  type LedgerState,
  type LoanInterestCalculation,
  type Rational,
  type ScheduleFrequency,
} from '@twinentry/core';

/** Mutable-friendly form draft state shared between `<te-loan-dialog>` and `<te-loan-details-form>`. */
export interface LoanFormDraft {
  readonly mode: 'create' | 'edit';
  readonly editingAccountId: string;
  readonly accountType: 'loan' | 'asset-loan';
  readonly loanName: string;
  readonly institutionId: string;
  readonly borrower: string;
  readonly openingDate: IsoDate;
  readonly firstDueDate: IsoDate;
  readonly principalInput: string;
  readonly rateInput: string;
  readonly interestRateType: 'fixed' | 'variable';
  readonly rateHistory: Readonly<Record<IsoDate, Rational>>;
  readonly newRateDate: IsoDate;
  readonly newRateInput: string;
  readonly termMonthsInput: string;
  readonly finalPaymentInput: string;
  readonly periodicPaymentInput: string;
  readonly manualPaymentOverride: boolean;
  readonly frequency: ScheduleFrequency;
  readonly interestCalculation: LoanInterestCalculation;
  readonly paymentAccountId: string;
  readonly interestCategoryId: string;
  readonly disbursementAccountId: string;
  readonly additionalSplits: readonly DraftAdditionalSplit[];
  readonly whatIfExtraPrincipalInput: string;
  readonly formError: string;
}

/** Resolves the active currency ID for the loan draft (`edit` account currency or book base currency). */
export function computeLoanActiveCurrencyId(
  ledgerState: LedgerState | undefined,
  mode: 'create' | 'edit',
  editingAccountId: string,
): string {
  if (mode === 'edit' && editingAccountId) {
    return (
      ledgerState?.accounts[editingAccountId]?.currencyId ??
      ledgerState?.fileMeta.baseCurrencyId ??
      'USD'
    );
  }
  return ledgerState?.fileMeta.baseCurrencyId ?? 'USD';
}

/** Computes the remaining amortization term in months for the current loan draft. */
export function computeDraftRemainingTermMonths(
  ledgerState: LedgerState | undefined,
  draft: Pick<LoanFormDraft, 'mode' | 'editingAccountId' | 'termMonthsInput' | 'frequency'>,
): number {
  return computeRemainingLoanTermMonths(
    ledgerState,
    draft.mode,
    draft.editingAccountId,
    draft.termMonthsInput,
    draft.frequency,
  );
}

/** Solves the exact `Rational` periodic P&I payment for the current loan draft. */
export function computeDraftPeriodicPayment(
  ledgerState: LedgerState | undefined,
  draft: Pick<
    LoanFormDraft,
    | 'mode'
    | 'editingAccountId'
    | 'principalInput'
    | 'rateInput'
    | 'termMonthsInput'
    | 'finalPaymentInput'
    | 'frequency'
  >,
): Rational {
  const principal = parseAmountExpression(draft.principalInput);
  const rate = parseAmountExpression(draft.rateInput) ?? ZERO_RATIONAL;
  const term = computeDraftRemainingTermMonths(ledgerState, draft);
  const balloon = parseAmountExpression(draft.finalPaymentInput) ?? undefined;
  if (!principal || principal.num <= 0n || !ledgerState) return ZERO_RATIONAL;
  const ccyId = computeLoanActiveCurrencyId(ledgerState, draft.mode, draft.editingAccountId);
  const sf = smallestFractionForCommodity(ledgerState, ccyId);
  const py = paymentsPerYearForFrequency(draft.frequency);
  return computeLoanPeriodicPayment(principal, rate, term, py, sf, balloon);
}

/** Recomputes `periodicPaymentInput` on `draft` unless manual override is active (or `force` is true). */
export function withRecomputedPeriodicPayment(
  ledgerState: LedgerState | undefined,
  draft: LoanFormDraft,
  force = false,
): LoanFormDraft {
  if (!force && draft.manualPaymentOverride) return draft;
  const calc = computeDraftPeriodicPayment(ledgerState, draft);
  if (calc.num > 0n) {
    return { ...draft, periodicPaymentInput: formatDecimal(calc, 2) };
  }
  return draft;
}

/** Computes total recurring escrow/additional fees per period from `additionalSplits`. */
export function computeLoanEscrowTotal(
  additionalSplits: readonly DraftAdditionalSplit[],
): Rational {
  return sumRationals(
    additionalSplits.map((s) => absRational(parseAmountExpression(s.amountInput) ?? ZERO_RATIONAL)),
  );
}

/** Resolves open accounts, eligible payment accounts, institution options, and currency metrics for the loan form. */
export function resolveLoanFormContext(
  ledgerState: LedgerState,
  draft: LoanFormDraft,
): {
  readonly allOpenAccounts: readonly Account[];
  readonly paymentAccounts: readonly Account[];
  readonly institutionOptions: ReadonlyArray<{
    readonly id: string;
    readonly label: string;
    readonly searchText: string;
  }>;
  readonly ccySpec: CurrencyFormatSpec;
  readonly sf: number;
  readonly calculatedPmt: Rational;
  readonly borrowerPayeeId?: string;
} {
  const allOpenAccounts = Object.values(ledgerState.accounts)
    .filter((a) => !isStandardRootAccountId(a.id) && !a.closed)
    .sort((a, b) => a.name.localeCompare(b.name));
  const paymentAccounts = allOpenAccounts.filter(
    (a) => !isCategoryAccountType(a.type) && a.type !== 'loan' && a.type !== 'asset-loan',
  );
  const institutions = Object.values(ledgerState.institutions).sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  const institutionOptions = [
    { id: '', label: '(None)', searchText: 'none clear' },
    ...institutions.map((inst) => ({
      id: inst.id,
      label: inst.name,
      searchText: `${inst.name} ${inst.routingCode ?? ''}`.toLowerCase(),
    })),
  ];
  const activeCcyId = computeLoanActiveCurrencyId(ledgerState, draft.mode, draft.editingAccountId);
  const borrowerPayeeId = draft.borrower.trim()
    ? findPayeeByName(ledgerState, draft.borrower)?.id
    : undefined;
  return {
    allOpenAccounts,
    paymentAccounts,
    institutionOptions,
    ccySpec: currencySpecForCommodity(ledgerState, activeCcyId),
    sf: smallestFractionForCommodity(ledgerState, activeCcyId),
    calculatedPmt: computeDraftPeriodicPayment(ledgerState, draft),
    borrowerPayeeId,
  };
}

/** Creates an initialized loan draft for creating a new `loan` or `asset-loan`. */
export function createEmptyLoanDraft(
  ledgerState: LedgerState | undefined,
  defaultDate: IsoDate,
  defaultType: 'loan' | 'asset-loan' = 'loan',
): LoanFormDraft {
  const base: LoanFormDraft = {
    mode: 'create',
    editingAccountId: '',
    accountType: defaultType,
    loanName: '',
    institutionId: '',
    borrower: '',
    openingDate: defaultDate,
    firstDueDate: defaultDate,
    principalInput: '250000',
    rateInput: '6.00',
    interestRateType: 'fixed',
    rateHistory: {},
    newRateDate: defaultDate,
    newRateInput: '',
    termMonthsInput: '360',
    finalPaymentInput: '',
    periodicPaymentInput: '',
    manualPaymentOverride: false,
    frequency: 'monthly',
    interestCalculation: 'payment-received',
    paymentAccountId: resolveDefaultLoanPaymentAccountId(ledgerState),
    interestCategoryId: resolveDefaultLoanInterestCategoryId(ledgerState, defaultType),
    disbursementAccountId: '',
    additionalSplits: [],
    whatIfExtraPrincipalInput: '',
    formError: '',
  };
  return withRecomputedPeriodicPayment(ledgerState, base, true);
}

/** Hydrates an edit-mode `LoanFormDraft` from an existing loan account, or returns `null` if not found. */
export function hydrateLoanDraftFromAccount(
  ledgerState: LedgerState | undefined,
  accountId: string,
  defaultDate: IsoDate,
): LoanFormDraft | null {
  const acct = ledgerState?.accounts[accountId];
  if (!acct || !ledgerState) return null;

  const accountType: 'loan' | 'asset-loan' = acct.type === 'asset-loan' ? 'asset-loan' : 'loan';
  const openingDate = acct.openingDate ?? defaultDate;

  const linkedSchedule = acct.loan?.scheduleId
    ? ledgerState.schedules[acct.loan.scheduleId]
    : Object.values(ledgerState.schedules).find(
        (sch) =>
          sch.type === 'loan-payment' &&
          sch.templateTransaction.splits.some((sp) => sp.accountId === acct.id),
      );

  const frequency = linkedSchedule?.occurrence ?? 'monthly';
  const firstDueDate = linkedSchedule?.nextDueDate ?? defaultDate;
  const balances = computeAccountBalances(ledgerState, defaultDate);
  const unpaid = absRational(balances.byAccount[acct.id]?.nativeTotal ?? ZERO_RATIONAL);

  const loan = acct.loan;
  const activeRate = loan ? resolveLoanInterestRate(loan, defaultDate) : ZERO_RATIONAL;
  const hasValidPeriodicPayment = Boolean(
    loan?.periodicPayment && !isKmyAutoCalcSentinel(loan.periodicPayment),
  );

  let paymentAccountId = resolveDefaultLoanPaymentAccountId(ledgerState);
  let additionalSplits: DraftAdditionalSplit[] = [];
  if (linkedSchedule) {
    const classified = classifyLoanTemplateSplits(
      ledgerState,
      linkedSchedule,
      acct.id,
      loan?.interestCategoryId,
    );
    paymentAccountId = classified.paySplit?.accountId ?? paymentAccountId;
    additionalSplits = classified.additionalSplits.map((sp) => ({
      accountId: sp.accountId,
      amountInput: formatDecimal(absRational(sp.value), 2),
      memo: sp.memo ?? '',
    }));
  }

  const base: LoanFormDraft = {
    mode: 'edit',
    editingAccountId: accountId,
    accountType,
    loanName: acct.name,
    institutionId: acct.institutionId ?? '',
    borrower: loan?.borrower ?? '',
    openingDate,
    firstDueDate,
    principalInput: formatDecimal(unpaid, 2),
    rateInput: formatDecimal(activeRate, 4).replace(/(\.\d{2})0+$/, '$1'),
    interestRateType: loan?.interestRateType ?? 'fixed',
    rateHistory: loan?.interestRateHistory
      ? { ...loan.interestRateHistory }
      : { [openingDate]: activeRate },
    newRateDate: defaultDate,
    newRateInput: '',
    termMonthsInput: String(loan?.termMonths ?? 360),
    finalPaymentInput:
      loan?.finalPayment && loan.finalPayment.num > 0n ? formatDecimal(loan.finalPayment, 2) : '',
    periodicPaymentInput: hasValidPeriodicPayment
      ? formatDecimal(absRational(loan!.periodicPayment!), 2)
      : '',
    manualPaymentOverride: hasValidPeriodicPayment,
    frequency,
    interestCalculation: loan?.interestCalculation ?? 'payment-received',
    paymentAccountId,
    interestCategoryId:
      loan?.interestCategoryId ?? resolveDefaultLoanInterestCategoryId(ledgerState, accountType),
    disbursementAccountId: '',
    additionalSplits,
    whatIfExtraPrincipalInput: '',
    formError: '',
  };

  return hasValidPeriodicPayment ? base : withRecomputedPeriodicPayment(ledgerState, base, true);
}
