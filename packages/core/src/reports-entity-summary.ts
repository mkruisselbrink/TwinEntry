// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Category, Payee, Tag, and Investment Holdings summary report builders backed by
 * `LedgerIndex` and exact `Rational` arithmetic.
 */

import type { IsoDate } from './calendar.js';
import { accountGroupForType, type LedgerState, type TransactionFilterSpec } from './entities.js';
import { getLedgerIndex } from './index-cache.js';
import { formatAccountPath } from './lookup.js';
import {
  convertCommodityAmount,
  convertCommodityAmountWithStatus,
  findExchangeRate,
} from './prices.js';
import {
  ZERO_RATIONAL,
  absRational,
  addRational,
  mulRational,
  negRational,
  subRational,
  type Rational,
} from './rational.js';
import { iterateFilteredCategorySplits } from './reports-timeline.js';

/** Aggregated income or expense total for a single category account. */
export interface CategoryBreakdownRow {
  readonly categoryId: string;
  readonly categoryPath: string;
  readonly group: 'income' | 'expense';
  readonly total: Rational;
  readonly transactionCount: number;
}

/** Computes income and expense totals grouped by category across `[startDate, endDate]`. */
export function computeCategoryBreakdown(
  state: LedgerState,
  startDate: IsoDate,
  endDate: IsoDate,
  filter?: TransactionFilterSpec,
): {
  readonly baseCurrencyId: string;
  readonly totalIncome: Rational;
  readonly totalExpense: Rational;
  readonly rows: readonly CategoryBreakdownRow[];
} {
  const baseId = state.fileMeta.baseCurrencyId;
  const sums = new Map<string, Rational>();
  const counts = new Map<string, number>();
  const seenByTx = new Map<string, Set<string>>();

  iterateFilteredCategorySplits(
    state,
    startDate,
    endDate,
    filter,
    ({ tx, account, group, baseValue }) => {
      const displayVal = group === 'income' ? negRational(baseValue) : baseValue;
      sums.set(account.id, addRational(sums.get(account.id) ?? ZERO_RATIONAL, displayVal));
      let seen = seenByTx.get(tx.id);
      if (!seen) {
        seen = new Set();
        seenByTx.set(tx.id, seen);
      }
      if (!seen.has(account.id)) {
        seen.add(account.id);
        counts.set(account.id, (counts.get(account.id) ?? 0) + 1);
      }
    },
  );

  const rows: CategoryBreakdownRow[] = [];
  let totalIncome = ZERO_RATIONAL;
  let totalExpense = ZERO_RATIONAL;

  for (const [catId, total] of sums.entries()) {
    if (total.num === 0n) continue;
    const acct = state.accounts[catId]!;
    const group = accountGroupForType(acct.type) as 'income' | 'expense';
    if (group === 'income') {
      totalIncome = addRational(totalIncome, total);
    } else {
      totalExpense = addRational(totalExpense, total);
    }
    rows.push({
      categoryId: catId,
      categoryPath: formatAccountPath(state.accounts, catId),
      group,
      total,
      transactionCount: counts.get(catId) ?? 0,
    });
  }

  rows.sort((a, b) => {
    const absA = absRational(a.total);
    const absB = absRational(b.total);
    const lhs = absB.num * absA.denom;
    const rhs = absA.num * absB.denom;
    if (lhs !== rhs) return lhs > rhs ? 1 : -1;
    return a.categoryPath.localeCompare(b.categoryPath);
  });

  return { baseCurrencyId: baseId, totalIncome, totalExpense, rows };
}

/** Aggregated net outflow and transaction count for a Payee or Tag summary report. */
export interface EntitySummaryRow {
  readonly entityId: string;
  readonly name: string;
  readonly netOutflow: Rational;
  readonly transactionCount: number;
}

/** Computes net outflow and transaction counts grouped by payee across `[startDate, endDate]`. */
export function computePayeeSummary(
  state: LedgerState,
  startDate: IsoDate,
  endDate: IsoDate,
  filter?: TransactionFilterSpec,
): EntitySummaryRow[] {
  const sums = new Map<string, Rational>();
  const counts = new Map<string, number>();
  const seenByTx = new Map<string, Set<string>>();

  iterateFilteredCategorySplits(state, startDate, endDate, filter, ({ tx, split, baseValue }) => {
    const payeeId = split.payeeId || tx.splits.find((cand) => Boolean(cand.payeeId))?.payeeId || '';
    if (!payeeId) return;
    sums.set(payeeId, addRational(sums.get(payeeId) ?? ZERO_RATIONAL, baseValue));
    let seen = seenByTx.get(tx.id);
    if (!seen) {
      seen = new Set();
      seenByTx.set(tx.id, seen);
    }
    if (!seen.has(payeeId)) {
      seen.add(payeeId);
      counts.set(payeeId, (counts.get(payeeId) ?? 0) + 1);
    }
  });

  return Array.from(sums.entries())
    .filter(([, total]) => total.num !== 0n)
    .map(([payeeId, netOutflow]) => ({
      entityId: payeeId,
      name: state.payees[payeeId]?.name ?? payeeId,
      netOutflow,
      transactionCount: counts.get(payeeId) ?? 0,
    }))
    .sort((a, b) => {
      const absA = absRational(a.netOutflow);
      const absB = absRational(b.netOutflow);
      const lhs = absB.num * absA.denom;
      const rhs = absA.num * absB.denom;
      return lhs !== rhs ? (lhs > rhs ? 1 : -1) : a.name.localeCompare(b.name);
    });
}

/** Computes net outflow and transaction counts grouped by tag across `[startDate, endDate]`. */
export function computeTagSummary(
  state: LedgerState,
  startDate: IsoDate,
  endDate: IsoDate,
  filter?: TransactionFilterSpec,
): EntitySummaryRow[] {
  const sums = new Map<string, Rational>();
  const counts = new Map<string, number>();
  const seenByTx = new Map<string, Set<string>>();

  iterateFilteredCategorySplits(state, startDate, endDate, filter, ({ tx, split, baseValue }) => {
    if (split.tagIds.length === 0) return;
    let seen = seenByTx.get(tx.id);
    if (!seen) {
      seen = new Set();
      seenByTx.set(tx.id, seen);
    }
    for (const tagId of split.tagIds) {
      sums.set(tagId, addRational(sums.get(tagId) ?? ZERO_RATIONAL, baseValue));
      if (!seen.has(tagId)) {
        seen.add(tagId);
        counts.set(tagId, (counts.get(tagId) ?? 0) + 1);
      }
    }
  });

  return Array.from(sums.entries())
    .filter(([, total]) => total.num !== 0n)
    .map(([tagId, netOutflow]) => ({
      entityId: tagId,
      name: state.tags[tagId]?.name ?? tagId,
      netOutflow,
      transactionCount: counts.get(tagId) ?? 0,
    }))
    .sort((a, b) => {
      const absA = absRational(a.netOutflow);
      const absB = absRational(b.netOutflow);
      const lhs = absB.num * absA.denom;
      const rhs = absA.num * absB.denom;
      return lhs !== rhs ? (lhs > rhs ? 1 : -1) : a.name.localeCompare(b.name);
    });
}

/** Portfolio holding valuation, cost basis, dividends, and total return row for a stock sub-account. */
export interface InvestmentHoldingRow {
  readonly stockAccountId: string;
  readonly investmentParentId: string;
  readonly securityId: string;
  readonly symbol: string;
  readonly name: string;
  readonly tradingCurrency: string;
  readonly shares: Rational;
  readonly latestPrice: Rational;
  readonly unpriced: boolean;
  readonly marketValueTrading: Rational;
  readonly marketValueBase: Rational;
  readonly netInvestedTrading: Rational;
  readonly dividendsTrading: Rational;
  readonly unrealizedGainTrading: Rational;
  readonly unrealizedGainBase: Rational;
  readonly totalReturnTrading: Rational;
  readonly totalReturnBase: Rational;
}

/** Computes share holdings, market values, dividends, and returns for stock sub-accounts as of `asOfDate`. */
export function computeInvestmentHoldings(
  state: LedgerState,
  investmentAccountId?: string,
  asOfDate?: IsoDate,
): InvestmentHoldingRow[] {
  const stockAccounts = Object.values(state.accounts).filter(
    (a) => a.type === 'stock' && (!investmentAccountId || a.parentId === investmentAccountId),
  );
  if (stockAccounts.length === 0) return [];

  const index = getLedgerIndex(state);
  const baseId = state.fileMeta.baseCurrencyId;
  const rows: InvestmentHoldingRow[] = [];

  for (const stockAcct of stockAccounts) {
    const sec = state.securities[stockAcct.currencyId];
    const tradingCurrency = sec?.tradingCurrency ?? baseId;
    const entries = index.accountEntries.get(stockAcct.id) ?? [];

    let shares = ZERO_RATIONAL;
    let netInvestedTrading = ZERO_RATIONAL;
    let dividendsTrading = ZERO_RATIONAL;

    for (const { transaction: tx, split: stockSplit } of entries) {
      if (asOfDate && tx.postDate > asOfDate) break;

      if (stockSplit.action === 'split-shares') {
        shares = mulRational(shares, stockSplit.shares);
        continue;
      }

      shares = addRational(shares, stockSplit.shares);

      const valInTrading = convertCommodityAmount(
        state,
        stockSplit.value,
        tx.commodity,
        tradingCurrency,
        tx.postDate,
      );

      if (
        stockSplit.action === 'dividend' ||
        stockSplit.action === 'yield' ||
        stockSplit.action === 'interest-income'
      ) {
        const incomeSplits = tx.splits.filter((s) => {
          const a = state.accounts[s.accountId];
          return a && accountGroupForType(a.type) === 'income';
        });
        for (const inc of incomeSplits) {
          const divVal = convertCommodityAmount(
            state,
            negRational(inc.value),
            tx.commodity,
            tradingCurrency,
            tx.postDate,
          );
          dividendsTrading = addRational(dividendsTrading, divVal);
        }
      } else if (stockSplit.action === 'return-of-capital') {
        if (valInTrading.num !== 0n) {
          netInvestedTrading = addRational(netInvestedTrading, valInTrading);
        } else {
          // Legacy 3-split ROC fallback: reduce netInvested by brokerage cash received
          const cashSplit = tx.splits.find((s) => {
            const a = state.accounts[s.accountId];
            return (
              s.id !== stockSplit.id &&
              a &&
              a.type !== 'stock' &&
              accountGroupForType(a.type) !== 'income' &&
              accountGroupForType(a.type) !== 'expense'
            );
          });
          if (cashSplit && cashSplit.value.num !== 0n) {
            const rocCash = convertCommodityAmount(
              state,
              negRational(absRational(cashSplit.value)),
              tx.commodity,
              tradingCurrency,
              tx.postDate,
            );
            netInvestedTrading = addRational(netInvestedTrading, rocCash);
          }
        }
      } else if (stockSplit.action === 'reinvest-dividend') {
        dividendsTrading = addRational(dividendsTrading, valInTrading);
        netInvestedTrading = addRational(netInvestedTrading, valInTrading);
      } else {
        netInvestedTrading = addRational(netInvestedTrading, valInTrading);
      }
    }

    const foundPrice = findExchangeRate(state, stockAcct.currencyId, tradingCurrency, asOfDate);
    const latestPrice = foundPrice ?? ZERO_RATIONAL;
    const marketValueTrading = mulRational(shares, latestPrice);
    const mvBaseResult = convertCommodityAmountWithStatus(
      state,
      marketValueTrading,
      tradingCurrency,
      baseId,
      asOfDate,
    );
    const unpriced = shares.num !== 0n && (foundPrice === null || mvBaseResult.unpriced);

    const unrealizedGainTrading =
      shares.num === 0n ? ZERO_RATIONAL : subRational(marketValueTrading, netInvestedTrading);
    const totalReturnTrading = addRational(
      subRational(marketValueTrading, netInvestedTrading),
      dividendsTrading,
    );
    const unrealizedGainBase = convertCommodityAmount(
      state,
      unrealizedGainTrading,
      tradingCurrency,
      baseId,
      asOfDate,
    );
    const totalReturnBase = convertCommodityAmount(
      state,
      totalReturnTrading,
      tradingCurrency,
      baseId,
      asOfDate,
    );

    rows.push({
      stockAccountId: stockAcct.id,
      investmentParentId: stockAcct.parentId ?? '',
      securityId: stockAcct.currencyId,
      symbol: sec?.symbol ?? stockAcct.currencyId,
      name: sec?.name ?? stockAcct.name,
      tradingCurrency,
      shares,
      latestPrice,
      unpriced,
      marketValueTrading,
      marketValueBase: mvBaseResult.value,
      netInvestedTrading,
      dividendsTrading,
      unrealizedGainTrading,
      unrealizedGainBase,
      totalReturnTrading,
      totalReturnBase,
    });
  }

  return rows;
}
