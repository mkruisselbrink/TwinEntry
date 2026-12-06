// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure reconciliation cadence & overdue-status evaluation for accounts.
 *
 * Detects accounts that have been reconciled regularly in the past (`>= 2` distinct
 * statement dates) and are now past their expected next statement closing date plus
 * a statement-delivery grace window, while avoiding false-positive nagging on closed,
 * investment, dormant, or never/once-reconciled accounts.
 */

import {
  addDaysIso,
  addMonthsIso,
  daysBetweenIso,
  endOfMonthIso,
  isValidIsoDate,
  parseIsoDateParts,
  startOfMonthIso,
  type IsoDate,
} from './calendar.js';
import {
  isCategoryAccountType,
  isStandardRootAccountId,
  type Account,
  type LedgerState,
} from './entities.js';

/** Classification of an account's reconciliation cadence and due state. */
export type ReconciliationDueKind =
  'not-applicable' | 'in-progress' | 'no-cadence' | 'current' | 'overdue';

/** Computed reconciliation cadence, overdue metrics, and activity summary for one account. */
export interface AccountReconciliationStatus {
  readonly accountId: string;
  readonly kind: ReconciliationDueKind;
  readonly lastReconciledDate?: IsoDate;
  readonly expectedNextDate?: IsoDate;
  readonly typicalIntervalMonths?: number;
  readonly typicalIntervalDays?: number;
  readonly historyCount: number;
  readonly daysOverdue: number;
  readonly unreconciledCount: number;
}

/** Optional thresholds and active-draft context for reconciliation status evaluation. */
export interface ReconciliationStatusOptions {
  /**
   * Statement-delivery grace period in days after `expectedNextDate` before flagging
   * as `overdue`. Defaults to `5`.
   */
  readonly graceDays?: number;
  /**
   * Minimum distinct historical statement dates required to establish a recurring
   * cadence. Defaults to `2`.
   */
  readonly minHistoryCount?: number;
  /**
   * When `true` (default), accounts with zero non-reconciled transactions posted on
   * or before `referenceDate` are reported as `current` rather than `overdue`.
   */
  readonly requireUnreconciledActivity?: boolean;
  /**
   * Account IDs that currently have an active in-progress reconciliation session.
   */
  readonly inProgressAccountIds?: ReadonlySet<string>;
}

const DEFAULT_GRACE_DAYS = 5;
const DEFAULT_MIN_HISTORY_COUNT = 2;
const MIN_CUSTOM_CADENCE_DAYS = 7;

/** Returns `true` for active non-root asset/liability accounts that support statement reconciliation. */
export function isReconcilableAccount(account: Account): boolean {
  if (account.closed || isStandardRootAccountId(account.id)) {
    return false;
  }
  return (
    !isCategoryAccountType(account.type) &&
    account.type !== 'investment' &&
    account.type !== 'stock' &&
    account.type !== 'equity'
  );
}

/**
 * Matches a consecutive statement-date pair against standard monthly/multi-month
 * cadences (`1`, `2`, `3`, `6`, or `12` months), returning `null` for non-standard gaps.
 */
export function matchStandardStepMonths(
  prevDate: IsoDate,
  lastDate: IsoDate,
  gapDays: number,
): number | null {
  const prevParts = parseIsoDateParts(prevDate);
  const lastParts = parseIsoDateParts(lastDate);
  if (!prevParts || !lastParts) return null;
  const monthDelta = (lastParts.year - prevParts.year) * 12 + (lastParts.month - prevParts.month);
  if (monthDelta === 1 && gapDays >= 25 && gapDays <= 35) return 1;
  if (monthDelta === 2 && gapDays >= 55 && gapDays <= 66) return 2;
  if (monthDelta === 3 && gapDays >= 80 && gapDays <= 100) return 3;
  if (monthDelta === 6 && gapDays >= 175 && gapDays <= 190) return 6;
  if (monthDelta === 12 && gapDays >= 350 && gapDays <= 380) return 12;
  return null;
}

/**
 * Projects the next statement closing date `stepMonths` after `lastDate`, preserving
 * month-end anchoring vs. clamped mid-month cycle days (e.g., 30th -> Feb 28 -> Mar 30).
 */
export function projectNextMonthlyDate(
  prevDate: IsoDate | undefined,
  lastDate: IsoDate,
  stepMonths: number,
): IsoDate {
  const lastParts = parseIsoDateParts(lastDate);
  if (!lastParts) return lastDate;

  const lastIsMonthEnd = lastDate === endOfMonthIso(lastDate);
  const prevParts = prevDate ? parseIsoDateParts(prevDate) : null;
  const prevIsMonthEnd = prevDate ? prevDate === endOfMonthIso(prevDate) : false;

  let isMonthEndCycle = lastIsMonthEnd;
  let anchorDay = lastParts.day;
  if (lastIsMonthEnd && prevParts && !prevIsMonthEnd && prevParts.day >= lastParts.day) {
    isMonthEndCycle = false;
    anchorDay = prevParts.day;
  }

  const nextMonthFirst = addMonthsIso(startOfMonthIso(lastDate), stepMonths, 1);
  return isMonthEndCycle
    ? endOfMonthIso(nextMonthFirst)
    : addMonthsIso(startOfMonthIso(lastDate), stepMonths, anchorDay);
}

interface AccountScanAccumulator {
  readonly reconciledDates: Set<IsoDate>;
  unreconciledCount: number;
}

function evaluateAccountStatus(
  account: Account,
  referenceDate: IsoDate,
  scan: AccountScanAccumulator | undefined,
  options: ReconciliationStatusOptions | undefined,
): AccountReconciliationStatus {
  const graceDays = Math.max(0, options?.graceDays ?? DEFAULT_GRACE_DAYS);
  const minHistoryCount = Math.max(2, options?.minHistoryCount ?? DEFAULT_MIN_HISTORY_COUNT);
  const requireActivity = options?.requireUnreconciledActivity ?? true;
  const isInProgress = options?.inProgressAccountIds?.has(account.id) ?? false;
  const unreconciledCount = scan?.unreconciledCount ?? 0;

  if (!isReconcilableAccount(account)) {
    return {
      accountId: account.id,
      kind: 'not-applicable',
      lastReconciledDate:
        account.lastReconciledDate && isValidIsoDate(account.lastReconciledDate)
          ? account.lastReconciledDate
          : undefined,
      historyCount: 0,
      daysOverdue: 0,
      unreconciledCount,
    };
  }

  const datedSet = new Set<IsoDate>();
  if (scan) {
    for (const d of scan.reconciledDates) {
      datedSet.add(d);
    }
  }
  if (account.reconciliationHistory) {
    for (const d of Object.keys(account.reconciliationHistory)) {
      if (isValidIsoDate(d)) {
        datedSet.add(d);
      }
    }
  }
  if (account.lastReconciledDate && isValidIsoDate(account.lastReconciledDate)) {
    datedSet.add(account.lastReconciledDate);
  }

  const sortedDates = Array.from(datedSet).sort();
  const historyCount = sortedDates.length;
  const lastReconciledDate = historyCount > 0 ? sortedDates[historyCount - 1] : undefined;

  if (historyCount < minHistoryCount || !lastReconciledDate) {
    return {
      accountId: account.id,
      kind: isInProgress ? 'in-progress' : 'no-cadence',
      lastReconciledDate,
      historyCount,
      daysOverdue: 0,
      unreconciledCount,
    };
  }

  // Examine up to the 3 most recent consecutive intervals to infer a stable cadence.
  const recentDates = sortedDates.slice(-4);
  const gapDaysList: number[] = [];
  const matchedMonthSteps: number[] = [];
  for (let i = 1; i < recentDates.length; i += 1) {
    const prev = recentDates[i - 1]!;
    const curr = recentDates[i]!;
    const gap = daysBetweenIso(prev, curr);
    if (gap <= 0) continue;
    gapDaysList.push(gap);
    const step = matchStandardStepMonths(prev, curr, gap);
    if (step !== null) {
      matchedMonthSteps.push(step);
    }
  }

  if (gapDaysList.length === 0) {
    return {
      accountId: account.id,
      kind: isInProgress ? 'in-progress' : 'no-cadence',
      lastReconciledDate,
      historyCount,
      daysOverdue: 0,
      unreconciledCount,
    };
  }

  const sortedGaps = [...gapDaysList].sort((a, b) => a - b);
  const medianGapDays = sortedGaps[Math.floor(sortedGaps.length / 2)]!;

  let typicalIntervalMonths: number | undefined;
  let expectedNextDate: IsoDate;

  if (matchedMonthSteps.length >= Math.ceil(gapDaysList.length / 2)) {
    const sortedSteps = [...matchedMonthSteps].sort((a, b) => a - b);
    typicalIntervalMonths = sortedSteps[Math.floor(sortedSteps.length / 2)]!;
    const prevDate = recentDates[recentDates.length - 2];
    expectedNextDate = projectNextMonthlyDate(prevDate, lastReconciledDate, typicalIntervalMonths);
  } else {
    if (medianGapDays < MIN_CUSTOM_CADENCE_DAYS) {
      return {
        accountId: account.id,
        kind: isInProgress ? 'in-progress' : 'no-cadence',
        lastReconciledDate,
        historyCount,
        daysOverdue: 0,
        unreconciledCount,
      };
    }
    expectedNextDate = addDaysIso(lastReconciledDate, medianGapDays);
  }

  const daysPastExpected = isValidIsoDate(referenceDate)
    ? daysBetweenIso(expectedNextDate, referenceDate)
    : 0;
  const daysOverdue = daysPastExpected > 0 ? daysPastExpected : 0;

  if (isInProgress) {
    return {
      accountId: account.id,
      kind: 'in-progress',
      lastReconciledDate,
      expectedNextDate,
      typicalIntervalMonths,
      typicalIntervalDays: medianGapDays,
      historyCount,
      daysOverdue,
      unreconciledCount,
    };
  }

  const isOverdue = daysPastExpected > graceDays && (!requireActivity || unreconciledCount > 0);

  return {
    accountId: account.id,
    kind: isOverdue ? 'overdue' : 'current',
    lastReconciledDate,
    expectedNextDate,
    typicalIntervalMonths,
    typicalIntervalDays: medianGapDays,
    historyCount,
    daysOverdue,
    unreconciledCount,
  };
}

/**
 * Computes reconciliation cadence & overdue status for every account in `state`
 * in a single pass over `state.transactions`.
 */
export function computeAllAccountReconciliationStatuses(
  state: LedgerState,
  referenceDate: IsoDate,
  options?: ReconciliationStatusOptions,
): Readonly<Record<string, AccountReconciliationStatus>> {
  const scans = new Map<string, AccountScanAccumulator>();
  const hasValidRef = isValidIsoDate(referenceDate);

  for (const tx of Object.values(state.transactions)) {
    const isPostedOnOrBeforeRef = !hasValidRef || tx.postDate <= referenceDate;
    for (const sp of tx.splits) {
      let acc = scans.get(sp.accountId);
      if (!acc) {
        acc = { reconciledDates: new Set<IsoDate>(), unreconciledCount: 0 };
        scans.set(sp.accountId, acc);
      }
      if (sp.reconcileState === 'reconciled' || sp.reconcileState === 'frozen') {
        if (sp.reconcileDate && isValidIsoDate(sp.reconcileDate)) {
          acc.reconciledDates.add(sp.reconcileDate);
        }
      } else if (isPostedOnOrBeforeRef) {
        acc.unreconciledCount += 1;
      }
    }
  }

  const result: Record<string, AccountReconciliationStatus> = {};
  for (const account of Object.values(state.accounts)) {
    result[account.id] = evaluateAccountStatus(
      account,
      referenceDate,
      scans.get(account.id),
      options,
    );
  }
  return result;
}

/**
 * Computes reconciliation cadence & overdue status for a single account.
 */
export function computeAccountReconciliationStatus(
  state: LedgerState,
  accountId: string,
  referenceDate: IsoDate,
  options?: ReconciliationStatusOptions,
): AccountReconciliationStatus | null {
  const account = state.accounts[accountId];
  if (!account) return null;

  const scan: AccountScanAccumulator = {
    reconciledDates: new Set<IsoDate>(),
    unreconciledCount: 0,
  };
  const hasValidRef = isValidIsoDate(referenceDate);

  for (const tx of Object.values(state.transactions)) {
    const isPostedOnOrBeforeRef = !hasValidRef || tx.postDate <= referenceDate;
    for (const sp of tx.splits) {
      if (sp.accountId !== accountId) continue;
      if (sp.reconcileState === 'reconciled' || sp.reconcileState === 'frozen') {
        if (sp.reconcileDate && isValidIsoDate(sp.reconcileDate)) {
          scan.reconciledDates.add(sp.reconcileDate);
        }
      } else if (isPostedOnOrBeforeRef) {
        scan.unreconciledCount += 1;
      }
    }
  }

  return evaluateAccountStatus(account, referenceDate, scan, options);
}

function formatCadencePhrase(status: AccountReconciliationStatus): string | null {
  if (status.typicalIntervalMonths === 1) return 'monthly';
  if (status.typicalIntervalMonths === 2) return 'every 2 mo';
  if (status.typicalIntervalMonths === 3) return 'quarterly';
  if (status.typicalIntervalMonths === 6) return 'every 6 mo';
  if (status.typicalIntervalMonths === 12) return 'annually';
  if (status.typicalIntervalDays !== undefined) {
    return `every ~${status.typicalIntervalDays} days`;
  }
  return null;
}

/**
 * Formats a concise human-readable tooltip explaining an account's reconciliation status.
 */
export function formatReconciliationStatusTooltip(status: AccountReconciliationStatus): string {
  if (status.kind === 'in-progress') {
    return status.lastReconciledDate
      ? `Reconciliation in progress · last reconciled ${status.lastReconciledDate}`
      : 'Reconciliation in progress';
  }
  if (status.kind === 'overdue') {
    const parts: string[] = [];
    if (status.lastReconciledDate) {
      parts.push(`Last reconciled ${status.lastReconciledDate}`);
    }
    const cadence = formatCadencePhrase(status);
    if (cadence) {
      parts.push(`usually ${cadence}`);
    }
    if (status.expectedNextDate) {
      const overdueSuffix =
        status.daysOverdue > 0
          ? ` (${status.daysOverdue} ${status.daysOverdue === 1 ? 'day' : 'days'} overdue)`
          : '';
      parts.push(`expected ~${status.expectedNextDate}${overdueSuffix}`);
    }
    return parts.join(' · ');
  }
  if (status.lastReconciledDate) {
    return `Last reconciled ${status.lastReconciledDate}`;
  }
  return 'Never reconciled';
}
