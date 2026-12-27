// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure draft hydration, validation, and `upsert-schedule` command builder
 * for `<te-schedule-editor-dialog>`.
 */

import {
  absRational,
  decimalsForSmallestFraction,
  formatDecimal,
  isCategoryAccountType,
  isKmyAutoCalcSentinel,
  isStandardRootAccountId,
  isValidIsoDate,
  negRational,
  parseAmountExpression,
  quantizeRational,
  smallestFractionForCommodity,
  sumRationals,
  type IsoDate,
  type LedgerCommandInput,
  type LedgerState,
  type ScheduleFrequency,
  type ScheduleType,
  type ScheduledTransaction,
  type Split,
  type WeekendOption,
} from '@twinentry/core';
import type { EditableSplitRow } from '@twinentry/ui';
import {
  defaultScheduleCounterCategoryId,
  initialExpectedNetDraft,
  validateMultiSplitExpectedNet,
  validateScheduleSplitRowAmounts,
  type ExpectedNetDraft,
} from './schedule-splits.js';

/** Frequency dropdown options supported by `<te-schedule-editor-dialog>`. */
export const SCHEDULE_FREQUENCIES: ReadonlyArray<{
  readonly value: ScheduleFrequency;
  readonly label: string;
}> = [
  { value: 'once', label: 'Once' },
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'every-other-week', label: 'Every 2 weeks' },
  { value: 'every-half-month', label: 'Twice a month' },
  { value: 'every-three-weeks', label: 'Every 3 weeks' },
  { value: 'every-thirty-days', label: 'Every 30 days' },
  { value: 'every-four-weeks', label: 'Every 4 weeks' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'every-eight-weeks', label: 'Every 8 weeks' },
  { value: 'every-two-months', label: 'Every 2 months' },
  { value: 'every-three-months', label: 'Quarterly (3 months)' },
  { value: 'every-four-months', label: 'Every 4 months' },
  { value: 'twice-yearly', label: 'Twice a year' },
  { value: 'yearly', label: 'Yearly' },
  { value: 'every-other-year', label: 'Every 2 years' },
];

/** Editable form draft state for `<te-schedule-editor-dialog>`. */
export interface ScheduleEditorDraft {
  readonly editingId: string;
  readonly schName: string;
  readonly schType: ScheduleType;
  readonly occurrence: ScheduleFrequency;
  readonly occurrenceMultiplier: number;
  readonly startDate: IsoDate;
  readonly nextDueDate: IsoDate;
  readonly endDate: IsoDate;
  readonly weekendOption: WeekendOption;
  readonly lastDayInMonth: boolean;
  readonly fixed: boolean;
  readonly autoEnter: boolean;
  readonly primaryAccountId: string;
  readonly payeeId: string;
  readonly memo: string;
  readonly counterSplits: readonly EditableSplitRow[];
  readonly expectedNet: ExpectedNetDraft;
}

/** Validation/build outcome for submitting the schedule editor form. */
export type ScheduleEditorBuildResult =
  | { readonly ok: true; readonly command: LedgerCommandInput }
  | { readonly ok: false; readonly error: string; readonly focusExpectedNet?: boolean };

function firstPaymentAccountId(ledgerState: LedgerState | undefined): string {
  if (!ledgerState) return '';
  return (
    Object.values(ledgerState.accounts).find(
      (a) => !isStandardRootAccountId(a.id) && !isCategoryAccountType(a.type) && !a.closed,
    )?.id ?? ''
  );
}

/** Creates a blank schedule editor draft initialized with `defaultDate`. */
export function createEmptyScheduleEditorDraft(
  ledgerState: LedgerState | undefined,
  defaultDate: IsoDate,
): ScheduleEditorDraft {
  return {
    editingId: '',
    schName: '',
    schType: 'bill',
    occurrence: 'monthly',
    occurrenceMultiplier: 1,
    startDate: defaultDate,
    nextDueDate: defaultDate,
    endDate: '',
    weekendOption: 'move-after',
    lastDayInMonth: false,
    fixed: true,
    autoEnter: false,
    primaryAccountId: firstPaymentAccountId(ledgerState),
    payeeId: '',
    memo: '',
    counterSplits: [
      {
        key: 'se-0',
        accountId: defaultScheduleCounterCategoryId(ledgerState, 'bill'),
        amountInput: '',
        direction: 'out',
        memo: '',
      },
    ],
    expectedNet: {
      direction: 'decrease',
      amountInput: '',
      touched: false,
      invalid: false,
    },
  };
}

/** Hydrates a `ScheduleEditorDraft` from an existing or unsaved `ScheduledTransaction` record. */
export function hydrateScheduleEditorDraftFromRecord(
  ledgerState: LedgerState | undefined,
  sch: Omit<ScheduledTransaction, 'id' | 'uuid'> & { readonly id?: string },
): ScheduleEditorDraft | null {
  if (!ledgerState) return null;

  const splits = sch.templateTransaction.splits;
  const primarySplit =
    splits.find((sp) => {
      const acct = ledgerState.accounts[sp.accountId];
      return acct ? !isCategoryAccountType(acct.type) : true;
    }) ?? splits[0];

  const primaryAccountId = primarySplit?.accountId ?? firstPaymentAccountId(ledgerState);
  const payeeId = primarySplit?.payeeId || splits.find((sp) => Boolean(sp.payeeId))?.payeeId || '';

  const primaryAcct = ledgerState.accounts[primaryAccountId];
  const ccy =
    primaryAcct?.currencyId ??
    sch.templateTransaction.commodity ??
    ledgerState.fileMeta.baseCurrencyId;
  const dec = decimalsForSmallestFraction(smallestFractionForCommodity(ledgerState, ccy));

  const others = splits.filter((sp) => sp.id !== primarySplit?.id);
  const counterSplits: EditableSplitRow[] =
    others.length > 0
      ? others.map((sp, i) => ({
          id: sp.id,
          key: `se-${i}-${sp.id}`,
          accountId: sp.accountId,
          amountInput: isKmyAutoCalcSentinel(sp.value)
            ? ''
            : formatDecimal(absRational(sp.value), dec, { groupThousands: false }),
          // Positive counter-split means primary account paid money out
          direction: sp.value.num >= 0n ? 'out' : 'in',
          directionTouched: true,
          memo: sp.memo ?? '',
        }))
      : [
          {
            key: 'se-0',
            accountId: defaultScheduleCounterCategoryId(ledgerState, sch.type),
            amountInput: '',
            direction: sch.type === 'deposit' ? 'in' : 'out',
            memo: '',
          },
        ];

  const expectedNet = initialExpectedNetDraft({
    ledgerState,
    currencyId: ccy,
    scheduleType: sch.type,
    primarySplitValue:
      primarySplit && !isKmyAutoCalcSentinel(primarySplit.value) ? primarySplit.value : undefined,
    counterRowCount: counterSplits.length,
  });

  return {
    editingId: sch.id ?? '',
    schName: sch.name,
    schType: sch.type,
    occurrence: sch.occurrence,
    occurrenceMultiplier: Math.max(1, sch.occurrenceMultiplier || 1),
    startDate: sch.startDate,
    nextDueDate: sch.nextDueDate,
    endDate: sch.endDate ?? '',
    weekendOption: sch.weekendOption,
    lastDayInMonth: Boolean(sch.lastDayInMonth),
    fixed: sch.fixed,
    autoEnter: sch.autoEnter,
    primaryAccountId,
    payeeId,
    memo: sch.templateTransaction.memo ?? '',
    counterSplits,
    expectedNet,
  };
}

/** Hydrates a `ScheduleEditorDraft` from an existing schedule ID, or returns `null` if missing. */
export function hydrateScheduleEditorDraft(
  ledgerState: LedgerState | undefined,
  scheduleId: string,
): ScheduleEditorDraft | null {
  const sch = ledgerState?.schedules[scheduleId];
  if (!sch || !ledgerState) return null;
  return hydrateScheduleEditorDraftFromRecord(ledgerState, sch);
}

/** Validates a `ScheduleEditorDraft` and builds an `upsert-schedule` command. */
export function validateAndBuildUpsertScheduleCommand(
  ledgerState: LedgerState,
  draft: ScheduleEditorDraft,
): ScheduleEditorBuildResult {
  const name = draft.schName.trim();
  if (!name) {
    return { ok: false, error: 'Schedule name is required.' };
  }
  if (!draft.primaryAccountId) {
    return { ok: false, error: 'Select a primary account.' };
  }
  if (!isValidIsoDate(draft.startDate) || !isValidIsoDate(draft.nextDueDate)) {
    return { ok: false, error: 'Enter valid Start and Next Due dates.' };
  }
  if (draft.endDate.trim() && !isValidIsoDate(draft.endDate)) {
    return { ok: false, error: 'End Date must be a valid YYYY-MM-DD date or left blank.' };
  }

  const existing = draft.editingId ? ledgerState.schedules[draft.editingId] : undefined;
  const primaryAcct = ledgerState.accounts[draft.primaryAccountId];
  const ccy =
    primaryAcct?.currencyId ??
    existing?.templateTransaction.commodity ??
    ledgerState.fileMeta.baseCurrencyId;
  const sf = smallestFractionForCommodity(ledgerState, ccy);

  const rowAmtErr = validateScheduleSplitRowAmounts(draft.counterSplits);
  if (rowAmtErr) {
    return { ok: false, error: rowAmtErr };
  }

  const totalErr = validateMultiSplitExpectedNet({
    rows: draft.counterSplits,
    expected: draft.expectedNet,
    ledgerState,
    currencyId: ccy,
  });
  if (totalErr) {
    return { ok: false, error: totalErr, focusExpectedNet: true };
  }

  const builtCounters: Split[] = [];
  for (let i = 0; i < draft.counterSplits.length; i++) {
    const row = draft.counterSplits[i]!;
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
    const signedVal = row.direction === 'out' ? abs : negRational(abs);
    builtCounters.push({
      id: row.id || `S${String(i + 2).padStart(4, '0')}`,
      accountId: row.accountId,
      payeeId: draft.payeeId || undefined,
      tagIds: [],
      reconcileState: 'not-reconciled',
      value: signedVal,
      shares: signedVal,
      memo: row.memo.trim() || undefined,
    });
  }

  if (builtCounters.length === 0) {
    return { ok: false, error: 'Add at least one split with a non-zero amount.' };
  }

  const primarySigned = negRational(sumRationals(builtCounters.map((s) => s.value)));
  const existingPrimary = existing?.templateTransaction.splits.find(
    (s) => s.accountId === draft.primaryAccountId,
  );

  return {
    ok: true,
    command: {
      type: 'upsert-schedule',
      schedule: {
        ...(existing ?? {}),
        id: existing?.id,
        uuid: existing?.uuid,
        name,
        type: draft.schType,
        occurrence: draft.occurrence,
        occurrenceMultiplier: Math.max(1, Math.trunc(draft.occurrenceMultiplier || 1)),
        startDate: draft.startDate,
        nextDueDate: draft.nextDueDate,
        endDate: draft.endDate.trim() || undefined,
        weekendOption: draft.weekendOption,
        lastDayInMonth: draft.lastDayInMonth,
        fixed: draft.fixed,
        autoEnter: draft.autoEnter,
        finished: existing?.finished ?? false,
        recordedDates: existing?.recordedDates ?? [],
        templateTransaction: {
          ...(existing?.templateTransaction ?? { id: '', uuid: '' }),
          postDate: draft.nextDueDate,
          commodity: ccy,
          memo: draft.memo.trim() || undefined,
          splits: [
            {
              id: existingPrimary?.id ?? 'S0001',
              accountId: draft.primaryAccountId,
              payeeId: draft.payeeId || undefined,
              tagIds: existingPrimary?.tagIds ?? [],
              reconcileState: 'not-reconciled',
              value: primarySigned,
              shares: primarySigned,
              memo: existingPrimary?.memo,
              kmyMeta: existingPrimary?.kmyMeta,
            },
            ...builtCounters,
          ],
        },
      },
    },
  };
}
