// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure Tax Transactions report engine (`computeTaxTransactionsReport` and
 * `exportTaxTransactionsReportCsv`) filtering transactions in `[startDate, endDate]`
 * touching `taxRelated === true` accounts/categories and grouping by Category or Payee.
 */

import type { IsoDate } from './calendar.js';
import {
  accountGroupForType,
  isCategoryAccountType,
  type AccountGroup,
  type LedgerState,
  type ReconcileState,
  type TransactionFilterSpec,
} from './entities.js';
import { getLedgerIndex, sliceTransactionsByDateRange } from './index-cache.js';
import { decimalsForCommodity, formatAccountPath } from './lookup.js';
import { convertCommodityAmount } from './prices.js';
import {
  ZERO_RATIONAL,
  addRational,
  formatDecimal,
  negRational,
  sumRationals,
  type Rational,
} from './rational.js';
import { isEmptyTransactionFilter, matchesTransactionFilter } from './transaction-filter-match.js';

/** Grouping dimension supported by the Tax Transactions report. */
export type TaxReportGroupBy = 'category' | 'payee';

/** Configuration options for `computeTaxTransactionsReport`. */
export interface TaxTransactionsReportOptions {
  readonly groupBy?: TaxReportGroupBy;
  readonly filter?: TransactionFilterSpec;
}

/** Single tax-related split item inside a `TaxTransactionGroup`. */
export interface TaxTransactionRow {
  readonly transactionId: string;
  readonly splitId: string;
  readonly postDate: IsoDate;
  readonly number: string;
  readonly accountId: string;
  readonly accountPath: string;
  readonly accountGroup: AccountGroup;
  readonly counterAccountId: string;
  readonly counterLabel: string;
  readonly payeeId: string;
  readonly payeeName: string;
  readonly memo: string;
  readonly tagIds: readonly string[];
  readonly tagNames: readonly string[];
  readonly reconcileState: ReconcileState;
  readonly currencyId: string;
  readonly nativeAmount: Rational;
  readonly baseAmount: Rational;
}

/** Grouped subtotal bucket in a `TaxTransactionsReport`. */
export interface TaxTransactionGroup {
  readonly groupKey: string;
  readonly groupLabel: string;
  readonly rows: readonly TaxTransactionRow[];
  readonly subtotalBase: Rational;
  readonly transactionCount: number;
}

/** Complete Tax Transactions report result across `[startDate, endDate]`. */
export interface TaxTransactionsReport {
  readonly startDate: IsoDate;
  readonly endDate: IsoDate;
  readonly groupBy: TaxReportGroupBy;
  readonly baseCurrencyId: string;
  readonly taxAccountIds: readonly string[];
  readonly groups: readonly TaxTransactionGroup[];
  readonly totalIncomeBase: Rational;
  readonly totalExpenseBase: Rational;
  readonly grandTotalBase: Rational;
  readonly totalRowCount: number;
  readonly transactionCount: number;
}

function escapeCsv(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) && !/^[+-]?\d+(?:\.\d+)?%?$/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

/**
 * Computes the Tax Transactions report across `[startDate, endDate]`, including every
 * split whose account or category has `taxRelated === true` and converting amounts
 * into `baseCurrencyId` using exact `Rational` FX rates on `tx.postDate`.
 */
export function computeTaxTransactionsReport(
  state: LedgerState,
  startDate: IsoDate,
  endDate: IsoDate,
  options: TaxTransactionsReportOptions = {},
): TaxTransactionsReport {
  const groupBy: TaxReportGroupBy = options.groupBy ?? 'category';
  const filter = options.filter;
  const baseCurrencyId = state.fileMeta.baseCurrencyId;
  const taxAccountIds = Object.values(state.accounts)
    .filter((a) => a.taxRelated === true)
    .map((a) => a.id)
    .sort();
  const taxAccountSet = new Set(taxAccountIds);

  if (taxAccountSet.size === 0 || startDate > endDate) {
    return {
      startDate,
      endDate,
      groupBy,
      baseCurrencyId,
      taxAccountIds,
      groups: [],
      totalIncomeBase: ZERO_RATIONAL,
      totalExpenseBase: ZERO_RATIONAL,
      grandTotalBase: ZERO_RATIONAL,
      totalRowCount: 0,
      transactionCount: 0,
    };
  }

  const hasActiveFilter = Boolean(filter && !isEmptyTransactionFilter(filter));
  const catFilter =
    filter?.categoryIds && filter.categoryIds.length > 0 ? new Set(filter.categoryIds) : null;
  const payeeFilter =
    filter?.payeeIds && filter.payeeIds.length > 0 ? new Set(filter.payeeIds) : null;
  const tagFilter = filter?.tagIds && filter.tagIds.length > 0 ? new Set(filter.tagIds) : null;

  const slice = sliceTransactionsByDateRange(
    getLedgerIndex(state).sortedTransactions,
    startDate,
    endDate,
  );

  const matchedRows: TaxTransactionRow[] = [];

  for (const tx of slice) {
    if (hasActiveFilter && !matchesTransactionFilter(state, tx, filter)) continue;

    const txHasMatchingPayeeSplit = Boolean(
      payeeFilter && tx.splits.some((s) => s.payeeId && payeeFilter.has(s.payeeId)),
    );
    const txHasMatchingTagSplit = Boolean(
      tagFilter && tx.splits.some((s) => s.tagIds.some((t) => tagFilter.has(t))),
    );

    for (const split of tx.splits) {
      if (!taxAccountSet.has(split.accountId)) continue;
      const acct = state.accounts[split.accountId];
      if (!acct) continue;

      const isCat = isCategoryAccountType(acct.type);
      if (catFilter && isCat && !catFilter.has(acct.id)) continue;

      if (
        payeeFilter &&
        txHasMatchingPayeeSplit &&
        split.payeeId &&
        !payeeFilter.has(split.payeeId)
      ) {
        continue;
      }
      if (
        tagFilter &&
        txHasMatchingTagSplit &&
        split.tagIds.length > 0 &&
        !split.tagIds.some((t) => tagFilter.has(t))
      ) {
        continue;
      }

      const signedNative = isCat ? negRational(split.shares) : split.shares;
      const signedTxVal = isCat ? negRational(split.value) : split.value;
      const baseAmount = convertCommodityAmount(
        state,
        signedTxVal,
        tx.commodity,
        baseCurrencyId,
        tx.postDate,
      );

      const counterSplits = tx.splits.filter((s) => s.id !== split.id);
      const firstCounter = counterSplits[0];
      const counterLabel =
        counterSplits.length === 0
          ? '—'
          : counterSplits.length === 1
            ? formatAccountPath(state.accounts, firstCounter.accountId)
            : `Split (${counterSplits.length}): ${counterSplits
                .map((s) => state.accounts[s.accountId]?.name ?? s.accountId)
                .join(', ')}`;

      const payeeId =
        split.payeeId || tx.splits.find((cand) => Boolean(cand.payeeId))?.payeeId || '';
      const payeeName = payeeId ? (state.payees[payeeId]?.name ?? payeeId) : '';
      const tagIds =
        split.tagIds.length > 0
          ? [...split.tagIds]
          : Array.from(new Set(tx.splits.flatMap((s) => s.tagIds)));
      const tagNames = tagIds.map((id) => state.tags[id]?.name ?? id);
      const memo = split.memo || tx.memo || counterSplits.find((s) => s.memo)?.memo || '';
      const number = split.number || tx.splits.find((s) => s.number)?.number || '';

      matchedRows.push({
        transactionId: tx.id,
        splitId: split.id,
        postDate: tx.postDate,
        number,
        accountId: acct.id,
        accountPath: formatAccountPath(state.accounts, acct.id),
        accountGroup: accountGroupForType(acct.type),
        counterAccountId: firstCounter?.accountId ?? '',
        counterLabel,
        payeeId,
        payeeName,
        memo,
        tagIds,
        tagNames,
        reconcileState: split.reconcileState,
        currencyId: acct.currencyId,
        nativeAmount: signedNative,
        baseAmount,
      });
    }
  }

  const groupMap = new Map<string, { label: string; rows: TaxTransactionRow[] }>();
  for (const row of matchedRows) {
    const key = groupBy === 'payee' ? row.payeeId || '__nopayee__' : row.accountId;
    const label = groupBy === 'payee' ? row.payeeName || '(No Payee)' : row.accountPath;
    let bucket = groupMap.get(key);
    if (!bucket) {
      bucket = { label, rows: [] };
      groupMap.set(key, bucket);
    }
    bucket.rows.push(row);
  }

  const groups: TaxTransactionGroup[] = Array.from(groupMap.entries())
    .sort((a, b) => a[1].label.localeCompare(b[1].label, undefined, { sensitivity: 'base' }))
    .map(([groupKey, bucket]) => ({
      groupKey,
      groupLabel: bucket.label,
      rows: bucket.rows,
      subtotalBase: sumRationals(bucket.rows.map((r) => r.baseAmount)),
      transactionCount: new Set(bucket.rows.map((r) => r.transactionId)).size,
    }));

  let totalIncomeBase = ZERO_RATIONAL;
  let totalExpenseBase = ZERO_RATIONAL;
  for (const r of matchedRows) {
    if (r.accountGroup === 'income') {
      totalIncomeBase = addRational(totalIncomeBase, r.baseAmount);
    } else if (r.accountGroup === 'expense') {
      totalExpenseBase = addRational(totalExpenseBase, negRational(r.baseAmount));
    }
  }

  return {
    startDate,
    endDate,
    groupBy,
    baseCurrencyId,
    taxAccountIds,
    groups,
    totalIncomeBase,
    totalExpenseBase,
    grandTotalBase: sumRationals(matchedRows.map((r) => r.baseAmount)),
    totalRowCount: matchedRows.length,
    transactionCount: new Set(matchedRows.map((r) => r.transactionId)).size,
  };
}

/** Formats a `TaxTransactionsReport` as a formula-safe CSV string. */
export function exportTaxTransactionsReportCsv(
  state: LedgerState,
  report: TaxTransactionsReport,
): string {
  const baseDec = decimalsForCommodity(state, report.baseCurrencyId);
  const headers = [
    report.groupBy === 'payee' ? 'Payee Group' : 'Category / Account',
    'Date',
    'Number',
    'Tax Category / Account',
    'Payee',
    'Account / Offset',
    'Memo',
    'Tags',
    'Status',
    `Amount (${report.baseCurrencyId})`,
  ];
  const lines: string[] = [headers.map(escapeCsv).join(',')];

  for (const grp of report.groups) {
    for (const r of grp.rows) {
      lines.push(
        [
          grp.groupLabel,
          r.postDate,
          r.number,
          r.accountPath,
          r.payeeName,
          r.counterLabel,
          r.memo,
          r.tagNames.join('; '),
          r.reconcileState,
          formatDecimal(r.baseAmount, baseDec, { groupThousands: false }),
        ]
          .map(escapeCsv)
          .join(','),
      );
    }
    lines.push(
      [
        `Subtotal ${grp.groupLabel}`,
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        formatDecimal(grp.subtotalBase, baseDec, { groupThousands: false }),
      ]
        .map(escapeCsv)
        .join(','),
    );
  }

  lines.push(
    [
      'Total Tax Net',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      formatDecimal(report.grandTotalBase, baseDec, { groupThousands: false }),
    ]
      .map(escapeCsv)
      .join(','),
  );
  return `${lines.join('\n')}\n`;
}
