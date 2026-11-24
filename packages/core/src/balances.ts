// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Multi-currency / security price lookup, chronological share & balance computation
 * (including KMyMoney `split-shares` stock-split factors), register row projection,
 * and payee last-transaction autofill lookup.
 */

import { compareIsoDates, type IsoDate } from './calendar.js';
import {
  accountGroupForType,
  type Account,
  type LedgerState,
  type PriceEntry,
  type ReconcileState,
  type Split,
  type Transaction,
} from './entities.js';
import {
  ONE_RATIONAL,
  ZERO_RATIONAL,
  addRational,
  divRational,
  mulRational,
  type Rational,
} from './rational.js';

export interface AccountBalanceSummary {
  readonly accountId: string;
  readonly commodityId: string;
  readonly nativeTotal: Rational;
  readonly nativeCleared: Rational;
  readonly nativeReconciled: Rational;
  readonly baseTotal: Rational;
  readonly rollupBaseTotal: Rational;
  readonly transactionCount: number;
}

export interface NetWorthSummary {
  readonly baseCurrencyId: string;
  readonly totalAssets: Rational;
  readonly totalLiabilities: Rational;
  readonly netWorth: Rational;
  readonly byAccount: Readonly<Record<string, AccountBalanceSummary>>;
}

function findDirectOrInverseRate(
  prices: readonly PriceEntry[],
  fromId: string,
  toId: string,
  asOfDate?: IsoDate
): Rational | null {
  let bestEligibleDate: IsoDate | null = null;
  let bestEligibleRate: Rational | null = null;
  let earliestFutureDate: IsoDate | null = null;
  let earliestFutureRate: Rational | null = null;

  for (const p of prices) {
    let candidateRate: Rational | null = null;
    if (p.fromId === fromId && p.toId === toId && p.rate.num !== 0n) {
      candidateRate = p.rate;
    } else if (p.fromId === toId && p.toId === fromId && p.rate.num !== 0n) {
      candidateRate = divRational(ONE_RATIONAL, p.rate);
    }
    if (!candidateRate) continue;

    if (!asOfDate || p.date <= asOfDate) {
      if (bestEligibleDate === null || p.date >= bestEligibleDate) {
        bestEligibleDate = p.date;
        bestEligibleRate = candidateRate;
      }
    } else if (earliestFutureDate === null || p.date < earliestFutureDate) {
      earliestFutureDate = p.date;
      earliestFutureRate = candidateRate;
    }
  }

  return bestEligibleRate ?? earliestFutureRate;
}

export function lookupExchangeRate(
  state: LedgerState,
  fromId: string,
  toId: string,
  asOfDate?: IsoDate
): Rational {
  if (!fromId || !toId || fromId === toId) {
    return ONE_RATIONAL;
  }

  const direct = findDirectOrInverseRate(state.prices, fromId, toId, asOfDate);
  if (direct) return direct;

  // Hop via security's tradingCurrency (e.g. VTI -> USD -> EUR)
  const security = state.securities[fromId];
  if (security && security.tradingCurrency && security.tradingCurrency !== fromId) {
    const leg1 = findDirectOrInverseRate(
      state.prices,
      fromId,
      security.tradingCurrency,
      asOfDate
    );
    if (leg1) {
      const leg2 =
        security.tradingCurrency === toId
          ? ONE_RATIONAL
          : lookupExchangeRate(state, security.tradingCurrency, toId, asOfDate);
      return mulRational(leg1, leg2);
    }
  }

  // Hop via file base currency (e.g. CAD -> USD -> EUR)
  const baseId = state.fileMeta.baseCurrencyId;
  if (baseId && fromId !== baseId && toId !== baseId) {
    const toBase = findDirectOrInverseRate(state.prices, fromId, baseId, asOfDate);
    const fromBase = findDirectOrInverseRate(state.prices, baseId, toId, asOfDate);
    if (toBase && fromBase) {
      return mulRational(toBase, fromBase);
    }
  }

  return ONE_RATIONAL;
}

export function convertCommodityAmount(
  state: LedgerState,
  amount: Rational,
  fromId: string,
  toId: string,
  asOfDate?: IsoDate
): Rational {
  if (amount.num === 0n || fromId === toId) return amount;
  return mulRational(amount, lookupExchangeRate(state, fromId, toId, asOfDate));
}

export function sortTransactionsChronologically(
  transactions: Iterable<Transaction>
): Transaction[] {
  return Array.from(transactions).sort((a, b) => {
    const cmp = compareIsoDates(a.postDate, b.postDate);
    if (cmp !== 0) return cmp;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

function applySplitToShareBalance(currentBalance: Rational, split: Split): Rational {
  if (split.action === 'split-shares') {
    return mulRational(currentBalance, split.shares);
  }
  return addRational(currentBalance, split.shares);
}

export function computeAccountBalances(
  state: LedgerState,
  asOfDate?: IsoDate
): NetWorthSummary {
  const totals = new Map<string, Rational>();
  const clearedTotals = new Map<string, Rational>();
  const reconciledTotals = new Map<string, Rational>();
  const txCounts = new Map<string, number>();

  for (const id of Object.keys(state.accounts)) {
    totals.set(id, ZERO_RATIONAL);
    clearedTotals.set(id, ZERO_RATIONAL);
    reconciledTotals.set(id, ZERO_RATIONAL);
    txCounts.set(id, 0);
  }

  const orderedTxs = sortTransactionsChronologically(Object.values(state.transactions));
  for (const tx of orderedTxs) {
    if (asOfDate && tx.postDate > asOfDate) continue;
    const seenAccountsInTx = new Set<string>();

    for (const sp of tx.splits) {
      if (!totals.has(sp.accountId)) continue;
      totals.set(
        sp.accountId,
        applySplitToShareBalance(totals.get(sp.accountId)!, sp)
      );

      if (
        sp.action === 'split-shares' ||
        sp.reconcileState === 'cleared' ||
        sp.reconcileState === 'reconciled'
      ) {
        clearedTotals.set(
          sp.accountId,
          applySplitToShareBalance(clearedTotals.get(sp.accountId)!, sp)
        );
      }

      if (sp.action === 'split-shares' || sp.reconcileState === 'reconciled') {
        reconciledTotals.set(
          sp.accountId,
          applySplitToShareBalance(reconciledTotals.get(sp.accountId)!, sp)
        );
      }

      if (!seenAccountsInTx.has(sp.accountId)) {
        seenAccountsInTx.add(sp.accountId);
        txCounts.set(sp.accountId, (txCounts.get(sp.accountId) ?? 0) + 1);
      }
    }
  }

  const baseId = state.fileMeta.baseCurrencyId;
  const baseTotals = new Map<string, Rational>();
  const childrenByParent = new Map<string, string[]>();

  for (const acct of Object.values(state.accounts)) {
    const nativeTotal = totals.get(acct.id) ?? ZERO_RATIONAL;
    baseTotals.set(
      acct.id,
      convertCommodityAmount(state, nativeTotal, acct.currencyId, baseId, asOfDate)
    );
    if (acct.parentId && state.accounts[acct.parentId]) {
      const list = childrenByParent.get(acct.parentId) ?? [];
      list.push(acct.id);
      childrenByParent.set(acct.parentId, list);
    }
  }

  const rollupMemo = new Map<string, Rational>();
  const visiting = new Set<string>();

  const computeRollup = (accountId: string): Rational => {
    const cached = rollupMemo.get(accountId);
    if (cached) return cached;
    if (visiting.has(accountId)) return baseTotals.get(accountId) ?? ZERO_RATIONAL;
    visiting.add(accountId);

    let sum = baseTotals.get(accountId) ?? ZERO_RATIONAL;
    for (const childId of childrenByParent.get(accountId) ?? []) {
      sum = addRational(sum, computeRollup(childId));
    }
    visiting.delete(accountId);
    rollupMemo.set(accountId, sum);
    return sum;
  };

  const byAccount: Record<string, AccountBalanceSummary> = {};
  let totalAssets = ZERO_RATIONAL;
  let totalLiabilities = ZERO_RATIONAL;

  for (const acct of Object.values(state.accounts)) {
    const rollupBaseTotal = computeRollup(acct.id);
    const baseTotal = baseTotals.get(acct.id) ?? ZERO_RATIONAL;
    byAccount[acct.id] = {
      accountId: acct.id,
      commodityId: acct.currencyId,
      nativeTotal: totals.get(acct.id) ?? ZERO_RATIONAL,
      nativeCleared: clearedTotals.get(acct.id) ?? ZERO_RATIONAL,
      nativeReconciled: reconciledTotals.get(acct.id) ?? ZERO_RATIONAL,
      baseTotal,
      rollupBaseTotal,
      transactionCount: txCounts.get(acct.id) ?? 0,
    };

    const group = accountGroupForType(acct.type);
    if (group === 'asset') {
      totalAssets = addRational(totalAssets, baseTotal);
    } else if (group === 'liability') {
      totalLiabilities = addRational(totalLiabilities, baseTotal);
    }
  }

  return {
    baseCurrencyId: baseId,
    totalAssets,
    totalLiabilities,
    netWorth: addRational(totalAssets, totalLiabilities),
    byAccount,
  };
}

export interface RegisterRow {
  readonly transactionId: string;
  readonly splitId: string;
  readonly accountId: string;
  readonly postDate: IsoDate;
  readonly number: string;
  readonly payeeId: string;
  readonly payeeName: string;
  readonly counterAccountId: string;
  readonly counterAccountLabel: string;
  readonly isMultiSplit: boolean;
  readonly tagIds: readonly string[];
  readonly memo: string;
  readonly reconcileState: ReconcileState;
  readonly action: string;
  readonly amount: Rational;
  readonly valueInTxCurrency: Rational;
  readonly runningBalance: Rational;
}

export function formatAccountPath(
  accounts: Readonly<Record<string, Account>>,
  accountId: string
): string {
  const parts: string[] = [];
  let cursor: Account | undefined = accounts[accountId];
  let guard = 0;
  while (cursor && cursor.parentId !== null && guard++ < 16) {
    parts.unshift(cursor.name);
    cursor = accounts[cursor.parentId];
  }
  return parts.join(':') || accounts[accountId]?.name || accountId;
}

export function computeAccountRegisterRows(
  state: LedgerState,
  accountId: string
): RegisterRow[] {
  const orderedTxs = sortTransactionsChronologically(Object.values(state.transactions));
  const rows: RegisterRow[] = [];
  let running = ZERO_RATIONAL;

  for (const tx of orderedTxs) {
    for (const sp of tx.splits) {
      if (sp.accountId !== accountId) continue;
      running = applySplitToShareBalance(running, sp);

      const otherSplits = tx.splits.filter((other) => other.id !== sp.id);
      const isMultiSplit = otherSplits.length > 1;
      const counterSplit = otherSplits[0];
      const counterAccountId = isMultiSplit ? '' : (counterSplit?.accountId ?? '');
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
        : '';

      rows.push({
        transactionId: tx.id,
        splitId: sp.id,
        accountId,
        postDate: tx.postDate,
        number: sp.number ?? '',
        payeeId: resolvedPayeeId,
        payeeName,
        counterAccountId,
        counterAccountLabel,
        isMultiSplit,
        tagIds: sp.tagIds,
        memo: sp.memo || tx.memo || '',
        reconcileState: sp.reconcileState,
        action: sp.action ?? '',
        amount: sp.shares,
        valueInTxCurrency: sp.value,
        runningBalance: running,
      });
    }
  }

  return rows;
}

export interface PayeeAutofillTemplate {
  readonly payeeId: string;
  readonly defaultCategoryOrAccountId: string;
  readonly lastAmountInCurrentAccount: Rational | null;
  readonly lastMemo: string;
  readonly counterSplits: ReadonlyArray<{
    readonly accountId: string;
    readonly valueRatio: Rational;
    readonly memo: string;
    readonly tagIds: readonly string[];
  }>;
}

export function findPayeeAutofillTemplate(
  state: LedgerState,
  payeeId: string,
  currentAccountId?: string
): PayeeAutofillTemplate | null {
  const payee = state.payees[payeeId];
  if (!payee) return null;

  const orderedDesc = sortTransactionsChronologically(
    Object.values(state.transactions)
  ).reverse();

  let matchedTx: Transaction | undefined;
  let primarySplit: Split | undefined;

  if (currentAccountId) {
    for (const tx of orderedDesc) {
      const inCurrent = tx.splits.find((s) => s.accountId === currentAccountId);
      const hasPayee = tx.splits.some((s) => s.payeeId === payeeId);
      if (inCurrent && hasPayee) {
        matchedTx = tx;
        primarySplit = inCurrent;
        break;
      }
    }
  }

  if (!matchedTx) {
    for (const tx of orderedDesc) {
      const withPayee = tx.splits.find((s) => s.payeeId === payeeId);
      if (withPayee) {
        matchedTx = tx;
        primarySplit = withPayee;
        break;
      }
    }
  }

  if (!matchedTx || !primarySplit) {
    return payee.defaultAccountId
      ? {
          payeeId,
          defaultCategoryOrAccountId: payee.defaultAccountId,
          lastAmountInCurrentAccount: null,
          lastMemo: '',
          counterSplits: [],
        }
      : null;
  }

  const others = matchedTx.splits.filter((s) => s.id !== primarySplit!.id);
  const firstCounterId = payee.defaultAccountId ?? others[0]?.accountId ?? '';
  const totalBase = primarySplit.value.num !== 0n ? primarySplit.value : ONE_RATIONAL;

  return {
    payeeId,
    defaultCategoryOrAccountId: firstCounterId,
    lastAmountInCurrentAccount: primarySplit.shares,
    lastMemo: primarySplit.memo || matchedTx.memo || '',
    counterSplits: others.map((o) => ({
      accountId: o.accountId,
      valueRatio: divRational(o.value, totalBase),
      memo: o.memo ?? '',
      tagIds: o.tagIds,
    })),
  };
}
