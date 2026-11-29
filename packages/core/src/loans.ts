// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Exact `BigInt` `Rational` loan periodic payment solver (with optional balloon `finalPayment`),
 * variable-rate `ir-YYYY-MM-DD` lookup, principal/interest amortization breakdown, full
 * amortization schedule & extra-principal payoff generator, and scheduled loan payment split
 * builder (supporting escrow/additional fee splits and both `loan` and `asset-loan`).
 */

import { computeAccountBalances } from './balances.js';
import { compareIsoDates, type IsoDate } from './calendar.js';
import {
  isCategoryAccountType,
  isPaymentAccountType,
  type LedgerState,
  type LoanMetadata,
  type ScheduleFrequency,
  type ScheduledTransaction,
  type Split,
} from './entities.js';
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
  sumRationals,
  type Rational,
} from './rational.js';
import { advanceScheduleDate } from './schedules.js';

/**
 * KMyMoney's `MyMoneyMoney::autoCalc` sentinel is `INT64_MIN / 100`
 * (`-9223372036854775808/100`), written into loan schedule template splits to
 * signal "auto-calculate principal and interest at payment time".
 * Any split with magnitude `>= 10^15` is treated as an `autoCalc` sentinel.
 */
const KMY_AUTOCALC_THRESHOLD = 1_000_000_000_000_000n;

export function isKmyAutoCalcSentinel(r: Rational): boolean {
  const absNum = r.num < 0n ? -r.num : r.num;
  return absNum >= KMY_AUTOCALC_THRESHOLD * r.denom;
}

export interface LoanAmortizationBreakdown {
  readonly totalPayment: Rational;
  readonly interestPortion: Rational;
  readonly principalPortion: Rational;
  readonly extraPrincipalPortion: Rational;
  readonly remainingPrincipal: Rational;
}

export interface AmortizationScheduleRow {
  readonly paymentNumber: number;
  readonly date: IsoDate;
  readonly annualRatePercent: Rational;
  readonly payment: Rational;
  readonly principal: Rational;
  readonly interest: Rational;
  readonly escrow: Rational;
  readonly totalOutflow: Rational;
  readonly endingBalance: Rational;
  readonly cumulativeInterest: Rational;
  readonly cumulativePrincipal: Rational;
}

export interface AmortizationScheduleSummary {
  readonly rows: readonly AmortizationScheduleRow[];
  readonly totalInterest: Rational;
  readonly totalPrincipal: Rational;
  readonly totalEscrow: Rational;
  readonly totalPaid: Rational;
  readonly payoffDate: IsoDate | null;
  readonly paymentCount: number;
}

export interface GenerateAmortizationScheduleOptions {
  readonly startingPrincipal: Rational;
  readonly annualRatePercent: Rational;
  readonly interestRateHistory?: Readonly<Record<IsoDate, Rational>>;
  readonly periodicPayment: Rational;
  readonly finalPayment?: Rational;
  readonly startDate: IsoDate;
  readonly frequency?: ScheduleFrequency;
  readonly paymentsPerYear?: number;
  readonly smallestFraction?: number;
  readonly termMonths?: number;
  readonly escrowPerPeriod?: Rational;
  readonly extraPrincipalPerPeriod?: Rational;
  readonly maxPeriods?: number;
}

/**
 * Resolves the effective annual interest rate for `loan` as of `asOfDate` using
 * `interestRateHistory` (`ir-YYYY-MM-DD`), falling back to `loan.interestRatePercent`.
 */
export function resolveLoanInterestRate(
  loan: Pick<LoanMetadata, 'interestRatePercent' | 'interestRateHistory'>,
  asOfDate: IsoDate
): Rational {
  const history = loan.interestRateHistory;
  if (!history) return loan.interestRatePercent;
  const dates = Object.keys(history).sort(compareIsoDates);
  if (dates.length === 0) return loan.interestRatePercent;

  let activeDate: IsoDate | undefined;
  for (const d of dates) {
    if (compareIsoDates(d, asOfDate) <= 0) {
      activeDate = d;
    } else {
      break;
    }
  }
  return activeDate ? history[activeDate] : history[dates[0]];
}

/**
 * Maps a `ScheduleFrequency` to approximate payments per year for compounding/amortization.
 */
export function paymentsPerYearForFrequency(frequency: ScheduleFrequency): number {
  switch (frequency) {
    case 'daily':
      return 365;
    case 'weekly':
      return 52;
    case 'every-other-week':
      return 26;
    case 'every-half-month':
      return 24;
    case 'every-three-weeks':
      return 17;
    case 'every-four-weeks':
      return 13;
    case 'every-thirty-days':
    case 'monthly':
      return 12;
    case 'every-eight-weeks':
    case 'every-two-months':
      return 6;
    case 'every-three-months':
      return 4;
    case 'every-four-months':
      return 3;
    case 'twice-yearly':
      return 2;
    case 'yearly':
    case 'every-other-year':
    case 'once':
      return 1;
  }
}

/**
 * Computes standard fixed-rate periodic loan payment using exact `BigInt` `Rational`
 * exponentiation (`powRational`), supporting an optional balloon `finalPayment`:
 *
 * $\text{PMT} = \frac{(P \cdot (1+r)^n - F) \cdot r}{(1+r)^n - 1}$
 */
export function computeLoanPeriodicPayment(
  principalAmount: Rational,
  annualRatePercent: Rational,
  termMonths: number,
  paymentsPerYear: number = 12,
  smallestFraction: number = 100,
  finalPayment?: Rational
): Rational {
  const absPrincipal = absRational(principalAmount);
  if (absPrincipal.num === 0n) return ZERO_RATIONAL;

  const absFinal =
    finalPayment && finalPayment.num !== 0n ? absRational(finalPayment) : ZERO_RATIONAL;
  const effectiveFinal =
    cmpRational(absFinal, absPrincipal) >= 0 ? absPrincipal : absFinal;

  const py = Math.max(1, Math.trunc(paymentsPerYear));
  const periods = Math.max(1, Math.round((Math.max(1, Math.trunc(termMonths)) * py) / 12));
  if (annualRatePercent.num === 0n) {
    const amortPrincipal = subRational(absPrincipal, effectiveFinal);
    if (amortPrincipal.num <= 0n) return ZERO_RATIONAL;
    return quantizeRational(divRational(amortPrincipal, rational(periods, 1)), smallestFraction);
  }

  const ratePerPeriod = divRational(absRational(annualRatePercent), rational(100 * py, 1));
  const factor = powRational(addRational(ONE_RATIONAL, ratePerPeriod), periods);
  const numerator = mulRational(
    subRational(mulRational(absPrincipal, factor), effectiveFinal),
    ratePerPeriod
  );
  if (numerator.num <= 0n) return ZERO_RATIONAL;
  const denominator = subRational(factor, ONE_RATIONAL);
  const exactPayment = divRational(numerator, denominator);
  return quantizeRational(exactPayment, smallestFraction);
}

/**
 * Splits a scheduled loan payment into exact `interestPortion`, `principalPortion`,
 * optional `extraPrincipalPortion`, and `remainingPrincipal`.
 */
export function computeLoanAmortizationBreakdown(
  currentPrincipalBalance: Rational,
  annualRatePercent: Rational,
  scheduledPeriodicPayment: Rational,
  paymentsPerYear: number = 12,
  smallestFraction: number = 100,
  extraPrincipal?: Rational
): LoanAmortizationBreakdown {
  const unpaid = absRational(currentPrincipalBalance);
  if (unpaid.num === 0n) {
    return {
      totalPayment: ZERO_RATIONAL,
      interestPortion: ZERO_RATIONAL,
      principalPortion: ZERO_RATIONAL,
      extraPrincipalPortion: ZERO_RATIONAL,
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

  const basePayment =
    cmpRational(desiredPayment, maxNeededPayment) > 0 ? maxNeededPayment : desiredPayment;

  const rawBasePrincipal = subRational(basePayment, interestPortion);
  const basePrincipal =
    rawBasePrincipal.num < 0n
      ? ZERO_RATIONAL
      : quantizeRational(rawBasePrincipal, smallestFraction);

  const remainingAfterBase = subRational(unpaid, basePrincipal);
  const safeRemainingAfterBase =
    remainingAfterBase.num < 0n ? ZERO_RATIONAL : remainingAfterBase;

  const requestedExtra =
    extraPrincipal && extraPrincipal.num > 0n
      ? quantizeRational(absRational(extraPrincipal), smallestFraction)
      : ZERO_RATIONAL;

  const extraPrincipalPortion =
    cmpRational(requestedExtra, safeRemainingAfterBase) > 0
      ? safeRemainingAfterBase
      : requestedExtra;

  const principalPortion = addRational(basePrincipal, extraPrincipalPortion);
  const totalPayment = addRational(basePayment, extraPrincipalPortion);
  const remainingRaw = subRational(unpaid, principalPortion);
  const remainingPrincipal = remainingRaw.num < 0n ? ZERO_RATIONAL : remainingRaw;

  return {
    totalPayment,
    interestPortion,
    principalPortion,
    extraPrincipalPortion,
    remainingPrincipal,
  };
}

/**
 * Generates a complete exact-`Rational` amortization schedule from `startingPrincipal`,
 * honoring variable rate history (`interestRateHistory`), optional balloon `finalPayment`,
 * recurring `escrowPerPeriod`, and optional `extraPrincipalPerPeriod` payoff simulation.
 */
export function generateAmortizationSchedule(
  options: GenerateAmortizationScheduleOptions
): AmortizationScheduleSummary {
  const sf = options.smallestFraction ?? 100;
  const freq = options.frequency ?? 'monthly';
  const py = options.paymentsPerYear ?? paymentsPerYearForFrequency(freq);
  const escrow =
    options.escrowPerPeriod && options.escrowPerPeriod.num > 0n
      ? quantizeRational(absRational(options.escrowPerPeriod), sf)
      : ZERO_RATIONAL;
  const extra =
    options.extraPrincipalPerPeriod && options.extraPrincipalPerPeriod.num > 0n
      ? quantizeRational(absRational(options.extraPrincipalPerPeriod), sf)
      : ZERO_RATIONAL;
  const hasBalloon = Boolean(options.finalPayment && options.finalPayment.num > 0n);
  const termPeriods =
    options.termMonths && options.termMonths > 0
      ? Math.max(1, Math.round((options.termMonths * py) / 12))
      : undefined;
  const maxPeriods = options.maxPeriods ?? Math.max(600, (termPeriods ?? 360) + 12);

  let balance = absRational(options.startingPrincipal);
  let cursorDate: IsoDate | null = options.startDate;
  let cumulativeInterest = ZERO_RATIONAL;
  let cumulativePrincipal = ZERO_RATIONAL;
  let totalEscrow = ZERO_RATIONAL;
  const rows: AmortizationScheduleRow[] = [];

  for (let period = 1; period <= maxPeriods && balance.num > 0n && cursorDate; period++) {
    const rate = resolveLoanInterestRate(
      {
        interestRatePercent: options.annualRatePercent,
        interestRateHistory: options.interestRateHistory,
      },
      cursorDate
    );

    const isBalloonPeriod = hasBalloon && termPeriods !== undefined && period === termPeriods;
    let breakdown = computeLoanAmortizationBreakdown(
      balance,
      rate,
      options.periodicPayment,
      py,
      sf,
      extra
    );

    if (isBalloonPeriod && breakdown.remainingPrincipal.num > 0n) {
      const balloonExtra = breakdown.remainingPrincipal;
      const newPrincipal = addRational(breakdown.principalPortion, balloonExtra);
      const newPayment = addRational(breakdown.totalPayment, balloonExtra);
      breakdown = {
        totalPayment: newPayment,
        interestPortion: breakdown.interestPortion,
        principalPortion: newPrincipal,
        extraPrincipalPortion: addRational(breakdown.extraPrincipalPortion, balloonExtra),
        remainingPrincipal: ZERO_RATIONAL,
      };
    }

    // Guard against negative amortization infinite loops (payment < interest),
    // but allow interest-only periods prior to a scheduled balloon payoff.
    const isInterestOnlyBeforeBalloon =
      hasBalloon && termPeriods !== undefined && period < termPeriods;
    if (
      !isInterestOnlyBeforeBalloon &&
      breakdown.principalPortion.num === 0n &&
      breakdown.totalPayment.num > 0n
    ) {
      cumulativeInterest = addRational(cumulativeInterest, breakdown.interestPortion);
      totalEscrow = addRational(totalEscrow, escrow);
      rows.push({
        paymentNumber: period,
        date: cursorDate,
        annualRatePercent: rate,
        payment: breakdown.totalPayment,
        principal: ZERO_RATIONAL,
        interest: breakdown.interestPortion,
        escrow,
        totalOutflow: addRational(breakdown.totalPayment, escrow),
        endingBalance: balance,
        cumulativeInterest,
        cumulativePrincipal,
      });
      break;
    }

    cumulativeInterest = addRational(cumulativeInterest, breakdown.interestPortion);
    cumulativePrincipal = addRational(cumulativePrincipal, breakdown.principalPortion);
    totalEscrow = addRational(totalEscrow, escrow);
    balance = breakdown.remainingPrincipal;

    rows.push({
      paymentNumber: period,
      date: cursorDate,
      annualRatePercent: rate,
      payment: breakdown.totalPayment,
      principal: breakdown.principalPortion,
      interest: breakdown.interestPortion,
      escrow,
      totalOutflow: addRational(breakdown.totalPayment, escrow),
      endingBalance: balance,
      cumulativeInterest,
      cumulativePrincipal,
    });

    if (balance.num === 0n) break;
    cursorDate = advanceScheduleDate(cursorDate, freq, 1, options.startDate, false);
  }

  return {
    rows,
    totalInterest: cumulativeInterest,
    totalPrincipal: cumulativePrincipal,
    totalEscrow,
    totalPaid: addRational(addRational(cumulativePrincipal, cumulativeInterest), totalEscrow),
    payoffDate: rows.length > 0 && balance.num === 0n ? rows[rows.length - 1].date : null,
    paymentCount: rows.length,
  };
}

/**
 * Classifies the splits of a `loan-payment` schedule template into:
 * - `paySplit` (bank/funding account),
 * - `loanSplit` (loan or asset-loan principal account),
 * - `interestSplit` (interest expense/income category), and
 * - `additionalSplits` (escrow, property tax, insurance, PMI, or other fees).
 */
export function classifyLoanTemplateSplits(
  state: LedgerState,
  schedule: ScheduledTransaction,
  loanAccountId: string,
  interestCategoryId?: string
): {
  readonly paySplit?: Split;
  readonly loanSplit?: Split;
  readonly interestSplit?: Split;
  readonly additionalSplits: readonly Split[];
} {
  const splits = schedule.templateTransaction.splits;
  const loanSplit = splits.find((s) => s.accountId === loanAccountId);
  const loanAcct = state.accounts[loanAccountId];
  const expectedInterestType = loanAcct?.type === 'asset-loan' ? 'income' : 'expense';
  const interestSplit =
    splits.find((s) => interestCategoryId && s.accountId === interestCategoryId) ??
    splits.find((s) => s.action === 'interest' && s.id !== loanSplit?.id) ??
    splits.find((s) => {
      if (s.id === loanSplit?.id) return false;
      const acct = state.accounts[s.accountId];
      return acct?.type === expectedInterestType && isKmyAutoCalcSentinel(s.value);
    }) ??
    splits.find((s) => {
      if (s.id === loanSplit?.id) return false;
      const acct = state.accounts[s.accountId];
      return acct?.type === expectedInterestType;
    });

  const remaining = splits.filter(
    (s) => s.id !== loanSplit?.id && s.id !== interestSplit?.id
  );

  // Prefer a payment account (checking/savings/cash/credit-card/money-market), then first non-category, then first remaining.
  const paySplit =
    remaining.find((s) => {
      const acct = state.accounts[s.accountId];
      return acct ? isPaymentAccountType(acct.type) : false;
    }) ??
    remaining.find((s) => {
      const acct = state.accounts[s.accountId];
      return acct ? !isCategoryAccountType(acct.type) : false;
    }) ??
    remaining[0];

  const additionalSplits = remaining.filter((s) => s.id !== paySplit?.id);

  return { paySplit, loanSplit, interestSplit, additionalSplits };
}

/**
 * Computes dynamically amortized principal/interest `Split`s for a `loan-payment` schedule
 * as of `postDate`, honoring `interestRateHistory`, preserving any escrow/additional fee
 * counter-splits, handling both `loan` (borrowing) and `asset-loan` (lending) signs, and
 * supporting an optional single-occurrence `extraPrincipal`.
 */
export function buildLoanPaymentSplits(
  state: LedgerState,
  schedule: ScheduledTransaction,
  postDate: IsoDate,
  extraPrincipal?: Rational
): ReadonlyArray<Omit<Split, 'id'> & { readonly id?: string }> | null {
  const hasAutoCalc = schedule.templateTransaction.splits.some(
    (s) => isKmyAutoCalcSentinel(s.value) || isKmyAutoCalcSentinel(s.shares)
  );
  if (schedule.type !== 'loan-payment' && !hasAutoCalc) return null;

  const loanSplitMatch = schedule.templateTransaction.splits.find((s) => {
    const acct = state.accounts[s.accountId];
    return acct?.type === 'loan' || acct?.type === 'asset-loan';
  });
  const loanAcct = loanSplitMatch ? state.accounts[loanSplitMatch.accountId] : undefined;
  if (!loanSplitMatch || !loanAcct) {
    return null;
  }

  const { paySplit, loanSplit, interestSplit, additionalSplits } = classifyLoanTemplateSplits(
    state,
    schedule,
    loanAcct.id,
    loanAcct.loan?.interestCategoryId
  );
  const resolvedInterestCategoryId =
    loanAcct.loan?.interestCategoryId ?? interestSplit?.accountId;
  if (!paySplit || !loanSplit || !resolvedInterestCategoryId) {
    return null;
  }

  const summary = computeAccountBalances(state, postDate);
  const currentPrincipal = summary.byAccount[loanAcct.id]?.nativeTotal ?? ZERO_RATIONAL;

  const sf = smallestFractionForCommodity(state, loanAcct.currencyId);
  const activeRate = loanAcct.loan
    ? resolveLoanInterestRate(loanAcct.loan, postDate)
    : ZERO_RATIONAL;
  const py =
    loanAcct.loan?.compoundingFrequency ?? paymentsPerYearForFrequency(schedule.occurrence);

  // Filter out any stray KMyMoney `autoCalc` sentinels from additional splits so they
  // can never corrupt the double-entry sum.
  const preservedAdditional = additionalSplits
    .filter((sp) => !isKmyAutoCalcSentinel(sp.value))
    .map((sp) => ({
      ...sp,
      reconcileState: 'not-reconciled' as const,
      reconcileDate: undefined,
    }));

  const additionalSum = sumRationals(preservedAdditional.map((sp) => sp.value));

  // Resolve periodic P&I payment: prefer loan KVP `periodicPayment`, falling back to
  // the funding split's magnitude minus any additional/escrow splits.
  const kvpPmt = loanAcct.loan?.periodicPayment;
  let periodicPayment =
    kvpPmt && !isKmyAutoCalcSentinel(kvpPmt) && absRational(kvpPmt).num > 0n
      ? absRational(kvpPmt)
      : ZERO_RATIONAL;
  if (periodicPayment.num === 0n && !isKmyAutoCalcSentinel(paySplit.value)) {
    const candidate = subRational(absRational(paySplit.value), absRational(additionalSum));
    if (candidate.num > 0n) {
      periodicPayment = candidate;
    }
  }

  const breakdown = computeLoanAmortizationBreakdown(
    currentPrincipal,
    activeRate,
    periodicPayment,
    py,
    sf,
    extraPrincipal
  );

  const isAssetLoan = loanAcct.type === 'asset-loan';
  const principalVal = isAssetLoan
    ? negRational(breakdown.principalPortion)
    : breakdown.principalPortion;
  const interestVal = isAssetLoan
    ? negRational(breakdown.interestPortion)
    : breakdown.interestPortion;

  const otherTotal = sumRationals([
    principalVal,
    interestVal,
    ...preservedAdditional.map((sp) => sp.value),
  ]);
  const payVal = negRational(otherTotal);

  return [
    {
      ...paySplit,
      reconcileState: 'not-reconciled',
      reconcileDate: undefined,
      value: payVal,
      shares: payVal,
    },
    {
      ...loanSplit,
      action: 'amortization',
      reconcileState: 'not-reconciled',
      reconcileDate: undefined,
      value: principalVal,
      shares: principalVal,
    },
    {
      id: interestSplit?.id,
      accountId: resolvedInterestCategoryId,
      payeeId: interestSplit?.payeeId ?? paySplit.payeeId,
      action: 'interest',
      tagIds: interestSplit?.tagIds ?? paySplit.tagIds,
      reconcileState: 'not-reconciled',
      value: interestVal,
      shares: interestVal,
      memo: interestSplit?.memo,
      kmyMeta: interestSplit?.kmyMeta,
    },
    ...preservedAdditional,
  ];
}
