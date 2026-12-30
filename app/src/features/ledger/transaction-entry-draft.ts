// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure draft-state types, FX input calculation helpers, and split-row mapping utilities
 * shared between `<te-transaction-entry-form>` and `<te-transaction-entry-fields>`.
 */

import {
  ZERO_RATIONAL,
  absRational,
  buildTransactionDraftFromTemplate,
  computeDraftSplitUnassigned,
  decimalsForSmallestFraction,
  divRational,
  findExchangeRate,
  formatDecimal,
  hydrateTransactionDraft,
  isPositiveRational,
  mulRational,
  parseAmountExpression,
  parseSignedPrimaryAmount,
  smallestFractionForCommodity,
  suggestTransactionMemos,
  type Account,
  type DraftSplitRow,
  type HydratedTransactionDraft,
  type IsoDate,
  type LedgerState,
  type PrimaryFlowDirection,
  type Rational,
  type Split,
  type SplitFlowDirection,
  type Transaction,
} from '@twinentry/core';
import {
  buildAccountPickerOptions,
  buildMemoSuggestionOptions,
  type AccountPickerOption,
  type EditableSplitRow,
} from '@twinentry/ui';

/** Session initialization payload passed from `<te-transaction-entry-form>` to `<te-transaction-entry-fields>`. */
export type TransactionEntrySessionDraft =
  | {
      readonly mode: 'new';
      readonly initialDate: IsoDate;
      readonly seq: number;
    }
  | {
      readonly mode: 'edit' | 'template';
      readonly hydrated: HydratedTransactionDraft;
      readonly tagIds: readonly string[];
      readonly seq: number;
    };

/** Builds a hydrated entry form payload from a memorized `TransactionTemplate`. */
export function hydrateDraftFromTemplate(params: {
  readonly ledgerState: LedgerState;
  readonly account: Account;
  readonly templateId: string;
  readonly postDate: IsoDate;
}): { readonly hydrated: HydratedTransactionDraft; readonly tagIds: readonly string[] } | null {
  const txInput = buildTransactionDraftFromTemplate(
    params.ledgerState,
    params.templateId,
    params.account.id,
    params.postDate,
  );
  const syntheticId = '__template_preview__';
  const syntheticSplits: Split[] = txInput.splits.map((sp, i) => ({
    ...sp,
    id: sp.id || `S${String(i + 1).padStart(4, '0')}`,
  }));
  const syntheticTx: Transaction = {
    id: syntheticId,
    uuid: syntheticId,
    postDate: txInput.postDate,
    entryDate: txInput.entryDate,
    commodity: txInput.commodity,
    memo: txInput.memo,
    splits: syntheticSplits,
  };
  const syntheticState: LedgerState = {
    ...params.ledgerState,
    transactions: {
      ...params.ledgerState.transactions,
      [syntheticId]: syntheticTx,
    },
  };
  const hydrated = hydrateTransactionDraft(syntheticState, params.account, syntheticId);
  if (!hydrated) return null;
  const primarySplit =
    syntheticSplits.find((s) => s.accountId === params.account.id) ?? syntheticSplits[0];
  return {
    hydrated: {
      ...hydrated,
      editingTransactionId: '',
      draftSplits: hydrated.draftSplits.map((row) => ({ ...row, splitId: undefined })),
    },
    tagIds: primarySplit ? [...primarySplit.tagIds] : [],
  };
}

/** Current form field values collected from `<te-transaction-entry-fields>` for submission or deletion. */
export interface TransactionEntryDraftValues {
  readonly entryDate: IsoDate;
  readonly entryNumber: string;
  readonly entryPayeeName: string;
  readonly entryCounterAccountId: string;
  readonly entryTagIds: readonly string[];
  readonly entryMemo: string;
  readonly entryDirection: PrimaryFlowDirection;
  readonly entryAmount: string;
  readonly fxTargetAmountInput: string;
  readonly fxRateInput: string;
  readonly saveFxToPriceTable: boolean;
  readonly splitMode: boolean;
  readonly draftSplits: readonly DraftSplitRow[];
}

/** Pre-populates exchange-rate and converted-amount inputs when selecting a foreign-currency counter account. */
export function computePrefilledFxInputs(params: {
  readonly ledgerState: LedgerState;
  readonly primaryCurrencyId: string;
  readonly counterAccountId: string;
  readonly effectiveDate: IsoDate;
  readonly primaryMagnitude: Rational | null;
}): { readonly fxRateInput: string; readonly fxTargetAmountInput: string } {
  const counterAcct = params.ledgerState.accounts[params.counterAccountId];
  if (!counterAcct || params.primaryCurrencyId === counterAcct.currencyId) {
    return { fxRateInput: '', fxTargetAmountInput: '' };
  }
  const rate = findExchangeRate(
    params.ledgerState,
    params.primaryCurrencyId,
    counterAcct.currencyId,
    params.effectiveDate,
  );
  if (!rate) {
    return { fxRateInput: '', fxTargetAmountInput: '' };
  }
  const fxRateInput = formatDecimal(rate, 4, { groupThousands: false });
  if (!params.primaryMagnitude) {
    return { fxRateInput, fxTargetAmountInput: '' };
  }
  const counterDec = decimalsForSmallestFraction(
    smallestFractionForCommodity(params.ledgerState, counterAcct.currencyId),
  );
  return {
    fxRateInput,
    fxTargetAmountInput: formatDecimal(mulRational(params.primaryMagnitude, rate), counterDec, {
      groupThousands: false,
    }),
  };
}

/** Recomputes the converted foreign-currency amount string when primary amount or FX rate changes. */
export function computeSyncedFxTargetInput(params: {
  readonly ledgerState: LedgerState;
  readonly primaryCurrencyId: string;
  readonly counterAccountId: string;
  readonly splitMode: boolean;
  readonly fxRateInput: string;
  readonly primaryMagnitude: Rational | null;
}): string | null {
  const counterAcct = params.counterAccountId
    ? params.ledgerState.accounts[params.counterAccountId]
    : undefined;
  if (
    params.splitMode ||
    !counterAcct ||
    counterAcct.currencyId === params.primaryCurrencyId ||
    !params.fxRateInput.trim()
  ) {
    return null;
  }
  const rate = parseAmountExpression(params.fxRateInput);
  if (params.primaryMagnitude && rate && rate.num > 0n) {
    const counterDec = decimalsForSmallestFraction(
      smallestFractionForCommodity(params.ledgerState, counterAcct.currencyId),
    );
    return formatDecimal(mulRational(params.primaryMagnitude, rate), counterDec, {
      groupThousands: false,
    });
  }
  return null;
}

/** Recomputes the implied exchange-rate string when the user edits the foreign-currency target amount. */
export function computeImpliedFxRateInput(
  fxTargetAmountInput: string,
  primaryMagnitude: Rational | null,
): string | null {
  const target = parseAmountExpression(fxTargetAmountInput);
  if (target && primaryMagnitude && primaryMagnitude.num > 0n) {
    return formatDecimal(divRational(absRational(target), primaryMagnitude), 4, {
      groupThousands: false,
    });
  }
  return null;
}

/** Parses the signed primary split amount from direction + amount input string. */
export function parseDraftPrimarySignedAmount(
  direction: PrimaryFlowDirection,
  amountInput: string,
): Rational | null {
  return parseSignedPrimaryAmount(direction, amountInput);
}

/** Creates the initial two-row split draft when toggling into multi-split mode from a blank split list. */
export function createInitialSplitRows(params: {
  readonly ledgerState: LedgerState;
  readonly primaryCurrencyId: string;
  readonly entryDirection: PrimaryFlowDirection;
  readonly entryAmount: string;
  readonly entryCounterAccountId: string;
}): DraftSplitRow[] {
  const signed =
    parseSignedPrimaryAmount(params.entryDirection, params.entryAmount) ?? ZERO_RATIONAL;
  const dec = decimalsForSmallestFraction(
    smallestFractionForCommodity(params.ledgerState, params.primaryCurrencyId),
  );
  const absStr =
    signed.num !== 0n ? formatDecimal(absRational(signed), dec, { groupThousands: false }) : '';
  const defaultSplitDir: SplitFlowDirection = params.entryDirection === 'increase' ? 'in' : 'out';
  return [
    {
      key: 'sp-init-1',
      accountId: params.entryCounterAccountId,
      memo: '',
      direction: defaultSplitDir,
      amountInput: absStr,
      fxTargetSharesInput: '',
    },
    {
      key: 'sp-init-2',
      accountId: '',
      memo: '',
      direction: defaultSplitDir,
      amountInput: '',
      fxTargetSharesInput: '',
    },
  ];
}

/** Fills the remaining unassigned amount into split row `index`. */
export function applySplitRemainderAtIndex(params: {
  readonly ledgerState: LedgerState;
  readonly primaryCurrencyId: string;
  readonly entryDirection: PrimaryFlowDirection;
  readonly entryAmount: string;
  readonly draftSplits: readonly DraftSplitRow[];
  readonly index: number;
}): DraftSplitRow[] | null {
  const signed =
    parseSignedPrimaryAmount(params.entryDirection, params.entryAmount) ?? ZERO_RATIONAL;
  const rem = computeDraftSplitUnassigned(signed, params.draftSplits);
  if (rem.num === 0n) return null;
  const dec = decimalsForSmallestFraction(
    smallestFractionForCommodity(params.ledgerState, params.primaryCurrencyId),
  );
  const next = [...params.draftSplits];
  next[params.index] = {
    ...next[params.index],
    direction: isPositiveRational(rem) ? 'out' : 'in',
    directionTouched: true,
    amountInput: formatDecimal(absRational(rem), dec, { groupThousands: false }),
  };
  return next;
}

/** Builds picker options and editable split rows for `<te-splits-editor>`. */
export function buildSplitsEditorBindings(params: {
  readonly ledgerState: LedgerState;
  readonly primaryCurrencyId: string;
  readonly selectableAccounts: readonly Account[];
  readonly draftSplits: readonly DraftSplitRow[];
  readonly payeeId?: string;
}): {
  readonly options: AccountPickerOption[];
  readonly rows: EditableSplitRow[];
} {
  const options = buildAccountPickerOptions(params.ledgerState, {
    mode: 'categories-and-transfers',
    accounts: params.selectableAccounts,
    primaryCurrencyId: params.primaryCurrencyId,
  });
  const rows: EditableSplitRow[] = params.draftSplits.map((sp) => {
    const targetAcct = sp.accountId ? params.ledgerState.accounts[sp.accountId] : undefined;
    const memoSuggestions = buildMemoSuggestionOptions(
      suggestTransactionMemos(params.ledgerState, {
        payeeId: params.payeeId,
        categoryOrAccountId: sp.accountId || undefined,
      }),
    );
    return {
      id: sp.splitId,
      key: sp.key,
      accountId: sp.accountId,
      memo: sp.memo,
      memoSuggestions,
      direction: sp.direction,
      directionTouched: sp.directionTouched,
      amountInput: sp.amountInput,
      fxTargetSharesInput: sp.fxTargetSharesInput,
      fxTargetCurrencyId:
        targetAcct && targetAcct.currencyId !== params.primaryCurrencyId
          ? targetAcct.currencyId
          : undefined,
    };
  });
  return { options, rows };
}

/** Maps `<te-splits-editor>` `rows-change` payload back into `DraftSplitRow[]`, inferring flow direction on untouched rows. */
export function mapEditableRowsToDraftSplits(
  ledgerState: LedgerState,
  rows: readonly EditableSplitRow[],
  prevDraftSplits: readonly DraftSplitRow[],
): DraftSplitRow[] {
  return rows.map((r, i) => {
    const prev = prevDraftSplits[i];
    let dir: SplitFlowDirection = r.direction;
    if (!r.directionTouched && r.accountId && r.accountId !== prev?.accountId) {
      const picked = ledgerState.accounts[r.accountId];
      if (picked?.type === 'income') dir = 'in';
      else if (picked?.type === 'expense') dir = 'out';
    }
    return {
      key: r.key ?? `sp-${i + 1}`,
      splitId: r.id,
      accountId: r.accountId,
      memo: r.memo,
      direction: dir,
      directionTouched: r.directionTouched,
      amountInput: r.amountInput,
      fxTargetSharesInput: r.fxTargetSharesInput ?? '',
    };
  });
}
