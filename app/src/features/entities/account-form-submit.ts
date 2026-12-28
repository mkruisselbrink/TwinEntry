// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Validation, lossless passthrough preservation, and coalesced Opening Balance
 * command dispatch helpers for `<te-account-dialog>`.
 */

import {
  STANDARD_ACCOUNT_IDS,
  countAccountTransactions,
  fromDisplayAccountBalance,
  hasChildAccounts,
  isStandardRootAccountId,
  isValidIsoDate,
  negRational,
  validateAccountDialogDraft,
  type AccountDialogDraft,
  type AccountType,
  type IsoDate,
  type LedgerState,
} from '@twinentry/core';
import { emitLedgerCommand } from '../../state/command-event.js';

export { hasChildAccounts, type AccountDialogDraft };

export const ACCOUNT_TYPE_OPTIONS: ReadonlyArray<readonly [AccountType, string]> = [
  ['checking', 'Checking'],
  ['savings', 'Savings'],
  ['cash', 'Cash'],
  ['money-market', 'Money Market'],
  ['certificate-dep', 'Certificate of Deposit'],
  ['credit-card', 'Credit Card'],
  ['investment', 'Investment Portfolio'],
  ['asset', 'Other Asset'],
  ['liability', 'Other Liability'],
  ['loan', 'Loan'],
  ['equity', 'Equity'],
];

export function countReferencedTransactions(ledgerState: LedgerState, accountId: string): number {
  return countAccountTransactions(ledgerState, accountId);
}

/**
 * Validates and dispatches `upsert-account` (plus an optional coalesced Opening Balance
 * transaction under a shared undo `txKey`). Returns an error message on failure or `null`
 * on success.
 */
export function submitAccountDialogDraft(
  host: HTMLElement,
  ledgerState: LedgerState,
  referenceDate: IsoDate,
  draft: AccountDialogDraft,
): string | null {
  const validated = validateAccountDialogDraft(ledgerState, draft);
  if (!validated.ok) return validated.error;
  const { trimmedName, existing, targetParentId, parsedOpeningBal, balanceLimits } = validated;

  const shouldAutoCreateBrokerage =
    !existing &&
    !draft.categoryMode &&
    draft.accountType === 'investment' &&
    Boolean(draft.createMatchingBrokerage) &&
    !draft.brokerageAccountId;

  const txKey =
    (parsedOpeningBal && parsedOpeningBal.num !== 0n) || shouldAutoCreateBrokerage
      ? `create-acct-${Date.now()}`
      : undefined;

  const ccy = draft.currencyId || ledgerState.fileMeta.baseCurrencyId;
  const effectiveOpeningDate =
    !draft.categoryMode && draft.openingDate && isValidIsoDate(draft.openingDate)
      ? draft.openingDate
      : existing?.openingDate;

  let resolvedBrokerageId = draft.brokerageAccountId || undefined;
  if (shouldAutoCreateBrokerage) {
    const brokOut = emitLedgerCommand(
      host,
      {
        type: 'upsert-account',
        account: {
          name: `${trimmedName} (Brokerage)`,
          type: 'checking',
          parentId: STANDARD_ACCOUNT_IDS.asset,
          institutionId: draft.institutionId || null,
          currencyId: ccy,
          openingDate: effectiveOpeningDate ?? referenceDate,
          closed: false,
          favorite: false,
        },
      },
      txKey,
    );
    if (!brokOut.ok) {
      return brokOut.error;
    }
    resolvedBrokerageId = brokOut.result.createdIds.accountId;
  }

  const sharedPatch = {
    name: trimmedName,
    type: draft.accountType,
    parentId: targetParentId,
    institutionId: draft.categoryMode ? null : draft.institutionId || null,
    currencyId: ccy,
    openingDate: effectiveOpeningDate,
    number: draft.categoryMode ? undefined : draft.accountNumber.trim() || undefined,
    description: draft.description.trim() || undefined,
    brokerageAccountId: draft.accountType === 'investment' ? resolvedBrokerageId : undefined,
    favorite: draft.categoryMode ? false : draft.favorite,
    closed: draft.closed,
    taxRelated: draft.categoryMode ? (draft.taxRelated ? true : undefined) : existing?.taxRelated,
    balanceLimits:
      draft.categoryMode || draft.accountType === 'stock' ? existing?.balanceLimits : balanceLimits,
  };

  const out = emitLedgerCommand(
    host,
    {
      type: 'upsert-account',
      account: existing ? { ...existing, ...sharedPatch } : sharedPatch,
    },
    txKey,
  );

  if (!out.ok) {
    return out.error;
  }

  if (parsedOpeningBal && parsedOpeningBal.num !== 0n && out.result.createdIds.accountId) {
    const createdAccountId = out.result.createdIds.accountId;
    const latestState = out.result.state;
    let equityAcctId = Object.values(latestState.accounts).find(
      (a) =>
        !isStandardRootAccountId(a.id) && a.type === 'equity' && a.currencyId === ccy && !a.closed,
    )?.id;

    if (!equityAcctId) {
      const eqOut = emitLedgerCommand(
        host,
        {
          type: 'upsert-account',
          account: {
            name:
              ccy === latestState.fileMeta.baseCurrencyId
                ? 'Opening Balances'
                : `Opening Balances (${ccy})`,
            type: 'equity',
            parentId: STANDARD_ACCOUNT_IDS.equity,
            institutionId: null,
            currencyId: ccy,
            openingDate: effectiveOpeningDate ?? referenceDate,
            closed: false,
            favorite: false,
          },
        },
        txKey,
      );
      if (eqOut.ok && eqOut.result.createdIds.accountId) {
        equityAcctId = eqOut.result.createdIds.accountId;
      }
    }

    if (equityAcctId) {
      const txDate =
        effectiveOpeningDate && isValidIsoDate(effectiveOpeningDate)
          ? effectiveOpeningDate
          : referenceDate;
      const internalOpeningBal = fromDisplayAccountBalance(draft.accountType, parsedOpeningBal);
      const txOut = emitLedgerCommand(
        host,
        {
          type: 'upsert-transaction',
          transaction: {
            postDate: txDate,
            commodity: ccy,
            memo: 'Opening balance',
            splits: [
              {
                accountId: createdAccountId,
                value: internalOpeningBal,
                shares: internalOpeningBal,
                memo: 'Opening balance',
                tagIds: [],
                reconcileState: 'not-reconciled',
              },
              {
                accountId: equityAcctId,
                value: negRational(internalOpeningBal),
                shares: negRational(internalOpeningBal),
                memo: 'Opening balance',
                tagIds: [],
                reconcileState: 'not-reconciled',
              },
            ],
          },
        },
        txKey,
      );
      if (!txOut.ok) {
        return txOut.error;
      }
    }
  }

  return null;
}
