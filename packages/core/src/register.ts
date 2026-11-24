// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Chronological account register row projection built on `LedgerIndex.accountEntries`.
 */

import type { IsoDate } from './calendar.js';
import type { LedgerState, ReconcileState } from './entities.js';
import { getLedgerIndex } from './index-cache.js';
import { formatAccountPath } from './lookup.js';
import type { Rational } from './rational.js';

export interface RegisterRow {
  readonly transactionId: string;
  readonly splitId: string;
  readonly accountId: string;
  readonly postDate: IsoDate;
  readonly number: string;
  readonly payeeId: string;
  readonly payeeName: string;
  readonly counterAccountId: string;
  readonly counterAccountLabel: string;
  readonly isMultiSplit: boolean;
  readonly tagIds: readonly string[];
  readonly memo: string;
  readonly reconcileState: ReconcileState;
  readonly action: string;
  readonly amount: Rational;
  readonly valueInTxCurrency: Rational;
  readonly runningBalance: Rational;
}

export function computeAccountRegisterRows(
  state: LedgerState,
  accountId: string
): RegisterRow[] {
  const entries = getLedgerIndex(state).accountEntries.get(accountId) ?? [];
  const rows: RegisterRow[] = [];

  for (const entry of entries) {
    const { transaction: tx, split: sp, runningShares } = entry;
    const otherSplits = tx.splits.filter((other) => other.id !== sp.id);
    const isMultiSplit = otherSplits.length > 1;
    const counterSplit = otherSplits[0];
    const counterAccountId = isMultiSplit ? '' : (counterSplit?.accountId ?? '');
    const counterAccountLabel = isMultiSplit
      ? `Split (${otherSplits.length} items)`
      : counterSplit
        ? formatAccountPath(state.accounts, counterSplit.accountId)
        : sp.action === 'split-shares'
          ? `Stock Split (${sp.shares.num}:${sp.shares.denom})`
          : 'Unbalanced';

    const resolvedPayeeId =
      sp.payeeId || tx.splits.find((cand) => Boolean(cand.payeeId))?.payeeId || '';
    const payeeName = resolvedPayeeId
      ? (state.payees[resolvedPayeeId]?.name ?? resolvedPayeeId)
      : '';

    rows.push({
      transactionId: tx.id,
      splitId: sp.id,
      accountId,
      postDate: tx.postDate,
      number: sp.number ?? '',
      payeeId: resolvedPayeeId,
      payeeName,
      counterAccountId,
      counterAccountLabel,
      isMultiSplit,
      tagIds: sp.tagIds,
      memo: sp.memo || tx.memo || '',
      reconcileState: sp.reconcileState,
      action: sp.action ?? '',
      amount: sp.shares,
      valueInTxCurrency: sp.value,
      runningBalance: runningShares,
    });
  }

  return rows;
}
