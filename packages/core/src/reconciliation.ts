// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure statement reconciliation history inspection, LIFO reconciliation deletion
 * attribution (including legacy undated `.kmy` `R` splits), register divider-row
 * interleaving, and reconciled-split modification impact detection.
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
import type { Account, LedgerState, Split } from './entities.js';
import {
  applySplitToShareBalance,
  getLedgerIndex,
  sortTransactionsChronologically,
} from './index-cache.js';
import { ZERO_RATIONAL, eqRational, type Rational } from './rational.js';
import type { RegisterRow } from './register.js';

export const LEGACY_RECONCILED_FILTER_TOKEN = '__legacy__' as const;

export type ReconcileStatementFilterTarget = IsoDate | typeof LEGACY_RECONCILED_FILTER_TOKEN;

export interface AccountReconciliationEntry {
  /** Statement date (`YYYY-MM-DD`), or `null` for orphan legacy `R` splits with no statement date. */
  readonly statementDate: IsoDate | null;
  /** Recorded statement ending balance when present in `account.reconciliationHistory`. */
  readonly endingBalance: Rational | null;
  /** Count of `R` splits on this account attributed to this reconciliation entry. */
  readonly reconciledSplitCount: number;
  /** Provenance of this reconciliation entry. */
  readonly source: 'history' | 'inferred-date' | 'legacy-undated';
  /** Token used to filter `<te-ledger-pane>` to this entry's splits. */
  readonly filterToken: ReconcileStatementFilterTarget;
  /** Exact `${transactionId}:${splitId}` composite keys attributed to this entry. */
  readonly splitKeys: readonly string[];
}

export interface RegisterReconciliationDivider {
  readonly kind: 'reconcile-divider';
  readonly key: string;
  readonly statementDate: IsoDate;
  readonly endingBalance: Rational;
  readonly status?: 'reconciled' | 'in-progress';
  readonly clearedBalance?: Rational;
}

export interface InProgressReconciliationDividerSpec {
  readonly statementDate: IsoDate;
  readonly endingBalance: Rational;
  readonly clearedBalance: Rational;
}

export interface RegisterScheduledRow {
  readonly kind: 'scheduled-due';
  readonly key: string;
  readonly scheduleId: string;
  readonly name: string;
  readonly rawDueDate: IsoDate;
  readonly adjustedDueDate: IsoDate;
  readonly isOverdue: boolean;
  readonly overdueCount: number;
  readonly daysFromReference: number;
  readonly fixed: boolean;
  readonly payeeName: string;
  readonly counterAccountLabel: string;
  readonly memo: string;
  /** Signed amount from the perspective of this account. */
  readonly amount: Rational;
  /** Projected balance after applying this scheduled occurrence. */
  readonly projectedBalance: Rational;
}

export type RegisterDisplayItem =
  RegisterRow | RegisterReconciliationDivider | RegisterScheduledRow;

export function isRegisterReconciliationDivider(
  item: RegisterDisplayItem,
): item is RegisterReconciliationDivider {
  return 'kind' in item && item.kind === 'reconcile-divider';
}

export function isRegisterScheduledRow(item: RegisterDisplayItem): item is RegisterScheduledRow {
  return 'kind' in item && item.kind === 'scheduled-due';
}

export function isRegisterDataRow(item: RegisterDisplayItem): item is RegisterRow {
  return !('kind' in item);
}

interface ReconciledSplitRef {
  readonly transactionId: string;
  readonly postDate: IsoDate;
  readonly split: Split;
  readonly compositeKey: string;
}

function collectAccountReconciledSplits(
  state: LedgerState,
  accountId: string,
): ReconciledSplitRef[] {
  const ordered = sortTransactionsChronologically(Object.values(state.transactions));
  const refs: ReconciledSplitRef[] = [];
  for (const tx of ordered) {
    for (const sp of tx.splits) {
      if (sp.accountId === accountId && sp.reconcileState === 'reconciled') {
        refs.push({
          transactionId: tx.id,
          postDate: tx.postDate,
          split: sp,
          compositeKey: `${tx.id}:${sp.id}`,
        });
      }
    }
  }
  return refs;
}

/**
 * Computes an account's reconciliation history stack ordered **newest-first** (`index 0`
 * is the top of the LIFO stack that `delete-latest-reconciliation` pops).
 *
 * Handles legacy `.kmy` files gracefully:
 * - Undated `R` splits (`!reconcileDate`) with `D_prev < postDate <= D_curr` are attributed
 *   to statement `D_curr`.
 * - Any remaining undated `R` splits (e.g., `postDate > D_latest` or when no dated
 *   `reconciliationHistory` exists) are surfaced in a top-of-stack `'legacy-undated'`
 *   entry so `R` splits are never permanently un-revertable.
 */
export function computeAccountReconciliationEntries(
  state: LedgerState,
  accountId: string,
): AccountReconciliationEntry[] {
  const account = state.accounts[accountId];
  if (!account) return [];

  const recSplits = collectAccountReconciledSplits(state, accountId);
  const historyMap = account.reconciliationHistory ?? {};

  const dateMeta = new Map<
    IsoDate,
    { endingBalance: Rational | null; source: 'history' | 'inferred-date' }
  >();

  for (const [date, bal] of Object.entries(historyMap)) {
    dateMeta.set(date, { endingBalance: bal, source: 'history' });
  }

  for (const ref of recSplits) {
    if (ref.split.reconcileDate && !dateMeta.has(ref.split.reconcileDate)) {
      dateMeta.set(ref.split.reconcileDate, {
        endingBalance: null,
        source: 'inferred-date',
      });
    }
  }

  // Legacy .kmy fallback: account has lastReconciledDate + undated R splits <= lastReconciledDate, but empty KVP
  if (
    dateMeta.size === 0 &&
    account.lastReconciledDate &&
    recSplits.some((r) => !r.split.reconcileDate && r.postDate <= account.lastReconciledDate!)
  ) {
    dateMeta.set(account.lastReconciledDate, {
      endingBalance: null,
      source: 'inferred-date',
    });
  }

  const sortedDates = Array.from(dateMeta.keys()).sort();
  const keysByDate = new Map<IsoDate, string[]>();
  for (const d of sortedDates) {
    keysByDate.set(d, []);
  }
  const orphanLegacyKeys: string[] = [];

  for (const ref of recSplits) {
    if (ref.split.reconcileDate && keysByDate.has(ref.split.reconcileDate)) {
      keysByDate.get(ref.split.reconcileDate)!.push(ref.compositeKey);
      continue;
    }
    // Undated R split: attribute to earliest statement D_i with postDate <= D_i (so D_{i-1} < postDate <= D_i)
    const matchingDate = sortedDates.find((d) => ref.postDate <= d);
    if (matchingDate) {
      keysByDate.get(matchingDate)!.push(ref.compositeKey);
    } else {
      orphanLegacyKeys.push(ref.compositeKey);
    }
  }

  const chronologicalEntries: AccountReconciliationEntry[] = sortedDates.map((d) => {
    const meta = dateMeta.get(d)!;
    const keys = keysByDate.get(d) ?? [];
    return {
      statementDate: d,
      endingBalance: meta.endingBalance,
      reconciledSplitCount: keys.length,
      source: meta.source,
      filterToken: d,
      splitKeys: keys,
    };
  });

  if (orphanLegacyKeys.length > 0) {
    chronologicalEntries.push({
      statementDate: null,
      endingBalance: null,
      reconciledSplitCount: orphanLegacyKeys.length,
      source: 'legacy-undated',
      filterToken: LEGACY_RECONCILED_FILTER_TOKEN,
      splitKeys: orphanLegacyKeys,
    });
  }

  return chronologicalEntries.reverse();
}

function computeInferredReconciledBalanceAsOf(
  state: LedgerState,
  accountId: string,
  stmtDate: IsoDate,
): Rational {
  const entries = getLedgerIndex(state).accountEntries.get(accountId) ?? [];
  let running = ZERO_RATIONAL;
  for (const { transaction: tx, split: sp } of entries) {
    if (tx.postDate > stmtDate) break;
    if (sp.action === 'split-shares') {
      running = applySplitToShareBalance(running, sp);
      continue;
    }
    const isReconciledByStmt =
      (sp.reconcileState === 'reconciled' || sp.reconcileState === 'frozen') &&
      (sp.reconcileDate ? sp.reconcileDate <= stmtDate : tx.postDate <= stmtDate);
    if (isReconciledByStmt) {
      running = applySplitToShareBalance(running, sp);
    }
  }
  return running;
}

/**
 * Interleaves KMyMoney-style statement divider rows (`kind: 'reconcile-divider'`) into
 * an unfiltered chronological account register, supporting both `reconciliationHistory` KVP
 * entries and legacy `.kmy` dated `reconcileDate` statements.
 */
export function interleaveReconciliationDividers(
  state: LedgerState,
  account: Account,
  rows: readonly RegisterRow[],
): readonly RegisterDisplayItem[] {
  const datedEntries = computeAccountReconciliationEntries(state, account.id).filter(
    (e): e is AccountReconciliationEntry & { readonly statementDate: IsoDate } =>
      e.statementDate !== null && isValidIsoDate(e.statementDate),
  );
  if (datedEntries.length === 0) return rows;

  const sortedEntries = [...datedEntries].sort((a, b) =>
    a.statementDate.localeCompare(b.statementDate),
  );

  // Map each statementDate -> row index after which the divider appears (-1 = before first row)
  const dividersAfterIndex = new Map<number, RegisterReconciliationDivider[]>();

  for (const entry of sortedEntries) {
    const stmtDate = entry.statementDate;
    const endingBalance =
      entry.endingBalance ?? computeInferredReconciledBalanceAsOf(state, account.id, stmtDate);
    let insertAfter = -1;

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (r.postDate > stmtDate) break;
      const tx = state.transactions[r.transactionId];
      const sp = tx?.splits.find((s) => s.id === r.splitId);
      const isReconciledByStmt =
        (r.reconcileState === 'reconciled' || r.reconcileState === 'frozen') &&
        (!sp?.reconcileDate || sp.reconcileDate <= stmtDate);
      if (isReconciledByStmt) {
        insertAfter = i;
      }
    }

    // Fallback if all splits on/before stmtDate were un-reconciled or absent: place at date boundary
    if (insertAfter < 0) {
      for (let i = 0; i < rows.length; i++) {
        if (rows[i].postDate <= stmtDate) {
          insertAfter = i;
        } else {
          break;
        }
      }
    }

    const list = dividersAfterIndex.get(insertAfter) ?? [];
    list.push({
      kind: 'reconcile-divider',
      key: `rec-div:${stmtDate}`,
      statementDate: stmtDate,
      endingBalance,
      status: 'reconciled',
    });
    dividersAfterIndex.set(insertAfter, list);
  }

  const out: RegisterDisplayItem[] = [];
  const beforeAll = dividersAfterIndex.get(-1);
  if (beforeAll) {
    out.push(...beforeAll);
  }
  for (let i = 0; i < rows.length; i++) {
    out.push(rows[i]);
    const afterRow = dividersAfterIndex.get(i);
    if (afterRow) {
      out.push(...afterRow);
    }
  }
  return out;
}

/**
 * Interleaves an active in-progress statement cutoff bar (`key: 'rec-div:in-progress'`)
 * right after the last display item whose date is `<= inProgress.statementDate`, preserving
 * chronological register order even while reconciled rows are hidden.
 */
export function interleaveInProgressReconciliationDivider(
  items: readonly RegisterDisplayItem[],
  inProgress: InProgressReconciliationDividerSpec,
): readonly RegisterDisplayItem[] {
  if (!isValidIsoDate(inProgress.statementDate)) return items;

  let insertAfter = -1;
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (isRegisterScheduledRow(item)) {
      break;
    }
    const itemDate = isRegisterDataRow(item) ? item.postDate : item.statementDate;
    if (itemDate <= inProgress.statementDate) {
      insertAfter = i;
    } else {
      break;
    }
  }

  const divider: RegisterReconciliationDivider = {
    kind: 'reconcile-divider',
    key: 'rec-div:in-progress',
    statementDate: inProgress.statementDate,
    endingBalance: inProgress.endingBalance,
    status: 'in-progress',
    clearedBalance: inProgress.clearedBalance,
  };

  const out: RegisterDisplayItem[] = [];
  if (insertAfter < 0) {
    out.push(divider, ...items);
    return out;
  }
  for (let i = 0; i < items.length; i++) {
    out.push(items[i]);
    if (i === insertAfter) {
      out.push(divider);
    }
  }
  return out;
}

export interface ProposedTransactionForReconcileCheck {
  readonly postDate: IsoDate;
  readonly splits: ReadonlyArray<{
    readonly id?: string;
    readonly accountId: string;
    readonly value: Rational;
    readonly shares: Rational;
  }>;
}

/**
 * Returns a human-readable confirmation warning if deleting or editing `existingTransactionId`
 * would delete or alter the `postDate`, `accountId`, `shares`, or `value` of any split
 * currently marked `'reconciled'` (`R`). Returns `null` when safe (no `R` splits impacted).
 */
export function detectReconciledSplitImpact(
  state: LedgerState,
  existingTransactionId: string,
  proposed: ProposedTransactionForReconcileCheck | null,
): string | null {
  const existingTx = state.transactions[existingTransactionId];
  if (!existingTx) return null;

  const reconciledSplits = existingTx.splits.filter((s) => s.reconcileState === 'reconciled');
  if (reconciledSplits.length === 0) return null;

  const describeSplitAccount = (sp: Split): string => {
    const name = state.accounts[sp.accountId]?.name ?? sp.accountId;
    return sp.reconcileDate ? `"${name}" (reconciled ${sp.reconcileDate})` : `"${name}"`;
  };

  if (proposed === null) {
    const affected = reconciledSplits.map(describeSplitAccount).join(', ');
    return `This transaction has a Reconciled (R) split in ${affected}. Deleting it will change a previously reconciled statement balance. Delete anyway?`;
  }

  const remainingProposed = [...proposed.splits];
  const impactedLabels: string[] = [];

  for (const recSp of reconciledSplits) {
    let matchIdx = recSp.id ? remainingProposed.findIndex((p) => p.id === recSp.id) : -1;
    if (matchIdx < 0) {
      matchIdx = remainingProposed.findIndex((p) => p.accountId === recSp.accountId);
    }

    if (matchIdx < 0) {
      impactedLabels.push(describeSplitAccount(recSp));
      continue;
    }

    const matched = remainingProposed.splice(matchIdx, 1)[0];
    const dateChanged = proposed.postDate !== existingTx.postDate;
    const accountChanged = matched.accountId !== recSp.accountId;
    const amountChanged =
      !eqRational(matched.shares, recSp.shares) || !eqRational(matched.value, recSp.value);

    if (dateChanged || accountChanged || amountChanged) {
      impactedLabels.push(describeSplitAccount(recSp));
    }
  }

  if (impactedLabels.length === 0) {
    return null;
  }

  return `This edit changes the date, account, or amount of a Reconciled (R) split in ${impactedLabels.join(', ')}, which may throw off a previously reconciled statement balance. Save changes anyway?`;
}

function inferStatementStepMonths(prevDate: IsoDate | undefined, lastDate: IsoDate): number {
  if (!prevDate) return 1;
  const prevParts = parseIsoDateParts(prevDate);
  const lastParts = parseIsoDateParts(lastDate);
  if (!prevParts || !lastParts) return 1;
  const monthDelta = (lastParts.year - prevParts.year) * 12 + (lastParts.month - prevParts.month);
  const gapDays = daysBetweenIso(prevDate, lastDate);
  if (monthDelta === 2 && gapDays >= 55 && gapDays <= 66) return 2;
  if (monthDelta === 3 && gapDays >= 80 && gapDays <= 100) return 3;
  if (monthDelta === 6 && gapDays >= 175 && gapDays <= 190) return 6;
  if (monthDelta === 12 && gapDays >= 350 && gapDays <= 380) return 12;
  return 1;
}

/**
 * Predicts the next statement closing date for `accountId` from its prior reconciliation
 * history (`reconciliationHistory`, reconciled split dates, and `lastReconciledDate`),
 * preserving month-end anchoring (e.g. `2026-02-28` -> `2026-03-31` -> `2026-04-30`),
 * fixed mid-month or clamped cycle days (e.g. `2026-01-30` -> `2026-02-28` -> `2026-03-30`),
 * and multi-month statement cadences (bi-monthly, quarterly, semi-annual, annual).
 *
 * Falls back to `referenceDate` when the account has never been reconciled.
 */
export function predictNextStatementDate(
  state: LedgerState,
  accountId: string,
  referenceDate: IsoDate,
): IsoDate {
  const account = state.accounts[accountId];
  if (!account) return referenceDate;

  const datedSet = new Set<IsoDate>();
  for (const entry of computeAccountReconciliationEntries(state, accountId)) {
    if (entry.statementDate && isValidIsoDate(entry.statementDate)) {
      datedSet.add(entry.statementDate);
    }
  }
  if (account.lastReconciledDate && isValidIsoDate(account.lastReconciledDate)) {
    datedSet.add(account.lastReconciledDate);
  }

  if (datedSet.size === 0) {
    return referenceDate;
  }

  const sortedDates = Array.from(datedSet).sort();
  const lastDate = sortedDates[sortedDates.length - 1]!;
  const prevDate = sortedDates.length >= 2 ? sortedDates[sortedDates.length - 2] : undefined;

  const lastParts = parseIsoDateParts(lastDate);
  if (!lastParts) return referenceDate;

  const stepMonths = inferStatementStepMonths(prevDate, lastDate);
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
  const candidate = isMonthEndCycle
    ? endOfMonthIso(nextMonthFirst)
    : addMonthsIso(startOfMonthIso(lastDate), stepMonths, anchorDay);

  if (account.lastReconciledDate && candidate <= account.lastReconciledDate) {
    return addDaysIso(account.lastReconciledDate, 1);
  }
  return candidate;
}
