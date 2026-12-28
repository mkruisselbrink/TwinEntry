// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure account/category form validation and hierarchy helpers.
 */

import type { IsoDate } from './calendar.js';
import { stripUndefinedProps } from './commands/split-normalization.js';
import type { Account, AccountBalanceLimits, AccountType, LedgerState } from './entities.js';
import { defaultParentForAccountType, hasAccountParentCycle } from './lookup.js';
import {
  cmpRational,
  isNegativeRational,
  parseAmountExpression,
  type Rational,
} from './rational.js';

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
  readonly taxRelated?: boolean;
  readonly minBalanceEarlyInput?: string;
  readonly minBalanceAbsoluteInput?: string;
  readonly maxCreditEarlyInput?: string;
  readonly maxCreditAbsoluteInput?: string;
}

export function hasChildAccounts(ledgerState: LedgerState, accountId: string): boolean {
  return Object.values(ledgerState.accounts).some((a) => a.parentId === accountId);
}

function parseOptionalLimitField(
  raw: string | undefined,
  label: string,
):
  | { readonly ok: true; readonly value: Rational | undefined }
  | { readonly ok: false; readonly error: string } {
  const trimmed = raw?.trim() ?? '';
  if (!trimmed) return { ok: true, value: undefined };
  const parsed = parseAmountExpression(trimmed);
  if (!parsed) {
    return { ok: false, error: `Enter a valid numeric ${label} (or leave blank).` };
  }
  return { ok: true, value: parsed };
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
      readonly balanceLimits?: AccountBalanceLimits;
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

  let balanceLimits: AccountBalanceLimits | undefined;
  if (!draft.categoryMode) {
    const minEarly = parseOptionalLimitField(
      draft.minBalanceEarlyInput,
      'Minimum Balance (Early Warning)',
    );
    if (!minEarly.ok) return minEarly;
    const minAbs = parseOptionalLimitField(
      draft.minBalanceAbsoluteInput,
      'Minimum Balance (Absolute)',
    );
    if (!minAbs.ok) return minAbs;
    const maxEarly = parseOptionalLimitField(
      draft.maxCreditEarlyInput,
      'Maximum Credit Limit (Early Warning)',
    );
    if (!maxEarly.ok) return maxEarly;
    const maxAbs = parseOptionalLimitField(
      draft.maxCreditAbsoluteInput,
      'Maximum Credit Limit (Absolute)',
    );
    if (!maxAbs.ok) return maxAbs;

    if (
      minEarly.value !== undefined &&
      minAbs.value !== undefined &&
      cmpRational(minEarly.value, minAbs.value) < 0
    ) {
      return {
        ok: false,
        error:
          'Minimum Balance (Early Warning) must be greater than or equal to Minimum Balance (Absolute).',
      };
    }
    if (maxEarly.value !== undefined && isNegativeRational(maxEarly.value)) {
      return { ok: false, error: 'Maximum Credit Limit (Early Warning) cannot be negative.' };
    }
    if (maxAbs.value !== undefined && isNegativeRational(maxAbs.value)) {
      return { ok: false, error: 'Maximum Credit Limit (Absolute) cannot be negative.' };
    }
    if (
      maxEarly.value !== undefined &&
      maxAbs.value !== undefined &&
      cmpRational(maxEarly.value, maxAbs.value) > 0
    ) {
      return {
        ok: false,
        error:
          'Maximum Credit Limit (Early Warning) must be less than or equal to Maximum Credit Limit (Absolute).',
      };
    }

    const built = stripUndefinedProps<AccountBalanceLimits>({
      minBalanceEarly: minEarly.value,
      minBalanceAbsolute: minAbs.value,
      maxCreditEarly: maxEarly.value,
      maxCreditAbsolute: maxAbs.value,
    });
    if (Object.keys(built).length > 0) {
      balanceLimits = built;
    }
  }

  return { ok: true, trimmedName, existing, targetParentId, parsedOpeningBal, balanceLimits };
}
