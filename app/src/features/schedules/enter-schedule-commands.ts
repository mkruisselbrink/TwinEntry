// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure occurrence hydration, date-shift calculation, validation, and command
 * builder helpers for `<te-enter-schedule-dialog>`.
 */

import {
  absRational,
  advanceScheduleDate,
  compareIsoDates,
  decimalsForSmallestFraction,
  formatDecimal,
  isCategoryAccountType,
  isKmyAutoCalcSentinel,
  isValidIsoDate,
  negRational,
  normalizeSplits,
  parseAmountExpression,
  quantizeRational,
  smallestFractionForCommodity,
  sumRationals,
  type IsoDate,
  type LedgerCommandInput,
  type LedgerState,
  type ScheduledTransaction,
  type SplitInput,
} from '@twinentry/core';
import type { EditableSplitRow } from '@twinentry/ui';
import {
  initialExpectedNetDraft,
  validateMultiSplitExpectedNet,
  validateScheduleSplitRowAmounts,
  type ExpectedNetDraft,
} from '../../shared/schedule-splits.js';

/** Target schedule occurrence descriptor passed to `openForOccurrence`. */
export interface EnterScheduleDialogTarget {
  readonly scheduleId: string;
  readonly rawDueDate: IsoDate;
  readonly adjustedDueDate: IsoDate;
}

/** Editable occurrence draft state for `<te-enter-schedule-dialog>`. */
export interface EnterScheduleDraft {
  readonly scheduleId: string;
  readonly rawDueDate: IsoDate;
  readonly initialAdjustedDueDate: IsoDate;
  readonly postDate: IsoDate;
  readonly memo: string;
  readonly initialMemo: string;
  readonly extraPrincipalInput: string;
  readonly primaryAccountId: string;
  readonly initialPrimaryAccountId: string;
  readonly primarySplitId: string;
  readonly primaryPayeeId: string;
  readonly counterRows: readonly EditableSplitRow[];
  readonly expectedNet: ExpectedNetDraft;
  readonly initialCounterSnapshot: string;
  readonly updateScheduleTemplate: boolean;
  readonly updateScheduleDates: boolean;
}

/** Validation/build outcome for submitting the enter-schedule occurrence form. */
export type EnterScheduleBuildResult =
  | { readonly ok: true; readonly command: LedgerCommandInput }
  | { readonly ok: false; readonly error: string; readonly focusExpectedNet?: boolean };

/** Serializes counter split rows into a normalized comparison string for dirty checking. */
export function snapshotCounterRows(rows: readonly EditableSplitRow[]): string {
  return JSON.stringify(
    rows.map((r) => ({
      accountId: r.accountId,
      amountInput: r.amountInput.trim(),
      direction: r.direction,
      memo: r.memo.trim(),
    })),
  );
}

/** Creates an empty `EnterScheduleDraft`. */
export function createEmptyEnterScheduleDraft(): EnterScheduleDraft {
  return {
    scheduleId: '',
    rawDueDate: '',
    initialAdjustedDueDate: '',
    postDate: '',
    memo: '',
    initialMemo: '',
    extraPrincipalInput: '',
    primaryAccountId: '',
    initialPrimaryAccountId: '',
    primarySplitId: 'S0001',
    primaryPayeeId: '',
    counterRows: [],
    expectedNet: {
      direction: 'decrease',
      amountInput: '',
      touched: false,
      invalid: false,
    },
    initialCounterSnapshot: '',
    updateScheduleTemplate: false,
    updateScheduleDates: false,
  };
}

/** Hydrates an `EnterScheduleDraft` for a target schedule occurrence, or returns `null` if missing. */
export function hydrateEnterScheduleDraft(
  ledgerState: LedgerState | undefined,
  target: EnterScheduleDialogTarget,
): EnterScheduleDraft | null {
  const sch = ledgerState?.schedules[target.scheduleId];
  if (!sch || !ledgerState) return null;

  const memo = sch.templateTransaction.memo ?? '';
  const splits = sch.templateTransaction.splits;
  const primarySplit =
    splits.find((sp) => {
      const acct = ledgerState.accounts[sp.accountId];
      return acct ? !isCategoryAccountType(acct.type) : true;
    }) ?? splits[0];

  const primaryAccountId = primarySplit?.accountId ?? '';
  const primaryAcct = ledgerState.accounts[primaryAccountId];
  const ccy =
    primaryAcct?.currencyId ??
    sch.templateTransaction.commodity ??
    ledgerState.fileMeta.baseCurrencyId;
  const dec = decimalsForSmallestFraction(smallestFractionForCommodity(ledgerState, ccy));

  const counterRows: EditableSplitRow[] = splits
    .filter((sp) => sp.id !== primarySplit?.id)
    .map((sp, i) => ({
      id: sp.id,
      key: `es-${i}-${sp.id}`,
      accountId: sp.accountId,
      payeeId: sp.payeeId,
      tagIds: sp.tagIds,
      amountInput: isKmyAutoCalcSentinel(sp.value)
        ? ''
        : formatDecimal(absRational(sp.value), dec, { groupThousands: false }),
      direction: sp.value.num >= 0n ? 'out' : 'in',
      directionTouched: true,
      memo: sp.memo ?? '',
    }));

  const expectedNet = initialExpectedNetDraft({
    ledgerState,
    currencyId: ccy,
    scheduleType: sch.type,
    primarySplitValue:
      primarySplit && !isKmyAutoCalcSentinel(primarySplit.value) ? primarySplit.value : undefined,
    counterRowCount: counterRows.length,
  });

  return {
    scheduleId: sch.id,
    rawDueDate: target.rawDueDate,
    initialAdjustedDueDate: target.adjustedDueDate,
    postDate: target.adjustedDueDate,
    memo,
    initialMemo: memo,
    extraPrincipalInput: '',
    primaryAccountId,
    initialPrimaryAccountId: primaryAccountId,
    primarySplitId: primarySplit?.id ?? 'S0001',
    primaryPayeeId: primarySplit?.payeeId ?? '',
    counterRows,
    expectedNet,
    initialCounterSnapshot: snapshotCounterRows(counterRows),
    updateScheduleTemplate: false,
    updateScheduleDates: false,
  };
}

/** Computes the next due date and finished flag when re-anchoring a schedule to `postDate`. */
export function computeShiftedNextDue(
  sch: ScheduledTransaction,
  postDate: IsoDate,
): { readonly nextDueDate: IsoDate; readonly finished: boolean } {
  const next = advanceScheduleDate(
    postDate,
    sch.occurrence,
    sch.occurrenceMultiplier,
    postDate,
    Boolean(sch.lastDayInMonth),
  );
  if (!next || (sch.endDate && compareIsoDates(next, sch.endDate) > 0)) {
    return { nextDueDate: postDate, finished: true };
  }
  return { nextDueDate: next, finished: false };
}

function buildScheduleUpdateCommand(
  sch: ScheduledTransaction,
  draft: EnterScheduleDraft,
  overrideSplits?: readonly SplitInput[],
): { readonly runBeforeEnter: boolean; readonly command: LedgerCommandInput } | null {
  const applyTemplate = draft.updateScheduleTemplate;
  const applyDates =
    draft.updateScheduleDates &&
    sch.occurrence !== 'once' &&
    draft.postDate !== draft.initialAdjustedDueDate;

  if (!applyTemplate && !applyDates) return null;

  const nextTemplateSplits =
    applyTemplate && overrideSplits && sch.type !== 'loan-payment'
      ? normalizeSplits(overrideSplits)
      : sch.templateTransaction.splits;
  const nextTemplateMemo = applyTemplate
    ? draft.memo.trim() || undefined
    : sch.templateTransaction.memo;

  // When only updating the template (not shifting schedule dates), run BEFORE
  // `enter-schedule-occurrence` so the engine's authoritative date/occurrence
  // advancement (`nextDueDate`, `lastPaymentDate`, `recordedDates`, `finished`)
  // is never clobbered by a stale snapshot.
  if (!applyDates) {
    return {
      runBeforeEnter: true,
      command: {
        type: 'upsert-schedule',
        schedule: {
          ...sch,
          templateTransaction: {
            ...sch.templateTransaction,
            memo: nextTemplateMemo,
            splits: nextTemplateSplits,
          },
        },
      },
    };
  }

  const recordedDates = sch.recordedDates.includes(draft.rawDueDate)
    ? sch.recordedDates
    : [...sch.recordedDates, draft.rawDueDate];
  const baseNext = computeShiftedNextDue(sch, draft.postDate);

  return {
    runBeforeEnter: false,
    command: {
      type: 'upsert-schedule',
      schedule: {
        ...sch,
        startDate: draft.postDate,
        nextDueDate: baseNext.nextDueDate,
        lastPaymentDate:
          !sch.lastPaymentDate || draft.postDate >= sch.lastPaymentDate
            ? draft.postDate
            : sch.lastPaymentDate,
        finished: baseNext.finished,
        recordedDates,
        templateTransaction: {
          ...sch.templateTransaction,
          postDate: baseNext.nextDueDate,
          memo: nextTemplateMemo,
          splits: nextTemplateSplits,
        },
      },
    },
  };
}

/** Validates an `EnterScheduleDraft` and builds either an `enter-schedule-occurrence` or batch command. */
export function validateAndBuildEnterScheduleCommand(
  ledgerState: LedgerState | undefined,
  draft: EnterScheduleDraft,
): EnterScheduleBuildResult | null {
  const sch = ledgerState?.schedules[draft.scheduleId];
  if (!sch || !ledgerState) return null;

  if (!isValidIsoDate(draft.postDate)) {
    return { ok: false, error: 'Enter a valid post date.' };
  }

  if (sch.type === 'loan-payment') {
    const extra = draft.extraPrincipalInput.trim()
      ? parseAmountExpression(draft.extraPrincipalInput)
      : null;
    if (draft.extraPrincipalInput.trim() && (!extra || extra.num < 0n)) {
      return { ok: false, error: 'Extra principal must be a non-negative amount.' };
    }
    const enterCmd: LedgerCommandInput = {
      type: 'enter-schedule-occurrence',
      scheduleId: sch.id,
      rawDueDate: draft.rawDueDate,
      postDate: draft.postDate,
      overrideMemo: draft.memo.trim() || undefined,
      extraPrincipal: extra && extra.num > 0n ? extra : undefined,
    };
    const updateSchPlan = buildScheduleUpdateCommand(sch, draft);
    return {
      ok: true,
      command: updateSchPlan
        ? {
            type: 'batch',
            label: `Enter "${sch.name}" & update schedule`,
            commands: updateSchPlan.runBeforeEnter
              ? [updateSchPlan.command, enterCmd]
              : [enterCmd, updateSchPlan.command],
          }
        : enterCmd,
    };
  }

  if (!draft.primaryAccountId) {
    return { ok: false, error: 'Select a primary account.' };
  }

  const primaryAcct = ledgerState.accounts[draft.primaryAccountId];
  const ccy =
    primaryAcct?.currencyId ??
    sch.templateTransaction.commodity ??
    ledgerState.fileMeta.baseCurrencyId;
  const sf = smallestFractionForCommodity(ledgerState, ccy);

  const rowAmtErr = validateScheduleSplitRowAmounts(draft.counterRows);
  if (rowAmtErr) {
    return { ok: false, error: rowAmtErr };
  }
  const totalErr = validateMultiSplitExpectedNet({
    rows: draft.counterRows,
    expected: draft.expectedNet,
    ledgerState,
    currencyId: ccy,
  });
  if (totalErr) {
    return { ok: false, error: totalErr, focusExpectedNet: true };
  }

  const builtCounters: SplitInput[] = [];
  for (const row of draft.counterRows) {
    const parsed = parseAmountExpression(row.amountInput);
    if (!parsed) continue;
    const abs = quantizeRational(absRational(parsed), sf);
    if (abs.num === 0n) continue;
    if (!row.accountId) {
      return {
        ok: false,
        error: 'Select a category or counter account for every non-zero split.',
      };
    }
    const signed = row.direction === 'out' ? abs : negRational(abs);
    builtCounters.push({
      id: row.id,
      accountId: row.accountId,
      payeeId: row.payeeId,
      tagIds: row.tagIds ?? [],
      reconcileState: 'not-reconciled',
      value: signed,
      shares: signed,
      memo: row.memo.trim() || undefined,
    });
  }

  if (builtCounters.length === 0) {
    return { ok: false, error: 'At least one split must have a non-zero amount.' };
  }

  const primarySigned = negRational(sumRationals(builtCounters.map((s) => s.value)));
  const overrideSplits: SplitInput[] = [
    {
      id: draft.primarySplitId,
      accountId: draft.primaryAccountId,
      payeeId: draft.primaryPayeeId || undefined,
      tagIds: [],
      reconcileState: 'not-reconciled',
      value: primarySigned,
      shares: primarySigned,
    },
    ...builtCounters,
  ];

  const enterCmd: LedgerCommandInput = {
    type: 'enter-schedule-occurrence',
    scheduleId: sch.id,
    rawDueDate: draft.rawDueDate,
    postDate: draft.postDate,
    overrideSplits,
    overrideMemo: draft.memo.trim() || undefined,
  };
  const updateSchPlan = buildScheduleUpdateCommand(sch, draft, overrideSplits);
  return {
    ok: true,
    command: updateSchPlan
      ? {
          type: 'batch',
          label: `Enter "${sch.name}" & update schedule`,
          commands: updateSchPlan.runBeforeEnter
            ? [updateSchPlan.command, enterCmd]
            : [enterCmd, updateSchPlan.command],
        }
      : enterCmd,
  };
}
