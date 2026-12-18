// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Shared multi-split total sanity-check state, remainder fill, submit validation, and
 * Lit template section for `<te-enter-schedule-dialog>` and `<te-schedule-editor-dialog>`.
 */

import {
  absRational,
  computeScheduleMultiSplitBalance,
  computeSplitRowRemainderFill,
  computeSplitRowsPrimaryNet,
  currencySpecForCommodity,
  decimalsForSmallestFraction,
  directionLabelsForAccount,
  formatDecimal,
  formatMoney,
  isCategoryAccountType,
  isStandardRootAccountId,
  parseAmountExpression,
  smallestFractionForCommodity,
  type Account,
  type LedgerState,
  type PrimaryFlowDirection,
  type Rational,
  type ScheduleType,
  type SplitAmountLineLike,
} from '@twinentry/core';
import type { AccountPickerOption, EditableSplitRow } from '@twinentry/ui';
import { html, nothing, type TemplateResult } from 'lit';

export interface ExpectedNetDraft {
  readonly direction: PrimaryFlowDirection;
  readonly amountInput: string;
  readonly touched: boolean;
  readonly invalid: boolean;
}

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

export interface RenderScheduleSplitsSectionParams {
  readonly ledgerState: LedgerState;
  readonly primaryAccount: Account | undefined;
  readonly currencyId: string;
  readonly scheduleType: ScheduleType;
  readonly rows: readonly EditableSplitRow[];
  readonly counterOptions: readonly AccountPickerOption[];
  readonly expected: ExpectedNetDraft;
  readonly defaultCategoryId: string;
  readonly headerLabel: string;
  readonly testIdPrefix: 'es-' | 'se-';
  readonly addButtonTestId: string;
  readonly accountTestIdPrefix?: string;
  readonly amountTestIdPrefix?: string;
  readonly memoPlaceholder?: string;
  readonly onExpectedChange: (next: ExpectedNetDraft) => void;
  readonly onRowsChange: (
    rows: readonly EditableSplitRow[],
    nextExpected: ExpectedNetDraft,
  ) => void;
}

export function renderScheduleSplitsSection(p: RenderScheduleSplitsSectionParams): TemplateResult {
  const ccySpec = currencySpecForCommodity(p.ledgerState, p.currencyId);
  const sf = smallestFractionForCommodity(p.ledgerState, p.currencyId);
  const decimals = decimalsForSmallestFraction(sf);
  const dirLabels = p.primaryAccount
    ? directionLabelsForAccount(p.primaryAccount)
    : { decrease: 'Payment', increase: 'Deposit' };

  const bal = computeScheduleMultiSplitBalance({
    rows: p.rows,
    expectedDirection: p.expected.direction,
    expectedAmountInput: p.expected.amountInput,
    smallestFraction: sf,
  });
  const formattedSplitsNet = formatMoney(bal.splitsPrimaryNet, ccySpec, sf);
  const formattedUnassigned =
    bal.unassigned !== null ? formatMoney(bal.unassigned, ccySpec, sf) : '';
  const isMultiSplit = p.rows.length > 1;
  const acctLabel = p.primaryAccount?.name ?? 'Primary Account';

  return html`
    ${
      isMultiSplit
        ? html`
            <te-split-total-bar
              currencyId=${p.currencyId}
              .direction=${p.expected.direction}
              decreaseLabel=${dirLabels.decrease}
              increaseLabel=${dirLabels.increase}
              .expectedAmountInput=${p.expected.amountInput}
              formattedSplitsNet=${formattedSplitsNet}
              formattedUnassigned=${formattedUnassigned}
              .isBalanced=${bal.isBalanced}
              .hasInvalidSplitAmount=${bal.invalidRowIndices.length > 0}
              .invalid=${p.expected.invalid}
              testIdPrefix="${p.testIdPrefix}total-"
              @direction-change=${(e: CustomEvent<{ direction: PrimaryFlowDirection }>) =>
                p.onExpectedChange({
                  ...p.expected,
                  direction: e.detail.direction,
                  touched: true,
                  invalid: false,
                })}
              @expected-amount-input=${(e: CustomEvent<{ value: string }>) =>
                p.onExpectedChange({
                  ...p.expected,
                  amountInput: e.detail.value,
                  touched: true,
                  invalid: false,
                })}
              @use-splits-sum=${() =>
                p.onExpectedChange(
                  buildExpectedNetFromSplitsSum({
                    rows: p.rows,
                    fallbackDirection: p.expected.direction,
                    ledgerState: p.ledgerState,
                    currencyId: p.currencyId,
                  }),
                )}
            ></te-split-total-bar>
          `
        : nothing
    }

    <te-splits-editor
      .rows=${p.rows}
      .options=${p.counterOptions}
      directionStyle="segmented"
      amountCurrencyLabel=${p.currencyId}
      .showColumnHeaders=${true}
      .showRemainderButton=${isMultiSplit && bal.expectedPrimarySigned !== null}
      addButtonTestId=${p.addButtonTestId}
      accountTestIdPrefix=${p.accountTestIdPrefix ?? ''}
      amountTestIdPrefix=${p.amountTestIdPrefix ?? ''}
      memoPlaceholder=${p.memoPlaceholder ?? 'Split memo'}
      .defaultDirection=${p.scheduleType === 'deposit' ? 'in' : 'out'}
      .defaultAccountId=${p.defaultCategoryId}
      @rows-change=${(e: CustomEvent<{ rows: readonly EditableSplitRow[] }>) => {
        const nextRows = e.detail.rows.map((r, i) => {
          const prev = p.rows[i];
          if (!r.directionTouched && r.accountId && r.accountId !== prev?.accountId) {
            const picked = p.ledgerState.accounts[r.accountId];
            if (picked?.type === 'income') return { ...r, direction: 'in' as const };
            if (picked?.type === 'expense') return { ...r, direction: 'out' as const };
          }
          return r;
        });
        const nextExpected = syncExpectedNetOnRowCountChange({
          prevRows: p.rows,
          nextRows,
          currentExpected: p.expected,
          ledgerState: p.ledgerState,
          currencyId: p.currencyId,
        });
        p.onRowsChange(nextRows, nextExpected);
      }}
      @fill-split-remainder=${(e: CustomEvent<{ index: number }>) => {
        if (!bal.expectedPrimarySigned) return;
        const fill = computeSplitRowRemainderFill({
          rows: p.rows,
          rowIndex: e.detail.index,
          expectedPrimarySigned: bal.expectedPrimarySigned,
          decimals,
          smallestFraction: sf,
        });
        const updated = p.rows.map((r, i) =>
          i === e.detail.index
            ? {
                ...r,
                direction: fill.direction,
                directionTouched: true,
                amountInput: fill.amountInput,
              }
            : r,
        );
        p.onRowsChange(updated, { ...p.expected, invalid: false });
      }}
    >
      <strong slot="header">${p.headerLabel}</strong>
      <span slot="header-status" class="te-badge" data-testid="${p.testIdPrefix}splits-sum-badge">
        Net on ${acctLabel}: <strong class="te-num">${formattedSplitsNet}</strong>
      </span>
    </te-splits-editor>
  `;
}
