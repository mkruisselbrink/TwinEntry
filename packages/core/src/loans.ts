// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Exact `BigInt` `Rational` loan periodic payment solver ($P \cdot \frac{r(1+r)^n}{(1+r)^n - 1}$),
 * principal/interest amortization breakdown, and scheduled loan payment split builder.
 */

import { computeAccountBalances } from './balances.js';
import type { IsoDate } from './calendar.js';
import type { LedgerState, ScheduledTransaction, Split } from './entities.js';
import { smallestFractionForCommodity } from './lookup.js';
import {
  ONE_RATIONAL,
  ZERO_RATIONAL,
  absRational,
  addRational,
  cmpRational,
  divRational,
  mulRational,
  negRational,
  powRational,
  quantizeRational,
  rational,
  subRational,
  type Rational,
} from './rational.js';

export interface LoanAmortizationBreakdown {
  readonly totalPayment: Rational;
  readonly interestPortion: Rational;
  readonly principalPortion: Rational;
  readonly remainingPrincipal: Rational;
}

/**
 * Computes standard fixed-rate periodic loan payment $P \cdot \frac{r(1+r)^n}{(1+r)^n - 1}$
 * using exact `BigInt` `Rational` exponentiation (`powRational`), quantized to `smallestFraction`.
 */
export function computeLoanPeriodicPayment(
  principalAmount: Rational,
  annualRatePercent: Rational,
  termMonths: number,
  paymentsPerYear: number = 12,
  smallestFraction: number = 100
): Rational {
  const absPrincipal = absRational(principalAmount);
  if (absPrincipal.num === 0n) return ZERO_RATIONAL;

  const py = Math.max(1, Math.trunc(paymentsPerYear));
  const periods = Math.max(1, Math.round((Math.max(1, Math.trunc(termMonths)) * py) / 12));
  if (annualRatePercent.num === 0n) {
    return quantizeRational(divRational(absPrincipal, rational(periods, 1)), smallestFraction);
  }

  const ratePerPeriod = divRational(absRational(annualRatePercent), rational(100 * py, 1));
  const factor = powRational(addRational(ONE_RATIONAL, ratePerPeriod), periods);
  const numerator = mulRational(absPrincipal, mulRational(ratePerPeriod, factor));
  const denominator = subRational(factor, ONE_RATIONAL);
  const exactPayment = divRational(numerator, denominator);
  return quantizeRational(exactPayment, smallestFraction);
}

/**
 * Splits a scheduled loan payment into exact `interestPortion` and `principalPortion`
 * given the current unpaid principal magnitude (`currentPrincipalBalance`).
 */
export function computeLoanAmortizationBreakdown(
  currentPrincipalBalance: Rational,
  annualRatePercent: Rational,
  scheduledPeriodicPayment: Rational,
  paymentsPerYear: number = 12,
  smallestFraction: number = 100
): LoanAmortizationBreakdown {
  const unpaid = absRational(currentPrincipalBalance);
  if (unpaid.num === 0n) {
    return {
      totalPayment: ZERO_RATIONAL,
      interestPortion: ZERO_RATIONAL,
      principalPortion: ZERO_RATIONAL,
      remainingPrincipal: ZERO_RATIONAL,
    };
  }

  const py = Math.max(1, Math.trunc(paymentsPerYear));
  const ratePerPeriod = divRational(absRational(annualRatePercent), rational(100 * py, 1));
  const rawInterest = mulRational(unpaid, ratePerPeriod);
  const interestPortion = quantizeRational(rawInterest, smallestFraction);

  const desiredPayment = absRational(scheduledPeriodicPayment);
  const maxNeededPayment = quantizeRational(
    addRational(unpaid, interestPortion),
    smallestFraction
  );

  const totalPayment =
    cmpRational(desiredPayment, maxNeededPayment) > 0 ? maxNeededPayment : desiredPayment;

  const rawPrincipal = subRational(totalPayment, interestPortion);
  const principalPortion =
    rawPrincipal.num < 0n ? ZERO_RATIONAL : quantizeRational(rawPrincipal, smallestFraction);

  const remainingRaw = subRational(unpaid, principalPortion);
  const remainingPrincipal = remainingRaw.num < 0n ? ZERO_RATIONAL : remainingRaw;

  return {
    totalPayment,
    interestPortion,
    principalPortion,
    remainingPrincipal,
  };
}

/**
 * Computes dynamically amortized principal/interest `Split`s for a `loan-payment` schedule
 * as of `postDate`, preserving template split IDs and metadata where present.
 */
export function buildLoanPaymentSplits(
  state: LedgerState,
  schedule: ScheduledTransaction,
  postDate: IsoDate
): ReadonlyArray<Omit<Split, 'id'> & { readonly id?: string }> | null {
  if (schedule.type !== 'loan-payment') return null;

  const loanSplit = schedule.templateTransaction.splits.find((s) => {
    const acct = state.accounts[s.accountId];
    return acct?.type === 'loan' || acct?.type === 'asset-loan';
  });
  const loanAcct = loanSplit ? state.accounts[loanSplit.accountId] : undefined;
  if (!loanSplit || !loanAcct?.loan || !loanAcct.loan.interestCategoryId) {
    return null;
  }

  const summary = computeAccountBalances(state, postDate);
  const currentPrincipal = summary.byAccount[loanAcct.id]?.nativeTotal;
  if (!currentPrincipal) return null;

  const sf = smallestFractionForCommodity(state, loanAcct.currencyId);
  const breakdown = computeLoanAmortizationBreakdown(
    currentPrincipal,
    loanAcct.loan.interestRatePercent,
    loanAcct.loan.periodicPayment,
    loanAcct.loan.compoundingFrequency ?? 12,
    sf
  );

  const paySplit = schedule.templateTransaction.splits.find(
    (s) => s.accountId !== loanAcct.id && s.accountId !== loanAcct.loan?.interestCategoryId
  );
  if (!paySplit) return null;

  const existingInterestSplit = schedule.templateTransaction.splits.find(
    (s) => s.accountId === loanAcct.loan?.interestCategoryId
  );

  return [
    {
      ...paySplit,
      reconcileState: 'not-reconciled',
      reconcileDate: undefined,
      value: negRational(breakdown.totalPayment),
      shares: negRational(breakdown.totalPayment),
    },
    {
      ...loanSplit,
      action: 'amortization',
      reconcileState: 'not-reconciled',
      reconcileDate: undefined,
      value: breakdown.principalPortion,
      shares: breakdown.principalPortion,
    },
    {
      id: existingInterestSplit?.id,
      accountId: loanAcct.loan.interestCategoryId,
      payeeId: existingInterestSplit?.payeeId ?? paySplit.payeeId,
      action: 'interest',
      tagIds: existingInterestSplit?.tagIds ?? paySplit.tagIds,
      reconcileState: 'not-reconciled',
      value: breakdown.interestPortion,
      shares: breakdown.interestPortion,
      memo: existingInterestSplit?.memo,
      kmyMeta: existingInterestSplit?.kmyMeta,
    },
  ];
}
