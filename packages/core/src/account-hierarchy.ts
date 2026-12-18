// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure account/category form validation and hierarchy helpers.
 */

import type { IsoDate } from './calendar.js';
import type { Account, AccountType, LedgerState } from './entities.js';
import { defaultParentForAccountType, hasAccountParentCycle } from './lookup.js';
import { parseAmountExpression, type Rational } from './rational.js';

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

export function hasChildAccounts(ledgerState: LedgerState, accountId: string): boolean {
  return Object.values(ledgerState.accounts).some((a) => a.parentId === accountId);
}

export function validateAccountDialogDraft(
  ledgerState: LedgerState,
  draft: AccountDialogDraft,
):
  | {
      readonly ok: true;
      readonly trimmedName: string;
      readonly existing: Account | undefined;
      readonly targetParentId: string;
      readonly parsedOpeningBal: Rational | null;
    }
  | { readonly ok: false; readonly error: string } {
  const trimmedName = draft.name.trim();
  if (!trimmedName) {
    return {
      ok: false,
      error: draft.categoryMode ? 'Enter a category name.' : 'Enter an account name.',
    };
  }

  const existing = draft.editingAccountId
    ? ledgerState.accounts[draft.editingAccountId]
    : undefined;
  const targetParentId = draft.parentId || defaultParentForAccountType(draft.accountType);

  if (existing && hasAccountParentCycle(ledgerState.accounts, existing.id, targetParentId)) {
    return { ok: false, error: 'Cannot move an account or category inside itself.' };
  }

  const parsedOpeningBal =
    !draft.editingAccountId && !draft.categoryMode && draft.openingBalanceInput.trim()
      ? parseAmountExpression(draft.openingBalanceInput)
      : null;
  if (
    !draft.editingAccountId &&
    !draft.categoryMode &&
    draft.openingBalanceInput.trim() &&
    !parsedOpeningBal
  ) {
    return { ok: false, error: 'Enter a valid numeric Opening Balance (or leave blank).' };
  }

  return { ok: true, trimmedName, existing, targetParentId, parsedOpeningBal };
}
