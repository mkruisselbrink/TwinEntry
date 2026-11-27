// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Validation, lossless passthrough preservation, and coalesced Opening Balance
 * command dispatch helpers for `<te-account-dialog>`.
 */

import {
  STANDARD_ACCOUNT_IDS,
  defaultParentForAccountType,
  hasAccountParentCycle,
  isStandardRootAccountId,
  isValidIsoDate,
  negRational,
  parseAmountExpression,
  type AccountType,
  type IsoDate,
  type LedgerState,
} from '@twinentry/core';
import { emitLedgerCommand } from '../../state/command-event.js';

export interface AccountDialogDraft {
  readonly categoryMode: boolean;
  readonly editingAccountId: string | null;
  readonly name: string;
  readonly accountType: AccountType;
  readonly parentId: string;
  readonly currencyId: string;
  readonly institutionId: string;
  readonly brokerageAccountId: string;
  readonly createMatchingBrokerage?: boolean;
  readonly openingDate: IsoDate;
  readonly openingBalanceInput: string;
  readonly accountNumber: string;
  readonly description: string;
  readonly favorite: boolean;
  readonly closed: boolean;
}

export function countReferencedTransactions(
  ledgerState: LedgerState,
  accountId: string
): number {
  let count = 0;
  for (const tx of Object.values(ledgerState.transactions)) {
    if (tx.splits.some((s) => s.accountId === accountId)) {
      count++;
    }
  }
  return count;
}

export function hasChildAccounts(ledgerState: LedgerState, accountId: string): boolean {
  return Object.values(ledgerState.accounts).some((a) => a.parentId === accountId);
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
  draft: AccountDialogDraft
): string | null {
  const trimmedName = draft.name.trim();
  if (!trimmedName) {
    return draft.categoryMode ? 'Enter a category name.' : 'Enter an account name.';
  }

  const existing = draft.editingAccountId
    ? ledgerState.accounts[draft.editingAccountId]
    : undefined;
  const targetParentId =
    draft.parentId || defaultParentForAccountType(draft.accountType);

  if (
    existing &&
    hasAccountParentCycle(ledgerState.accounts, existing.id, targetParentId)
  ) {
    return 'Cannot move an account or category inside itself.';
  }

  const parsedOpeningBal =
    !draft.editingAccountId &&
    !draft.categoryMode &&
    draft.openingBalanceInput.trim()
      ? parseAmountExpression(draft.openingBalanceInput)
      : null;
  if (
    !draft.editingAccountId &&
    !draft.categoryMode &&
    draft.openingBalanceInput.trim() &&
    !parsedOpeningBal
  ) {
    return 'Enter a valid numeric Opening Balance (or leave blank).';
  }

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
      txKey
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
    brokerageAccountId:
      draft.accountType === 'investment' ? resolvedBrokerageId : undefined,
    favorite: draft.categoryMode ? false : draft.favorite,
    closed: draft.closed,
  };

  const out = emitLedgerCommand(
    host,
    {
      type: 'upsert-account',
      account: existing ? { ...existing, ...sharedPatch } : sharedPatch,
    },
    txKey
  );

  if (!out.ok) {
    return out.error;
  }

  if (
    parsedOpeningBal &&
    parsedOpeningBal.num !== 0n &&
    out.result.createdIds.accountId
  ) {
    const createdAccountId = out.result.createdIds.accountId;
    const latestState = out.result.state;
    let equityAcctId = Object.values(latestState.accounts).find(
      (a) =>
        !isStandardRootAccountId(a.id) &&
        a.type === 'equity' &&
        a.currencyId === ccy &&
        !a.closed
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
        txKey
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
                value: parsedOpeningBal,
                shares: parsedOpeningBal,
                memo: 'Opening balance',
                tagIds: [],
                reconcileState: 'not-reconciled',
              },
              {
                accountId: equityAcctId,
                value: negRational(parsedOpeningBal),
                shares: negRational(parsedOpeningBal),
                memo: 'Opening balance',
                tagIds: [],
                reconcileState: 'not-reconciled',
              },
            ],
          },
        },
        txKey
      );
      if (!txOut.ok) {
        return txOut.error;
      }
    }
  }

  return null;
}
