// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Unified zero-DOM CSV export builders for TwinEntry financial reports
 * (`Summary`, `Budget vs. Actual`, and `Capital Gains`), using exact `Rational`
 * formatting with `{ groupThousands: false }` and commodity-appropriate decimals.
 */

import type { BudgetVsActualReport, BudgetVsActualRow } from './budgets.js';
import type { IsoDate } from './calendar.js';
import type { LedgerState, ReportInterval, ReportKind, TransactionFilterSpec } from './entities.js';
import type { InvestmentLotsReport } from './investment-lots.js';
import { decimalsForCommodity } from './lookup.js';
import {
  decimalsForSmallestFraction,
  formatDecimal,
  mulRational,
  rational,
  type Rational,
} from './rational.js';
import {
  computeCategoryBreakdown,
  computeIncomeExpenseByPeriod,
  computeNetWorthTimeline,
  computePayeeSummary,
  computeTagSummary,
} from './reports.js';

export function escapeCsvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) && !/^[+-]?\d+(?:\.\d+)?%?$/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function exportSummaryReportCsv(params: {
  readonly state: LedgerState;
  readonly kind: ReportKind;
  readonly startDate: IsoDate;
  readonly endDate: IsoDate;
  readonly interval: ReportInterval;
  readonly fiscalStartMonth: number;
  readonly filter?: TransactionFilterSpec;
}): string | null {
  const { state, kind, startDate, endDate, interval, fiscalStartMonth, filter } = params;
  const dec = decimalsForCommodity(state, state.fileMeta.baseCurrencyId);
  const fmtNum = (r: Rational) => formatDecimal(r, dec, { groupThousands: false });
  const lines: string[] = [];

  if (kind === 'income-expense') {
    lines.push('Period,Start,End,Income,Expenses,Net Savings');
    for (const r of computeIncomeExpenseByPeriod(
      state,
      startDate,
      endDate,
      interval,
      fiscalStartMonth,
      filter,
    )) {
      lines.push(
        [
          escapeCsvCell(r.label),
          r.startDate,
          r.endDate,
          fmtNum(r.income),
          fmtNum(r.expense),
          fmtNum(r.netSavings),
        ].join(','),
      );
    }
  } else if (kind === 'net-worth') {
    lines.push('Period,As Of,Assets,Liabilities,Net Worth');
    for (const p of computeNetWorthTimeline(
      state,
      startDate,
      endDate,
      interval,
      fiscalStartMonth,
      filter,
    )) {
      lines.push(
        [
          escapeCsvCell(p.label),
          p.asOfDate,
          fmtNum(p.assets),
          fmtNum(p.liabilities),
          fmtNum(p.netWorth),
        ].join(','),
      );
    }
  } else if (kind === 'category-breakdown') {
    lines.push('Category,Type,Transactions,Total');
    for (const r of computeCategoryBreakdown(state, startDate, endDate, filter).rows) {
      lines.push(
        [escapeCsvCell(r.categoryPath), r.group, String(r.transactionCount), fmtNum(r.total)].join(
          ',',
        ),
      );
    }
  } else if (kind === 'payee-summary') {
    lines.push('Payee,Transactions,Net');
    for (const r of computePayeeSummary(state, startDate, endDate, filter)) {
      lines.push(
        [escapeCsvCell(r.name), String(r.transactionCount), fmtNum(r.netOutflow)].join(','),
      );
    }
  } else if (kind === 'tag-summary') {
    lines.push('Tag,Transactions,Net');
    for (const r of computeTagSummary(state, startDate, endDate, filter)) {
      lines.push(
        [escapeCsvCell(r.name), String(r.transactionCount), fmtNum(r.netOutflow)].join(','),
      );
    }
  }

  return lines.length > 0 ? `${lines.join('\n')}\n` : null;
}

export function exportBudgetVsActualCsv(state: LedgerState, report: BudgetVsActualReport): string {
  const dec = decimalsForCommodity(state, state.fileMeta.baseCurrencyId);
  const fmtNum = (r: Rational) => formatDecimal(r, dec, { groupThousands: false });
  const lines: string[] = [
    [
      'Group',
      'Category',
      'Period Budget',
      'Period Actual',
      'Period Variance',
      'YTD Actual',
      'Annual Budget',
      'Percent Used',
      'Status',
    ].join(','),
  ];

  const pushRow = (r: BudgetVsActualRow) => {
    const status = r.isUnbudgeted ? 'Unbudgeted' : r.isOverBudget ? 'Over Budget' : 'On Track';
    lines.push(
      [
        r.group === 'income' ? 'Income' : 'Expense',
        escapeCsvCell(r.accountPath),
        fmtNum(r.periodBudget),
        fmtNum(r.periodActual),
        fmtNum(r.periodVariance),
        fmtNum(r.ytdActual),
        fmtNum(r.annualBudget),
        r.percentUsed !== null
          ? `${formatDecimal(mulRational(r.percentUsed, rational(100, 1)), 0, { groupThousands: false })}%`
          : '',
        status,
      ].join(','),
    );
  };

  for (const r of report.incomeRows) pushRow(r);
  for (const r of report.expenseRows) pushRow(r);
  return `${lines.join('\n')}\n`;
}

export function exportCapitalGainsCsv(state: LedgerState, report: InvestmentLotsReport): string {
  const header = [
    'Symbol',
    'Security',
    'Acquired',
    'Sold',
    'Term',
    'Shares',
    'Proceeds',
    'Cost Basis',
    'Gain/Loss',
    'Currency',
    'Event',
  ];
  const lines = [header.join(',')];
  for (const r of report.realizedGains) {
    const sec = state.securities[r.securityId];
    const shDec = decimalsForSmallestFraction(sec?.smallestAccountFraction ?? 10000);
    const cashDec = decimalsForCommodity(state, r.tradingCurrency);
    lines.push(
      [
        escapeCsvCell(r.symbol),
        escapeCsvCell(r.securityName),
        r.acquiredDate,
        r.soldDate,
        r.term,
        formatDecimal(r.sharesSold, shDec, { groupThousands: false }),
        formatDecimal(r.proceeds, cashDec, { groupThousands: false }),
        formatDecimal(r.costBasis, cashDec, { groupThousands: false }),
        formatDecimal(r.gainLoss, cashDec, { groupThousands: false }),
        r.tradingCurrency,
        r.eventKind,
      ].join(','),
    );
  }
  return `${lines.join('\n')}\n`;
}
