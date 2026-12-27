// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

export {
  ONE_RATIONAL,
  ZERO_RATIONAL,
  absRational,
  addRational,
  cmpRational,
  decimalsForSmallestFraction,
  divRational,
  eqRational,
  formatDecimal,
  formatMoney,
  formatRational,
  gcdBigInt,
  isNegativeRational,
  isPositiveRational,
  isZeroRational,
  mulRational,
  negRational,
  normalizeLocalizedDecimalToken,
  normalizeRational,
  parseAmountExpression,
  parseRational,
  powRational,
  quantizeRational,
  rational,
  rationalToApproxNumber,
  roundToMinorUnits,
  subRational,
  sumRationals,
  tryParseRational,
  type CurrencyFormatSpec,
  type FormatDecimalOptions,
  type Rational,
} from './rational.js';

export {
  addDaysIso,
  addMonthsIso,
  addYearsIso,
  compareIsoDates,
  dayOfWeekIso,
  daysBetweenIso,
  daysInMonth,
  endOfMonthIso,
  endOfYearIso,
  formatIsoDateParts,
  isLeapYear,
  isValidIsoDate,
  parseIsoDateParts,
  startOfMonthIso,
  startOfYearIso,
  todayIsoDate,
  type CivilDateParts,
  type IsoDate,
} from './calendar.js';

export {
  STANDARD_ACCOUNT_IDS,
  accountGroupForType,
  isCategoryAccountType,
  isPaymentAccountType,
  isStandardRootAccountId,
  type Account,
  type AccountBalanceGroupBy,
  type AccountGroup,
  type AccountType,
  type Budget,
  type BudgetAccountAllocation,
  type BudgetLevel,
  type CurrencyDef,
  type EntityCodecHints,
  type EntityIdCounters,
  type FileCodecHints,
  type FileMetadata,
  type Institution,
  type KmyPassthroughMeta,
  type KmyXmlDialect,
  type LedgerState,
  type LoanInterestCalculation,
  type LoanMetadata,
  type MatchedImportRecord,
  type Payee,
  type PayeeMatchType,
  type PriceEntry,
  type RawXmlChild,
  type RawXmlComment,
  type RawXmlElement,
  type RawXmlText,
  type ReconcileState,
  type ReportChartType,
  type ReportDetailLevel,
  type ReportInterval,
  type ReportKind,
  type SavedReportConfig,
  type ScheduleFrequency,
  type ScheduleType,
  type ScheduledTransaction,
  type SecurityDef,
  type SecurityType,
  type Split,
  type SplitAction,
  type Tag,
  type Transaction,
  type TransactionFilterSpec,
  type TransactionReportGroupBy,
  type TransactionTypeFilter,
  type TransactionValidityFilter,
  type WeekendOption,
} from './entities.js';

export {
  COMMON_CURRENCIES,
  createEmptyLedgerState,
  formatKmyId,
  generateEntityUuid,
  parseNumericIdSuffix,
  type KmyEntityPrefix,
} from './defaults.js';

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

export {
  getAvailableFiscalYearStarts,
  resolveFiscalOrCalendarYearRange,
  resolveKmyDateLock,
  resolveReportRangePreset,
  type ReportRangePresetId,
  type ResolvedReportDateRange,
} from './report-dates.js';

export {
  buildAccountHierarchyRows,
  currencySpecForCommodity,
  defaultParentForAccountType,
  findPayeeByName,
  formatAccountPath,
  hasAccountParentCycle,
  countAccountTransactions,
  decimalsForCommodity,
  formatCommodityMoney,
  smallestFractionForCommodity,
  type AccountHierarchyNode,
  type AccountHierarchyOptions,
} from './lookup.js';

export {
  applySplitToShareBalance,
  getLedgerIndex,
  pricePairKey,
  sliceTransactionsByDateRange,
  sortTransactionsChronologically,
  type IndexedAccountSplitEntry,
  type LedgerIndex,
} from './index-cache.js';

export {
  convertCommodityAmount,
  convertCommodityAmountWithStatus,
  extractImpliedLedgerPrices,
  findExchangeRate,
  lookupExchangeRate,
  parsePriceCsv,
  type ConvertedCommodityAmount,
} from './prices.js';

export {
  computeAccountBalances,
  type AccountBalanceSummary,
  type NetWorthSummary,
} from './balances.js';

export {
  fromDisplayAccountBalance,
  isLiabilityAccountType,
  registerColumnLabelsForAccount,
  toDisplayAccountBalance,
  type RegisterColumnLabels,
} from './liability-display.js';

export {
  buildHomeAccountSummaryRows,
  type BuildHomeAccountSummaryRowsOptions,
  type HomeAccountSummaryRow,
  type HomeAccountSummaryRowKind,
} from './account-summary-rows.js';

export {
  computeAccountRegisterRows,
  summarizeTransactionForEntityView,
  type RegisterCounterSplitLink,
  type RegisterRow,
  type TransactionEntitySummary,
  type TransactionSplitLink,
} from './register.js';

export {
  LEGACY_RECONCILED_FILTER_TOKEN,
  computeAccountReconciliationEntries,
  detectReconciledSplitImpact,
  interleaveInProgressReconciliationDivider,
  interleaveReconciliationDividers,
  isRegisterDataRow,
  isRegisterReconciliationDivider,
  isRegisterScheduledRow,
  predictNextStatementDate,
  type AccountReconciliationEntry,
  type InProgressReconciliationDividerSpec,
  type ProposedTransactionForReconcileCheck,
  type RegisterDisplayItem,
  type RegisterReconciliationDivider,
  type RegisterScheduledRow,
  type ReconcileStatementFilterTarget,
} from './reconciliation.js';

export {
  computeReconciliationReport,
  type ReconciliationReportLineItem,
  type ReconciliationStatementReport,
} from './reconciliation-report.js';

export {
  computeAccountReconciliationStatus,
  computeAllAccountReconciliationStatuses,
  formatReconciliationStatusTooltip,
  isReconcilableAccount,
  type AccountReconciliationStatus,
  type ReconciliationDueKind,
  type ReconciliationStatusOptions,
} from './reconciliation-status.js';

export { findPayeeAutofillTemplate, type PayeeAutofillTemplate } from './autofill.js';

export {
  escapePayeeMatchRegExp,
  matchPayeeForImportedText,
  mergePayeeMatchRules,
  normalizePayeeUpsertFields,
  resolvePayeeMatchConfig,
  sanitizePayeeMatchKeys,
  type MatchPayeeOptions,
  type PayeeMatchHit,
  type ResolvedPayeeMatchConfig,
} from './payee-matching.js';

export {
  adjustForWeekend,
  advanceScheduleDate,
  appendDueScheduledRowsToRegister,
  computeNextScheduleDueDate,
  extractSchedulePrimaryDisplay,
  getOverdueAutoEnterOccurrences,
  getScheduleOccurrencesInRange,
  getUpcomingScheduleOccurrences,
  isScheduleFinished,
  type ScheduledCalendarOccurrence,
  type UpcomingScheduleOccurrence,
} from './schedules.js';

export {
  buildLoanPaymentSplits,
  classifyLoanTemplateSplits,
  computeLoanAmortizationBreakdown,
  computeLoanPeriodicPayment,
  generateAmortizationSchedule,
  isKmyAutoCalcSentinel,
  paymentsPerYearForFrequency,
  resolveLoanInterestRate,
  type AmortizationScheduleRow,
  type AmortizationScheduleSummary,
  type GenerateAmortizationScheduleOptions,
  type LoanAmortizationBreakdown,
} from './loans.js';

export {
  buildTransactionFromDraft,
  type BuiltRegisterTransaction,
  type DraftCounterSplitInput,
  type RegisterTransactionDraft,
} from './transaction-draft.js';

export {
  buildInvestmentTrade,
  type BuiltInvestmentTrade,
  type InvestmentTradeAction,
  type InvestmentTradeSpec,
} from './investments.js';

export {
  classifyExistingInvestmentSplits,
  formatInvestmentActionLabel,
  isInvestmentSplitAction,
  isInvestmentTransaction,
  parseInvestmentTransaction,
  type ExistingInvestmentSplitRoles,
  type ParsedInvestmentTransaction,
} from './investments-parse.js';

export {
  computeInvestmentLots,
  type CapitalGainTerm,
  type ComputeInvestmentLotsOptions,
  type CostBasisMethod,
  type InvestmentLotsReport,
  type OpenInvestmentLot,
  type RealizedCapitalGainRow,
} from './investment-lots.js';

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

export {
  annualBudgetAmountForAllocation,
  budgetEndDate,
  budgetMonthStarts,
  buildSeededBudgetFromActuals,
  cloneBudgetForNewPeriod,
  monthlyBudgetAmountForAllocation,
} from './budget-builders.js';

export {
  computeBudgetVsActual,
  type BudgetPeriodSelection,
  type BudgetVsActualReport,
  type BudgetVsActualRow,
  type BudgetVsActualTotals,
  type ComputeBudgetVsActualOptions,
} from './budgets.js';

export { deserializeWithRationals, serializeWithRationals } from './serialization.js';

export {
  allocateEntityId,
  normalizeSplits,
  stripUndefinedProps,
  validateTransactionSplits,
} from './commands/split-normalization.js';

export {
  applyAtomicCommand,
  applyLedgerCommand,
  applyResolvedLedgerCommand,
  normalizeAndApplyLedgerCommand,
  normalizeLedgerCommand,
  type NormalizedCommandExecution,
} from './commands/normalize.js';

export {
  isResolvedLedgerCommand,
  type CommandCreatedIds,
  type CreateAmortizedLoanSpec,
  type LedgerCommand,
  type LedgerCommandInput,
  type LoanAdditionalSplitInput,
  type NormalizeCommandOptions,
  type ResolvedAtomicCommand,
  type ResolvedLedgerCommand,
  type SplitInput,
  type TransactionInput,
  type UpdateAmortizedLoanSpec,
} from './commands/types.js';

export {
  PIVOT_AUTO_MAX_COLUMNS,
  computeIncomeExpensePivot,
  computeNetWorthPivot,
  extractPivotChartSeries,
  resolveEffectivePivotLayout,
  type ExtractedPivotSeries,
  type PivotColumn,
  type PivotReportGrid,
  type PivotReportOptions,
  type PivotRow,
  type PivotRowKind,
  type PivotSection,
  type PivotSectionKey,
  type PivotTableLayoutMode,
} from './pivot-reports.js';

export {
  computeAccountBalancesReport,
  exportAccountBalancesReportCsv,
  type AccountBalanceReportGroup,
  type AccountBalanceReportRow,
  type AccountBalancesReport,
  type ComputeAccountBalancesReportOptions,
} from './account-balances-report.js';

export {
  escapeCsvCell,
  exportBudgetVsActualCsv,
  exportCapitalGainsCsv,
  exportPivotReportCsv,
  exportSummaryReportCsv,
} from './report-csv.js';

export { exportAccountRegisterCsv, type ExportRegisterCsvOptions } from './register-csv.js';

export {
  buildDeterministicStatementBankId,
  fnv1aHex,
  normalizeCheckNumber,
  parseStatementAmount,
  type CounterAccountSource,
  type CsvAmountMode,
  type CsvDateFormat,
  type CsvDelimiter,
  type CsvImportProfile,
  type EvaluatedImportRow,
  type ImportedStatementCandidate,
  type ParsedStatementResult,
  type StatementFormat,
  type StatementImportPlan,
  type StatementImportRowOverride,
  type StatementMatchDisposition,
} from './statement-import/types.js';

export { isLikelyOfxContent, parseOfxDate, parseOfxStatement } from './statement-import/ofx.js';

export {
  cleanCsvTextCell,
  isCsvPlaceholderCell,
  parseBankCsvStatement,
  parseCsvDate,
  tokenizeCsvTable,
} from './statement-import/csv.js';

export {
  inferCsvImportProfile,
  type InferredCsvPreview,
} from './statement-import/csv-inference.js';

export {
  buildStatementImportBatchCommand,
  evaluateStatementImport,
  isValidImportCounterAccount,
  type BuildStatementImportCommandResult,
  type EvaluateStatementImportOptions,
} from './statement-import/matcher.js';

export {
  buildCounterSplitsFromDraftForm,
  computeDraftSplitUnassigned,
  computeScheduleMultiSplitBalance,
  computeSplitRowRemainderFill,
  computeSplitRowsPrimaryNet,
  directionLabelsForAccount,
  hydrateTransactionDraft,
  inferredDirectionForCounterAccount,
  parseSignedPrimaryAmount,
  parseSignedSplitCounterValue,
  type AccountDirectionLabels,
  type DraftSplitRow,
  type HydratedTransactionDraft,
  type PrimaryFlowDirection,
  type ScheduleMultiSplitBalance,
  type SplitAmountLineLike,
  type SplitFlowDirection,
} from './transaction-entry-validation.js';
export {
  hasChildAccounts,
  validateAccountDialogDraft,
  type AccountDialogDraft,
} from './account-hierarchy.js';
export {
  computeFilteredRegisterRows,
  type RegisterQueryOptions,
  type RegisterStatusFilter,
} from './register-query.js';

export {
  INVESTMENT_ACTIVITY_OPTIONS,
  computeInvestmentTradePreview,
  resolveDefaultBrokerageAccountId,
  resolveDefaultCommissionCategoryId,
  resolveDefaultDividendCategoryId,
  resolveDefaultInvestmentAccountId,
  resolveLinkedBrokerageAccountId,
} from './investment-defaults.js';

export {
  LOAN_FREQUENCIES,
  addLoanRateHistoryEntry,
  computeRemainingLoanTermMonths,
  formatLoanRatePercent,
  removeLoanRateHistoryEntry,
  resolveDefaultLoanInterestCategoryId,
  resolveDefaultLoanPaymentAccountId,
  validateAndBuildLoanCommand,
  type DraftAdditionalSplit,
  type LoanDialogSubmitParams,
} from './loan-commands.js';

export {
  buildConsistencyRepairCommand,
  checkLedgerConsistency,
  type CheckLedgerConsistencyOptions,
  type ConsistencyCategory,
  type ConsistencyCheckedCounts,
  type ConsistencyFinding,
  type ConsistencyNavigationTarget,
  type ConsistencyReport,
  type ConsistencySeverity,
} from './consistency.js';

export * from './import-matching.js';
export * from './register-bulk-actions.js';
export * from './voiding.js';
export * from './deposit-slip.js';
