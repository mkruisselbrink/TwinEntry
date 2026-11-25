// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure draft hydration, FX calculation, and split-sum helpers for
 * `<te-transaction-entry-form>`.
 */

import {
  ZERO_RATIONAL,
  absRational,
  addRational,
  decimalsForSmallestFraction,
  divRational,
  formatDecimal,
  isNegativeRational,
  isPositiveRational,
  negRational,
  parseAmountExpression,
  smallestFractionForCommodity,
  subRational,
  type Account,
  type DraftCounterSplitInput,
  type IsoDate,
  type LedgerState,
  type Rational,
} from '@twinentry/core';
import type { DraftSplitRow } from './te-split-editor.js';

export interface HydratedTransactionDraft {
  readonly editingTransactionId: string;
  readonly entryDate: IsoDate;
  readonly entryNumber: string;
  readonly entryPayeeName: string;
  readonly entryCounterAccountId: string;
  readonly entryTagId: string;
  readonly entryMemo: string;
  readonly entryDecrease: string;
  readonly entryIncrease: string;
  readonly fxTargetAmountInput: string;
  readonly fxRateInput: string;
  readonly splitMode: boolean;
  readonly draftSplits: DraftSplitRow[];
}

export function hydrateTransactionDraft(
  ledgerState: LedgerState,
  account: Account,
  transactionId: string
): HydratedTransactionDraft | null {
  const tx = ledgerState.transactions[transactionId];
  if (!tx) return null;

  const primarySplit =
    tx.splits.find((s) => s.accountId === account.id) ?? tx.splits[0];
  if (!primarySplit) return null;

  const others = tx.splits.filter((s) => s.id !== primarySplit.id);
  const pId =
    primarySplit.payeeId || tx.splits.find((s) => Boolean(s.payeeId))?.payeeId || '';
  const entryPayeeName = pId ? (ledgerState.payees[pId]?.name ?? '') : '';
  const primarySf = smallestFractionForCommodity(ledgerState, account.currencyId);
  const primaryDec = decimalsForSmallestFraction(primarySf);

  const entryDecrease = isNegativeRational(primarySplit.shares)
    ? formatDecimal(absRational(primarySplit.shares), primaryDec, {
        groupThousands: false,
      })
    : '';
  const entryIncrease = !isNegativeRational(primarySplit.shares)
    ? formatDecimal(primarySplit.shares, primaryDec, {
        groupThousands: false,
      })
    : '';

  if (others.length > 1) {
    const draftSplits: DraftSplitRow[] = others.map((o, i) => {
      const targetAcct = ledgerState.accounts[o.accountId];
      const targetDecimals = targetAcct
        ? decimalsForSmallestFraction(
            smallestFractionForCommodity(ledgerState, targetAcct.currencyId)
          )
        : primaryDec;
      return {
        key: `sp-${i}-${o.id}`,
        splitId: o.id,
        accountId: o.accountId,
        memo: o.memo ?? '',
        decreaseInput: isPositiveRational(o.value)
          ? formatDecimal(o.value, primaryDec, { groupThousands: false })
          : '',
        increaseInput: isNegativeRational(o.value)
          ? formatDecimal(absRational(o.value), primaryDec, { groupThousands: false })
          : '',
        fxTargetSharesInput:
          targetAcct && targetAcct.currencyId !== account.currencyId
            ? formatDecimal(absRational(o.shares), targetDecimals, {
                groupThousands: false,
              })
            : '',
      };
    });

    return {
      editingTransactionId: tx.id,
      entryDate: tx.postDate,
      entryNumber: primarySplit.number ?? '',
      entryPayeeName,
      entryCounterAccountId: '',
      entryTagId: primarySplit.tagIds[0] ?? '',
      entryMemo: primarySplit.memo || tx.memo || '',
      entryDecrease,
      entryIncrease,
      fxTargetAmountInput: '',
      fxRateInput: '',
      splitMode: true,
      draftSplits,
    };
  }

  const counter = others[0];
  let fxTargetAmountInput = '';
  let fxRateInput = '';
  if (counter) {
    const counterAcct = ledgerState.accounts[counter.accountId];
    if (counterAcct && counterAcct.currencyId !== account.currencyId) {
      const counterDec = decimalsForSmallestFraction(
        smallestFractionForCommodity(ledgerState, counterAcct.currencyId)
      );
      fxTargetAmountInput = formatDecimal(absRational(counter.shares), counterDec, {
        groupThousands: false,
      });
      if (primarySplit.shares.num !== 0n) {
        const implied = divRational(
          absRational(counter.shares),
          absRational(primarySplit.shares)
        );
        fxRateInput = formatDecimal(implied, 4, { groupThousands: false });
      }
    }
  }

  return {
    editingTransactionId: tx.id,
    entryDate: tx.postDate,
    entryNumber: primarySplit.number ?? '',
    entryPayeeName,
    entryCounterAccountId: counter?.accountId ?? '',
    entryTagId: primarySplit.tagIds[0] ?? '',
    entryMemo: primarySplit.memo || tx.memo || '',
    entryDecrease,
    entryIncrease,
    fxTargetAmountInput,
    fxRateInput,
    splitMode: false,
    draftSplits: [],
  };
}

export function parseSignedPrimaryAmount(
  decreaseInput: string,
  increaseInput: string
): Rational | null {
  const dec = decreaseInput.trim() ? parseAmountExpression(decreaseInput) : null;
  const inc = increaseInput.trim() ? parseAmountExpression(increaseInput) : null;
  if (dec && inc) return subRational(inc, dec);
  if (dec) return negRational(absRational(dec));
  if (inc) return absRational(inc);
  return null;
}

export function computeDraftSplitUnassigned(
  primarySigned: Rational,
  draftSplits: readonly DraftSplitRow[]
): Rational {
  const targetCounterSum = negRational(primarySigned);
  let currentCounterSum = ZERO_RATIONAL;

  for (const row of draftSplits) {
    const expOut = row.decreaseInput.trim()
      ? parseAmountExpression(row.decreaseInput)
      : null;
    const incIn = row.increaseInput.trim()
      ? parseAmountExpression(row.increaseInput)
      : null;
    const rowValue =
      expOut && incIn
        ? subRational(expOut, incIn)
        : expOut
          ? absRational(expOut)
          : incIn
            ? negRational(absRational(incIn))
            : ZERO_RATIONAL;
    currentCounterSum = addRational(currentCounterSum, rowValue);
  }

  return subRational(targetCounterSum, currentCounterSum);
}

export function buildCounterSplitsFromDraftForm(params: {
  readonly splitMode: boolean;
  readonly draftSplits: readonly DraftSplitRow[];
  readonly entryCounterAccountId: string;
  readonly signedPrimary: Rational;
  readonly fxTargetAmountInput: string;
  readonly fxRateInput: string;
}):
  | { readonly ok: true; readonly counterSplits: DraftCounterSplitInput[] }
  | { readonly ok: false; readonly error: string } {
  if (params.splitMode) {
    const activeRows = params.draftSplits.filter(
      (r) => r.accountId || r.decreaseInput.trim() || r.increaseInput.trim()
    );
    if (activeRows.length === 0) {
      return {
        ok: false,
        error: 'Add at least one split line with a category/account and amount.',
      };
    }
    const counterSplits: DraftCounterSplitInput[] = [];
    for (const r of activeRows) {
      if (!r.accountId) {
        return {
          ok: false,
          error: 'Select a category or account for every non-empty split line.',
        };
      }
      const expOut = r.decreaseInput.trim()
        ? parseAmountExpression(r.decreaseInput)
        : null;
      const incIn = r.increaseInput.trim()
        ? parseAmountExpression(r.increaseInput)
        : null;
      const rowVal =
        expOut && incIn
          ? subRational(expOut, incIn)
          : expOut
            ? absRational(expOut)
            : incIn
              ? negRational(absRational(incIn))
              : ZERO_RATIONAL;
      const fxTarget = r.fxTargetSharesInput.trim()
        ? (parseAmountExpression(r.fxTargetSharesInput) ?? undefined)
        : undefined;
      counterSplits.push({
        splitId: r.splitId,
        accountId: r.accountId,
        memo: r.memo,
        value: rowVal,
        targetSharesMagnitude: fxTarget,
      });
    }
    return { ok: true, counterSplits };
  }

  if (!params.entryCounterAccountId) {
    return { ok: false, error: 'Select a Category or Transfer Account.' };
  }
  const parsedTargetAbs = params.fxTargetAmountInput.trim()
    ? (parseAmountExpression(params.fxTargetAmountInput) ?? undefined)
    : undefined;
  const parsedRate = params.fxRateInput.trim()
    ? (parseAmountExpression(params.fxRateInput) ?? undefined)
    : undefined;
  return {
    ok: true,
    counterSplits: [
      {
        accountId: params.entryCounterAccountId,
        value: negRational(params.signedPrimary),
        targetSharesMagnitude: parsedTargetAbs,
        fxRate: parsedRate,
      },
    ],
  };
}
