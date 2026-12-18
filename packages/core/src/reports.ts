// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure financial reporting & portfolio holdings entry points re-exported from
 * `period-buckets`, `reports-timeline`, and `reports-entity-summary`.
 */

export {
  buildPeriodBuckets,
  fiscalYearStartForDate,
  getLedgerDateBounds,
  resolveAutoReportInterval,
  type LedgerDateBounds,
  type PeriodBucket,
} from './period-buckets.js';

export {
  computeIncomeExpenseByPeriod,
  computeNetWorthTimeline,
  type IncomeExpenseBucketRow,
  type NetWorthPoint,
} from './reports-timeline.js';

export {
  computeCategoryBreakdown,
  computeInvestmentHoldings,
  computePayeeSummary,
  computeTagSummary,
  type CategoryBreakdownRow,
  type EntitySummaryRow,
  type InvestmentHoldingRow,
} from './reports-entity-summary.js';
