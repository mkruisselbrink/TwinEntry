// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Unified zero-DOM CSV export builders for TwinEntry financial reports
 * (`Summary`, `Budget vs. Actual`, and `Capital Gains`), using exact `Rational`
 * formatting with `{ groupThousands: false }` and commodity-appropriate decimals.
 */

import {
  computeAccountBalancesReport,
  exportAccountBalancesReportCsv,
} from './account-balances-report.js';
import type { BudgetVsActualReport, BudgetVsActualRow } from './budgets.js';
import type { IsoDate } from './calendar.js';
import { computeLiquidityCashFlowReport, exportCashFlowReportCsv } from './cash-flow-report.js';
import type {
  AccountBalanceGroupBy,
  InvestmentPerformanceGroupBy,
  LedgerState,
  ReportDetailLevel,
  ReportInterval,
  ReportKind,
  TransactionFilterSpec,
  TransactionReportGroupBy,
} from './entities.js';
import {
  computeCashFlowForecast,
  type CashFlowForecastResult,
  type ForecastMethod,
} from './forecast.js';
import type { InvestmentLotsReport } from './investment-lots.js';
import {
  computeInvestmentPerformanceReport,
  exportInvestmentPerformanceReportCsv,
} from './investment-performance.js';
import { decimalsForCommodity } from './lookup.js';
import {
  computeIncomeExpensePivot,
  computeNetWorthPivot,
  type PivotReportGrid,
} from './pivot-reports.js';
import {
  decimalsForSmallestFraction,
  formatDecimal,
  mulRational,
  rational,
  type Rational,
} from './rational.js';
import {
  computeCategoryBreakdown,
  computePayeeSummary,
  computeTagSummary,
} from './reports-entity-summary.js';
import { computeIncomeExpenseByPeriod, computeNetWorthTimeline } from './reports-timeline.js';
import { computeTaxTransactionsReport, exportTaxTransactionsReportCsv } from './tax-report.js';

export {
  exportCashFlowReportCsv,
  exportInvestmentPerformanceReportCsv,
  exportTaxTransactionsReportCsv,
};

export function escapeCsvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) && !/^[+-]?\d+(?:\.\d+)?%?$/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function exportPivotReportCsv(state: LedgerState, grid: PivotReportGrid): string {
  const baseDec = decimalsForCommodity(state, grid.baseCurrencyId);
  const firstHeader = grid.mode === 'net-worth' ? 'Account' : 'Category';
  const headers = [
    firstHeader,
    ...grid.columns.map((c) => c.label),
    ...(grid.showRowTotals ? ['Total'] : []),
  ];
  const lines: string[] = [headers.map(escapeCsvCell).join(',')];
  const colCount = grid.columns.length;

  const fmtCell = (val: Rational | null, dec: number): string =>
    val === null ? '' : formatDecimal(val, dec, { groupThousands: false });

  for (const sec of grid.sections) {
    const secDec =
      sec.commodityId === '__mixed__' ? baseDec : decimalsForCommodity(state, sec.commodityId);
    if (grid.detailLevel !== 'groups' && grid.detailLevel !== 'total') {
      lines.push(
        [
          escapeCsvCell(sec.title),
          ...Array.from({ length: colCount + (grid.showRowTotals ? 1 : 0) }, () => ''),
        ].join(','),
      );
      for (const row of sec.rows) {
        const rowDec = decimalsForCommodity(state, row.commodityId);
        const indented = `${'  '.repeat(row.depth)}${row.label}`;
        const cells = [
          escapeCsvCell(indented),
          ...row.cells.map((c) => fmtCell(c, rowDec)),
          ...(grid.showRowTotals ? [fmtCell(row.rowTotal, rowDec)] : []),
        ];
        lines.push(cells.join(','));
      }
    }
    if (grid.detailLevel !== 'total') {
      const totCells = [
        escapeCsvCell(sec.totalLabel),
        ...sec.sectionTotals.map((c) => fmtCell(c, secDec)),
        ...(grid.showRowTotals ? [fmtCell(sec.sectionRowTotal, secDec)] : []),
      ];
      lines.push(totCells.join(','));
    }
  }

  if (grid.showColumnTotals && (grid.sections.length !== 1 || grid.detailLevel === 'total')) {
    const grandDec = decimalsForCommodity(state, grid.grandTotalCommodityId);
    const grandCells = [
      escapeCsvCell(grid.grandTotalLabel),
      ...grid.grandTotals.map((c) => fmtCell(c, grandDec)),
      ...(grid.showRowTotals ? [fmtCell(grid.grandRowTotal, grandDec)] : []),
    ];
    lines.push(grandCells.join(','));
  }

  return `${lines.join('\n')}\n`;
}

export function exportForecastReportCsv(
  state: LedgerState,
  forecast: CashFlowForecastResult,
): string {
  const headers = [
    'Account',
    'Currency',
    'Starting Balance',
    ...forecast.cycles.map((c) => `${c.label} (${c.endDate})`),
    'Ending Balance',
    'Net Change',
    'Alerts',
  ];
  const lines: string[] = [headers.map(escapeCsvCell).join(',')];
  for (const row of forecast.summaryRows) {
    const rowDec = decimalsForCommodity(state, row.commodityId);
    const fmt = (r: Rational) => formatDecimal(r, rowDec, { groupThousands: false });
    const alertsText = row.alerts.map((a) => `${a.date} ${a.limitKind}`).join('; ');
    lines.push(
      [
        escapeCsvCell(row.accountPath),
        escapeCsvCell(row.commodityId),
        fmt(row.displayStartingBalance),
        ...row.displayCycleEndBalances.map(fmt),
        fmt(row.displayEndingBalance),
        fmt(row.netChange),
        escapeCsvCell(alertsText),
      ].join(','),
    );
  }
  return `${lines.join('\n')}\n`;
}

export function exportSummaryReportCsv(params: {
  readonly state: LedgerState;
  readonly kind: ReportKind;
  readonly startDate: IsoDate;
  readonly endDate: IsoDate;
  readonly interval: ReportInterval;
  readonly fiscalStartMonth: number;
  readonly filter?: TransactionFilterSpec;
  readonly tableLayout?: 'pivot' | 'timeline';
  readonly detailLevel?: ReportDetailLevel;
  readonly showRowTotals?: boolean;
  readonly showColumnTotals?: boolean;
  readonly includeUnused?: boolean;
  readonly negateExpenses?: boolean;
  readonly convertCurrency?: boolean;
  readonly groupBy?: TransactionReportGroupBy;
  readonly accountBalanceGroupBy?: AccountBalanceGroupBy;
  readonly investmentGroupBy?: InvestmentPerformanceGroupBy;
  readonly skipZero?: boolean;
  readonly forecastMethod?: ForecastMethod;
  readonly forecastCycleDays?: number;
  readonly forecastHistoryDays?: number;
  readonly forecastStartDate?: IsoDate;
  readonly includeForecast?: boolean;
  readonly includeSchedules?: boolean;
  readonly includeActuals?: boolean;
  readonly includeMovingAverage?: boolean;
  readonly budgetId?: string;
}): string | null {
  const { state, kind, startDate, endDate, interval, fiscalStartMonth, filter } = params;
  if (kind === 'account-balances') {
    const rep = computeAccountBalancesReport(state, endDate, {
      groupBy: params.accountBalanceGroupBy,
      convertCurrency: params.convertCurrency,
      includeUnused: params.includeUnused,
      skipZero: params.skipZero,
      showColumnTotals: params.showColumnTotals,
      filter,
    });
    return exportAccountBalancesReportCsv(state, rep);
  }
  if (kind === 'tax-transactions') {
    const rep = computeTaxTransactionsReport(state, startDate, endDate, {
      groupBy: params.groupBy === 'payee' ? 'payee' : 'category',
      filter,
    });
    return exportTaxTransactionsReportCsv(state, rep);
  }
  if (kind === 'cash-flow') {
    const rep = computeLiquidityCashFlowReport(state, startDate, endDate, filter);
    return exportCashFlowReportCsv(state, rep);
  }
  if (kind === 'investment-performance') {
    const rep = computeInvestmentPerformanceReport(state, startDate, endDate, {
      groupBy: params.investmentGroupBy ?? 'account',
      filter,
    });
    return exportInvestmentPerformanceReportCsv(state, rep);
  }
  if (kind === 'forecast') {
    if (params.tableLayout === 'pivot') {
      const grid = computeNetWorthPivot(state, startDate, endDate, {
        interval,
        fiscalStartMonth,
        detailLevel: params.detailLevel,
        showRowTotals: params.showRowTotals,
        showColumnTotals: params.showColumnTotals,
        includeUnused: params.includeUnused,
        convertCurrency: params.convertCurrency,
        filter,
        forecastStartDate: params.forecastStartDate,
        includeForecast: params.includeForecast ?? true,
        includeSchedules: params.includeSchedules,
        includeActuals: params.includeActuals,
        includeMovingAverage: params.includeMovingAverage,
        forecastHistoryDays: params.forecastHistoryDays,
      });
      return exportPivotReportCsv(state, grid);
    }
    const fc = computeCashFlowForecast(state, {
      startDate,
      endDate,
      cycleDays: params.forecastCycleDays,
      method:
        params.forecastMethod ?? (params.includeMovingAverage ? 'moving-average' : 'scheduled'),
      historyDays: params.forecastHistoryDays,
      accountIds: filter?.accountIds,
      includeUnused: params.includeUnused,
      budgetId: params.budgetId,
    });
    return exportForecastReportCsv(state, fc);
  }
  if (params.tableLayout === 'pivot' && kind === 'income-expense') {
    const grid = computeIncomeExpensePivot(state, startDate, endDate, {
      interval,
      fiscalStartMonth,
      detailLevel: params.detailLevel,
      showRowTotals: params.showRowTotals,
      showColumnTotals: params.showColumnTotals,
      includeUnused: params.includeUnused,
      negateExpenses: params.negateExpenses,
      convertCurrency: params.convertCurrency,
      filter,
      forecastStartDate: params.forecastStartDate,
      includeForecast: params.includeForecast,
      includeSchedules: params.includeSchedules,
      includeActuals: params.includeActuals,
      includeMovingAverage: params.includeMovingAverage,
      forecastHistoryDays: params.forecastHistoryDays,
    });
    return exportPivotReportCsv(state, grid);
  }
  if (params.tableLayout === 'pivot' && kind === 'net-worth') {
    const grid = computeNetWorthPivot(state, startDate, endDate, {
      interval,
      fiscalStartMonth,
      detailLevel: params.detailLevel,
      showRowTotals: params.showRowTotals,
      showColumnTotals: params.showColumnTotals,
      includeUnused: params.includeUnused,
      convertCurrency: params.convertCurrency,
      filter,
      forecastStartDate: params.forecastStartDate,
      includeForecast: params.includeForecast,
      includeSchedules: params.includeSchedules,
      includeActuals: params.includeActuals,
      includeMovingAverage: params.includeMovingAverage,
      forecastHistoryDays: params.forecastHistoryDays,
    });
    return exportPivotReportCsv(state, grid);
  }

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
