// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Chronological account register row projection built on `LedgerIndex.accountEntries`,
 * including unified KMyMoney Investment Portfolio registers aggregating child `stock`
 * sub-account activity.
 */

import type { IsoDate } from './calendar.js';
import {
  isCategoryAccountType,
  type LedgerState,
  type ReconcileState,
  type Split,
  type Transaction,
} from './entities.js';
import { isSplitMatchedImport, isTransactionImportPending } from './import-matching.js';
import { getLedgerIndex, type IndexedAccountSplitEntry } from './index-cache.js';
import { formatInvestmentActionLabel } from './investments-parse.js';
import {
  currencySpecForCommodity,
  formatAccountPath,
  smallestFractionForCommodity,
} from './lookup.js';
import {
  ZERO_RATIONAL,
  absRational,
  addRational,
  formatDecimal,
  formatMoney,
  isNegativeRational,
  negRational,
  sumRationals,
  type Rational,
} from './rational.js';
import { buildVoidStatusLookup, resolveVoidStatusFromLookup } from './voiding.js';

export interface RegisterCounterSplitLink {
  readonly splitId: string;
  readonly accountId: string;
  readonly label: string;
}

export interface RegisterRow {
  readonly transactionId: string;
  readonly splitId: string;
  readonly accountId: string;
  readonly postDate: IsoDate;
  readonly entryDate?: IsoDate;
  readonly number: string;
  readonly payeeId: string;
  readonly payeeName: string;
  readonly counterAccountId: string;
  readonly counterAccountLabel: string;
  readonly counterSplits?: readonly RegisterCounterSplitLink[];
  readonly isMultiSplit: boolean;
  readonly tagIds: readonly string[];
  readonly memo: string;
  readonly reconcileState: ReconcileState;
  readonly action: string;
  readonly amount: Rational;
  readonly valueInTxCurrency: Rational;
  readonly runningBalance: Rational;
  readonly isImportPending?: boolean;
  readonly isMatchedImport?: boolean;
  readonly isVoided?: boolean;
  readonly isVoidReversal?: boolean;
  readonly voidLinkedTransactionId?: string;
}

function buildInvestmentPortfolioRegisterRows(
  state: LedgerState,
  investmentAccountId: string,
): RegisterRow[] {
  const index = getLedgerIndex(state);
  const voidLookup = buildVoidStatusLookup(state);
  const childStockAccounts = Object.values(state.accounts).filter(
    (a) => a.parentId === investmentAccountId && a.type === 'stock',
  );

  const collected: Array<{ readonly transaction: Transaction; readonly split: Split }> = [];
  for (const directEntry of index.accountEntries.get(investmentAccountId) ?? []) {
    collected.push({
      transaction: directEntry.transaction,
      split: directEntry.split,
    });
  }
  for (const stockAcct of childStockAccounts) {
    for (const entry of index.accountEntries.get(stockAcct.id) ?? []) {
      collected.push({
        transaction: entry.transaction,
        split: entry.split,
      });
    }
  }

  collected.sort((a, b) =>
    a.transaction.postDate !== b.transaction.postDate
      ? a.transaction.postDate.localeCompare(b.transaction.postDate)
      : a.transaction.id !== b.transaction.id
        ? a.transaction.id.localeCompare(b.transaction.id)
        : a.split.id.localeCompare(b.split.id),
  );

  let runningCostBasis = ZERO_RATIONAL;
  const rows: RegisterRow[] = [];

  for (const { transaction: tx, split: sp } of collected) {
    const stockAcct = state.accounts[sp.accountId];
    const sec = stockAcct ? state.securities[stockAcct.currencyId] : undefined;
    const ticker = sec?.symbol || stockAcct?.name || sp.accountId;
    const actLabel = formatInvestmentActionLabel(sp.action, sp.shares);
    const otherSplits = tx.splits.filter((other) => other.id !== sp.id);
    const isMultiSplit = otherSplits.length > 1;
    const counterSplit = otherSplits[0];
    const counterSplits: RegisterCounterSplitLink[] = otherSplits.map((other) => {
      const otherAcct = state.accounts[other.accountId];
      const label = otherAcct
        ? isCategoryAccountType(otherAcct.type)
          ? formatAccountPath(state.accounts, other.accountId)
          : otherAcct.name
        : other.accountId;
      return {
        splitId: other.id,
        accountId: other.accountId,
        label,
      };
    });

    const counterAccountLabel = isMultiSplit
      ? `Split (${otherSplits.length} items)`
      : counterSplit
        ? formatAccountPath(state.accounts, counterSplit.accountId)
        : sp.action === 'split-shares'
          ? `Stock Split (${sp.shares.num}:${sp.shares.denom})`
          : `${ticker} (${actLabel})`;

    const resolvedPayeeId =
      sp.payeeId || tx.splits.find((cand) => Boolean(cand.payeeId))?.payeeId || '';
    const rawPayeeName = resolvedPayeeId
      ? (state.payees[resolvedPayeeId]?.name ?? resolvedPayeeId)
      : '';
    const payeeName = rawPayeeName || `${ticker} · ${actLabel}`;

    const txSpec = currencySpecForCommodity(state, tx.commodity);
    const txSf = smallestFractionForCommodity(state, tx.commodity);
    let tradeSummary = '';
    if (sp.action === 'split-shares') {
      tradeSummary = `${sp.shares.num}:${sp.shares.denom} split`;
    } else if (
      sp.action === 'dividend' ||
      sp.action === 'yield' ||
      sp.action === 'interest-income' ||
      sp.action === 'return-of-capital'
    ) {
      const cashSplit = otherSplits.find(
        (s) => !isCategoryAccountType(state.accounts[s.accountId]?.type ?? 'asset'),
      );
      if (cashSplit && cashSplit.value.num !== 0n) {
        tradeSummary = `${actLabel} ${formatMoney(absRational(cashSplit.value), txSpec, txSf)}`;
      }
    } else if (sp.shares.num !== 0n) {
      const shStr = formatDecimal(absRational(sp.shares), 4, { trimTrailingZeros: true });
      const prStr =
        sp.price && sp.price.num > 0n ? ` @ ${formatMoney(sp.price, txSpec, txSf)}` : '';
      tradeSummary = `${shStr} sh${prStr}`;
    }

    const baseMemo = sp.memo || tx.memo || '';
    const prefix = rawPayeeName ? `[${ticker} · ${actLabel}] ` : '';
    const memo = [prefix + tradeSummary, baseMemo && baseMemo !== tradeSummary ? baseMemo : '']
      .map((s) => s.trim())
      .filter(Boolean)
      .join(' — ');

    runningCostBasis = addRational(runningCostBasis, sp.value);
    const voidStatus = resolveVoidStatusFromLookup(tx, voidLookup);

    rows.push({
      transactionId: tx.id,
      splitId: sp.id,
      accountId: investmentAccountId,
      postDate: tx.postDate,
      entryDate: tx.entryDate,
      number: sp.number ?? '',
      payeeId: resolvedPayeeId,
      payeeName,
      counterAccountId: isMultiSplit ? '' : (counterSplit?.accountId ?? ''),
      counterAccountLabel,
      counterSplits,
      isMultiSplit,
      tagIds: sp.tagIds,
      memo,
      reconcileState: sp.reconcileState,
      action: sp.action ?? '',
      amount: sp.value,
      valueInTxCurrency: sp.value,
      runningBalance: runningCostBasis,
      isImportPending: isTransactionImportPending(tx),
      isMatchedImport: isSplitMatchedImport(tx, sp.accountId, sp.id),
      isVoided: voidStatus.isVoided,
      isVoidReversal: voidStatus.isVoidReversal,
      voidLinkedTransactionId: voidStatus.linkedTransactionId,
    });
  }

  return rows;
}

/**
 * Projects chronological `RegisterRow[]` for `accountId` using precomputed running balances from
 * `LedgerIndex`. Optional `filterEntry` skips non-matching entries on non-investment accounts
 * before allocating row objects (while preserving exact running balances).
 */
export function computeAccountRegisterRows(
  state: LedgerState,
  accountId: string,
  filterEntry?: (entry: IndexedAccountSplitEntry) => boolean,
): RegisterRow[] {
  const acct = state.accounts[accountId];
  if (acct?.type === 'investment') {
    return buildInvestmentPortfolioRegisterRows(state, accountId);
  }

  const entries = getLedgerIndex(state).accountEntries.get(accountId) ?? [];
  if (entries.length === 0) return [];
  let voidLookup: ReturnType<typeof buildVoidStatusLookup> | undefined;
  const rows: RegisterRow[] = [];

  for (const entry of entries) {
    if (filterEntry && !filterEntry(entry)) continue;
    voidLookup ??= buildVoidStatusLookup(state);
    const { transaction: tx, split: sp, runningShares } = entry;
    const otherSplits = tx.splits.filter((other) => other.id !== sp.id);
    const isMultiSplit = otherSplits.length > 1;
    const counterSplit = otherSplits[0];
    const counterAccountId = isMultiSplit ? '' : (counterSplit?.accountId ?? '');
    const counterSplits: RegisterCounterSplitLink[] = otherSplits.map((other) => {
      const otherAcct = state.accounts[other.accountId];
      const label = otherAcct
        ? isCategoryAccountType(otherAcct.type)
          ? formatAccountPath(state.accounts, other.accountId)
          : otherAcct.name
        : other.accountId;
      return {
        splitId: other.id,
        accountId: other.accountId,
        label,
      };
    });
    const counterAccountLabel = isMultiSplit
      ? `Split (${otherSplits.length} items)`
      : counterSplit
        ? formatAccountPath(state.accounts, counterSplit.accountId)
        : sp.action === 'split-shares'
          ? `Stock Split (${sp.shares.num}:${sp.shares.denom})`
          : 'Unbalanced';

    const resolvedPayeeId =
      sp.payeeId || tx.splits.find((cand) => Boolean(cand.payeeId))?.payeeId || '';
    const payeeName = resolvedPayeeId
      ? (state.payees[resolvedPayeeId]?.name ?? resolvedPayeeId)
      : acct?.type === 'stock'
        ? formatInvestmentActionLabel(sp.action, sp.shares)
        : '';

    const voidStatus = resolveVoidStatusFromLookup(tx, voidLookup);

    rows.push({
      transactionId: tx.id,
      splitId: sp.id,
      accountId,
      postDate: tx.postDate,
      entryDate: tx.entryDate,
      number: sp.number ?? '',
      payeeId: resolvedPayeeId,
      payeeName,
      counterAccountId,
      counterAccountLabel,
      counterSplits,
      isMultiSplit,
      tagIds: sp.tagIds,
      memo: sp.memo || tx.memo || '',
      reconcileState: sp.reconcileState,
      action: sp.action ?? '',
      amount: sp.shares,
      valueInTxCurrency: sp.value,
      runningBalance: runningShares,
      isImportPending: isTransactionImportPending(tx),
      isMatchedImport: isSplitMatchedImport(tx, sp.accountId, sp.id),
      isVoided: voidStatus.isVoided,
      isVoidReversal: voidStatus.isVoidReversal,
      voidLinkedTransactionId: voidStatus.linkedTransactionId,
    });
  }

  return rows;
}

export interface TransactionSplitLink {
  readonly splitId: string;
  readonly accountId: string;
  readonly label: string;
  readonly isCategory: boolean;
  readonly isTransfer: boolean;
}

export interface TransactionEntitySummary {
  readonly transactionId: string;
  readonly postDate: IsoDate;
  readonly commodity: string;
  readonly memo: string;
  readonly amount: Rational;
  readonly amountCommodity: string;
  readonly accountLinks: readonly TransactionSplitLink[];
  readonly categoryOrTransferLinks: readonly TransactionSplitLink[];
}

/**
 * Summarizes a transaction's real Account(s) vs. Category / Transfer counterpart(s)
 * independently of KMyMoney `<SPLITS>` ordering (`S0001` vs. `S0002`), preserving split
 * IDs so UI tables (Payees, Tags, Search) can link directly to either the Account's
 * ledger or the Category's ledger at that exact transaction.
 */
export function summarizeTransactionForEntityView(
  state: LedgerState,
  tx: Transaction,
  filter?: { readonly payeeId?: string; readonly tagId?: string },
): TransactionEntitySummary {
  const splitMatchesFilter = (sp: Split): boolean => {
    if (filter?.payeeId && sp.payeeId !== filter.payeeId) return false;
    if (filter?.tagId && !sp.tagIds.includes(filter.tagId)) return false;
    return true;
  };

  const nonCategorySplits: Split[] = [];
  const categorySplits: Split[] = [];
  for (const sp of tx.splits) {
    const acct = state.accounts[sp.accountId];
    if (acct && isCategoryAccountType(acct.type)) {
      categorySplits.push(sp);
    } else {
      nonCategorySplits.push(sp);
    }
  }

  const toLink = (sp: Split, isCategory: boolean, isTransfer: boolean): TransactionSplitLink => {
    const acct = state.accounts[sp.accountId];
    const label = acct
      ? isCategory
        ? formatAccountPath(state.accounts, sp.accountId)
        : acct.name
      : sp.accountId;
    return {
      splitId: sp.id,
      accountId: sp.accountId,
      label,
      isCategory,
      isTransfer,
    };
  };

  // Case 1: Standard or multi-split transaction involving >= 1 real account and >= 1 category
  if (nonCategorySplits.length > 0 && categorySplits.length > 0) {
    const matchingNonCat = filter ? nonCategorySplits.filter(splitMatchesFilter) : [];
    const matchingCat = filter ? categorySplits.filter(splitMatchesFilter) : [];

    // If only specific category splits match the Payee/Tag (e.g. per-split payee on a multi-split bill)
    const scopedToSpecificCategories =
      Boolean(filter?.payeeId || filter?.tagId) &&
      matchingNonCat.length === 0 &&
      matchingCat.length > 0;

    const displayedAccounts = matchingNonCat.length > 0 ? matchingNonCat : nonCategorySplits;
    const nonConflictingCategories = filter?.payeeId
      ? categorySplits.filter((s) => !s.payeeId || s.payeeId === filter.payeeId)
      : categorySplits;
    const displayedCategories = scopedToSpecificCategories
      ? matchingCat
      : nonConflictingCategories.length > 0
        ? nonConflictingCategories
        : categorySplits;

    let amount: Rational;
    let amountCommodity = tx.commodity;
    if (scopedToSpecificCategories) {
      amount = negRational(sumRationals(matchingCat.map((s) => s.value)));
    } else if (displayedAccounts.length === 1) {
      const singleAcct = state.accounts[displayedAccounts[0].accountId];
      amount = displayedAccounts[0].shares;
      amountCommodity = singleAcct?.currencyId ?? tx.commodity;
    } else {
      amount = sumRationals(displayedAccounts.map((s) => s.value));
    }

    const matchedMemo =
      [...matchingCat, ...matchingNonCat].find((s) => Boolean(s.memo))?.memo ||
      tx.memo ||
      tx.splits.find((s) => Boolean(s.memo))?.memo ||
      '';

    return {
      transactionId: tx.id,
      postDate: tx.postDate,
      commodity: tx.commodity,
      memo: matchedMemo,
      amount,
      amountCommodity,
      accountLinks: displayedAccounts.map((s) => toLink(s, false, false)),
      categoryOrTransferLinks: displayedCategories.map((s) => toLink(s, true, false)),
    };
  }

  // Case 2: Transfer between >= 2 non-category accounts (no income/expense category)
  if (nonCategorySplits.length >= 2) {
    const matchingNonCat = filter ? nonCategorySplits.filter(splitMatchesFilter) : [];
    const primary =
      matchingNonCat[0] ??
      nonCategorySplits.find((s) => isNegativeRational(s.value)) ??
      nonCategorySplits[0];
    const primaryAcct = state.accounts[primary.accountId];
    const counterparts = nonCategorySplits.filter((s) => s.id !== primary.id);
    const matchedMemo =
      primary.memo || tx.memo || counterparts.find((s) => Boolean(s.memo))?.memo || '';

    return {
      transactionId: tx.id,
      postDate: tx.postDate,
      commodity: tx.commodity,
      memo: matchedMemo,
      amount: primary.shares,
      amountCommodity: primaryAcct?.currencyId ?? tx.commodity,
      accountLinks: [toLink(primary, false, false)],
      categoryOrTransferLinks: counterparts.map((s) => toLink(s, false, true)),
    };
  }

  // Case 3: Single-split (e.g. stock split) or category-only reclassification
  const fallbackPrimary = (filter ? tx.splits.find(splitMatchesFilter) : undefined) ?? tx.splits[0];
  if (!fallbackPrimary) {
    return {
      transactionId: tx.id,
      postDate: tx.postDate,
      commodity: tx.commodity,
      memo: tx.memo ?? '',
      amount: ZERO_RATIONAL,
      amountCommodity: tx.commodity,
      accountLinks: [],
      categoryOrTransferLinks: [],
    };
  }
  const primaryAcct = state.accounts[fallbackPrimary.accountId];
  const primaryIsCat = Boolean(primaryAcct && isCategoryAccountType(primaryAcct.type));
  const others = tx.splits.filter((s) => s.id !== fallbackPrimary.id);

  return {
    transactionId: tx.id,
    postDate: tx.postDate,
    commodity: tx.commodity,
    memo: fallbackPrimary.memo || tx.memo || '',
    amount: primaryIsCat ? negRational(fallbackPrimary.value) : fallbackPrimary.shares,
    amountCommodity: primaryIsCat ? tx.commodity : (primaryAcct?.currencyId ?? tx.commodity),
    accountLinks: primaryIsCat ? [] : [toLink(fallbackPrimary, false, false)],
    categoryOrTransferLinks: primaryIsCat
      ? [toLink(fallbackPrimary, true, false), ...others.map((s) => toLink(s, true, false))]
      : others.map((s) => toLink(s, false, true)),
  };
}
