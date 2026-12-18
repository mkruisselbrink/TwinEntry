// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure Account Balances report engine (`computeAccountBalancesReport` and
 * `exportAccountBalancesReportCsv`) matching KMyMoney's `QueryTable::constructAccountTable`
 * (`rowtype="accounttype"` and `rowtype="institution"`).
 */

import { computeAccountBalances } from './balances.js';
import type { IsoDate } from './calendar.js';
import {
  accountGroupForType,
  isCategoryAccountType,
  isStandardRootAccountId,
  type Account,
  type AccountBalanceGroupBy,
  type AccountType,
  type LedgerState,
  type TransactionFilterSpec,
} from './entities.js';
import { isLiabilityAccountType, toDisplayAccountBalance } from './liability-display.js';
import { decimalsForCommodity, formatAccountPath } from './lookup.js';
import { convertCommodityAmountWithStatus } from './prices.js';
import {
  ZERO_RATIONAL,
  addRational,
  formatDecimal,
  negRational,
  type Rational,
} from './rational.js';
import { matchesAccountGroupFilter } from './transaction-filter-match.js';

const ACCOUNT_TYPE_ORDER: readonly AccountType[] = [
  'checking',
  'savings',
  'cash',
  'money-market',
  'certificate-dep',
  'investment',
  'stock',
  'currency',
  'asset',
  'asset-loan',
  'credit-card',
  'loan',
  'liability',
];

const ACCOUNT_TYPE_LABELS: Readonly<Record<AccountType, string>> = {
  checking: 'Checking',
  savings: 'Savings',
  cash: 'Cash',
  'money-market': 'Money Market',
  'certificate-dep': 'Certificate of Deposit',
  investment: 'Investment',
  stock: 'Investment Stock',
  currency: 'Currency',
  asset: 'Asset',
  'asset-loan': 'Asset Loan',
  'credit-card': 'Credit Card',
  loan: 'Loan',
  liability: 'Liability',
  income: 'Income',
  expense: 'Expense',
  equity: 'Equity',
};

export interface AccountBalanceReportRow {
  readonly accountId: string;
  readonly accountName: string;
  readonly accountPath: string;
  readonly accountNumber: string;
  readonly accountType: AccountType;
  readonly accountTypeLabel: string;
  readonly isLiability: boolean;
  readonly institutionId: string | null;
  readonly institutionName: string;
  readonly commodityId: string;
  readonly nativeBalance: Rational;
  readonly baseBalance: Rational;
  readonly displayNativeBalance: Rational;
  readonly displayBaseBalance: Rational;
  readonly unpriced: boolean;
}

export interface AccountBalanceReportGroup {
  readonly groupKey: string;
  readonly groupLabel: string;
  readonly isLiabilityGroup: boolean;
  readonly hasMixedAssetAndLiability: boolean;
  readonly rows: readonly AccountBalanceReportRow[];
  readonly subtotalBase: Rational | null;
  readonly displaySubtotalBase: Rational | null;
  readonly commodityId: string;
}

export interface AccountBalancesReport {
  readonly asOfDate: IsoDate;
  readonly groupBy: AccountBalanceGroupBy;
  readonly baseCurrencyId: string;
  readonly grandTotalCommodityId: string;
  readonly convertCurrency: boolean;
  readonly showColumnTotals: boolean;
  readonly groups: readonly AccountBalanceReportGroup[];
  readonly grandTotalBase: Rational | null;
  readonly totalAccountCount: number;
  readonly hasUnpricedValues: boolean;
}

export interface ComputeAccountBalancesReportOptions {
  readonly groupBy?: AccountBalanceGroupBy;
  readonly convertCurrency?: boolean;
  readonly includeUnused?: boolean;
  readonly skipZero?: boolean;
  readonly showColumnTotals?: boolean;
  readonly filter?: TransactionFilterSpec;
}

function escapeCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) && !/^[+-]?\d+(?:\.\d+)?%?$/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function computeAccountBalancesReport(
  state: LedgerState,
  asOfDate: IsoDate,
  options?: ComputeAccountBalancesReportOptions,
): AccountBalancesReport {
  const groupBy: AccountBalanceGroupBy = options?.groupBy ?? 'type';
  const convertCurrency = options?.convertCurrency ?? true;
  const skipZero = options?.skipZero ?? false;
  const includeUnused = options?.includeUnused ?? false;
  const showColumnTotals = options?.showColumnTotals ?? true;
  const filter = options?.filter;
  const baseId = state.fileMeta.baseCurrencyId;

  const snap = computeAccountBalances(state, asOfDate);
  const acctFilter =
    filter?.accountIds && filter.accountIds.length > 0 ? new Set(filter.accountIds) : null;
  const acctGroups =
    filter?.accountGroups && filter.accountGroups.length > 0 ? filter.accountGroups : null;

  const parentHasExplicitStockFilter = new Set<string>();
  if (acctFilter) {
    for (const id of acctFilter) {
      const a = state.accounts[id];
      if (a?.type === 'stock' && a.parentId) parentHasExplicitStockFilter.add(a.parentId);
    }
  }

  // Pre-partition child stock accounts that roll into a visible parent investment account
  const rolledStocksByParent = new Map<string, Account[]>();
  const rolledStockIds = new Set<string>();
  for (const acct of Object.values(state.accounts)) {
    if (acct.type !== 'stock' || !acct.parentId) continue;
    const parent = state.accounts[acct.parentId];
    if (!parent || parent.type !== 'investment') continue;
    const parentIncluded =
      (!acctFilter || acctFilter.has(parent.id)) &&
      (!acctGroups || matchesAccountGroupFilter(parent.type, acctGroups));
    if (!parentIncluded) continue;
    if (acctFilter && parentHasExplicitStockFilter.has(parent.id) && !acctFilter.has(acct.id)) {
      continue;
    }
    const list = rolledStocksByParent.get(parent.id) ?? [];
    list.push(acct);
    rolledStocksByParent.set(parent.id, list);
    rolledStockIds.add(acct.id);
  }

  const rows: AccountBalanceReportRow[] = [];
  let hasUnpricedValues = false;

  for (const acct of Object.values(state.accounts)) {
    if (isStandardRootAccountId(acct.id) || isCategoryAccountType(acct.type)) continue;
    if (rolledStockIds.has(acct.id)) continue;
    const grp = accountGroupForType(acct.type);
    if (grp !== 'asset' && grp !== 'liability') continue;
    if (acctFilter && !acctFilter.has(acct.id)) continue;
    if (acctGroups && !matchesAccountGroupFilter(acct.type, acctGroups)) continue;

    const bal = snap.byAccount[acct.id];
    if (!bal) continue;

    const rolledChildren = rolledStocksByParent.get(acct.id) ?? [];
    let nativeBalance = bal.nativeTotal;
    let baseBalance = bal.baseTotal;
    let nativeUnpriced = false;
    let baseUnpriced = bal.unpriced;
    let childTxCount = 0;

    for (const stockAcct of rolledChildren) {
      const sBal = snap.byAccount[stockAcct.id];
      if (!sBal) continue;
      childTxCount += sBal.transactionCount;
      const inParentCcy = convertCommodityAmountWithStatus(
        state,
        sBal.nativeTotal,
        stockAcct.currencyId,
        acct.currencyId,
        asOfDate,
      );
      nativeBalance = addRational(nativeBalance, inParentCcy.value);
      if (inParentCcy.unpriced) nativeUnpriced = true;
      baseBalance = addRational(baseBalance, sBal.baseTotal);
      if (sBal.unpriced) baseUnpriced = true;
    }

    const effectiveVal = convertCurrency ? baseBalance : nativeBalance;
    const totalTxCount = bal.transactionCount + childTxCount;

    if (acct.closed && effectiveVal.num === 0n) continue;
    if (skipZero && effectiveVal.num === 0n) continue;
    if (!includeUnused && effectiveVal.num === 0n && totalTxCount === 0) continue;

    const unpriced = convertCurrency ? baseUnpriced : nativeUnpriced;
    if (unpriced) hasUnpricedValues = true;

    const instName = acct.institutionId
      ? (state.institutions[acct.institutionId]?.name ?? acct.institutionId)
      : 'No Institution';

    const isLiability = isLiabilityAccountType(acct.type);
    rows.push({
      accountId: acct.id,
      accountName: acct.name,
      accountPath: formatAccountPath(state.accounts, acct.id),
      accountNumber: acct.number ?? '',
      accountType: acct.type,
      accountTypeLabel: ACCOUNT_TYPE_LABELS[acct.type],
      isLiability,
      institutionId: acct.institutionId,
      institutionName: instName,
      commodityId: acct.currencyId,
      nativeBalance,
      baseBalance,
      displayNativeBalance: toDisplayAccountBalance(acct.type, nativeBalance),
      displayBaseBalance: toDisplayAccountBalance(acct.type, baseBalance),
      unpriced,
    });
  }

  const bucketMap = new Map<string, { label: string; rows: AccountBalanceReportRow[] }>();
  for (const r of rows) {
    const gKey = groupBy === 'institution' ? (r.institutionId ?? '__none__') : r.accountType;
    const gLabel = groupBy === 'institution' ? r.institutionName : r.accountTypeLabel;
    let bucket = bucketMap.get(gKey);
    if (!bucket) {
      bucket = { label: gLabel, rows: [] };
      bucketMap.set(gKey, bucket);
    }
    bucket.rows.push(r);
  }

  const orderedEntries = Array.from(bucketMap.entries()).sort((a, b) => {
    if (groupBy === 'type') {
      const ia = ACCOUNT_TYPE_ORDER.indexOf(a[0] as AccountType);
      const ib = ACCOUNT_TYPE_ORDER.indexOf(b[0] as AccountType);
      const oa = ia >= 0 ? ia : 999;
      const ob = ib >= 0 ? ib : 999;
      return oa !== ob ? oa - ob : a[1].label.localeCompare(b[1].label);
    }
    if (a[0] === '__none__') return 1;
    if (b[0] === '__none__') return -1;
    return a[1].label.localeCompare(b[1].label);
  });

  const groups: AccountBalanceReportGroup[] = [];
  let grandSum = ZERO_RATIONAL;
  let grandMixed = false;
  const grandCcySet = new Set<string>();

  for (const [groupKey, bucket] of orderedEntries) {
    const sortedRows = [...bucket.rows].sort((a, b) =>
      a.accountPath.localeCompare(b.accountPath, undefined, { sensitivity: 'base' }),
    );
    let groupCcy = baseId;
    let groupMixed = false;
    if (!convertCurrency) {
      const cSet = new Set(sortedRows.map((r) => r.commodityId));
      if (cSet.size > 1) {
        groupMixed = true;
        grandMixed = true;
      } else if (cSet.size === 1) {
        groupCcy = Array.from(cSet)[0];
        grandCcySet.add(groupCcy);
      }
    }

    let sub = ZERO_RATIONAL;
    for (const r of sortedRows) {
      sub = addRational(sub, convertCurrency ? r.baseBalance : r.nativeBalance);
    }
    if (!groupMixed) {
      grandSum = addRational(grandSum, sub);
    }

    const isLiabilityGroup = sortedRows.length > 0 && sortedRows.every((r) => r.isLiability);
    const hasMixedAssetAndLiability =
      sortedRows.some((r) => r.isLiability) && sortedRows.some((r) => !r.isLiability);
    const subtotalBase = groupMixed ? null : sub;
    const displaySubtotalBase =
      subtotalBase === null
        ? null
        : isLiabilityGroup && subtotalBase.num !== 0n
          ? negRational(subtotalBase)
          : subtotalBase;

    groups.push({
      groupKey,
      groupLabel: bucket.label,
      isLiabilityGroup,
      hasMixedAssetAndLiability,
      rows: sortedRows,
      subtotalBase,
      displaySubtotalBase,
      commodityId: groupMixed ? baseId : groupCcy,
    });
  }

  if (!convertCurrency && grandCcySet.size > 1) {
    grandMixed = true;
  }
  const grandTotalCommodityId =
    !convertCurrency && grandCcySet.size === 1 ? Array.from(grandCcySet)[0] : baseId;

  return {
    asOfDate,
    groupBy,
    baseCurrencyId: baseId,
    grandTotalCommodityId,
    convertCurrency,
    showColumnTotals,
    groups,
    grandTotalBase: grandMixed ? null : grandSum,
    totalAccountCount: rows.length,
    hasUnpricedValues,
  };
}

export function exportAccountBalancesReportCsv(
  state: LedgerState,
  report: AccountBalancesReport,
): string {
  const baseDec = decimalsForCommodity(state, report.baseCurrencyId);
  const groupColTitle = report.groupBy === 'institution' ? 'Institution' : 'Account Type';
  const lines: string[] = [
    [
      groupColTitle,
      'Account',
      'Account Number',
      'Type',
      'Currency',
      'Native Balance',
      `Balance (${report.baseCurrencyId})`,
    ]
      .map(escapeCell)
      .join(','),
  ];

  for (const grp of report.groups) {
    for (const row of grp.rows) {
      const nativeDec = decimalsForCommodity(state, row.commodityId);
      lines.push(
        [
          grp.groupLabel,
          row.accountPath,
          row.accountNumber,
          row.accountTypeLabel,
          row.commodityId,
          formatDecimal(row.nativeBalance, nativeDec, { groupThousands: false }),
          report.convertCurrency
            ? formatDecimal(row.baseBalance, baseDec, { groupThousands: false })
            : '',
        ]
          .map(escapeCell)
          .join(','),
      );
    }
    if (grp.subtotalBase !== null) {
      const subDec = decimalsForCommodity(state, grp.commodityId);
      const subFormatted = formatDecimal(grp.subtotalBase, subDec, { groupThousands: false });
      lines.push(
        [
          `Total ${grp.groupLabel}`,
          '',
          '',
          '',
          grp.commodityId,
          report.convertCurrency ? '' : subFormatted,
          report.convertCurrency ? subFormatted : '',
        ]
          .map(escapeCell)
          .join(','),
      );
    }
  }

  if (report.showColumnTotals && report.grandTotalBase !== null) {
    const grandCcy = report.grandTotalCommodityId;
    const grandDec = decimalsForCommodity(state, grandCcy);
    const grandFormatted = formatDecimal(report.grandTotalBase, grandDec, {
      groupThousands: false,
    });
    lines.push(
      [
        'Grand Total (Net Worth)',
        '',
        '',
        '',
        grandCcy,
        report.convertCurrency ? '' : grandFormatted,
        report.convertCurrency ? grandFormatted : '',
      ]
        .map(escapeCell)
        .join(','),
    );
  }
  return `${lines.join('\n')}\n`;
}
