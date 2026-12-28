// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure draft hydration, account-aware direction labels, category flow inference,
 * FX calculation, and split-sum helpers for transaction entry forms.
 */

import type { IsoDate } from './calendar.js';
import { isCategoryAccountType, type Account, type LedgerState } from './entities.js';
import { registerColumnLabelsForAccount } from './liability-display.js';
import { smallestFractionForCommodity } from './lookup.js';
import {
  ZERO_RATIONAL,
  absRational,
  addRational,
  decimalsForSmallestFraction,
  divRational,
  formatDecimal,
  isNegativeRational,
  mulRational,
  negRational,
  parseAmountExpression,
  quantizeRational,
  subRational,
  type Rational,
} from './rational.js';
import type { DraftCounterSplitInput } from './transaction-draft.js';

export type SplitFlowDirection = 'out' | 'in';

export interface DraftSplitRow {
  readonly key: string;
  readonly splitId?: string;
  readonly accountId: string;
  readonly memo: string;
  readonly direction: SplitFlowDirection;
  readonly directionTouched?: boolean;
  readonly amountInput: string;
  readonly fxTargetSharesInput: string;
}

export type PrimaryFlowDirection = 'decrease' | 'increase';

export interface AccountDirectionLabels {
  readonly decrease: string;
  readonly increase: string;
}

/**
 * Returns user-facing flow direction labels (`decrease` / `increase`) for `account`,
 * aligned with `registerColumnLabelsForAccount`.
 */
export function directionLabelsForAccount(account: Account): AccountDirectionLabels {
  const { decreaseLabel, increaseLabel } = registerColumnLabelsForAccount(account.type);
  return { decrease: decreaseLabel, increase: increaseLabel };
}

export function inferredDirectionForCounterAccount(
  primaryAccount: Account,
  counterAccount: Account | undefined,
): PrimaryFlowDirection | null {
  if (!counterAccount || isCategoryAccountType(primaryAccount.type)) {
    return null;
  }
  if (counterAccount.type === 'income') {
    return 'increase';
  }
  if (counterAccount.type === 'expense') {
    return 'decrease';
  }
  return null;
}

export interface HydratedTransactionDraft {
  readonly editingTransactionId: string;
  readonly entryDate: IsoDate;
  readonly entryNumber: string;
  readonly entryPayeeName: string;
  readonly entryCounterAccountId: string;
  readonly entryTagId: string;
  readonly entryMemo: string;
  readonly entryDirection: PrimaryFlowDirection;
  readonly entryAmount: string;
  readonly fxTargetAmountInput: string;
  readonly fxRateInput: string;
  readonly splitMode: boolean;
  readonly draftSplits: DraftSplitRow[];
}

export function hydrateTransactionDraft(
  ledgerState: LedgerState,
  account: Account,
  transactionId: string,
): HydratedTransactionDraft | null {
  const tx = ledgerState.transactions[transactionId];
  if (!tx) return null;

  const primarySplit = tx.splits.find((s) => s.accountId === account.id) ?? tx.splits[0];
  if (!primarySplit) return null;

  const others = tx.splits.filter((s) => s.id !== primarySplit.id);
  const pId = primarySplit.payeeId || tx.splits.find((s) => Boolean(s.payeeId))?.payeeId || '';
  const entryPayeeName = pId ? (ledgerState.payees[pId]?.name ?? '') : '';
  const primarySf = smallestFractionForCommodity(ledgerState, account.currencyId);
  const primaryDec = decimalsForSmallestFraction(primarySf);

  const entryDirection: PrimaryFlowDirection =
    primarySplit.shares.num > 0n ? 'increase' : 'decrease';
  const entryAmount = formatDecimal(absRational(primarySplit.shares), primaryDec, {
    groupThousands: false,
  });

  if (others.length > 1) {
    const needsTxToPrimaryRatio =
      tx.commodity !== account.currencyId &&
      primarySplit.value.num !== 0n &&
      primarySplit.shares.num !== 0n;
    const txToPrimaryRatio = needsTxToPrimaryRatio
      ? divRational(absRational(primarySplit.shares), absRational(primarySplit.value))
      : null;

    const draftSplits: DraftSplitRow[] = others.map((o, i) => {
      const targetAcct = ledgerState.accounts[o.accountId];
      const targetDecimals = targetAcct
        ? decimalsForSmallestFraction(
            smallestFractionForCommodity(ledgerState, targetAcct.currencyId),
          )
        : primaryDec;
      const splitDir: SplitFlowDirection = isNegativeRational(o.value) ? 'in' : 'out';
      const splitAmtInPrimary = txToPrimaryRatio
        ? mulRational(absRational(o.value), txToPrimaryRatio)
        : absRational(o.value);
      return {
        key: `sp-${i}-${o.id}`,
        splitId: o.id,
        accountId: o.accountId,
        memo: o.memo ?? '',
        direction: splitDir,
        directionTouched: true,
        amountInput:
          o.value.num !== 0n
            ? formatDecimal(splitAmtInPrimary, primaryDec, { groupThousands: false })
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
      entryDirection,
      entryAmount,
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
        smallestFractionForCommodity(ledgerState, counterAcct.currencyId),
      );
      fxTargetAmountInput = formatDecimal(absRational(counter.shares), counterDec, {
        groupThousands: false,
      });
      if (primarySplit.shares.num !== 0n) {
        const implied = divRational(absRational(counter.shares), absRational(primarySplit.shares));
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
    entryDirection,
    entryAmount,
    fxTargetAmountInput,
    fxRateInput,
    splitMode: false,
    draftSplits: [],
  };
}

export function parseSignedPrimaryAmount(
  direction: PrimaryFlowDirection,
  amountInput: string,
): Rational | null {
  const parsed = amountInput.trim() ? parseAmountExpression(amountInput) : null;
  if (!parsed) return null;
  const mag = absRational(parsed);
  return direction === 'decrease' ? negRational(mag) : mag;
}

export function parseSignedSplitCounterValue(
  direction: SplitFlowDirection,
  amountInput: string,
  smallestFraction?: number,
): Rational {
  const parsed = amountInput.trim() ? parseAmountExpression(amountInput) : null;
  if (!parsed) return ZERO_RATIONAL;
  const rawMag = absRational(parsed);
  const mag =
    smallestFraction && smallestFraction > 0 ? quantizeRational(rawMag, smallestFraction) : rawMag;
  return direction === 'in' ? negRational(mag) : mag;
}

export function computeDraftSplitUnassigned(
  primarySigned: Rational,
  draftSplits: readonly DraftSplitRow[],
): Rational {
  const targetCounterSum = negRational(primarySigned);
  let currentCounterSum = ZERO_RATIONAL;

  for (const row of draftSplits) {
    currentCounterSum = addRational(
      currentCounterSum,
      parseSignedSplitCounterValue(row.direction, row.amountInput),
    );
  }

  return subRational(targetCounterSum, currentCounterSum);
}

export interface SplitAmountLineLike {
  readonly direction: SplitFlowDirection;
  readonly amountInput: string;
}

export interface ScheduleMultiSplitBalance {
  readonly splitsPrimaryNet: Rational;
  readonly expectedPrimarySigned: Rational | null;
  readonly unassigned: Rational | null;
  readonly invalidRowIndices: readonly number[];
  readonly isBalanced: boolean;
}

/**
 * Computes the signed net impact on the primary account implied by summing counter-split rows
 * (`< 0` = net outflow/charge on primary account; `> 0` = net inflow/deposit on primary account).
 */
export function computeSplitRowsPrimaryNet(
  rows: readonly SplitAmountLineLike[],
  smallestFraction?: number,
): Rational {
  let counterSum = ZERO_RATIONAL;
  for (const row of rows) {
    counterSum = addRational(
      counterSum,
      parseSignedSplitCounterValue(row.direction, row.amountInput, smallestFraction),
    );
  }
  return negRational(counterSum);
}

export function computeScheduleMultiSplitBalance(params: {
  readonly rows: readonly SplitAmountLineLike[];
  readonly expectedDirection: PrimaryFlowDirection;
  readonly expectedAmountInput: string;
  readonly smallestFraction: number;
}): ScheduleMultiSplitBalance {
  const invalidRowIndices: number[] = [];
  for (let i = 0; i < params.rows.length; i++) {
    const raw = params.rows[i]!.amountInput.trim();
    if (raw && !parseAmountExpression(raw)) {
      invalidRowIndices.push(i);
    }
  }
  const splitsPrimaryNet = computeSplitRowsPrimaryNet(params.rows, params.smallestFraction);
  const rawExpected = parseSignedPrimaryAmount(
    params.expectedDirection,
    params.expectedAmountInput,
  );
  if (!rawExpected) {
    return {
      splitsPrimaryNet,
      expectedPrimarySigned: null,
      unassigned: null,
      invalidRowIndices,
      isBalanced: false,
    };
  }
  const expectedPrimarySigned = quantizeRational(rawExpected, params.smallestFraction);
  // Counter target is neg(expectedPrimarySigned), counter sum is neg(splitsPrimaryNet) => unassigned = splitsPrimaryNet - expectedPrimarySigned
  const unassigned = quantizeRational(
    subRational(splitsPrimaryNet, expectedPrimarySigned),
    params.smallestFraction,
  );
  return {
    splitsPrimaryNet,
    expectedPrimarySigned,
    unassigned,
    invalidRowIndices,
    isBalanced: unassigned.num === 0n && invalidRowIndices.length === 0,
  };
}

export function computeSplitRowRemainderFill(params: {
  readonly rows: readonly SplitAmountLineLike[];
  readonly rowIndex: number;
  readonly expectedPrimarySigned: Rational;
  readonly decimals: number;
  readonly smallestFraction?: number;
}): { readonly direction: SplitFlowDirection; readonly amountInput: string } {
  const targetCounterSum = negRational(params.expectedPrimarySigned);
  let othersCounterSum = ZERO_RATIONAL;
  for (let i = 0; i < params.rows.length; i++) {
    if (i === params.rowIndex) continue;
    const row = params.rows[i]!;
    othersCounterSum = addRational(
      othersCounterSum,
      parseSignedSplitCounterValue(row.direction, row.amountInput, params.smallestFraction),
    );
  }
  const rawRemainder = subRational(targetCounterSum, othersCounterSum);
  const remainder =
    params.smallestFraction && params.smallestFraction > 0
      ? quantizeRational(rawRemainder, params.smallestFraction)
      : rawRemainder;
  return {
    direction: isNegativeRational(remainder) ? 'in' : 'out',
    amountInput: formatDecimal(absRational(remainder), params.decimals, {
      groupThousands: false,
    }),
  };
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
    const activeRows = params.draftSplits.filter((r) => r.accountId || r.amountInput.trim());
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
      const rowVal = parseSignedSplitCounterValue(r.direction, r.amountInput);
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
