// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure Net Worth timeline (`computeNetWorthTimeline`) and Income vs. Expense
 * period-bucketing (`computeIncomeExpenseByPeriod`) financial report builders.
 */

import { computeAccountBalances } from './balances.js';
import type { IsoDate } from './calendar.js';
import {
  accountGroupForType,
  type Account,
  type LedgerState,
  type ReportInterval,
  type Split,
  type Transaction,
  type TransactionFilterSpec,
} from './entities.js';
import { getLedgerIndex, sliceTransactionsByDateRange } from './index-cache.js';
import { buildPeriodBuckets } from './period-buckets.js';
import { convertCommodityAmount } from './prices.js';
import { ZERO_RATIONAL, addRational, negRational, subRational, type Rational } from './rational.js';
import {
  isEmptyTransactionFilter,
  matchesAccountGroupFilter,
  matchesTransactionFilter,
} from './transaction-filter-match.js';

/** Single Net Worth snapshot point along a timeline report. */
export interface NetWorthPoint {
  readonly label: string;
  readonly asOfDate: IsoDate;
  readonly assets: Rational;
  readonly liabilities: Rational;
  readonly netWorth: Rational;
}

/** Computes a chronological Net Worth timeline across `startDate`..`endDate` buckets. */
export function computeNetWorthTimeline(
  state: LedgerState,
  startDate: IsoDate,
  endDate: IsoDate,
  interval: ReportInterval = 'month',
  fiscalStartMonth: number = 1,
  filter?: TransactionFilterSpec,
): NetWorthPoint[] {
  const buckets = buildPeriodBuckets(startDate, endDate, interval, fiscalStartMonth);
  const acctFilter =
    filter?.accountIds && filter.accountIds.length > 0 ? new Set(filter.accountIds) : null;
  const acctGroups =
    filter?.accountGroups && filter.accountGroups.length > 0 ? filter.accountGroups : null;
  return buckets.map((b) => {
    const snap = computeAccountBalances(state, b.endDate);
    if (!acctFilter && !acctGroups) {
      return {
        label: b.label,
        asOfDate: b.endDate,
        assets: snap.totalAssets,
        liabilities: snap.totalLiabilities,
        netWorth: snap.netWorth,
      };
    }
    let assets = ZERO_RATIONAL;
    let liabilities = ZERO_RATIONAL;
    for (const [acctId, bal] of Object.entries(snap.byAccount)) {
      if (acctFilter && !acctFilter.has(acctId)) continue;
      const acct = state.accounts[acctId];
      if (!acct) continue;
      if (acctGroups && !matchesAccountGroupFilter(acct.type, acctGroups)) continue;
      const grp = accountGroupForType(acct.type);
      if (grp === 'asset') {
        assets = addRational(assets, bal.baseTotal);
      } else if (grp === 'liability') {
        liabilities = addRational(liabilities, bal.baseTotal);
      }
    }
    return {
      label: b.label,
      asOfDate: b.endDate,
      assets,
      liabilities,
      netWorth: addRational(assets, liabilities),
    };
  });
}

/** Income, expense, and net savings totals for a single report period bucket. */
export interface IncomeExpenseBucketRow {
  readonly label: string;
  readonly startDate: IsoDate;
  readonly endDate: IsoDate;
  readonly income: Rational;
  readonly expense: Rational;
  readonly netSavings: Rational;
}

/** Normalized income/expense category split passed to summary report visitors. */
export interface FilteredCategorySplitVisit {
  readonly tx: Transaction;
  readonly split: Split;
  readonly account: Account;
  readonly group: 'income' | 'expense';
  readonly baseValue: Rational;
}

/** Iterates over all filtered income/expense category splits within `[startDate, endDate]`. */
export function iterateFilteredCategorySplits(
  state: LedgerState,
  startDate: IsoDate,
  endDate: IsoDate,
  filter: TransactionFilterSpec | undefined,
  visit: (item: FilteredCategorySplitVisit) => void,
): void {
  const baseId = state.fileMeta.baseCurrencyId;
  const slice = sliceTransactionsByDateRange(
    getLedgerIndex(state).sortedTransactions,
    startDate,
    endDate,
  );
  const activeFilter =
    filter && !isEmptyTransactionFilter(filter)
      ? { ...filter, dateFrom: undefined, dateTo: undefined }
      : null;
  const catFilter =
    activeFilter?.categoryIds && activeFilter.categoryIds.length > 0
      ? new Set(activeFilter.categoryIds)
      : null;
  const catGroups =
    activeFilter?.accountGroups &&
    activeFilter.accountGroups.some((g) => g === 'income' || g === 'expense')
      ? activeFilter.accountGroups.filter((g) => g === 'income' || g === 'expense')
      : null;
  const payeeFilter =
    activeFilter?.payeeIds && activeFilter.payeeIds.length > 0
      ? new Set(activeFilter.payeeIds)
      : null;
  const tagFilter =
    activeFilter?.tagIds && activeFilter.tagIds.length > 0 ? new Set(activeFilter.tagIds) : null;

  for (const tx of slice) {
    if (activeFilter && !matchesTransactionFilter(state, tx, activeFilter)) continue;
    const txHasSplitLevelPayees = Boolean(
      payeeFilter && tx.splits.some((s) => s.payeeId && payeeFilter.has(s.payeeId)),
    );
    const txHasSplitLevelTags = Boolean(
      tagFilter && tx.splits.some((s) => s.tagIds.some((t) => tagFilter.has(t))),
    );
    for (const split of tx.splits) {
      const account = state.accounts[split.accountId];
      if (!account) continue;
      const group = accountGroupForType(account.type);
      if (group !== 'income' && group !== 'expense') continue;
      if (catFilter && !catFilter.has(account.id)) continue;
      if (catGroups && !catGroups.includes(group)) continue;
      // Avoid leaking non-matching sibling splits of a multi-split tx when split-level payee/tag is present
      if (
        payeeFilter &&
        txHasSplitLevelPayees &&
        split.payeeId &&
        !payeeFilter.has(split.payeeId)
      ) {
        continue;
      }
      if (
        tagFilter &&
        txHasSplitLevelTags &&
        split.tagIds.length > 0 &&
        !split.tagIds.some((t) => tagFilter.has(t))
      ) {
        continue;
      }

      const baseValue = convertCommodityAmount(
        state,
        split.value,
        tx.commodity,
        baseId,
        tx.postDate,
      );
      visit({ tx, split, account, group, baseValue });
    }
  }
}

/** Computes Income, Expense, and Net Savings per period bucket across `startDate`..`endDate`. */
export function computeIncomeExpenseByPeriod(
  state: LedgerState,
  startDate: IsoDate,
  endDate: IsoDate,
  interval: ReportInterval = 'month',
  fiscalStartMonth: number = 1,
  filter?: TransactionFilterSpec,
): IncomeExpenseBucketRow[] {
  const buckets = buildPeriodBuckets(startDate, endDate, interval, fiscalStartMonth);
  return buckets.map((bucket) => {
    let income = ZERO_RATIONAL;
    let expense = ZERO_RATIONAL;
    iterateFilteredCategorySplits(
      state,
      bucket.startDate,
      bucket.endDate,
      filter,
      ({ group, baseValue }) => {
        if (group === 'income') {
          income = addRational(income, negRational(baseValue));
        } else {
          expense = addRational(expense, baseValue);
        }
      },
    );
    return {
      label: bucket.label,
      startDate: bucket.startDate,
      endDate: bucket.endDate,
      income,
      expense,
      netSavings: subRational(income, expense),
    };
  });
}
