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
  type AccountBalanceGroupBy,
  type AccountType,
  type LedgerState,
  type TransactionFilterSpec,
} from './entities.js';
import { decimalsForCommodity, formatAccountPath } from './lookup.js';
import { ZERO_RATIONAL, addRational, formatDecimal, type Rational } from './rational.js';
import { matchesAccountGroupFilter } from './transaction-filter.js';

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
  readonly institutionId: string | null;
  readonly institutionName: string;
  readonly commodityId: string;
  readonly nativeBalance: Rational;
  readonly baseBalance: Rational;
  readonly unpriced: boolean;
}

export interface AccountBalanceReportGroup {
  readonly groupKey: string;
  readonly groupLabel: string;
  readonly rows: readonly AccountBalanceReportRow[];
  readonly subtotalBase: Rational | null;
  readonly commodityId: string;
}

export interface AccountBalancesReport {
  readonly asOfDate: IsoDate;
  readonly groupBy: AccountBalanceGroupBy;
  readonly baseCurrencyId: string;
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

  // Roll child stock accounts into their parent investment account unless the stock account itself
  // was explicitly targeted while its parent investment account was not.
  const rows: AccountBalanceReportRow[] = [];
  let hasUnpricedValues = false;

  for (const acct of Object.values(state.accounts)) {
    if (isStandardRootAccountId(acct.id) || isCategoryAccountType(acct.type)) continue;
    const grp = accountGroupForType(acct.type);
    if (grp !== 'asset' && grp !== 'liability') continue;

    if (
      acct.type === 'stock' &&
      acct.parentId &&
      state.accounts[acct.parentId]?.type === 'investment' &&
      (!acctFilter || acctFilter.has(acct.parentId) || !acctFilter.has(acct.id))
    ) {
      continue;
    }

    if (acctFilter && !acctFilter.has(acct.id)) continue;
    if (acctGroups && !matchesAccountGroupFilter(acct.type, acctGroups)) continue;

    const bal = snap.byAccount[acct.id];
    if (!bal) continue;

    const isInvestmentParent = acct.type === 'investment';
    const baseBalance = isInvestmentParent ? bal.rollupBaseTotal : bal.baseTotal;
    const nativeBalance = isInvestmentParent ? bal.rollupBaseTotal : bal.nativeTotal;
    const effectiveVal = convertCurrency ? baseBalance : nativeBalance;

    if (acct.closed && effectiveVal.num === 0n) continue;
    if (skipZero && effectiveVal.num === 0n) continue;
    if (
      !includeUnused &&
      effectiveVal.num === 0n &&
      bal.transactionCount === 0 &&
      !isInvestmentParent
    ) {
      continue;
    }
    if (!includeUnused && isInvestmentParent && effectiveVal.num === 0n) {
      continue;
    }

    const childStockUnpriced =
      isInvestmentParent &&
      Object.values(state.accounts).some(
        (c) => c.parentId === acct.id && Boolean(snap.byAccount[c.id]?.unpriced),
      );
    const unpriced = convertCurrency && (bal.unpriced || childStockUnpriced);
    if (unpriced) hasUnpricedValues = true;

    const instName = acct.institutionId
      ? (state.institutions[acct.institutionId]?.name ?? acct.institutionId)
      : 'No Institution';

    rows.push({
      accountId: acct.id,
      accountName: acct.name,
      accountPath: formatAccountPath(state.accounts, acct.id),
      accountNumber: acct.number ?? '',
      accountType: acct.type,
      accountTypeLabel: ACCOUNT_TYPE_LABELS[acct.type],
      institutionId: acct.institutionId,
      institutionName: instName,
      commodityId: isInvestmentParent ? baseId : acct.currencyId,
      nativeBalance,
      baseBalance,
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

    groups.push({
      groupKey,
      groupLabel: bucket.label,
      rows: sortedRows,
      subtotalBase: groupMixed ? null : sub,
      commodityId: groupMixed ? baseId : groupCcy,
    });
  }

  if (!convertCurrency && grandCcySet.size > 1) {
    grandMixed = true;
  }

  return {
    asOfDate,
    groupBy,
    baseCurrencyId: baseId,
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
      lines.push(
        [
          `Total ${grp.groupLabel}`,
          '',
          '',
          '',
          grp.commodityId,
          '',
          formatDecimal(grp.subtotalBase, subDec, { groupThousands: false }),
        ]
          .map(escapeCell)
          .join(','),
      );
    }
  }

  if (report.showColumnTotals && report.grandTotalBase !== null) {
    lines.push(
      [
        'Grand Total (Net Worth)',
        '',
        '',
        '',
        report.baseCurrencyId,
        '',
        formatDecimal(report.grandTotalBase, baseDec, { groupThousands: false }),
      ]
        .map(escapeCell)
        .join(','),
    );
  }
  return `${lines.join('\n')}\n`;
}
