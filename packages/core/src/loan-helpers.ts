// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure, DOM-free loan form helpers (default account resolution, remaining term
 * computation, rate-history mutations, and command validation).
 */

import { isValidIsoDate, type IsoDate } from './calendar.js';
import type { LedgerCommandInput } from './commands/types.js';
import {
  isCategoryAccountType,
  isStandardRootAccountId,
  type LedgerState,
  type LoanInterestCalculation,
  type ScheduleFrequency,
} from './entities.js';
import { paymentsPerYearForFrequency } from './loans.js';
import {
  ZERO_RATIONAL,
  absRational,
  formatDecimal,
  parseAmountExpression,
  type Rational,
} from './rational.js';

export interface DraftAdditionalSplit {
  accountId: string;
  amountInput: string;
  memo: string;
}

export const LOAN_FREQUENCIES: ReadonlyArray<{ value: ScheduleFrequency; label: string }> = [
  { value: 'monthly', label: 'Monthly' },
  { value: 'every-other-week', label: 'Bi-weekly (every 2 weeks)' },
  { value: 'every-half-month', label: 'Semi-monthly (twice/month)' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'every-three-months', label: 'Quarterly' },
  { value: 'yearly', label: 'Yearly' },
];

export function formatLoanRatePercent(rate: Rational): string {
  return formatDecimal(rate, 4).replace(/(\.\d{2})0+$/, '$1');
}

export function resolveDefaultLoanPaymentAccountId(state?: LedgerState): string {
  if (!state) return '';
  const firstPay = Object.values(state.accounts).find(
    (a) =>
      !isStandardRootAccountId(a.id) &&
      !isCategoryAccountType(a.type) &&
      a.type !== 'loan' &&
      a.type !== 'asset-loan' &&
      !a.closed,
  );
  return firstPay?.id ?? '';
}

export function resolveDefaultLoanInterestCategoryId(
  state: LedgerState | undefined,
  type: 'loan' | 'asset-loan',
): string {
  if (!state) return '';
  const targetType = type === 'asset-loan' ? 'income' : 'expense';
  const preferred = Object.values(state.accounts).find(
    (a) =>
      !isStandardRootAccountId(a.id) &&
      a.type === targetType &&
      a.name.toLowerCase().includes('interest') &&
      !a.closed,
  );
  const fallback = Object.values(state.accounts).find(
    (a) => !isStandardRootAccountId(a.id) && a.type === targetType && !a.closed,
  );
  return preferred?.id ?? fallback?.id ?? '';
}

export function computeRemainingLoanTermMonths(
  state: LedgerState | undefined,
  mode: 'create' | 'edit',
  editingAccountId: string,
  termMonthsInput: string,
  frequency: ScheduleFrequency,
): number {
  const fullTerm = Math.max(1, parseInt(termMonthsInput, 10) || 360);
  if (mode !== 'edit' || !editingAccountId || !state) return fullTerm;
  const acct = state.accounts[editingAccountId];
  const sch = acct?.loan?.scheduleId ? state.schedules[acct.loan.scheduleId] : undefined;
  const py = paymentsPerYearForFrequency(frequency);
  const recordedCount = sch?.recordedDates.length ?? 0;
  const elapsedMonths = Math.round((recordedCount * 12) / Math.max(1, py));
  return Math.max(1, fullTerm - elapsedMonths);
}

function resolveActiveRateDate(
  history: Readonly<Record<IsoDate, Rational>>,
  referenceDate?: IsoDate,
): IsoDate {
  const sorted = Object.keys(history).sort();
  if (!referenceDate) return sorted[sorted.length - 1];
  let active = sorted[0];
  for (const d of sorted) {
    if (d <= referenceDate) active = d;
    else break;
  }
  return active;
}

export function addLoanRateHistoryEntry(
  history: Readonly<Record<IsoDate, Rational>>,
  newRateDate: IsoDate,
  newRateInput: string,
  referenceDate?: IsoDate,
):
  | {
      readonly ok: true;
      readonly nextHistory: Record<IsoDate, Rational>;
      readonly latestRateDisplay: string;
    }
  | { readonly ok: false; readonly error: string } {
  const parsedRate = parseAmountExpression(newRateInput);
  if (!isValidIsoDate(newRateDate) || !parsedRate || parsedRate.num < 0n) {
    return {
      ok: false,
      error: 'Enter a valid effective date and non-negative interest rate %.',
    };
  }
  const nextHistory: Record<IsoDate, Rational> = {
    ...history,
    [newRateDate]: absRational(parsedRate),
  };
  const activeDate = resolveActiveRateDate(nextHistory, referenceDate);
  return {
    ok: true,
    nextHistory,
    latestRateDisplay: formatLoanRatePercent(nextHistory[activeDate]),
  };
}

export function removeLoanRateHistoryEntry(
  history: Readonly<Record<IsoDate, Rational>>,
  dateKey: IsoDate,
  referenceDate?: IsoDate,
): { readonly nextHistory: Record<IsoDate, Rational>; readonly latestRateDisplay: string } | null {
  const keys = Object.keys(history);
  if (keys.length <= 1) return null;
  const nextHistory: Record<IsoDate, Rational> = { ...history };
  delete nextHistory[dateKey];
  const activeDate = resolveActiveRateDate(nextHistory, referenceDate);
  return {
    nextHistory,
    latestRateDisplay: formatLoanRatePercent(nextHistory[activeDate]),
  };
}

export interface LoanDialogSubmitParams {
  readonly mode: 'create' | 'edit';
  readonly editingAccountId: string;
  readonly accountType: 'loan' | 'asset-loan';
  readonly loanName: string;
  readonly institutionId: string;
  readonly borrower: string;
  readonly openingDate: IsoDate;
  readonly firstDueDate: IsoDate;
  readonly defaultDate: IsoDate;
  readonly principalInput: string;
  readonly rateInput: string;
  readonly interestRateType: 'fixed' | 'variable';
  readonly rateHistory: Readonly<Record<IsoDate, Rational>>;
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
}

export function validateAndBuildLoanCommand(
  p: LoanDialogSubmitParams,
):
  | { readonly ok: true; readonly command: LedgerCommandInput }
  | { readonly ok: false; readonly error: string } {
  const name = p.loanName.trim();
  const rate = parseAmountExpression(p.rateInput);
  const term = parseInt(p.termMonthsInput, 10);
  const payment = parseAmountExpression(p.periodicPaymentInput);
  const balloon = p.finalPaymentInput.trim() ? parseAmountExpression(p.finalPaymentInput) : null;

  if (!name) return { ok: false, error: 'Loan name is required.' };
  if (!rate || rate.num < 0n) {
    return { ok: false, error: 'Enter a valid non-negative annual interest rate.' };
  }
  if (!Number.isFinite(term) || term < 1) {
    return { ok: false, error: 'Term must be at least 1 month.' };
  }
  if (!p.paymentAccountId || !p.interestCategoryId) {
    return { ok: false, error: 'Select both a Payment Account and an Interest Category.' };
  }
  if (p.finalPaymentInput.trim() && (!balloon || balloon.num < 0n)) {
    return { ok: false, error: 'Final balloon payment must be a valid non-negative amount.' };
  }

  const parsedAdditional = p.additionalSplits
    .map((row) => ({
      accountId: row.accountId,
      amount: parseAmountExpression(row.amountInput) ?? ZERO_RATIONAL,
      memo: row.memo.trim() || undefined,
    }))
    .filter((row) => row.accountId && row.amount.num > 0n);

  if (p.mode === 'create') {
    const principal = parseAmountExpression(p.principalInput);
    if (!principal || principal.num <= 0n) {
      return { ok: false, error: 'Enter a positive initial principal amount.' };
    }
    if (!isValidIsoDate(p.openingDate) || !isValidIsoDate(p.firstDueDate)) {
      return { ok: false, error: 'Enter valid Opening and First Due dates.' };
    }
    const createHistory: Record<IsoDate, Rational> = { ...p.rateHistory };
    if (Object.keys(createHistory).length === 0) {
      createHistory[p.openingDate] = rate;
    } else {
      const activeDate = resolveActiveRateDate(createHistory, p.openingDate);
      createHistory[activeDate ?? p.openingDate] = rate;
    }
    return {
      ok: true,
      command: {
        type: 'create-amortized-loan',
        spec: {
          name,
          accountType: p.accountType,
          institutionId: p.institutionId || null,
          openingDate: p.openingDate,
          principalAmount: principal,
          annualRatePercent: rate,
          interestRateType: p.interestRateType,
          interestRateHistory: createHistory,
          termMonths: term,
          finalPayment: balloon && balloon.num > 0n ? balloon : undefined,
          periodicPaymentOverride:
            p.manualPaymentOverride && payment && payment.num > 0n ? payment : undefined,
          interestCalculation: p.interestCalculation,
          paymentFrequency: p.frequency,
          paymentsPerYear: paymentsPerYearForFrequency(p.frequency),
          firstDueDate: p.firstDueDate,
          paymentAccountId: p.paymentAccountId,
          interestCategoryId: p.interestCategoryId,
          disbursementAccountId: p.disbursementAccountId || undefined,
          additionalSplits: parsedAdditional,
          borrower: p.borrower.trim() || undefined,
        },
      },
    };
  }

  if (!payment || payment.num <= 0n) {
    return { ok: false, error: 'Periodic P&I payment must be positive.' };
  }
  const nextHistory: Record<IsoDate, Rational> = { ...p.rateHistory };
  const sortedDates = Object.keys(nextHistory).sort();
  if (sortedDates.length === 0) {
    nextHistory[p.openingDate || p.defaultDate] = rate;
  } else {
    const refDate = p.defaultDate || p.openingDate;
    let activeDate = sortedDates[0];
    for (const d of sortedDates) {
      if (d <= refDate) activeDate = d;
      else break;
    }
    nextHistory[activeDate] = rate;
  }

  return {
    ok: true,
    command: {
      type: 'update-amortized-loan',
      spec: {
        accountId: p.editingAccountId,
        name,
        institutionId: p.institutionId || null,
        annualRatePercent: rate,
        interestRateType: p.interestRateType,
        interestRateHistory: nextHistory,
        termMonths: term,
        periodicPayment: payment,
        finalPayment: balloon && balloon.num > 0n ? balloon : undefined,
        compoundingFrequency: paymentsPerYearForFrequency(p.frequency),
        interestCalculation: p.interestCalculation,
        interestCategoryId: p.interestCategoryId,
        paymentAccountId: p.paymentAccountId,
        paymentFrequency: p.frequency,
        nextDueDate: isValidIsoDate(p.firstDueDate) ? p.firstDueDate : undefined,
        additionalSplits: parsedAdditional,
        borrower: p.borrower.trim() || undefined,
      },
    },
  };
}
