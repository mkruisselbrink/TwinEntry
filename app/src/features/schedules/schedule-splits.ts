// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure multi-split expected-net draft state, balance computation, and validation
 * helpers shared by `<te-schedule-splits-editor>`, `<te-enter-schedule-dialog>`,
 * and `<te-schedule-editor-dialog>`.
 */

import {
  absRational,
  computeScheduleMultiSplitBalance,
  computeSplitRowsPrimaryNet,
  currencySpecForCommodity,
  decimalsForSmallestFraction,
  formatDecimal,
  formatMoney,
  isCategoryAccountType,
  isStandardRootAccountId,
  parseAmountExpression,
  smallestFractionForCommodity,
  type LedgerState,
  type PrimaryFlowDirection,
  type Rational,
  type ScheduleType,
  type SplitAmountLineLike,
} from '@twinentry/core';

/** Expected net flow and amount confirmation draft for multi-split schedules. */
export interface ExpectedNetDraft {
  readonly direction: PrimaryFlowDirection;
  readonly amountInput: string;
  readonly touched: boolean;
  readonly invalid: boolean;
}

/** Resolves the default counter category ID (`income` for deposits, `expense` otherwise). */
export function defaultScheduleCounterCategoryId(
  ledgerState: LedgerState | undefined,
  scheduleType: ScheduleType,
): string {
  if (!ledgerState) return '';
  const preferredType = scheduleType === 'deposit' ? 'income' : 'expense';
  const categories = Object.values(ledgerState.accounts).filter(
    (a) => !isStandardRootAccountId(a.id) && isCategoryAccountType(a.type) && !a.closed,
  );
  return (categories.find((a) => a.type === preferredType) ?? categories[0])?.id ?? '';
}

/** Initializes `ExpectedNetDraft` from a schedule's primary split and counter-row count. */
export function initialExpectedNetDraft(params: {
  readonly ledgerState: LedgerState;
  readonly currencyId: string;
  readonly scheduleType: ScheduleType;
  readonly primarySplitValue: Rational | undefined;
  readonly counterRowCount: number;
}): ExpectedNetDraft {
  const defaultDir: PrimaryFlowDirection =
    params.scheduleType === 'deposit' ? 'increase' : 'decrease';
  if (params.counterRowCount <= 1 || !params.primarySplitValue) {
    return {
      direction: defaultDir,
      amountInput: '',
      touched: false,
      invalid: false,
    };
  }
  const sf = smallestFractionForCommodity(params.ledgerState, params.currencyId);
  const dec = decimalsForSmallestFraction(sf);
  return {
    direction:
      params.primarySplitValue.num === 0n
        ? defaultDir
        : params.primarySplitValue.num > 0n
          ? 'increase'
          : 'decrease',
    amountInput: formatDecimal(absRational(params.primarySplitValue), dec, {
      groupThousands: false,
    }),
    touched: true,
    invalid: false,
  };
}

/**
 * Keeps Expected Net synchronized across 1-split <-> multi-split transitions:
 * - Collapsing `2+ -> 1` clears any hidden multi-split override so single-split editing stays unobstructed.
 * - Expanding `1 -> 2+` seeds Expected Net from row 1 (if non-zero) so `Remainder` works immediately,
 *   or leaves Expected Net empty when row 1 is blank so the user confirms the total.
 */
export function syncExpectedNetOnRowCountChange(params: {
  readonly prevRows: readonly SplitAmountLineLike[];
  readonly nextRows: readonly SplitAmountLineLike[];
  readonly currentExpected: ExpectedNetDraft;
  readonly ledgerState: LedgerState;
  readonly currencyId: string;
}): ExpectedNetDraft {
  if (params.prevRows.length > 1 && params.nextRows.length <= 1) {
    return {
      direction: params.currentExpected.direction,
      amountInput: '',
      touched: false,
      invalid: false,
    };
  }
  if (
    params.prevRows.length <= 1 &&
    params.nextRows.length > 1 &&
    !params.currentExpected.touched &&
    !params.currentExpected.amountInput.trim()
  ) {
    const sf = smallestFractionForCommodity(params.ledgerState, params.currencyId);
    const prevNet = computeSplitRowsPrimaryNet(params.prevRows, sf);
    if (prevNet.num !== 0n) {
      const dec = decimalsForSmallestFraction(sf);
      return {
        direction: prevNet.num > 0n ? 'increase' : 'decrease',
        amountInput: formatDecimal(absRational(prevNet), dec, { groupThousands: false }),
        touched: false,
        invalid: false,
      };
    }
  }
  return { ...params.currentExpected, invalid: false };
}

/** Populates `ExpectedNetDraft` directly from the sum of `rows`. */
export function buildExpectedNetFromSplitsSum(params: {
  readonly rows: readonly SplitAmountLineLike[];
  readonly fallbackDirection: PrimaryFlowDirection;
  readonly ledgerState: LedgerState;
  readonly currencyId: string;
}): ExpectedNetDraft {
  const sf = smallestFractionForCommodity(params.ledgerState, params.currencyId);
  const net = computeSplitRowsPrimaryNet(params.rows, sf);
  const dec = decimalsForSmallestFraction(sf);
  return {
    direction: net.num === 0n ? params.fallbackDirection : net.num > 0n ? 'increase' : 'decrease',
    amountInput: formatDecimal(absRational(net), dec, { groupThousands: false }),
    touched: true,
    invalid: false,
  };
}

/** Validates that every non-empty split row amount parses as a valid expression. */
export function validateScheduleSplitRowAmounts(
  rows: readonly SplitAmountLineLike[],
): string | null {
  for (let i = 0; i < rows.length; i++) {
    const raw = rows[i]!.amountInput.trim();
    if (raw && !parseAmountExpression(raw)) {
      return `Enter a valid amount expression on split ${i + 1}.`;
    }
  }
  return null;
}

/** Validates row amount expressions and checks multi-split expected net balance. */
export function validateMultiSplitExpectedNet(params: {
  readonly rows: readonly SplitAmountLineLike[];
  readonly expected: ExpectedNetDraft;
  readonly ledgerState: LedgerState;
  readonly currencyId: string;
}): string | null {
  const rowErr = validateScheduleSplitRowAmounts(params.rows);
  if (rowErr) return rowErr;
  if (params.rows.length <= 1) return null;
  const ccySpec = currencySpecForCommodity(params.ledgerState, params.currencyId);
  const sf = smallestFractionForCommodity(params.ledgerState, params.currencyId);
  const bal = computeScheduleMultiSplitBalance({
    rows: params.rows,
    expectedDirection: params.expected.direction,
    expectedAmountInput: params.expected.amountInput,
    smallestFraction: sf,
  });

  if (bal.expectedPrimarySigned === null) {
    return 'Enter the expected net total on the primary account (or click = Splits Sum) to confirm all splits.';
  }
  if (!bal.isBalanced && bal.unassigned !== null) {
    const fmtSum = formatMoney(bal.splitsPrimaryNet, ccySpec, sf);
    const fmtExp = formatMoney(bal.expectedPrimarySigned, ccySpec, sf);
    const fmtDiff = formatMoney(bal.unassigned, ccySpec, sf);
    return `Splits sum (${fmtSum}) does not match expected net (${fmtExp}) — Unassigned: ${fmtDiff}.`;
  }
  return null;
}
