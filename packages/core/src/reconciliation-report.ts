// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure historical Statement Reconciliation Report generator (`computeReconciliationReport`).
 *
 * Reconstructs any completed statement (`statementDate`) for an account—even after
 * newer statements have been reconciled—proving:
 * - `statementBeginningBalance + netClearedChange === computedClearedBalance`
 * - `computedClearedBalance + totalUncleared === registerEndingBalance` (as of `statementDate`),
 * and flagging any discrepancy if a historical `R` split was subsequently edited or deleted.
 */

import { computeAccountBalances } from './balances.js';
import type { IsoDate } from './calendar.js';
import type { LedgerState } from './entities.js';
import {
  ZERO_RATIONAL,
  addRational,
  isNegativeRational,
  subRational,
  type Rational,
} from './rational.js';
import { computeAccountReconciliationEntries } from './reconciliation.js';
import { computeAccountRegisterRows } from './register.js';

export interface ReconciliationReportLineItem {
  readonly transactionId: string;
  readonly splitId: string;
  readonly postDate: IsoDate;
  readonly number: string;
  readonly payeeName: string;
  readonly categoryOrTransferLabel: string;
  readonly memo: string;
  /** Signed split amount in the account's native commodity (`< 0` outflow/charge, `>= 0` inflow/deposit). */
  readonly amount: Rational;
  /** For items that were uncleared as of `statementDate` and reconciled on a later statement, that later statement date. */
  readonly laterReconciledDate?: IsoDate;
}

export interface ReconciliationStatementReport {
  readonly accountId: string;
  readonly accountName: string;
  readonly accountNumber?: string;
  readonly institutionName?: string;
  readonly currencyId: string;
  readonly statementDate: IsoDate;
  readonly previousStatementDate: IsoDate | null;

  /** Prior statement's ending balance (`$0.00` for the first statement). */
  readonly statementBeginningBalance: Rational;
  /** Recorded statement ending balance from `reconciliationHistory` (or `computedClearedBalance` when inferred). */
  readonly statementEndingBalance: Rational;

  /** Negative or zero sum of cleared outflows/charges on this statement. */
  readonly totalClearedDisbursements: Rational;
  /** Positive or zero sum of cleared inflows/deposits on this statement. */
  readonly totalClearedDeposits: Rational;
  /** `totalClearedDeposits + totalClearedDisbursements`. */
  readonly netClearedChange: Rational;
  /** `statementBeginningBalance + netClearedChange`. */
  readonly computedClearedBalance: Rational;
  /** `statementEndingBalance - computedClearedBalance` (`0` when intact; non-zero if historical `R` splits were edited). */
  readonly discrepancy: Rational;

  /** Negative or zero sum of register outflows posted `<= statementDate` not yet reconciled on `statementDate`. */
  readonly totalUnclearedDisbursements: Rational;
  /** Positive or zero sum of register inflows posted `<= statementDate` not yet reconciled on `statementDate`. */
  readonly totalUnclearedDeposits: Rational;
  /** `totalUnclearedDeposits + totalUnclearedDisbursements`. */
  readonly totalUncleared: Rational;
  /** Total register balance of all transactions posted `<= statementDate`. */
  readonly registerEndingBalance: Rational;

  readonly clearedDisbursements: readonly ReconciliationReportLineItem[];
  readonly clearedDeposits: readonly ReconciliationReportLineItem[];
  readonly unclearedDisbursements: readonly ReconciliationReportLineItem[];
  readonly unclearedDeposits: readonly ReconciliationReportLineItem[];
}

export function computeReconciliationReport(
  state: LedgerState,
  accountId: string,
  statementDate: IsoDate
): ReconciliationStatementReport | null {
  const account = state.accounts[accountId];
  if (!account) return null;

  const allEntriesNewestFirst = computeAccountReconciliationEntries(state, accountId);
  const datedChronological = allEntriesNewestFirst
    .filter((e) => e.statementDate !== null)
    .reverse();

  const targetIdx = datedChronological.findIndex(
    (e) => e.statementDate === statementDate
  );
  if (targetIdx < 0) return null;

  const targetEntry = datedChronological[targetIdx];
  const prevEntry = targetIdx > 0 ? datedChronological[targetIdx - 1] : null;

  const currentStatementKeySet = new Set<string>(targetEntry.splitKeys);
  const priorReconciledKeySet = new Set<string>();
  for (let i = 0; i < targetIdx; i++) {
    for (const k of datedChronological[i].splitKeys) {
      priorReconciledKeySet.add(k);
    }
  }

  // Map every split key attributed to a LATER statement (targetIdx + 1 .. end) -> its statementDate
  const laterStatementBySplitKey = new Map<string, IsoDate>();
  for (let i = targetIdx + 1; i < datedChronological.length; i++) {
    const laterDate = datedChronological[i].statementDate!;
    for (const k of datedChronological[i].splitKeys) {
      laterStatementBySplitKey.set(k, laterDate);
    }
  }

  const allRows = computeAccountRegisterRows(state, accountId);

  // Compute prior reconciled sum as fallback when prevEntry lacked an explicit endingBalance
  let priorComputedSum = ZERO_RATIONAL;
  const clearedDisbursements: ReconciliationReportLineItem[] = [];
  const clearedDeposits: ReconciliationReportLineItem[] = [];
  const unclearedDisbursements: ReconciliationReportLineItem[] = [];
  const unclearedDeposits: ReconciliationReportLineItem[] = [];

  let totalClearedDisbursements = ZERO_RATIONAL;
  let totalClearedDeposits = ZERO_RATIONAL;
  let totalUnclearedDisbursements = ZERO_RATIONAL;
  let totalUnclearedDeposits = ZERO_RATIONAL;

  for (const row of allRows) {
    const compositeKey = `${row.transactionId}:${row.splitId}`;
    const tx = state.transactions[row.transactionId];
    const sp = tx?.splits.find((s) => s.id === row.splitId);

    const isFrozenPrior =
      row.reconcileState === 'frozen' &&
      prevEntry?.statementDate !== undefined &&
      prevEntry?.statementDate !== null &&
      row.postDate <= prevEntry.statementDate;

    const isFrozenCurrent =
      row.reconcileState === 'frozen' &&
      !isFrozenPrior &&
      row.postDate <= statementDate &&
      (!sp?.reconcileDate || sp.reconcileDate <= statementDate);

    if (priorReconciledKeySet.has(compositeKey) || isFrozenPrior) {
      priorComputedSum = addRational(priorComputedSum, row.amount);
      continue;
    }

    if (currentStatementKeySet.has(compositeKey) || isFrozenCurrent) {
      const line: ReconciliationReportLineItem = {
        transactionId: row.transactionId,
        splitId: row.splitId,
        postDate: row.postDate,
        number: row.number,
        payeeName: row.payeeName,
        categoryOrTransferLabel: row.counterAccountLabel,
        memo: row.memo,
        amount: row.amount,
      };
      if (isNegativeRational(row.amount)) {
        clearedDisbursements.push(line);
        totalClearedDisbursements = addRational(totalClearedDisbursements, row.amount);
      } else {
        clearedDeposits.push(line);
        totalClearedDeposits = addRational(totalClearedDeposits, row.amount);
      }
      continue;
    }

    // Any remaining row posted on or before statementDate was uncleared as of statementDate!
    if (row.postDate <= statementDate) {
      const laterDate =
        laterStatementBySplitKey.get(compositeKey) ??
        (sp?.reconcileState === 'reconciled' &&
        sp.reconcileDate &&
        sp.reconcileDate > statementDate
          ? sp.reconcileDate
          : undefined);
      const line: ReconciliationReportLineItem = {
        transactionId: row.transactionId,
        splitId: row.splitId,
        postDate: row.postDate,
        number: row.number,
        payeeName: row.payeeName,
        categoryOrTransferLabel: row.counterAccountLabel,
        memo: row.memo,
        amount: row.amount,
        laterReconciledDate: laterDate,
      };
      if (isNegativeRational(row.amount)) {
        unclearedDisbursements.push(line);
        totalUnclearedDisbursements = addRational(
          totalUnclearedDisbursements,
          row.amount
        );
      } else {
        unclearedDeposits.push(line);
        totalUnclearedDeposits = addRational(totalUnclearedDeposits, row.amount);
      }
    }
  }

  const statementBeginningBalance = prevEntry
    ? (prevEntry.endingBalance ?? priorComputedSum)
    : priorComputedSum;
  const netClearedChange = addRational(
    totalClearedDeposits,
    totalClearedDisbursements
  );
  const computedClearedBalance = addRational(
    statementBeginningBalance,
    netClearedChange
  );
  const statementEndingBalance =
    targetEntry.endingBalance ?? computedClearedBalance;
  const discrepancy = subRational(statementEndingBalance, computedClearedBalance);
  const totalUncleared = addRational(
    totalUnclearedDeposits,
    totalUnclearedDisbursements
  );

  const balSnap = computeAccountBalances(state, statementDate);
  const registerEndingBalance =
    balSnap.byAccount[accountId]?.nativeTotal ??
    addRational(computedClearedBalance, totalUncleared);

  const institutionName = account.institutionId
    ? state.institutions[account.institutionId]?.name
    : undefined;

  return {
    accountId,
    accountName: account.name,
    accountNumber: account.number,
    institutionName,
    currencyId: account.currencyId,
    statementDate,
    previousStatementDate: prevEntry?.statementDate ?? null,
    statementBeginningBalance,
    statementEndingBalance,
    totalClearedDisbursements,
    totalClearedDeposits,
    netClearedChange,
    computedClearedBalance,
    discrepancy,
    totalUnclearedDisbursements,
    totalUnclearedDeposits,
    totalUncleared,
    registerEndingBalance,
    clearedDisbursements,
    clearedDeposits,
    unclearedDisbursements,
    unclearedDeposits,
  };
}
