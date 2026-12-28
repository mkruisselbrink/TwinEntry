// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Investment Performance report builder (`computeInvestmentPerformanceReport`,
 * `classifyPerformanceSecurityType`, and `exportInvestmentPerformanceReportCsv`) grouped by
 * Investment Account or Security Type with exact `Rational` totals and annualized XIRR (%).
 */

import type { IsoDate } from './calendar.js';
import type {
  InvestmentPerformanceGroupBy,
  LedgerState,
  SecurityDef,
  TransactionFilterSpec,
} from './entities.js';
import {
  computeXirrPercent,
  extractInvestmentCashFlows,
  type ExtractedHoldingCashFlows,
  type InvestmentCashFlow,
  type InvestmentCashFlowKind,
} from './investment-xirr.js';
import { decimalsForCommodity, formatAccountPath } from './lookup.js';
import {
  ZERO_RATIONAL,
  addRational,
  divRational,
  formatDecimal,
  isZeroRational,
  mulRational,
  quantizeRational,
  rational,
  sumRationals,
  type Rational,
} from './rational.js';

export {
  computeXirrPercent,
  extractInvestmentCashFlows,
  type ExtractedHoldingCashFlows,
  type InvestmentCashFlow,
  type InvestmentCashFlowKind,
};

/** Canonical security classification used by `computeInvestmentPerformanceReport`. */
export type InvestmentSecurityCategory = 'stock' | 'mutual-fund' | 'etf' | 'bond' | 'other';

/** Options for `computeInvestmentPerformanceReport`. */
export interface InvestmentPerformanceOptions {
  readonly groupBy?: InvestmentPerformanceGroupBy;
  readonly filter?: TransactionFilterSpec;
}

/** Shared performance totals & return percentages for holdings, groups, and portfolio totals. */
export interface InvestmentPerformanceMetrics {
  readonly startingValueBase: Rational;
  readonly netInvestedBase: Rational;
  readonly dividendsBase: Rational;
  readonly endingValueBase: Rational;
  readonly totalReturnBase: Rational;
  readonly returnPercent: Rational | null;
  readonly xirrPercent: Rational | null;
}

/** Per-holding performance metrics including Total Return, Return %, and Annualized XIRR %. */
export interface InvestmentPerformanceHoldingRow extends InvestmentPerformanceMetrics {
  readonly stockAccountId: string;
  readonly investmentAccountId: string;
  readonly investmentAccountName: string;
  readonly securityId: string;
  readonly symbol: string;
  readonly name: string;
  readonly securityType: InvestmentSecurityCategory;
  readonly tradingCurrency: string;
  readonly startingShares: Rational;
  readonly endingShares: Rational;
  readonly unpriced: boolean;
  readonly cashFlows: readonly InvestmentCashFlow[];
}

/** Grouped investment performance summary (by Investment Account or Security Type). */
export interface InvestmentPerformanceGroup extends InvestmentPerformanceMetrics {
  readonly groupKey: string;
  readonly groupLabel: string;
  readonly rows: readonly InvestmentPerformanceHoldingRow[];
}

/** Complete Investment Performance & XIRR report across `[startDate, endDate]`. */
export interface InvestmentPerformanceReport {
  readonly startDate: IsoDate;
  readonly endDate: IsoDate;
  readonly groupBy: InvestmentPerformanceGroupBy;
  readonly baseCurrencyId: string;
  readonly groups: readonly InvestmentPerformanceGroup[];
  readonly totalStartingValueBase: Rational;
  readonly totalNetInvestedBase: Rational;
  readonly totalDividendsBase: Rational;
  readonly totalEndingValueBase: Rational;
  readonly totalReturnBase: Rational;
  readonly totalReturnPercent: Rational | null;
  readonly totalXirrPercent: Rational | null;
}

const TYPE_LABELS: Readonly<Record<InvestmentSecurityCategory, string>> = {
  stock: 'Stocks',
  'mutual-fund': 'Mutual Funds',
  etf: 'ETFs',
  bond: 'Bonds',
  other: 'Other Securities',
};
const TYPE_ORDER: readonly InvestmentSecurityCategory[] = [
  'stock',
  'mutual-fund',
  'etf',
  'bond',
  'other',
];

function escapeCsv(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) && !/^[+-]?\d+(?:\.\d+)?%?$/.test(raw) ? `'${raw}` : raw;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** Classifies a `SecurityDef` into `'stock' | 'mutual-fund' | 'etf' | 'bond' | 'other'`. */
export function classifyPerformanceSecurityType(
  sec: SecurityDef | undefined,
): InvestmentSecurityCategory {
  if (!sec) return 'other';
  const kv = (
    sec.kmyMeta?.kvp?.['te-security-type'] ??
    sec.kmyMeta?.kvp?.['kmm-security-type'] ??
    ''
  )
    .trim()
    .toLowerCase();
  if (kv === 'etf') return 'etf';
  if (sec.type === 'bond') return 'bond';
  if ((sec.type === 'stock' || sec.type === 'mutual-fund') && /\bETF\b/i.test(sec.name)) {
    return 'etf';
  }
  if (sec.type === 'stock') return 'stock';
  return sec.type === 'mutual-fund' ? 'mutual-fund' : 'other';
}

function simpleReturnPct(
  totalReturn: Rational,
  startVal: Rational,
  additions: Rational,
): Rational | null {
  const base = addRational(startVal, additions);
  if (base.num <= 0n) return null;
  return quantizeRational(mulRational(divRational(totalReturn, base), rational(100, 1)), 10_000);
}

function aggregateMetrics(
  items: readonly InvestmentPerformanceMetrics[],
  grossAdditions: Rational,
  flows: readonly InvestmentCashFlow[],
): InvestmentPerformanceMetrics {
  const startingValueBase = sumRationals(items.map((i) => i.startingValueBase));
  const netInvestedBase = sumRationals(items.map((i) => i.netInvestedBase));
  const dividendsBase = sumRationals(items.map((i) => i.dividendsBase));
  const endingValueBase = sumRationals(items.map((i) => i.endingValueBase));
  const totalReturnBase = sumRationals(items.map((i) => i.totalReturnBase));
  return {
    startingValueBase,
    netInvestedBase,
    dividendsBase,
    endingValueBase,
    totalReturnBase,
    returnPercent: simpleReturnPct(totalReturnBase, startingValueBase, grossAdditions),
    xirrPercent: computeXirrPercent(flows),
  };
}

/**
 * Computes the Investment Performance report across `[startDate, endDate]`, grouping
 * holdings by Investment Account or Security Type with exact `Rational` totals and XIRR %.
 */
export function computeInvestmentPerformanceReport(
  state: LedgerState,
  startDate: IsoDate,
  endDate: IsoDate,
  options: InvestmentPerformanceOptions = {},
): InvestmentPerformanceReport {
  const groupBy: InvestmentPerformanceGroupBy = options.groupBy ?? 'account';
  const filter = options.filter;
  const baseCurrencyId = state.fileMeta.baseCurrencyId;
  const acctFilter =
    filter?.accountIds && filter.accountIds.length > 0 ? new Set(filter.accountIds) : null;

  const stockAccounts = Object.values(state.accounts)
    .filter(
      (a) =>
        a.type === 'stock' &&
        (!acctFilter || acctFilter.has(a.id) || (a.parentId && acctFilter.has(a.parentId))),
    )
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));

  const groupMap = new Map<
    string,
    { label: string; rows: InvestmentPerformanceHoldingRow[]; grossAdditions: Rational }
  >();
  for (const stockAcct of stockAccounts) {
    const ext = extractInvestmentCashFlows(
      state,
      stockAcct.id,
      startDate,
      endDate,
      baseCurrencyId,
      filter,
    );
    if (
      isZeroRational(ext.startingShares) &&
      isZeroRational(ext.endingShares) &&
      !ext.hadActivity
    ) {
      continue;
    }
    const sec = state.securities[stockAcct.currencyId];
    const invId = stockAcct.parentId ?? '';
    const invName =
      invId && state.accounts[invId]
        ? formatAccountPath(state.accounts, invId)
        : 'Unassigned Investment Account';
    const secType = classifyPerformanceSecurityType(sec);
    const row: InvestmentPerformanceHoldingRow = {
      stockAccountId: stockAcct.id,
      investmentAccountId: invId,
      investmentAccountName: invName,
      securityId: stockAcct.currencyId,
      symbol: sec?.symbol || stockAcct.name,
      name: sec?.name || stockAcct.name,
      securityType: secType,
      tradingCurrency: sec?.tradingCurrency || baseCurrencyId,
      startingShares: ext.startingShares,
      endingShares: ext.endingShares,
      startingValueBase: ext.startingValue,
      netInvestedBase: ext.netInvested,
      dividendsBase: ext.dividendsIncome,
      endingValueBase: ext.endingValue,
      totalReturnBase: ext.totalReturn,
      returnPercent: simpleReturnPct(ext.totalReturn, ext.startingValue, ext.grossAdditions),
      xirrPercent: computeXirrPercent(ext.cashFlows),
      unpriced: ext.unpriced,
      cashFlows: ext.cashFlows,
    };
    const key = groupBy === 'security-type' ? secType : invId || '__none__';
    const bucket = groupMap.get(key) ?? {
      label: groupBy === 'security-type' ? TYPE_LABELS[secType] : invName,
      rows: [],
      grossAdditions: ZERO_RATIONAL,
    };
    bucket.rows.push(row);
    bucket.grossAdditions = addRational(bucket.grossAdditions, ext.grossAdditions);
    groupMap.set(key, bucket);
  }

  const sortedEntries = Array.from(groupMap.entries()).sort((a, b) =>
    groupBy === 'security-type'
      ? TYPE_ORDER.indexOf(a[0] as InvestmentSecurityCategory) -
        TYPE_ORDER.indexOf(b[0] as InvestmentSecurityCategory)
      : a[1].label.localeCompare(b[1].label, undefined, { sensitivity: 'base' }),
  );
  let totalAdditions = ZERO_RATIONAL;
  const allFlows: InvestmentCashFlow[] = [];
  const groups: InvestmentPerformanceGroup[] = sortedEntries.map(([groupKey, bucket]) => {
    const rows = [...bucket.rows].sort((a, b) =>
      a.symbol.localeCompare(b.symbol, undefined, { sensitivity: 'base' }),
    );
    const groupFlows = rows.flatMap((r) => r.cashFlows);
    allFlows.push(...groupFlows);
    totalAdditions = addRational(totalAdditions, bucket.grossAdditions);
    return {
      groupKey,
      groupLabel: bucket.label,
      rows,
      ...aggregateMetrics(rows, bucket.grossAdditions, groupFlows),
    };
  });

  const totals = aggregateMetrics(groups, totalAdditions, allFlows);
  return {
    startDate,
    endDate,
    groupBy,
    baseCurrencyId,
    groups,
    totalStartingValueBase: totals.startingValueBase,
    totalNetInvestedBase: totals.netInvestedBase,
    totalDividendsBase: totals.dividendsBase,
    totalEndingValueBase: totals.endingValueBase,
    totalReturnBase: totals.totalReturnBase,
    totalReturnPercent: totals.returnPercent,
    totalXirrPercent: totals.xirrPercent,
  };
}

/** Formats an `InvestmentPerformanceReport` as a formula-safe CSV string. */
export function exportInvestmentPerformanceReportCsv(
  state: LedgerState,
  report: InvestmentPerformanceReport,
): string {
  const baseDec = decimalsForCommodity(state, report.baseCurrencyId);
  const fmtAmt = (r: Rational) => formatDecimal(r, baseDec, { groupThousands: false });
  const fmtPct = (r: Rational | null) =>
    r === null ? '' : `${formatDecimal(r, 2, { groupThousands: false })}%`;
  const fmtMetrics = (m: InvestmentPerformanceMetrics) => [
    fmtAmt(m.startingValueBase),
    fmtAmt(m.netInvestedBase),
    fmtAmt(m.dividendsBase),
    fmtAmt(m.endingValueBase),
    fmtAmt(m.totalReturnBase),
    fmtPct(m.returnPercent),
    fmtPct(m.xirrPercent),
  ];
  const pushLine = (cells: readonly string[]) => lines.push(cells.map(escapeCsv).join(','));

  const ccy = report.baseCurrencyId;
  const lines: string[] = [];
  pushLine([
    report.groupBy === 'security-type' ? 'Security Type' : 'Investment Account',
    'Symbol',
    'Security',
    `Starting Value (${ccy})`,
    `Net Invested (${ccy})`,
    `Dividends/Income (${ccy})`,
    `Ending Value (${ccy})`,
    `Total Return (${ccy})`,
    'Return %',
    'Annualized IRR (XIRR) %',
  ]);
  for (const grp of report.groups) {
    for (const r of grp.rows) pushLine([grp.groupLabel, r.symbol, r.name, ...fmtMetrics(r)]);
    pushLine([`Subtotal ${grp.groupLabel}`, '', '', ...fmtMetrics(grp)]);
  }
  pushLine([
    'Total Portfolio',
    '',
    '',
    ...fmtMetrics({
      startingValueBase: report.totalStartingValueBase,
      netInvestedBase: report.totalNetInvestedBase,
      dividendsBase: report.totalDividendsBase,
      endingValueBase: report.totalEndingValueBase,
      totalReturnBase: report.totalReturnBase,
      returnPercent: report.totalReturnPercent,
      xirrPercent: report.totalXirrPercent,
    }),
  ]);
  return `${lines.join('\n')}\n`;
}
