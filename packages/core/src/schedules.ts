// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * KMyMoney schedule recurrence rules (`advanceScheduleDate`, `adjustForWeekend`,
 * `isScheduleFinished`, `computeNextScheduleDueDate`) and upcoming/consolidated-overdue
 * occurrence projection (`getUpcomingScheduleOccurrences`).
 */

import {
  addDaysIso,
  addMonthsIso,
  compareIsoDates,
  dayOfWeekIso,
  daysBetweenIso,
  daysInMonth,
  formatIsoDateParts,
  parseIsoDateParts,
  type IsoDate,
} from './calendar.js';
import {
  isCategoryAccountType,
  isPaymentAccountType,
  type Account,
  type LedgerState,
  type ScheduleFrequency,
  type ScheduleType,
  type ScheduledTransaction,
  type WeekendOption,
} from './entities.js';
import { buildLoanPaymentSplits, isKmyAutoCalcSentinel } from './loans.js';
import {
  ZERO_RATIONAL,
  absRational,
  addRational,
  negRational,
  type Rational,
} from './rational.js';
import {
  isRegisterDataRow,
  type RegisterDisplayItem,
  type RegisterScheduledRow,
} from './reconciliation.js';

export function adjustForWeekend(iso: IsoDate, weekendOption: WeekendOption): IsoDate {
  if (weekendOption === 'move-nothing') return iso;
  const dow = dayOfWeekIso(iso);
  if (dow === 6) {
    return addDaysIso(iso, weekendOption === 'move-before' ? -1 : 2);
  }
  if (dow === 0) {
    return addDaysIso(iso, weekendOption === 'move-before' ? -2 : 1);
  }
  return iso;
}

function stepSingleHalfMonth(
  currentIso: IsoDate,
  anchorDay: number | undefined,
  lastDayInMonth: boolean
): IsoDate {
  const p = parseIsoDateParts(currentIso);
  if (!p) throw new RangeError(`Invalid ISO date: "${currentIso}"`);

  const maxDayThisMonth = daysInMonth(p.year, p.month);
  const firstHalfAnchor =
    anchorDay !== undefined
      ? anchorDay <= 15
        ? anchorDay
        : Math.min(15, Math.max(1, anchorDay - 15))
      : undefined;

  if (p.day <= 15) {
    if (p.day === 15 && lastDayInMonth) {
      return formatIsoDateParts({ year: p.year, month: p.month, day: maxDayThisMonth });
    }
    const secondHalfTarget =
      anchorDay !== undefined && anchorDay > 15 ? anchorDay : p.day + 15;
    return formatIsoDateParts({
      year: p.year,
      month: p.month,
      day: Math.min(secondHalfTarget, maxDayThisMonth),
    });
  }

  const nextMonthTargetDay =
    firstHalfAnchor ??
    (lastDayInMonth ? 15 : Math.min(15, Math.max(1, p.day - 15)));
  return addMonthsIso(currentIso, 1, nextMonthTargetDay);
}

export function advanceScheduleDate(
  currentIso: IsoDate,
  occurrence: ScheduleFrequency,
  multiplier: number = 1,
  anchorDateIso?: IsoDate,
  lastDayInMonth: boolean = false
): IsoDate | null {
  const mult = Math.max(1, Math.trunc(multiplier));
  const anchorParts = anchorDateIso
    ? parseIsoDateParts(anchorDateIso)
    : parseIsoDateParts(currentIso);
  const anchorDay = lastDayInMonth ? 31 : anchorParts?.day;

  switch (occurrence) {
    case 'once':
      return null;
    case 'daily':
      return addDaysIso(currentIso, 1 * mult);
    case 'weekly':
      return addDaysIso(currentIso, 7 * mult);
    case 'every-other-week':
      return addDaysIso(currentIso, 14 * mult);
    case 'every-three-weeks':
      return addDaysIso(currentIso, 21 * mult);
    case 'every-thirty-days':
      return addDaysIso(currentIso, 30 * mult);
    case 'every-four-weeks':
      return addDaysIso(currentIso, 28 * mult);
    case 'every-eight-weeks':
      return addDaysIso(currentIso, 56 * mult);
    case 'every-half-month': {
      let cursor = currentIso;
      for (let i = 0; i < mult; i++) {
        cursor = stepSingleHalfMonth(cursor, anchorParts?.day, lastDayInMonth);
      }
      return cursor;
    }
    case 'monthly':
      return addMonthsIso(currentIso, 1 * mult, anchorDay);
    case 'every-two-months':
      return addMonthsIso(currentIso, 2 * mult, anchorDay);
    case 'every-three-months':
      return addMonthsIso(currentIso, 3 * mult, anchorDay);
    case 'every-four-months':
      return addMonthsIso(currentIso, 4 * mult, anchorDay);
    case 'twice-yearly':
      return addMonthsIso(currentIso, 6 * mult, anchorDay);
    case 'yearly':
      return addMonthsIso(currentIso, 12 * mult, anchorDay);
    case 'every-other-year':
      return addMonthsIso(currentIso, 24 * mult, anchorDay);
  }
}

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
      return acct ? isPaymentAccountType(acct.type) : false;
    }) ??
    splits.find((sp) => {
      const acct = state.accounts[sp.accountId];
      return acct ? !isCategoryAccountType(acct.type) : true;
    }) ??
    splits[0];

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

  let amount = nonCategorySplit?.shares ?? ZERO_RATIONAL;
  if (isKmyAutoCalcSentinel(amount)) {
    const loanSp = splits.find((sp) => {
      const acct = state.accounts[sp.accountId];
      return acct?.type === 'loan' || acct?.type === 'asset-loan';
    });
    const loanAcct = loanSp ? state.accounts[loanSp.accountId] : undefined;
    const kvpPmt = loanAcct?.loan?.periodicPayment;
    if (kvpPmt && !isKmyAutoCalcSentinel(kvpPmt)) {
      amount =
        loanAcct?.type === 'asset-loan'
          ? absRational(kvpPmt)
          : negRational(absRational(kvpPmt));
    } else {
      amount = ZERO_RATIONAL;
    }
  }

  return {
    primaryAccountId,
    counterAccountLabel,
    payeeId,
    payeeName,
    amount,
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
    schedule.startDate,
    Boolean(schedule.lastDayInMonth)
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
  // Extend raw due-date scan by 3 days so weekend `move-before` occurrences whose raw date
  // falls on Saturday/Sunday just past `cutoffDate` (adjusting back to Friday <= cutoffDate) are included.
  const rawScanLimit = addDaysIso(cutoffDate, 3);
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

    while (cursor && compareIsoDates(cursor, rawScanLimit) <= 0 && safety++ < 2000) {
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
        sch.startDate,
        Boolean(sch.lastDayInMonth)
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

export interface ScheduledCalendarOccurrence {
  readonly scheduleId: string;
  readonly name: string;
  readonly type: ScheduleType;
  readonly rawDueDate: IsoDate;
  readonly adjustedDueDate: IsoDate;
  readonly isOverdue: boolean;
  readonly fixed: boolean;
  readonly autoEnter: boolean;
  readonly primaryAccountId: string;
  readonly counterAccountLabel: string;
  readonly payeeId: string;
  readonly payeeName: string;
  readonly amount: Rational;
  readonly currencyId: string;
  /** Account IDs touched by any split in this schedule's template transaction. */
  readonly touchedAccountIds: readonly string[];
}

/**
 * Returns every unrecorded occurrence across all active schedules whose adjusted due date
 * falls within `[startDate, endDate]` (inclusive), sorted chronologically.
 */
export function getScheduleOccurrencesInRange(
  state: LedgerState,
  startDate: IsoDate,
  endDate: IsoDate,
  referenceDate?: IsoDate
): ScheduledCalendarOccurrence[] {
  const ref = referenceDate ?? startDate;
  const rawScanLimit = addDaysIso(endDate, 3);
  const out: ScheduledCalendarOccurrence[] = [];

  for (const sch of Object.values(state.schedules)) {
    if (isScheduleFinished(sch)) continue;

    const display = extractSchedulePrimaryDisplay(state, sch);
    const touchedAccountIds = Array.from(
      new Set(sch.templateTransaction.splits.map((sp) => sp.accountId))
    );
    let cursor: IsoDate | null = sch.nextDueDate;
    let safety = 0;

    while (cursor && compareIsoDates(cursor, rawScanLimit) <= 0 && safety++ < 2000) {
      if (sch.endDate && compareIsoDates(cursor, sch.endDate) > 0) break;

      if (!sch.recordedDates.includes(cursor)) {
        const adjusted = adjustForWeekend(cursor, sch.weekendOption);
        if (
          compareIsoDates(adjusted, startDate) >= 0 &&
          compareIsoDates(adjusted, endDate) <= 0
        ) {
          out.push({
            scheduleId: sch.id,
            name: sch.name,
            type: sch.type,
            rawDueDate: cursor,
            adjustedDueDate: adjusted,
            isOverdue: compareIsoDates(adjusted, ref) < 0,
            fixed: sch.fixed,
            autoEnter: sch.autoEnter,
            ...display,
            touchedAccountIds,
          });
        }
      }

      cursor = advanceScheduleDate(
        cursor,
        sch.occurrence,
        sch.occurrenceMultiplier,
        sch.startDate,
        Boolean(sch.lastDayInMonth)
      );
    }
  }

  return out.sort((a, b) => {
    const cmp = compareIsoDates(a.adjustedDueDate, b.adjustedDueDate);
    if (cmp !== 0) return cmp;
    return a.name.localeCompare(b.name);
  });
}

/**
 * Returns every overdue (adjustedDueDate <= referenceDate) unrecorded occurrence for schedules
 * flagged `autoEnter === true`, ordered chronologically so they can be batch-entered on user action.
 */
export function getOverdueAutoEnterOccurrences(
  state: LedgerState,
  referenceDate: IsoDate,
  maxPerSchedule: number = 120
): ScheduledCalendarOccurrence[] {
  const rawScanLimit = addDaysIso(referenceDate, 3);
  const out: ScheduledCalendarOccurrence[] = [];

  for (const sch of Object.values(state.schedules)) {
    if (!sch.autoEnter || isScheduleFinished(sch)) continue;

    const display = extractSchedulePrimaryDisplay(state, sch);
    const touchedAccountIds = Array.from(
      new Set(sch.templateTransaction.splits.map((sp) => sp.accountId))
    );
    let cursor: IsoDate | null = sch.nextDueDate;
    let count = 0;
    let safety = 0;

    while (
      cursor &&
      compareIsoDates(cursor, rawScanLimit) <= 0 &&
      count < maxPerSchedule &&
      safety++ < 2000
    ) {
      if (sch.endDate && compareIsoDates(cursor, sch.endDate) > 0) break;

      if (!sch.recordedDates.includes(cursor)) {
        const adjusted = adjustForWeekend(cursor, sch.weekendOption);
        if (compareIsoDates(adjusted, referenceDate) <= 0) {
          out.push({
            scheduleId: sch.id,
            name: sch.name,
            type: sch.type,
            rawDueDate: cursor,
            adjustedDueDate: adjusted,
            isOverdue: compareIsoDates(adjusted, referenceDate) < 0,
            fixed: sch.fixed,
            autoEnter: true,
            ...display,
            touchedAccountIds,
          });
          count++;
        }
      }

      cursor = advanceScheduleDate(
        cursor,
        sch.occurrence,
        sch.occurrenceMultiplier,
        sch.startDate,
        Boolean(sch.lastDayInMonth)
      );
    }
  }

  return out.sort((a, b) => {
    const cmp = compareIsoDates(a.adjustedDueDate, b.adjustedDueDate);
    if (cmp !== 0) return cmp;
    return a.name.localeCompare(b.name);
  });
}

/**
 * Appends KMyMoney-style inline overdue and due-today scheduled transaction rows
 * (`kind: 'scheduled-due'`) touching `account.id` at the bottom of a register's
 * display list, with exact projected running balances.
 */
export function appendDueScheduledRowsToRegister(
  state: LedgerState,
  account: Account,
  items: readonly RegisterDisplayItem[],
  referenceDate: IsoDate
): RegisterDisplayItem[] {
  if (!referenceDate) return [...items];

  const dueOccurrences = getUpcomingScheduleOccurrences(state, referenceDate, 0);
  const matching: Array<{
    readonly occ: UpcomingScheduleOccurrence;
    readonly sch: ScheduledTransaction;
    readonly amount: Rational;
    readonly counterLabel: string;
    readonly memo: string;
  }> = [];

  for (const occ of dueOccurrences) {
    const sch = state.schedules[occ.scheduleId];
    if (!sch) continue;

    const tmplSplits = sch.templateTransaction.splits;
    if (!tmplSplits.some((sp) => sp.accountId === account.id)) continue;

    const hasAutoCalc = tmplSplits.some(
      (sp) => isKmyAutoCalcSentinel(sp.value) || isKmyAutoCalcSentinel(sp.shares)
    );
    const effectiveSplits =
      sch.type === 'loan-payment' || hasAutoCalc
        ? (buildLoanPaymentSplits(state, sch, occ.adjustedDueDate) ?? tmplSplits)
        : tmplSplits;

    const acctSplits = effectiveSplits.filter((sp) => sp.accountId === account.id);
    if (acctSplits.length === 0) continue;

    let amount = ZERO_RATIONAL;
    for (const sp of acctSplits) {
      if (!isKmyAutoCalcSentinel(sp.shares)) {
        amount = addRational(amount, sp.shares);
      }
    }

    const counterSplits = effectiveSplits.filter((sp) => sp.accountId !== account.id);
    const counterLabel =
      counterSplits.length > 1
        ? `Split (${counterSplits.length} items)`
        : counterSplits[0]
          ? (state.accounts[counterSplits[0].accountId]?.name ?? counterSplits[0].accountId)
          : occ.counterAccountLabel;

    matching.push({
      occ,
      sch,
      amount,
      counterLabel,
      memo: sch.templateTransaction.memo ?? acctSplits[0]?.memo ?? '',
    });
  }

  if (matching.length === 0) return [...items];

  matching.sort(
    (a, b) =>
      compareIsoDates(a.occ.adjustedDueDate, b.occ.adjustedDueDate) ||
      a.occ.name.localeCompare(b.occ.name)
  );

  let running = ZERO_RATIONAL;
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (isRegisterDataRow(it)) {
      running = it.runningBalance;
      break;
    }
  }

  const appended: RegisterScheduledRow[] = matching.map((m) => {
    running = addRational(running, m.amount);
    return {
      kind: 'scheduled-due',
      key: `sched:${m.occ.scheduleId}:${m.occ.rawDueDate}`,
      scheduleId: m.occ.scheduleId,
      name: m.occ.name,
      rawDueDate: m.occ.rawDueDate,
      adjustedDueDate: m.occ.adjustedDueDate,
      isOverdue: m.occ.isOverdue,
      overdueCount: m.occ.overdueCount,
      daysFromReference: m.occ.daysFromReference,
      fixed: m.occ.fixed,
      payeeName: m.occ.payeeName,
      counterAccountLabel: m.counterLabel,
      memo: m.memo,
      amount: m.amount,
      projectedBalance: running,
    };
  });

  return [...items, ...appended];
}
