// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { computeBudgetVsActual } from './budgets.js';
import { normalizeAndApplyLedgerCommand } from './commands/normalize.js';
import { createEmptyLedgerState } from './defaults.js';
import { computeInvestmentLots } from './investment-lots.js';
import {
  escapeCsvCell,
  exportBudgetVsActualCsv,
  exportCapitalGainsCsv,
  exportSummaryReportCsv,
} from './report-csv.js';

describe('@twinentry/core report CSV builders & formula injection protection', () => {
  it('neutralizes spreadsheet formula prefixes while preserving plain signed numbers', () => {
    expect(escapeCsvCell('=SUM(A1:A10)')).toBe("'=SUM(A1:A10)");
    expect(escapeCsvCell('+cmd|a')).toBe("'+cmd|a");
    expect(escapeCsvCell('@cmd')).toBe("'@cmd");
    expect(escapeCsvCell('-12.50')).toBe('-12.50');
    expect(escapeCsvCell('Food, "Dining"')).toBe('"Food, ""Dining"""');
    expect(escapeCsvCell('Groceries')).toBe('Groceries');
  });

  it('builds summary, budget-vs-actual, and capital-gains CSV payloads cleanly', () => {
    let state = createEmptyLedgerState('USD', '2026-01-01');
    const summaryCsv = exportSummaryReportCsv({
      state,
      kind: 'income-expense',
      startDate: '2026-01-01',
      endDate: '2026-04-30',
      interval: 'month',
      fiscalStartMonth: 1,
    });
    expect(summaryCsv).toContain('Period,Start,End,Income,Expenses,Net Savings');

    const pivotCsv = exportSummaryReportCsv({
      state,
      kind: 'income-expense',
      startDate: '2026-01-01',
      endDate: '2026-04-30',
      interval: 'month',
      fiscalStartMonth: 1,
      tableLayout: 'pivot',
    });
    expect(pivotCsv).toContain('Category,2026-01,2026-02,2026-03,2026-04,Total');

    const acctBalCsv = exportSummaryReportCsv({
      state,
      kind: 'account-balances',
      startDate: '2026-01-01',
      endDate: '2026-04-30',
      interval: 'none',
      fiscalStartMonth: 1,
    });
    expect(acctBalCsv).toContain('Account Type,Account');

    const bRes = normalizeAndApplyLedgerCommand(state, {
      type: 'upsert-budget',
      budget: {
        name: '2026 Household',
        startDate: '2026-01-01',
        allocations: {},
      },
    });
    state = bRes.state;
    const budgetId = bRes.createdIds.budgetId!;
    const bva = computeBudgetVsActual(state, budgetId, {
      asOfDate: '2026-04-15',
    });
    expect(bva).not.toBeNull();
    const bvaCsv = exportBudgetVsActualCsv(state, bva!);
    expect(bvaCsv).toContain('Group,Category,Period Budget');

    const lots = computeInvestmentLots(state, { method: 'fifo', asOfDate: '2026-04-15' });
    const cgCsv = exportCapitalGainsCsv(state, lots);
    expect(cgCsv).toContain(
      'Symbol,Security,Acquired,Sold,Term,Shares,Proceeds,Cost Basis,Gain/Loss',
    );
  });
});
