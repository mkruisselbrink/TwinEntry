// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Shared 8-dimension transaction filter engine (`TransactionFilterSpec`) and
 * Itemized Transaction Report entry points.
 */

export {
  isEmptyTransactionFilter,
  matchesAccountGroupFilter,
  matchesTransactionFilter,
  queryFilteredTransactions,
  type FilteredTransactionHit,
} from './transaction-filter-match.js';

export {
  computeItemizedTransactionReport,
  exportItemizedTransactionReportCsv,
  type ItemizedTransactionGroup,
  type ItemizedTransactionReport,
} from './itemized-transaction-report.js';
