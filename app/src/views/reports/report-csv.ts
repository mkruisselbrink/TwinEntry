// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure CSV export builders and download helper for TwinEntry financial reports.
 */

import {
  computeCategoryBreakdown,
  computeIncomeExpenseByPeriod,
  computeNetWorthTimeline,
  computePayeeSummary,
  computeTagSummary,
  decimalsForSmallestFraction,
  formatDecimal,
  smallestFractionForCommodity,
  type IsoDate,
  type LedgerState,
  type ReportInterval,
  type ReportKind,
  type TransactionFilterSpec,
} from '@twinentry/core';

function escapeCsvCell(raw: string): string {
  if (/[",\n\r]/.test(raw)) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

export function downloadTextFile(
  filename: string,
  content: string,
  mime = 'text/csv;charset=utf-8',
): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function buildSummaryReportCsv(params: {
  readonly state: LedgerState;
  readonly kind: ReportKind;
  readonly startDate: IsoDate;
  readonly endDate: IsoDate;
  readonly interval: ReportInterval;
  readonly fiscalStartMonth: number;
  readonly filter?: TransactionFilterSpec;
}): string | null {
  const { state, kind, startDate, endDate, interval, fiscalStartMonth, filter } = params;
  const dec = decimalsForSmallestFraction(
    smallestFractionForCommodity(state, state.fileMeta.baseCurrencyId),
  );
  const fmtCsvNum = (r: Parameters<typeof formatDecimal>[0]) =>
    formatDecimal(r, dec, { groupThousands: false });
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
          fmtCsvNum(r.income),
          fmtCsvNum(r.expense),
          fmtCsvNum(r.netSavings),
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
          fmtCsvNum(p.assets),
          fmtCsvNum(p.liabilities),
          fmtCsvNum(p.netWorth),
        ].join(','),
      );
    }
  } else if (kind === 'category-breakdown') {
    lines.push('Category,Type,Transactions,Total');
    for (const r of computeCategoryBreakdown(state, startDate, endDate, filter).rows) {
      lines.push(
        [
          escapeCsvCell(r.categoryPath),
          r.group,
          String(r.transactionCount),
          fmtCsvNum(r.total),
        ].join(','),
      );
    }
  } else if (kind === 'payee-summary') {
    lines.push('Payee,Transactions,Net');
    for (const r of computePayeeSummary(state, startDate, endDate, filter)) {
      lines.push(
        [escapeCsvCell(r.name), String(r.transactionCount), fmtCsvNum(r.netOutflow)].join(','),
      );
    }
  } else if (kind === 'tag-summary') {
    lines.push('Tag,Transactions,Net');
    for (const r of computeTagSummary(state, startDate, endDate, filter)) {
      lines.push(
        [escapeCsvCell(r.name), String(r.transactionCount), fmtCsvNum(r.netOutflow)].join(','),
      );
    }
  }

  return lines.length > 0 ? `${lines.join('\n')}\n` : null;
}
