// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Payee last-transaction autofill lookup backed by `LedgerIndex`.
 */

import {
  isCategoryAccountType,
  type LedgerState,
  type Split,
  type Transaction,
} from './entities.js';
import { getLedgerIndex } from './index-cache.js';
import { ONE_RATIONAL, divRational, type Rational } from './rational.js';

export interface PayeeAutofillTemplate {
  readonly payeeId: string;
  readonly defaultCategoryOrAccountId: string;
  readonly lastAmountInCurrentAccount: Rational | null;
  readonly lastMemo: string;
  readonly counterSplits: ReadonlyArray<{
    readonly accountId: string;
    readonly valueRatio: Rational;
    readonly memo: string;
    readonly tagIds: readonly string[];
  }>;
}

export function findPayeeAutofillTemplate(
  state: LedgerState,
  payeeId: string,
  currentAccountId?: string,
): PayeeAutofillTemplate | null {
  const payee = state.payees[payeeId];
  if (!payee) return null;

  const index = getLedgerIndex(state);
  let matchedTx: Transaction | undefined;
  let primarySplit: Split | undefined;

  if (currentAccountId) {
    const accountEntries = index.accountEntries.get(currentAccountId) ?? [];
    for (let i = accountEntries.length - 1; i >= 0; i--) {
      const { transaction, split } = accountEntries[i];
      if (transaction.splits.some((s) => s.payeeId === payeeId)) {
        matchedTx = transaction;
        primarySplit = split;
        break;
      }
    }
  }

  if (!matchedTx) {
    const { sortedTransactions } = index;
    for (let i = sortedTransactions.length - 1; i >= 0; i--) {
      const tx = sortedTransactions[i];
      const withPayee = tx.splits.find((s) => s.payeeId === payeeId);
      if (withPayee) {
        matchedTx = tx;
        // Prefer a non-category (payment) split as primarySplit so sign & suggested category aren't inverted
        primarySplit =
          tx.splits.find((s) => {
            const acct = state.accounts[s.accountId];
            return Boolean(acct && !isCategoryAccountType(acct.type));
          }) ?? withPayee;
        break;
      }
    }
  }

  if (!matchedTx || !primarySplit) {
    return payee.defaultAccountId
      ? {
          payeeId,
          defaultCategoryOrAccountId: payee.defaultAccountId,
          lastAmountInCurrentAccount: null,
          lastMemo: '',
          counterSplits: [],
        }
      : null;
  }

  const others = matchedTx.splits.filter((s) => s.id !== primarySplit!.id);
  const firstCounterId = payee.defaultAccountId ?? others[0]?.accountId ?? '';
  const totalBase = primarySplit.value.num !== 0n ? primarySplit.value : ONE_RATIONAL;

  return {
    payeeId,
    defaultCategoryOrAccountId: firstCounterId,
    lastAmountInCurrentAccount: primarySplit.shares,
    lastMemo: primarySplit.memo || matchedTx.memo || '',
    counterSplits: others.map((o) => ({
      accountId: o.accountId,
      valueRatio: divRational(o.value, totalBase),
      memo: o.memo ?? '',
      tagIds: o.tagIds,
    })),
  };
}
