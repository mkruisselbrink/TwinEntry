// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure double-entry register transaction builder (`buildTransactionFromDraft`) that:
 * - quantizes primary & counter splits using each account's `smallestAccountFraction`,
 * - computes cross-currency `shares` and optional implied `PriceEntry` records, and
 * - preserves existing `id`, `uuid`, `entryDate`, `bankId`, `kmyMeta`, and counter-split
 *   `reconcileState` / `reconcileDate` / `action` / `bankId` / `kmyMeta` when editing
 *   an existing transaction or transfer.
 */

import { isValidIsoDate, type IsoDate } from './calendar.js';
import type { LedgerState, PriceEntry, Split, Transaction } from './entities.js';
import { smallestFractionForCommodity } from './lookup.js';
import { findExchangeRate } from './prices.js';
import {
  absRational,
  addRational,
  divRational,
  formatMoney,
  isNegativeRational,
  mulRational,
  negRational,
  quantizeRational,
  subRational,
  ZERO_RATIONAL,
  type Rational,
} from './rational.js';

export interface DraftCounterSplitInput {
  readonly splitId?: string;
  readonly accountId: string;
  readonly memo?: string;
  /** Signed value in the primary account's commodity (positive = expense/transfer-in, negative = income/transfer-out). */
  readonly value: Rational;
  /** Optional explicit target shares magnitude when `accountId` uses another currency. */
  readonly targetSharesMagnitude?: Rational;
  /** Optional explicit FX rate (`targetShares / primaryValue`) when `accountId` uses another currency. */
  readonly fxRate?: Rational;
  readonly tagIds?: readonly string[];
}

export interface RegisterTransactionDraft {
  readonly editingTransactionId?: string;
  readonly primaryAccountId: string;
  readonly postDate: IsoDate;
  readonly number?: string;
  readonly payeeId?: string;
  readonly tagIds?: readonly string[];
  readonly memo?: string;
  /** Signed amount in the primary account's commodity (negative = decrease/payment, positive = increase/deposit). */
  readonly primarySignedAmount: Rational;
  readonly counterSplits: readonly DraftCounterSplitInput[];
  readonly saveImpliedFxPrice?: boolean;
}

export interface BuiltRegisterTransaction {
  readonly transaction: Omit<Transaction, 'id' | 'uuid' | 'splits'> & {
    readonly id?: string;
    readonly uuid?: string;
    readonly splits: ReadonlyArray<Omit<Split, 'id'> & { readonly id?: string }>;
  };
  readonly impliedPrices: readonly PriceEntry[];
}

export function buildTransactionFromDraft(
  state: LedgerState,
  draft: RegisterTransactionDraft,
): BuiltRegisterTransaction {
  const primaryAcct = state.accounts[draft.primaryAccountId];
  if (!primaryAcct) {
    throw new Error(`Unknown primary account: ${draft.primaryAccountId}`);
  }
  if (!isValidIsoDate(draft.postDate)) {
    throw new Error('Enter a valid YYYY-MM-DD date.');
  }
  if (draft.primarySignedAmount.num === 0n) {
    throw new Error('Enter a non-zero transaction amount.');
  }
  if (draft.counterSplits.length === 0) {
    throw new Error('Select a Category or Transfer Account.');
  }

  const primarySf = smallestFractionForCommodity(state, primaryAcct.currencyId);
  const quantizedPrimary = quantizeRational(draft.primarySignedAmount, primarySf);
  if (quantizedPrimary.num === 0n) {
    throw new Error('Entered amount rounds to zero for this account currency.');
  }

  const existingTx = draft.editingTransactionId
    ? state.transactions[draft.editingTransactionId]
    : undefined;
  const existingPrimary =
    existingTx?.splits.find((s) => s.accountId === primaryAcct.id) ?? existingTx?.splits[0];
  const unusedExistingOthers: Split[] = existingTx
    ? existingTx.splits.filter((s) => s.id !== existingPrimary?.id)
    : [];

  const tagIds = draft.tagIds ? [...draft.tagIds] : [];
  const trimmedMemo = (draft.memo ?? '').trim();
  const trimmedNumber = (draft.number ?? '').trim();

  const splits: Array<Omit<Split, 'id'> & { id?: string }> = [
    {
      id: existingPrimary?.id,
      accountId: primaryAcct.id,
      payeeId: draft.payeeId,
      tagIds,
      reconcileState: existingPrimary?.reconcileState ?? 'not-reconciled',
      reconcileDate: existingPrimary?.reconcileDate,
      value: quantizedPrimary,
      shares: quantizedPrimary,
      price: existingPrimary?.price,
      memo: trimmedMemo || undefined,
      number: trimmedNumber || undefined,
      action: existingPrimary?.action,
      bankId: existingPrimary?.bankId,
      kmyMeta: existingPrimary?.kmyMeta,
    },
  ];

  const impliedPrices: PriceEntry[] = [];
  let counterValueSum = ZERO_RATIONAL;

  for (const row of draft.counterSplits) {
    if (!row.accountId) {
      throw new Error('Every split line must specify a Category or Account.');
    }
    const targetAcct = state.accounts[row.accountId];
    if (!targetAcct) {
      throw new Error(`Unknown split account: ${row.accountId}`);
    }

    const val =
      draft.counterSplits.length === 1
        ? negRational(quantizedPrimary)
        : quantizeRational(row.value, primarySf);
    counterValueSum = addRational(counterValueSum, val);

    // Match an existing counter split to preserve id, reconcileState, reconcileDate, bankId, action, kmyMeta
    let matchedIdx = -1;
    if (row.splitId) {
      matchedIdx = unusedExistingOthers.findIndex((s) => s.id === row.splitId);
    }
    if (matchedIdx < 0) {
      matchedIdx = unusedExistingOthers.findIndex((s) => s.accountId === row.accountId);
    }
    let matchedExisting: Split | undefined;
    let sameAccountAsExisting = false;
    if (matchedIdx >= 0) {
      matchedExisting = unusedExistingOthers.splice(matchedIdx, 1)[0];
      sameAccountAsExisting = matchedExisting.accountId === row.accountId;
    } else if (draft.counterSplits.length === 1 && unusedExistingOthers.length === 1) {
      // Single-counter edit where user reassigned the category/account: reuse split ID, reset reconcileState
      matchedExisting = unusedExistingOthers.pop();
      sameAccountAsExisting = false;
    }

    let targetShares = val;
    if (targetAcct.currencyId !== primaryAcct.currencyId) {
      const targetSf = smallestFractionForCommodity(state, targetAcct.currencyId);
      if (row.targetSharesMagnitude && row.targetSharesMagnitude.num > 0n) {
        const absSh = quantizeRational(absRational(row.targetSharesMagnitude), targetSf);
        targetShares = isNegativeRational(val) ? negRational(absSh) : absSh;
      } else if (row.fxRate && row.fxRate.num > 0n) {
        targetShares = quantizeRational(mulRational(val, row.fxRate), targetSf);
      } else {
        const knownRate = findExchangeRate(
          state,
          primaryAcct.currencyId,
          targetAcct.currencyId,
          draft.postDate,
        );
        if (!knownRate) {
          throw new Error(
            `Enter a target ${targetAcct.currencyId} amount or exchange rate for ${targetAcct.name}.`,
          );
        }
        targetShares = quantizeRational(mulRational(val, knownRate), targetSf);
      }

      if (draft.saveImpliedFxPrice && val.num !== 0n && targetShares.num !== 0n) {
        impliedPrices.push({
          fromId: primaryAcct.currencyId,
          toId: targetAcct.currencyId,
          date: draft.postDate,
          rate: divRational(absRational(targetShares), absRational(val)),
          source: 'Transaction',
        });
      }
    }

    const rowMemo = (row.memo ?? trimmedMemo).trim();
    splits.push({
      id: matchedExisting?.id,
      accountId: row.accountId,
      payeeId: draft.payeeId,
      tagIds: row.tagIds ? [...row.tagIds] : tagIds,
      reconcileState: sameAccountAsExisting
        ? (matchedExisting?.reconcileState ?? 'not-reconciled')
        : 'not-reconciled',
      reconcileDate: sameAccountAsExisting ? matchedExisting?.reconcileDate : undefined,
      value: val,
      shares: targetShares,
      price: sameAccountAsExisting ? matchedExisting?.price : undefined,
      memo: rowMemo || undefined,
      action: sameAccountAsExisting ? matchedExisting?.action : undefined,
      bankId: sameAccountAsExisting ? matchedExisting?.bankId : undefined,
      kmyMeta: sameAccountAsExisting ? matchedExisting?.kmyMeta : undefined,
    });
  }

  const remainder = subRational(negRational(quantizedPrimary), counterValueSum);
  if (remainder.num !== 0n) {
    throw new Error(
      `Splits have an unassigned remainder of ${formatMoney(remainder, primaryAcct.currencyId, primarySf)}.`,
    );
  }

  return {
    transaction: {
      id: existingTx?.id,
      uuid: existingTx?.uuid,
      postDate: draft.postDate,
      entryDate: existingTx?.entryDate ?? draft.postDate,
      commodity: primaryAcct.currencyId,
      memo: trimmedMemo || undefined,
      bankId: existingTx?.bankId,
      kmyMeta: existingTx?.kmyMeta,
      splits,
    },
    impliedPrices,
  };
}
