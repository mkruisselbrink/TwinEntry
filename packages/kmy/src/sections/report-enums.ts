// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * KMyMoney `<REPORT>` XML lookup tables and pure enum/attribute mappers aligned
 * with `KDE/kmymoney/kmymoney/mymoney/xmlhelper/xmlstoragehelper.cpp`.
 */

import type {
  AccountBalanceGroupBy,
  AccountType,
  InvestmentPerformanceGroupBy,
  ReconcileState,
  ReportChartType,
  ReportDetailLevel,
  ReportInterval,
  ReportKind,
  TransactionReportGroupBy,
  TransactionTypeFilter,
} from '@twinentry/core';

export const REPORT_FILTER_CHILD_TAGS = new Set([
  'DATES',
  'ACCOUNT',
  'ACCOUNTGROUP',
  'CATEGORY',
  'PAYEE',
  'TAG',
  'TEXT',
  'AMOUNT',
  'STATE',
  'TYPE',
  'VALIDITY',
]);

export const KMY_ACCOUNT_GROUP_TO_TYPE: Readonly<Record<string, AccountType>> = {
  checkings: 'checking',
  savings: 'savings',
  cash: 'cash',
  creditcard: 'credit-card',
  loan: 'loan',
  certificatedep: 'certificate-dep',
  investment: 'investment',
  moneymarket: 'money-market',
  asset: 'asset',
  liability: 'liability',
  currency: 'currency',
  income: 'income',
  expense: 'expense',
  assetloan: 'asset-loan',
  stock: 'stock',
  equity: 'equity',
};

export const TYPE_TO_KMY_ACCOUNT_GROUP: Readonly<Record<AccountType, string>> = {
  checking: 'checkings',
  savings: 'savings',
  cash: 'cash',
  'credit-card': 'creditcard',
  loan: 'loan',
  'certificate-dep': 'certificatedep',
  investment: 'investment',
  'money-market': 'moneymarket',
  asset: 'asset',
  liability: 'liability',
  currency: 'currency',
  income: 'income',
  expense: 'expense',
  'asset-loan': 'assetloan',
  stock: 'stock',
  equity: 'equity',
};

export const KMY_STATE_TO_FLAG: Readonly<Record<string, ReconcileState>> = {
  notreconciled: 'not-reconciled',
  cleared: 'cleared',
  reconciled: 'reconciled',
  frozen: 'frozen',
};

export const FLAG_TO_KMY_STATE: Readonly<Record<ReconcileState, string>> = {
  'not-reconciled': 'notreconciled',
  cleared: 'cleared',
  reconciled: 'reconciled',
  frozen: 'frozen',
};

export const KMY_TYPE_TO_FILTER: Readonly<Record<string, TransactionTypeFilter>> = {
  payments: 'payment',
  payment: 'payment',
  deposits: 'deposit',
  deposit: 'deposit',
  transfers: 'transfer',
  transfer: 'transfer',
};

export const FILTER_TO_KMY_TYPE: Readonly<Record<TransactionTypeFilter, string>> = {
  payment: 'payments',
  deposit: 'deposits',
  transfer: 'transfers',
};

export function parseReportKind(
  groupAttr: string,
  typeAttr: string,
  rowTypeAttr: string,
  chartTypeAttr: string,
  columnTypeAttr: string,
  investmentsOnly: boolean,
  chartByDefaultAttr?: string,
  includesForecastAttr?: string,
  taxAttr?: string,
  subtypeAttr?: string,
): ReportKind {
  const g = groupAttr.toLowerCase();
  const t = typeAttr.toLowerCase();
  const r = rowTypeAttr.toLowerCase();
  const ch = chartTypeAttr.toLowerCase();
  const col = columnTypeAttr.toLowerCase();
  const chartOff = chartByDefaultAttr === '0' || chartByDefaultAttr === 'false';
  const includesForecast = includesForecastAttr === '1' || includesForecastAttr === 'true';
  const taxOnly = taxAttr === '1' || (taxAttr ?? '').toLowerCase() === 'true';
  const subtype = (subtypeAttr ?? '').toLowerCase();

  if (t.startsWith('querytable')) {
    if (r === 'performancetopaccount' || r === 'performancetype') return 'investment-performance';
    if (r === 'capitaltopaccount' || r === 'capitaltype') return 'capital-gains';
    if (r === 'accountreconcile') return 'reconciliation';
    if (r === 'accounttype' || r === 'institution') return 'account-balances';
    if (r === 'cashflow' || subtype === 'cash-flow') return 'cash-flow';
    if (taxOnly || subtype === 'tax-transactions') return 'tax-transactions';
    return 'transactions';
  }
  if (subtype === 'cash-flow' || r === 'cashflow') return 'cash-flow';
  if (
    subtype === 'tax-transactions' ||
    (taxOnly && (g.includes('transaction') || g.includes('tax')))
  ) {
    return 'tax-transactions';
  }
  if (r === 'budget' || r === 'budgetactual' || g.includes('budget')) return 'budget-vs-actual';
  if (investmentsOnly || g.includes('investment')) return 'investment-worth';
  if (
    g.includes('forecast') ||
    (includesForecast &&
      !g.includes('net worth') &&
      !g.includes('income') &&
      !g.includes('expense') &&
      (r === 'assetliability' || r === ''))
  ) {
    return 'forecast';
  }
  if (r === 'assetliability' || g.includes('net worth')) return 'net-worth';
  if (r === 'payee' || g.includes('payee')) return 'payee-summary';
  if (r === 'tag' || g.includes('tag')) return 'tag-summary';
  if (((ch === 'pie' || ch === 'ring') && !chartOff) || (r === 'expenseincome' && col === 'none')) {
    return 'category-breakdown';
  }
  if (g.includes('transaction') || g.includes('tax')) return 'transactions';
  if (g.includes('category')) return 'category-breakdown';
  return 'income-expense';
}

export function formatReportInterval(interval: ReportInterval): string {
  switch (interval) {
    case 'none':
      return 'none';
    case 'day':
      return 'months';
    case 'week':
      return 'weeks';
    case 'bimonth':
      return 'bimonths';
    case 'quarter':
      return 'quarters';
    case 'year':
      return 'years';
    default:
      return 'months';
  }
}

export function isDayBasedReportInterval(interval: ReportInterval): boolean {
  return interval === 'day' || interval === 'week';
}

export function defaultXmlIdentityForReportKind(
  kind: ReportKind,
  groupBy: TransactionReportGroupBy | undefined,
  interval: ReportInterval,
  accountBalanceGroupBy?: AccountBalanceGroupBy,
  investmentGroupBy?: InvestmentPerformanceGroupBy,
): {
  readonly type: string;
  readonly rowtype: string;
  readonly columntype?: string;
  readonly columnsaredays?: string;
  readonly investments?: string;
  readonly includesforecast?: string;
  readonly tax?: string;
} {
  const colFields = {
    columntype: formatReportInterval(interval),
    ...(isDayBasedReportInterval(interval) ? { columnsaredays: '1' } : {}),
  };
  switch (kind) {
    case 'transactions':
      return { type: 'querytable 1.15', rowtype: groupBy ?? 'account' };
    case 'tax-transactions':
      return {
        type: 'querytable 1.15',
        rowtype: groupBy === 'payee' ? 'payee' : 'category',
        tax: '1',
      };
    case 'cash-flow':
      return { type: 'querytable 1.15', rowtype: 'cashflow' };
    case 'account-balances':
      return {
        type: 'querytable 1.15',
        rowtype: accountBalanceGroupBy === 'institution' ? 'institution' : 'accounttype',
      };
    case 'investment-performance':
      return {
        type: 'querytable 1.15',
        rowtype:
          investmentGroupBy === 'security-type' ? 'performancetype' : 'performancetopaccount',
        investments: '1',
      };
    case 'capital-gains':
      return { type: 'querytable 1.15', rowtype: 'capitaltopaccount', investments: '1' };
    case 'reconciliation':
      return { type: 'querytable 1.15', rowtype: 'accountreconcile' };
    case 'investment-worth':
      return {
        type: 'pivottable 1.16',
        rowtype: 'assetliability',
        ...colFields,
        investments: '1',
      };
    case 'budget-vs-actual':
      return {
        type: 'pivottable 1.16',
        rowtype: 'budgetactual',
        ...colFields,
      };
    case 'net-worth':
      return {
        type: 'pivottable 1.16',
        rowtype: 'assetliability',
        ...colFields,
      };
    case 'forecast':
      return {
        type: 'pivottable 1.16',
        rowtype: 'assetliability',
        ...colFields,
        includesforecast: '1',
      };
    case 'category-breakdown':
      return {
        type: 'pivottable 1.16',
        rowtype: 'expenseincome',
        columntype: 'none',
      };
    case 'payee-summary':
      return {
        type: 'pivottable 1.16',
        rowtype: 'payee',
        columntype: 'none',
      };
    case 'tag-summary':
      return {
        type: 'pivottable 1.16',
        rowtype: 'tag',
        columntype: 'none',
      };
    case 'income-expense':
      return {
        type: 'pivottable 1.16',
        rowtype: 'expenseincome',
        ...colFields,
      };
  }
}

export function defaultGroupForReportKind(kind: ReportKind): string {
  switch (kind) {
    case 'net-worth':
    case 'account-balances':
      return 'Net Worth';
    case 'forecast':
      return 'Forecast';
    case 'income-expense':
    case 'category-breakdown':
    case 'cash-flow':
      return 'Income and Expenses';
    case 'payee-summary':
    case 'tag-summary':
    case 'transactions':
    case 'tax-transactions':
    case 'reconciliation':
      return 'Transactions';
    case 'budget-vs-actual':
      return 'Budgeting';
    case 'investment-worth':
    case 'investment-performance':
    case 'capital-gains':
      return 'Investments';
  }
}

export function parseReportGroupBy(
  rowType: string | undefined,
): TransactionReportGroupBy | undefined {
  switch ((rowType ?? '').toLowerCase()) {
    case 'account':
    case 'topaccount':
      return 'account';
    case 'category':
    case 'topcategory':
      return 'category';
    case 'payee':
      return 'payee';
    case 'tag':
      return 'tag';
    case 'month':
      return 'month';
    case 'reconcile-state':
    case 'state':
      return 'reconcile-state';
    case 'none':
      return 'none';
    default:
      return undefined;
  }
}

export function parseReportChartType(val: string | undefined): ReportChartType | undefined {
  switch ((val ?? '').toLowerCase()) {
    case 'none':
    case 'line':
    case 'bar':
    case 'pie':
    case 'ring':
      return val!.toLowerCase() as ReportChartType;
    case 'stackedbar':
    case 'stacked-bar':
      return 'stacked-bar';
    default:
      return undefined;
  }
}

export function formatReportChartType(val: ReportChartType): string {
  return val === 'stacked-bar' ? 'stackedbar' : val;
}

export function parseReportDetailLevel(val: string | undefined): ReportDetailLevel | undefined {
  switch ((val ?? '').toLowerCase()) {
    case 'all':
      return 'all';
    case 'top':
    case 'top-level':
      return 'top-level';
    case 'group':
    case 'groups':
      return 'groups';
    case 'total':
      return 'total';
    default:
      return undefined;
  }
}

export function formatReportDetailLevel(val: ReportDetailLevel): string {
  if (val === 'top-level') return 'top';
  if (val === 'groups') return 'group';
  return val;
}

export function parseReportInterval(
  columns: string | undefined,
  columnsAreDays?: string,
): ReportInterval {
  const c = (columns ?? '').toLowerCase();
  const isDays = columnsAreDays === '1' || columnsAreDays === 'true';
  if (isDays) {
    if (c === 'weeks' || c === 'week' || c === '7') return 'week';
    if (c === 'none' || c === '0') return 'none';
    return 'day';
  }
  switch (c) {
    case 'none':
    case '0':
      return 'none';
    case 'days':
    case 'day':
      return 'day';
    case 'weeks':
    case 'week':
    case '7':
      return 'week';
    case 'bimonths':
    case 'bimonth':
    case '2':
      return 'bimonth';
    case 'quarters':
    case 'quarter':
    case '3':
      return 'quarter';
    case 'years':
    case 'year':
    case '12':
      return 'year';
    default:
      return 'month';
  }
}
