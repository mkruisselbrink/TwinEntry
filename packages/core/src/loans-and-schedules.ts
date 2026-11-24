// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Scheduled recurring transaction projection, overdue/upcoming occurrence evaluation,
 * and amortized loan principal/interest calculation.
 */

import {
  addDaysIso,
  adjustForWeekend,
  advanceScheduleDate,
  compareIsoDates,
  daysBetweenIso,
  type IsoDate,
} from './calendar.js';
import {
  isCategoryAccountType,
  type LedgerState,
  type ScheduleType,
  type ScheduledTransaction,
} from './entities.js';
import {
  ZERO_RATIONAL,
  absRational,
  cmpRational,
  divRational,
  mulRational,
  parseRational,
  quantizeRational,
  rational,
  rationalToApproxNumber,
  subRational,
  type Rational,
} from './rational.js';

export interface UpcomingScheduleOccurrence {
  readonly scheduleId: string;
  readonly name: string;
  readonly type: ScheduleType;
  readonly rawDueDate: IsoDate;
  readonly adjustedDueDate: IsoDate;
  readonly daysFromReference: number;
  readonly isOverdue: boolean;
  readonly overdueCount: number;
  readonly fixed: boolean;
  readonly autoEnter: boolean;
  readonly primaryAccountId: string;
  readonly counterAccountLabel: string;
  readonly payeeId: string;
  readonly payeeName: string;
  readonly amount: Rational;
  readonly currencyId: string;
}

export function extractSchedulePrimaryDisplay(
  state: LedgerState,
  schedule: ScheduledTransaction
): {
  readonly primaryAccountId: string;
  readonly counterAccountLabel: string;
  readonly payeeId: string;
  readonly payeeName: string;
  readonly amount: Rational;
  readonly currencyId: string;
} {
  const splits = schedule.templateTransaction.splits;
  const nonCategorySplit =
    splits.find((sp) => {
      const acct = state.accounts[sp.accountId];
      return acct ? !isCategoryAccountType(acct.type) : true;
    }) ?? splits[0];

  const primaryAccountId = nonCategorySplit?.accountId ?? '';
  const primaryAccount = state.accounts[primaryAccountId];
  const currencyId =
    primaryAccount?.currencyId ??
    schedule.templateTransaction.commodity ??
    state.fileMeta.baseCurrencyId;

  const others = splits.filter((sp) => sp.id !== nonCategorySplit?.id);
  const counterAccountLabel =
    others.length > 1
      ? `Split (${others.length} items)`
      : others[0]
        ? (state.accounts[others[0].accountId]?.name ?? others[0].accountId)
        : '';

  const payeeId =
    nonCategorySplit?.payeeId ||
    splits.find((sp) => Boolean(sp.payeeId))?.payeeId ||
    '';
  const payeeName = payeeId ? (state.payees[payeeId]?.name ?? payeeId) : '';

  return {
    primaryAccountId,
    counterAccountLabel,
    payeeId,
    payeeName,
    amount: nonCategorySplit?.shares ?? ZERO_RATIONAL,
    currencyId,
  };
}

export function computeNextScheduleDueDate(
  schedule: ScheduledTransaction,
  completedRawDueDate: IsoDate
): { readonly nextDueDate: IsoDate; readonly finished: boolean } {
  const next = advanceScheduleDate(
    completedRawDueDate,
    schedule.occurrence,
    schedule.occurrenceMultiplier,
    schedule.startDate
  );
  if (!next) {
    return { nextDueDate: completedRawDueDate, finished: true };
  }
  if (schedule.endDate && compareIsoDates(next, schedule.endDate) > 0) {
    return { nextDueDate: completedRawDueDate, finished: true };
  }
  return { nextDueDate: next, finished: false };
}

export function isScheduleFinished(sch: ScheduledTransaction): boolean {
  if (sch.finished) return true;
  if (sch.occurrence === 'once' && Boolean(sch.lastPaymentDate)) return true;
  if (
    sch.endDate &&
    ((sch.lastPaymentDate !== undefined && sch.lastPaymentDate >= sch.endDate) ||
      sch.nextDueDate > sch.endDate)
  ) {
    return true;
  }
  return false;
}

export function getUpcomingScheduleOccurrences(
  state: LedgerState,
  referenceDate: IsoDate,
  horizonDays: number = 30
): UpcomingScheduleOccurrence[] {
  const cutoffDate = addDaysIso(referenceDate, Math.max(0, Math.trunc(horizonDays)));
  const occurrences: UpcomingScheduleOccurrence[] = [];

  for (const sch of Object.values(state.schedules)) {
    if (isScheduleFinished(sch)) continue;

    const display = extractSchedulePrimaryDisplay(state, sch);
    let cursor: IsoDate | null = sch.nextDueDate;
    let safety = 0;

    let oldestOverdueRaw: IsoDate | null = null;
    let oldestOverdueAdjusted: IsoDate | null = null;
    let oldestOverdueDays = 0;
    let overdueCount = 0;

    while (cursor && compareIsoDates(cursor, cutoffDate) <= 0 && safety++ < 2000) {
      if (sch.endDate && compareIsoDates(cursor, sch.endDate) > 0) {
        break;
      }
      if (!sch.recordedDates.includes(cursor)) {
        const adjusted = adjustForWeekend(cursor, sch.weekendOption);
        const daysFromReference = daysBetweenIso(referenceDate, adjusted);

        if (daysFromReference < 0) {
          if (oldestOverdueRaw === null) {
            oldestOverdueRaw = cursor;
            oldestOverdueAdjusted = adjusted;
            oldestOverdueDays = daysFromReference;
          }
          overdueCount++;
        } else if (overdueCount > 0) {
          // Once all overdue instances (< referenceDate) are counted, emit only the single consolidated overdue row
          break;
        } else if (compareIsoDates(adjusted, cutoffDate) <= 0) {
          occurrences.push({
            scheduleId: sch.id,
            name: sch.name,
            type: sch.type,
            rawDueDate: cursor,
            adjustedDueDate: adjusted,
            daysFromReference,
            isOverdue: false,
            overdueCount: 0,
            fixed: sch.fixed,
            autoEnter: sch.autoEnter,
            ...display,
          });
        }
      }
      cursor = advanceScheduleDate(
        cursor,
        sch.occurrence,
        sch.occurrenceMultiplier,
        sch.startDate
      );
    }

    if (overdueCount > 0 && oldestOverdueRaw && oldestOverdueAdjusted) {
      occurrences.push({
        scheduleId: sch.id,
        name: sch.name,
        type: sch.type,
        rawDueDate: oldestOverdueRaw,
        adjustedDueDate: oldestOverdueAdjusted,
        daysFromReference: oldestOverdueDays,
        isOverdue: true,
        overdueCount,
        fixed: sch.fixed,
        autoEnter: sch.autoEnter,
        ...display,
      });
    }
  }

  return occurrences.sort((a, b) => {
    const cmp = compareIsoDates(a.adjustedDueDate, b.adjustedDueDate);
    if (cmp !== 0) return cmp;
    return a.name.localeCompare(b.name);
  });
}

export interface LoanAmortizationBreakdown {
  readonly totalPayment: Rational;
  readonly interestPortion: Rational;
  readonly principalPortion: Rational;
  readonly remainingPrincipal: Rational;
}

/**
 * Computes standard fixed-rate periodic loan payment $P \cdot \frac{r(1+r)^n}{(1+r)^n - 1}$,
 * quantized to the loan currency's smallest fraction.
 */
export function computeLoanPeriodicPayment(
  principalAmount: Rational,
  annualRatePercent: Rational,
  termMonths: number,
  paymentsPerYear: number = 12,
  smallestFraction: number = 100
): Rational {
  const absPrincipal = absRational(principalAmount);
  const periods = Math.max(1, Math.round((termMonths * paymentsPerYear) / 12));
  if (annualRatePercent.num === 0n) {
    return quantizeRational(divRational(absPrincipal, rational(periods, 1)), smallestFraction);
  }

  const p = rationalToApproxNumber(absPrincipal);
  const r = rationalToApproxNumber(annualRatePercent) / 100 / Math.max(1, paymentsPerYear);
  const factor = (1 + r) ** periods;
  const payment = (p * r * factor) / (factor - 1);
  return quantizeRational(parseRational(payment.toFixed(6)), smallestFraction);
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

  const ratePerPeriod = divRational(
    annualRatePercent,
    rational(100 * Math.max(1, Math.trunc(paymentsPerYear)), 1)
  );
  const rawInterest = mulRational(unpaid, ratePerPeriod);
  const interestPortion = quantizeRational(rawInterest, smallestFraction);

  const desiredPayment = absRational(scheduledPeriodicPayment);
  const maxNeededPayment = quantizeRational(
    {
      num: unpaid.num * interestPortion.denom + interestPortion.num * unpaid.denom,
      denom: unpaid.denom * interestPortion.denom,
    },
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
