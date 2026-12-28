// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Canonical normalized `LedgerState` entity types and lossless `kmyMeta` / `codecHints`
 * structures for KMyMoney 5.x interoperability.
 */

import type { IsoDate } from './calendar.js';
import type { Rational } from './rational.js';

export type RawXmlChild = RawXmlElement | RawXmlText | RawXmlComment;

export interface RawXmlElement {
  readonly kind: 'element';
  readonly tag: string;
  readonly attrs: ReadonlyArray<readonly [string, string]>;
  readonly children: readonly RawXmlChild[];
  readonly selfClosing?: boolean;
}

export interface RawXmlText {
  readonly kind: 'text';
  readonly text: string;
}

export interface RawXmlComment {
  readonly kind: 'comment';
  readonly text: string;
}

export interface EntityCodecHints {
  readonly subAccountOrder?: readonly string[];
  readonly paymentsBeforeTransaction?: boolean;
  readonly emptyTemplatePostDate?: boolean;
  readonly rawSplitAction?: string;
}

export interface FileCodecHints {
  readonly xmlDeclaration?: string;
  readonly hasDoctype?: boolean;
  readonly leadingComments?: readonly RawXmlComment[];
  readonly topLevelOrder?: ReadonlyArray<
    | { readonly kind: 'standard'; readonly section: string }
    | { readonly kind: 'passthrough'; readonly index: number }
  >;
  readonly presentStandardSections?: readonly string[];
  readonly creationDateMissing?: boolean;
  readonly emptyTemplateEntryDate?: boolean;
  readonly omitSectionCountAttrs?: boolean;
}

export interface KmyPassthroughMeta {
  readonly rawAttrs?: ReadonlyArray<readonly [string, string]>;
  readonly kvp?: Readonly<Record<string, string>>;
  readonly extraChildren?: readonly RawXmlElement[];
  readonly codecHints?: EntityCodecHints;
}

export interface CurrencyDef {
  readonly id: string;
  readonly name: string;
  readonly symbol: string;
  readonly smallestCashFraction: number;
  readonly smallestAccountFraction: number;
  readonly pricePrecision: number;
  readonly roundingMethod?: number;
  readonly kmyMeta?: KmyPassthroughMeta;
}

export type SecurityType = 'stock' | 'mutual-fund' | 'bond' | 'currency' | 'none';

export interface SecurityDef {
  readonly id: string;
  readonly uuid: string;
  readonly name: string;
  readonly symbol: string;
  readonly type: SecurityType;
  readonly tradingCurrency: string;
  readonly tradingMarket?: string;
  readonly smallestAccountFraction: number;
  readonly pricePrecision: number;
  readonly roundingMethod?: number;
  readonly kmyMeta?: KmyPassthroughMeta;
}

export interface PriceEntry {
  readonly fromId: string;
  readonly toId: string;
  readonly date: IsoDate;
  readonly rate: Rational;
  readonly source: string;
  readonly kmyMeta?: KmyPassthroughMeta;
}

export interface Institution {
  readonly id: string;
  readonly uuid: string;
  readonly name: string;
  readonly manager?: string;
  readonly routingCode?: string;
  readonly street?: string;
  readonly city?: string;
  readonly postcode?: string;
  readonly telephone?: string;
  readonly kmyMeta?: KmyPassthroughMeta;
}

export type AccountType =
  | 'checking'
  | 'savings'
  | 'cash'
  | 'credit-card'
  | 'loan'
  | 'certificate-dep'
  | 'investment'
  | 'money-market'
  | 'asset'
  | 'liability'
  | 'currency'
  | 'income'
  | 'expense'
  | 'asset-loan'
  | 'stock'
  | 'equity';

export type AccountGroup = 'asset' | 'liability' | 'income' | 'expense' | 'equity';

export const STANDARD_ACCOUNT_IDS = Object.freeze({
  asset: 'AStd::Asset',
  liability: 'AStd::Liability',
  expense: 'AStd::Expense',
  income: 'AStd::Income',
  equity: 'AStd::Equity',
});

export function isStandardRootAccountId(id: string): boolean {
  return (
    id === STANDARD_ACCOUNT_IDS.asset ||
    id === STANDARD_ACCOUNT_IDS.liability ||
    id === STANDARD_ACCOUNT_IDS.expense ||
    id === STANDARD_ACCOUNT_IDS.income ||
    id === STANDARD_ACCOUNT_IDS.equity
  );
}

export function accountGroupForType(type: AccountType): AccountGroup {
  switch (type) {
    case 'checking':
    case 'savings':
    case 'cash':
    case 'certificate-dep':
    case 'investment':
    case 'money-market':
    case 'asset':
    case 'currency':
    case 'asset-loan':
    case 'stock':
      return 'asset';
    case 'credit-card':
    case 'loan':
    case 'liability':
      return 'liability';
    case 'income':
      return 'income';
    case 'expense':
      return 'expense';
    case 'equity':
      return 'equity';
  }
}

export function isCategoryAccountType(type: AccountType): boolean {
  return type === 'income' || type === 'expense';
}

export function isPaymentAccountType(type: AccountType): boolean {
  return (
    type === 'checking' ||
    type === 'savings' ||
    type === 'cash' ||
    type === 'credit-card' ||
    type === 'money-market'
  );
}

export type LoanInterestCalculation = 'payment-received' | 'payment-due';

export interface LoanMetadata {
  readonly interestRatePercent: Rational;
  readonly interestRateType: 'fixed' | 'variable';
  /** Historical & scheduled interest rate changes keyed by effective `IsoDate` (KMyMoney `ir-YYYY-MM-DD`). */
  readonly interestRateHistory?: Readonly<Record<IsoDate, Rational>>;
  readonly termMonths?: number;
  readonly periodicPayment: Rational;
  readonly finalPayment?: Rational;
  readonly compoundingFrequency?: number;
  readonly interestCalculation?: LoanInterestCalculation;
  readonly interestCategoryId?: string;
  readonly scheduleId?: string;
  readonly borrower?: string;
}

export interface AccountBalanceLimits {
  readonly minBalanceEarly?: Rational;
  readonly minBalanceAbsolute?: Rational;
  readonly maxCreditEarly?: Rational;
  readonly maxCreditAbsolute?: Rational;
}

export interface Account {
  readonly id: string;
  readonly uuid: string;
  readonly name: string;
  readonly type: AccountType;
  readonly parentId: string | null;
  readonly institutionId: string | null;
  readonly currencyId: string;
  readonly openingDate?: IsoDate;
  readonly number?: string;
  readonly description?: string;
  readonly closed: boolean;
  readonly favorite: boolean;
  readonly taxRelated?: boolean;
  readonly brokerageAccountId?: string;
  readonly lastReconciledDate?: IsoDate;
  readonly reconciliationHistory?: Readonly<Record<IsoDate, Rational>>;
  readonly balanceLimits?: AccountBalanceLimits;
  readonly loan?: LoanMetadata;
  readonly kmyMeta?: KmyPassthroughMeta;
}

export type PayeeMatchType = 'disabled' | 'name' | 'name-exact' | 'keys';

export interface PayeeLinkRule {
  readonly pattern: string;
  readonly urlTemplate: string;
}

export interface Payee {
  readonly id: string;
  readonly uuid: string;
  readonly name: string;
  readonly email?: string;
  readonly reference?: string;
  readonly notes?: string;
  readonly defaultAccountId?: string;
  readonly matchingEnabled?: boolean;
  readonly usingMatchKey?: boolean;
  readonly matchIgnoreCase?: boolean;
  readonly matchKeys?: readonly string[];
  readonly matchType?: PayeeMatchType;
  readonly linkRule?: PayeeLinkRule;
  readonly kmyMeta?: KmyPassthroughMeta;
}

export interface Tag {
  readonly id: string;
  readonly uuid: string;
  readonly name: string;
  readonly color?: string;
  readonly closed?: boolean;
  readonly notes?: string;
  readonly kmyMeta?: KmyPassthroughMeta;
}

export type ReconcileState = 'not-reconciled' | 'cleared' | 'reconciled' | 'frozen';

export type SplitAction =
  | ''
  | 'check'
  | 'deposit'
  | 'transfer'
  | 'withdrawal'
  | 'atm'
  | 'amortization'
  | 'interest'
  | 'buy-shares'
  | 'dividend'
  | 'reinvest-dividend'
  | 'yield'
  | 'interest-income'
  | 'return-of-capital'
  | 'add-shares'
  | 'split-shares'
  | (string & {});

export interface Split {
  readonly id: string;
  readonly accountId: string;
  readonly payeeId?: string;
  readonly tagIds: readonly string[];
  readonly reconcileState: ReconcileState;
  readonly reconcileDate?: IsoDate;
  readonly value: Rational;
  readonly shares: Rational;
  readonly price?: Rational;
  readonly memo?: string;
  readonly number?: string;
  readonly action?: SplitAction;
  readonly bankId?: string;
  readonly kmyMeta?: KmyPassthroughMeta;
}

export interface Transaction {
  readonly id: string;
  readonly uuid: string;
  readonly postDate: IsoDate;
  readonly entryDate?: IsoDate;
  readonly commodity: string;
  readonly memo?: string;
  readonly bankId?: string;
  readonly splits: readonly Split[];
  readonly kmyMeta?: KmyPassthroughMeta;
}

/**
 * Structured import-match snapshot stored in `Transaction.kmyMeta.kvp['te-matched-import']`
 * so auto-matched and manually matched imported rows can be persistently unmatched.
 */
export interface MatchedImportRecord {
  readonly version: 1;
  readonly targetAccountId: string;
  readonly matchedSplitId: string;
  readonly postDate: IsoDate;
  readonly amount: Rational;
  readonly rawPayee: string;
  readonly rawMemo: string;
  readonly number: string;
  readonly bankId: string;
  readonly action?: SplitAction;
  readonly counterAccountId?: string;
  readonly previousTxMemo?: string;
  readonly previousSplitNumber?: string;
  readonly previousSplitMemo?: string;
  readonly previousSplitPayeeId?: string;
}

export type ScheduleFrequency =
  | 'once'
  | 'daily'
  | 'weekly'
  | 'every-other-week'
  | 'every-half-month'
  | 'every-three-weeks'
  | 'every-thirty-days'
  | 'every-four-weeks'
  | 'monthly'
  | 'every-eight-weeks'
  | 'every-two-months'
  | 'every-three-months'
  | 'every-four-months'
  | 'twice-yearly'
  | 'yearly'
  | 'every-other-year';

export type WeekendOption = 'move-before' | 'move-after' | 'move-nothing';

export type ScheduleType = 'bill' | 'deposit' | 'transfer' | 'loan-payment';

export interface ScheduledTransaction {
  readonly id: string;
  readonly uuid: string;
  readonly name: string;
  readonly type: ScheduleType;
  readonly occurrence: ScheduleFrequency;
  readonly occurrenceMultiplier: number;
  readonly startDate: IsoDate;
  readonly endDate?: IsoDate;
  readonly nextDueDate: IsoDate;
  readonly lastPaymentDate?: IsoDate;
  readonly weekendOption: WeekendOption;
  readonly lastDayInMonth?: boolean;
  readonly fixed: boolean;
  readonly autoEnter: boolean;
  readonly finished: boolean;
  readonly recordedDates: readonly IsoDate[];
  readonly templateTransaction: Transaction;
  readonly kmyMeta?: KmyPassthroughMeta;
}

export type BudgetLevel = 'monthly' | 'yearly' | 'month-by-month';

export interface BudgetAccountAllocation {
  readonly accountId: string;
  readonly level: BudgetLevel;
  readonly includeSubaccounts: boolean;
  /** Exact monthly or annual allocations keyed by `YYYY-MM-01` (matches KMyMoney `<PERIOD start="..." amount="..."/>`). */
  readonly periods: Readonly<Record<IsoDate, Rational>>;
  readonly kmyMeta?: KmyPassthroughMeta;
}

export interface Budget {
  readonly id: string;
  readonly uuid: string;
  readonly name: string;
  readonly startDate: IsoDate;
  readonly version?: number;
  readonly allocations: Readonly<Record<string, BudgetAccountAllocation>>;
  readonly kmyMeta?: KmyPassthroughMeta;
}

export type ReportKind =
  | 'net-worth'
  | 'account-balances'
  | 'income-expense'
  | 'category-breakdown'
  | 'payee-summary'
  | 'tag-summary'
  | 'transactions'
  | 'tax-transactions'
  | 'cash-flow'
  | 'investment-worth'
  | 'investment-performance'
  | 'capital-gains'
  | 'budget-vs-actual'
  | 'reconciliation'
  | 'forecast';

export type ReportInterval = 'none' | 'day' | 'week' | 'month' | 'bimonth' | 'quarter' | 'year';

export type AccountBalanceGroupBy = 'type' | 'institution';

export type InvestmentPerformanceGroupBy = 'account' | 'security-type';

export type TransactionReportGroupBy =
  'account' | 'category' | 'payee' | 'tag' | 'month' | 'reconcile-state' | 'none';

export type ReportChartType = 'line' | 'bar' | 'stacked-bar' | 'pie' | 'ring' | 'none';

export type ReportDetailLevel = 'all' | 'top-level' | 'groups' | 'total';

export type TransactionTypeFilter = 'payment' | 'deposit' | 'transfer';

export type TransactionValidityFilter = 'any' | 'valid' | 'unbalanced';

/**
 * Shared 8-dimension transaction filter criteria powering both Global Find Transactions
 * (`Ctrl+Shift+F`) and Report Configuration (`<REPORTS>`).
 */
export interface TransactionFilterSpec {
  readonly dateFrom?: IsoDate;
  readonly dateTo?: IsoDate;
  readonly text?: string;
  readonly textInvert?: boolean;
  readonly textCaseSensitive?: boolean;
  readonly textRegex?: boolean;
  readonly accountIds?: readonly string[];
  readonly accountGroups?: readonly AccountType[];
  readonly categoryIds?: readonly string[];
  readonly payeeIds?: readonly string[];
  readonly includeNoPayee?: boolean;
  readonly tagIds?: readonly string[];
  readonly minAmount?: Rational;
  readonly maxAmount?: Rational;
  readonly reconcileStates?: readonly ReconcileState[];
  readonly transactionTypes?: readonly TransactionTypeFilter[];
  readonly validity?: TransactionValidityFilter;
  readonly includeTransfers?: boolean;
}

export interface SavedReportConfig {
  readonly id: string;
  readonly uuid: string;
  readonly name: string;
  readonly kind: ReportKind;
  readonly group?: string;
  readonly favorite?: boolean;
  readonly dateLock?: string;
  readonly budgetId?: string;
  readonly startDate?: IsoDate;
  readonly endDate?: IsoDate;
  readonly interval: ReportInterval;
  readonly groupBy?: TransactionReportGroupBy;
  readonly accountBalanceGroupBy?: AccountBalanceGroupBy;
  readonly investmentGroupBy?: InvestmentPerformanceGroupBy;
  readonly hideTransactions?: boolean;
  readonly chartType?: ReportChartType;
  readonly showChart?: boolean;
  readonly detailLevel?: ReportDetailLevel;
  readonly convertCurrency?: boolean;
  readonly showRowTotals?: boolean;
  readonly showColumnTotals?: boolean;
  readonly includeUnused?: boolean;
  readonly skipZero?: boolean;
  readonly negateExpenses?: boolean;
  readonly includeForecast?: boolean;
  readonly includeSchedules?: boolean;
  readonly includeActuals?: boolean;
  readonly includeMovingAverage?: boolean;
  readonly forecastHistoryDays?: number;
  readonly accountIds?: readonly string[];
  readonly categoryIds?: readonly string[];
  readonly filter?: TransactionFilterSpec;
  readonly comment?: string;
  readonly kmyMeta?: KmyPassthroughMeta;
}

export type KmyXmlDialect = 'kmy-5.1-upper' | 'kmy-5.2-lower';

export interface TransactionTemplateSplit {
  readonly accountId: string;
  readonly payeeId?: string;
  readonly tagIds: readonly string[];
  readonly value: Rational;
  readonly shares: Rational;
  readonly memo?: string;
  readonly action?: SplitAction;
}

export interface TransactionTemplate {
  readonly id: string;
  readonly uuid: string;
  readonly name: string;
  readonly defaultAccountId?: string;
  readonly commodity: string;
  readonly memo?: string;
  readonly splits: readonly TransactionTemplateSplit[];
}

export interface EntityIdCounters {
  readonly institution: number;
  readonly account: number;
  readonly transaction: number;
  readonly payee: number;
  readonly tag: number;
  readonly security: number;
  readonly schedule: number;
  readonly report: number;
  readonly budget: number;
  readonly transactionTemplate?: number;
}

export interface FileMetadata {
  readonly baseCurrencyId: string;
  readonly createdDate: IsoDate;
  readonly lastModifiedDate: IsoDate;
  readonly fixVersion: string;
  readonly appVersion: string;
  readonly userName?: string;
  readonly userEmail?: string;
  readonly xmlDialect: KmyXmlDialect;
  readonly doctype?: string;
  readonly nextCounters: EntityIdCounters;
  readonly passthroughBlocks: readonly RawXmlElement[];
  readonly codecHints?: FileCodecHints;
  readonly kmyMeta?: KmyPassthroughMeta;
}

export interface LedgerState {
  readonly fileMeta: FileMetadata;
  readonly currencies: Readonly<Record<string, CurrencyDef>>;
  readonly securities: Readonly<Record<string, SecurityDef>>;
  readonly prices: readonly PriceEntry[];
  readonly institutions: Readonly<Record<string, Institution>>;
  readonly accounts: Readonly<Record<string, Account>>;
  readonly payees: Readonly<Record<string, Payee>>;
  readonly tags: Readonly<Record<string, Tag>>;
  readonly transactions: Readonly<Record<string, Transaction>>;
  readonly schedules: Readonly<Record<string, ScheduledTransaction>>;
  readonly reports: Readonly<Record<string, SavedReportConfig>>;
  readonly budgets: Readonly<Record<string, Budget>>;
  readonly transactionTemplates?: Readonly<Record<string, TransactionTemplate>>;
}
