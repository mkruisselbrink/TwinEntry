// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure command normalization helpers for `create-amortized-loan` and `update-amortized-loan`,
 * extracted from `normalize.ts` to keep command normalizers modular and concise.
 */

import { computeAccountBalances } from '../balances.js';
import { STANDARD_ACCOUNT_IDS, type LedgerState, type LoanMetadata } from '../entities.js';
import {
  classifyLoanTemplateSplits,
  computeLoanAmortizationBreakdown,
  computeLoanPeriodicPayment,
  paymentsPerYearForFrequency,
} from '../loans.js';
import { smallestFractionForCommodity } from '../lookup.js';
import { absRational, negRational, sumRationals } from '../rational.js';
import { allocateEntityId, stripUndefinedProps } from './split-normalization.js';
import type {
  CommandCreatedIds,
  CreateAmortizedLoanSpec,
  LedgerCommandInput,
  UpdateAmortizedLoanSpec,
} from './types.js';

export interface LoanNormalizeContext {
  readonly getState: () => LedgerState;
  readonly nextUuid: () => string;
  readonly normalizeSubCommand: (cmd: LedgerCommandInput) => void;
  readonly recordCreatedIds: (ids: Partial<CommandCreatedIds>) => void;
}

export function normalizeCreateAmortizedLoan(
  spec: CreateAmortizedLoanSpec,
  ctx: LoanNormalizeContext,
): void {
  const workingState = ctx.getState();
  const name = spec.name.trim();
  if (!name) {
    throw new Error('Loan account name is required.');
  }
  const acctType = spec.accountType ?? 'loan';
  const isAssetLoan = acctType === 'asset-loan';
  const ccy = spec.currencyId ?? workingState.fileMeta.baseCurrencyId;
  const sf = smallestFractionForCommodity(workingState, ccy);
  const freq = spec.paymentFrequency ?? 'monthly';
  const py = spec.paymentsPerYear ?? paymentsPerYearForFrequency(freq);

  const computedPeriodic = computeLoanPeriodicPayment(
    spec.principalAmount,
    spec.annualRatePercent,
    spec.termMonths,
    py,
    sf,
    spec.finalPayment,
  );
  const periodicPayment =
    spec.periodicPaymentOverride && spec.periodicPaymentOverride.num > 0n
      ? absRational(spec.periodicPaymentOverride)
      : computedPeriodic;
  const firstBreakdown = computeLoanAmortizationBreakdown(
    spec.principalAmount,
    spec.annualRatePercent,
    periodicPayment,
    py,
    sf,
  );

  const loanAlloc = allocateEntityId(
    workingState.accounts,
    workingState.fileMeta.nextCounters.account,
    'A',
    undefined,
    undefined,
  );
  const schAlloc = allocateEntityId(
    workingState.schedules,
    workingState.fileMeta.nextCounters.schedule,
    'SCH',
    undefined,
    undefined,
  );

  ctx.normalizeSubCommand({
    type: 'upsert-account',
    account: {
      id: loanAlloc.id,
      name,
      type: acctType,
      parentId: isAssetLoan ? STANDARD_ACCOUNT_IDS.asset : STANDARD_ACCOUNT_IDS.liability,
      institutionId: spec.institutionId ?? null,
      currencyId: ccy,
      openingDate: spec.openingDate,
      closed: false,
      favorite: false,
      loan: stripUndefinedProps<LoanMetadata>({
        interestRatePercent: spec.annualRatePercent,
        interestRateType: spec.interestRateType ?? 'fixed',
        interestRateHistory:
          spec.interestRateHistory && Object.keys(spec.interestRateHistory).length > 0
            ? spec.interestRateHistory
            : { [spec.openingDate]: spec.annualRatePercent },
        termMonths: spec.termMonths,
        periodicPayment,
        finalPayment:
          spec.finalPayment && spec.finalPayment.num > 0n
            ? absRational(spec.finalPayment)
            : undefined,
        compoundingFrequency: py,
        interestCalculation: spec.interestCalculation,
        interestCategoryId: spec.interestCategoryId,
        scheduleId: schAlloc.id,
        borrower: spec.borrower?.trim() || undefined,
      }),
    },
  });

  if (spec.disbursementAccountId && spec.principalAmount.num !== 0n) {
    const absP = absRational(spec.principalAmount);
    const loanInitVal = isAssetLoan ? absP : negRational(absP);
    ctx.normalizeSubCommand({
      type: 'upsert-transaction',
      transaction: {
        postDate: spec.openingDate,
        entryDate: spec.openingDate,
        commodity: ccy,
        memo: `${name} — Initial loan principal`,
        splits: [
          {
            accountId: loanAlloc.id,
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: loanInitVal,
            shares: loanInitVal,
          },
          {
            accountId: spec.disbursementAccountId,
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: negRational(loanInitVal),
            shares: negRational(loanInitVal),
          },
        ],
      },
    });
  }

  const principalVal = isAssetLoan
    ? negRational(firstBreakdown.principalPortion)
    : firstBreakdown.principalPortion;
  const interestVal = isAssetLoan
    ? negRational(firstBreakdown.interestPortion)
    : firstBreakdown.interestPortion;
  const additionalTemplateSplits = (spec.additionalSplits ?? [])
    .filter((a) => a.accountId && a.amount.num !== 0n)
    .map((a, idx) => {
      const signedVal = isAssetLoan ? negRational(absRational(a.amount)) : absRational(a.amount);
      return stripUndefinedProps({
        id: `S${String(idx + 4).padStart(4, '0')}`,
        accountId: a.accountId,
        tagIds: [] as string[],
        reconcileState: 'not-reconciled' as const,
        value: signedVal,
        shares: signedVal,
        memo: a.memo?.trim() || undefined,
      });
    });
  const payVal = negRational(
    sumRationals([principalVal, interestVal, ...additionalTemplateSplits.map((sp) => sp.value)]),
  );

  ctx.normalizeSubCommand({
    type: 'upsert-schedule',
    schedule: {
      id: schAlloc.id,
      name: `${name} Payment`,
      type: 'loan-payment',
      occurrence: freq,
      occurrenceMultiplier: 1,
      startDate: spec.firstDueDate,
      nextDueDate: spec.firstDueDate,
      weekendOption: 'move-after',
      fixed: false,
      autoEnter: false,
      finished: false,
      recordedDates: [],
      templateTransaction: {
        id: '',
        uuid: ctx.nextUuid(),
        postDate: spec.firstDueDate,
        commodity: ccy,
        memo: `${name} scheduled payment`,
        splits: [
          {
            id: 'S0001',
            accountId: spec.paymentAccountId,
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: payVal,
            shares: payVal,
          },
          {
            id: 'S0002',
            accountId: loanAlloc.id,
            action: 'amortization',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: principalVal,
            shares: principalVal,
          },
          {
            id: 'S0003',
            accountId: spec.interestCategoryId,
            action: 'interest',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: interestVal,
            shares: interestVal,
          },
          ...additionalTemplateSplits,
        ],
      },
    },
  });
  ctx.recordCreatedIds({ accountId: loanAlloc.id, scheduleId: schAlloc.id });
}

export function normalizeUpdateAmortizedLoan(
  spec: UpdateAmortizedLoanSpec,
  ctx: LoanNormalizeContext,
): void {
  const workingState = ctx.getState();
  const existingAcct = workingState.accounts[spec.accountId];
  if (!existingAcct) {
    throw new Error(`Loan account "${spec.accountId}" not found.`);
  }
  const name = spec.name.trim();
  if (!name) {
    throw new Error('Loan account name is required.');
  }

  const isAssetLoan = existingAcct.type === 'asset-loan';
  const sf = smallestFractionForCommodity(workingState, existingAcct.currencyId);
  const existingSchedule = existingAcct.loan?.scheduleId
    ? workingState.schedules[existingAcct.loan.scheduleId]
    : Object.values(workingState.schedules).find(
        (sch) =>
          sch.type === 'loan-payment' &&
          sch.templateTransaction.splits.some((sp) => sp.accountId === existingAcct.id),
      );

  const freq = spec.paymentFrequency ?? existingSchedule?.occurrence ?? 'monthly';
  const py =
    spec.compoundingFrequency ??
    existingAcct.loan?.compoundingFrequency ??
    paymentsPerYearForFrequency(freq);

  let updatedHistory: Readonly<Record<string, typeof spec.annualRatePercent>> | undefined;
  if (spec.interestRateHistory && Object.keys(spec.interestRateHistory).length > 0) {
    updatedHistory = spec.interestRateHistory;
  } else if (spec.interestRateType === 'fixed') {
    const anchorDate =
      existingAcct.openingDate ??
      Object.keys(existingAcct.loan?.interestRateHistory ?? {}).sort()[0] ??
      '2000-01-01';
    updatedHistory = { [anchorDate]: spec.annualRatePercent };
  } else {
    updatedHistory = existingAcct.loan?.interestRateHistory;
  }
  const effectiveRate = spec.annualRatePercent;

  ctx.normalizeSubCommand({
    type: 'upsert-account',
    account: {
      ...existingAcct,
      name,
      institutionId:
        spec.institutionId !== undefined ? spec.institutionId : existingAcct.institutionId,
      loan: stripUndefinedProps<LoanMetadata>({
        ...existingAcct.loan,
        interestRatePercent: effectiveRate,
        interestRateType: spec.interestRateType,
        interestRateHistory: updatedHistory,
        termMonths: spec.termMonths ?? existingAcct.loan?.termMonths,
        periodicPayment: absRational(spec.periodicPayment),
        finalPayment:
          spec.finalPayment && spec.finalPayment.num > 0n
            ? absRational(spec.finalPayment)
            : undefined,
        compoundingFrequency: py,
        interestCalculation: spec.interestCalculation ?? existingAcct.loan?.interestCalculation,
        interestCategoryId: spec.interestCategoryId,
        scheduleId: existingSchedule?.id ?? existingAcct.loan?.scheduleId,
        borrower:
          spec.borrower !== undefined
            ? spec.borrower.trim() || undefined
            : existingAcct.loan?.borrower,
      }),
    },
  });

  if (!existingSchedule) return;

  const nextState = ctx.getState();
  const classified = classifyLoanTemplateSplits(
    nextState,
    existingSchedule,
    existingAcct.id,
    existingAcct.loan?.interestCategoryId,
  );
  const paymentAccountId = spec.paymentAccountId ?? classified.paySplit?.accountId;
  if (!paymentAccountId) return;

  const summary = computeAccountBalances(nextState);
  const currentPrincipal =
    summary.byAccount[existingAcct.id]?.nativeTotal ?? absRational(spec.periodicPayment);
  const breakdown = computeLoanAmortizationBreakdown(
    currentPrincipal,
    effectiveRate,
    absRational(spec.periodicPayment),
    py,
    sf,
  );
  const principalVal = isAssetLoan
    ? negRational(breakdown.principalPortion)
    : breakdown.principalPortion;
  const interestVal = isAssetLoan
    ? negRational(breakdown.interestPortion)
    : breakdown.interestPortion;

  const additionalSplits =
    spec.additionalSplits !== undefined
      ? spec.additionalSplits
          .filter((a) => a.accountId && a.amount.num !== 0n)
          .map((a, idx) => {
            const signedVal = isAssetLoan
              ? negRational(absRational(a.amount))
              : absRational(a.amount);
            return stripUndefinedProps({
              id: `S${String(idx + 4).padStart(4, '0')}`,
              accountId: a.accountId,
              tagIds: [] as string[],
              reconcileState: 'not-reconciled' as const,
              value: signedVal,
              shares: signedVal,
              memo: a.memo?.trim() || undefined,
            });
          })
      : classified.additionalSplits.map((sp) => ({
          ...sp,
          reconcileState: 'not-reconciled' as const,
          reconcileDate: undefined,
        }));

  const payVal = negRational(
    sumRationals([principalVal, interestVal, ...additionalSplits.map((sp) => sp.value)]),
  );

  ctx.normalizeSubCommand({
    type: 'upsert-schedule',
    schedule: {
      ...existingSchedule,
      occurrence: freq,
      nextDueDate: spec.nextDueDate ?? existingSchedule.nextDueDate,
      templateTransaction: {
        ...existingSchedule.templateTransaction,
        splits: [
          {
            id: classified.paySplit?.id ?? 'S0001',
            accountId: paymentAccountId,
            payeeId: classified.paySplit?.payeeId,
            tagIds: classified.paySplit?.tagIds ?? [],
            reconcileState: 'not-reconciled',
            value: payVal,
            shares: payVal,
            memo: classified.paySplit?.memo,
            kmyMeta: classified.paySplit?.kmyMeta,
          },
          {
            id: classified.loanSplit?.id ?? 'S0002',
            accountId: existingAcct.id,
            payeeId: classified.loanSplit?.payeeId,
            action: 'amortization',
            tagIds: classified.loanSplit?.tagIds ?? [],
            reconcileState: 'not-reconciled',
            value: principalVal,
            shares: principalVal,
            memo: classified.loanSplit?.memo,
            kmyMeta: classified.loanSplit?.kmyMeta,
          },
          {
            id: classified.interestSplit?.id ?? 'S0003',
            accountId: spec.interestCategoryId,
            payeeId: classified.interestSplit?.payeeId ?? classified.paySplit?.payeeId,
            action: 'interest',
            tagIds: classified.interestSplit?.tagIds ?? [],
            reconcileState: 'not-reconciled',
            value: interestVal,
            shares: interestVal,
            memo: classified.interestSplit?.memo,
            kmyMeta: classified.interestSplit?.kmyMeta,
          },
          ...additionalSplits,
        ],
      },
    },
  });
}
