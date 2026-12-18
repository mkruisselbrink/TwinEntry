// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure preview calculation and command submission helpers for `<te-reconcile-setup-dialog>`.
 */

import {
  STANDARD_ACCOUNT_IDS,
  ZERO_RATIONAL,
  addRational,
  computeAccountBalances,
  findPayeeByName,
  fromDisplayAccountBalance,
  isLiabilityAccountType,
  isValidIsoDate,
  negRational,
  parseAmountExpression,
  quantizeRational,
  smallestFractionForCommodity,
  subRational,
  toDisplayAccountBalance,
  type Account,
  type IsoDate,
  type LedgerState,
  type Rational,
} from '@twinentry/core';
import { emitLedgerCommand } from '../../state/command-event.js';

export interface ReconcileSetupPreview {
  readonly isLiability: boolean;
  readonly effectiveDate: IsoDate;
  readonly displayStartingReconciled: Rational;
  readonly displayProjectedCleared: Rational;
  readonly displayProjectedDiff: Rational | null;
}

export function resolveDefaultReconcileAdjustmentPayeeName(
  ledgerState: LedgerState,
  account: Account,
): string {
  if (!account.institutionId) return '';
  return ledgerState.institutions[account.institutionId]?.name ?? '';
}

export function resolveDefaultReconcileInterestCategoryId(ledgerState?: LedgerState): string {
  const accounts = Object.values(ledgerState?.accounts ?? {});
  return (
    accounts.find(
      (a) => a.type === 'income' && !a.closed && /interest|dividend|reward|cashback/i.test(a.name),
    )?.id ??
    accounts.find((a) => a.type === 'income' && !a.closed)?.id ??
    STANDARD_ACCOUNT_IDS.income
  );
}

export function resolveDefaultReconcileChargeCategoryId(ledgerState?: LedgerState): string {
  const accounts = Object.values(ledgerState?.accounts ?? {});
  return (
    accounts.find(
      (a) =>
        a.type === 'expense' &&
        !a.closed &&
        /interest|finance|bank|fee|charge|service/i.test(a.name),
    )?.id ??
    accounts.find((a) => a.type === 'expense' && !a.closed)?.id ??
    STANDARD_ACCOUNT_IDS.expense
  );
}

export function computeReconcileSetupPreview(params: {
  readonly ledgerState: LedgerState;
  readonly account: Account;
  readonly statementDate: IsoDate;
  readonly referenceDate: IsoDate;
  readonly endingBalanceInput: string;
  readonly interestAmountInput: string;
  readonly chargeAmountInput: string;
}): ReconcileSetupPreview {
  const { ledgerState, account, statementDate, referenceDate } = params;
  const isLiability = isLiabilityAccountType(account.type);
  const sf = smallestFractionForCommodity(ledgerState, account.currencyId);
  const effectiveDate = isValidIsoDate(statementDate) ? statementDate : referenceDate;

  const snap = computeAccountBalances(ledgerState, effectiveDate);
  const acctBal = snap.byAccount[account.id];
  const startingReconciled = acctBal?.nativeReconciled ?? ZERO_RATIONAL;
  const currentCleared = acctBal?.nativeCleared ?? ZERO_RATIONAL;

  const previewInterest = params.interestAmountInput.trim()
    ? (parseAmountExpression(params.interestAmountInput) ?? ZERO_RATIONAL)
    : ZERO_RATIONAL;
  const previewCharge = params.chargeAmountInput.trim()
    ? (parseAmountExpression(params.chargeAmountInput) ?? ZERO_RATIONAL)
    : ZERO_RATIONAL;

  const internalProjectedCleared = subRational(
    addRational(
      currentCleared,
      previewInterest.num > 0n ? quantizeRational(previewInterest, sf) : ZERO_RATIONAL,
    ),
    previewCharge.num > 0n ? quantizeRational(previewCharge, sf) : ZERO_RATIONAL,
  );

  const displayStartingReconciled = toDisplayAccountBalance(account.type, startingReconciled);
  const displayProjectedCleared = toDisplayAccountBalance(account.type, internalProjectedCleared);

  const parsedDisplayEnding = params.endingBalanceInput.trim()
    ? parseAmountExpression(params.endingBalanceInput)
    : null;
  const displayProjectedDiff = parsedDisplayEnding
    ? subRational(quantizeRational(parsedDisplayEnding, sf), displayProjectedCleared)
    : null;

  return {
    isLiability,
    effectiveDate,
    displayStartingReconciled,
    displayProjectedCleared,
    displayProjectedDiff,
  };
}

export function parseInternalEndingBalanceInput(
  ledgerState: LedgerState,
  account: Account,
  endingBalanceInput: string,
): Rational | null {
  const parsedDisplay = parseAmountExpression(endingBalanceInput);
  if (!parsedDisplay) return null;
  const sf = smallestFractionForCommodity(ledgerState, account.currencyId);
  const qDisplay = quantizeRational(parsedDisplay, sf);
  return fromDisplayAccountBalance(account.type, qDisplay);
}

export function dispatchReconcileAdjustments(params: {
  readonly host: HTMLElement;
  readonly ledgerState: LedgerState;
  readonly account: Account;
  readonly statementDate: IsoDate;
  readonly payeeNameInput: string;
  readonly qInterest: Rational;
  readonly interestCategoryId: string;
  readonly qCharge: Rational;
  readonly chargeCategoryId: string;
}): string | null {
  const { host, account, statementDate, qInterest, qCharge } = params;
  const ccy = account.currencyId;
  const isLiability = isLiabilityAccountType(account.type);
  const trimmedPayee = params.payeeNameInput.trim();
  let currentState = params.ledgerState;
  let resolvedPayeeId = trimmedPayee ? findPayeeByName(currentState, trimmedPayee)?.id : undefined;

  const txKey = qInterest.num > 0n && qCharge.num > 0n ? `reconcile-adj-${Date.now()}` : undefined;

  if (qCharge.num > 0n) {
    const targetExpenseId = params.chargeCategoryId || STANDARD_ACCOUNT_IDS.expense;
    const chargeMemo = isLiability ? 'Statement finance charge' : 'Bank statement charge';
    const out = emitLedgerCommand(
      host,
      {
        type: 'upsert-transaction',
        newPayeeName: !resolvedPayeeId && trimmedPayee ? trimmedPayee : undefined,
        transaction: {
          postDate: statementDate,
          commodity: ccy,
          memo: chargeMemo,
          splits: [
            {
              accountId: account.id,
              payeeId: resolvedPayeeId,
              tagIds: [],
              reconcileState: 'cleared',
              value: negRational(qCharge),
              shares: negRational(qCharge),
              memo: chargeMemo,
            },
            {
              accountId: targetExpenseId,
              payeeId: resolvedPayeeId,
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: qCharge,
              shares: qCharge,
              memo: chargeMemo,
            },
          ],
        },
      },
      txKey,
    );
    if (!out.ok) {
      return out.error;
    }
    currentState = out.result.state;
    if (!resolvedPayeeId && trimmedPayee) {
      resolvedPayeeId =
        out.result.createdIds.payeeId ?? findPayeeByName(currentState, trimmedPayee)?.id;
    }
  }

  if (qInterest.num > 0n) {
    const targetIncomeId = params.interestCategoryId || STANDARD_ACCOUNT_IDS.income;
    const interestMemo = isLiability ? 'Statement credit / rewards' : 'Bank statement interest';
    const out = emitLedgerCommand(
      host,
      {
        type: 'upsert-transaction',
        newPayeeName: !resolvedPayeeId && trimmedPayee ? trimmedPayee : undefined,
        transaction: {
          postDate: statementDate,
          commodity: ccy,
          memo: interestMemo,
          splits: [
            {
              accountId: account.id,
              payeeId: resolvedPayeeId,
              tagIds: [],
              reconcileState: 'cleared',
              value: qInterest,
              shares: qInterest,
              memo: interestMemo,
            },
            {
              accountId: targetIncomeId,
              payeeId: resolvedPayeeId,
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: negRational(qInterest),
              shares: negRational(qInterest),
              memo: interestMemo,
            },
          ],
        },
      },
      txKey,
    );
    if (!out.ok) {
      return out.error;
    }
  }

  return null;
}
