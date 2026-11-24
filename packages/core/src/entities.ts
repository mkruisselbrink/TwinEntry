// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Canonical normalized `LedgerState` entity graph and opaque `kmyMeta` passthrough
 * structures for lossless KMyMoney 5.x round-tripping.
 */

import type { IsoDate, ScheduleFrequency, WeekendOption } from './calendar.js';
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

export interface KmyPassthroughMeta {
  readonly rawAttrs?: ReadonlyArray<readonly [string, string]>;
  readonly kvp?: Readonly<Record<string, string>>;
  readonly extraChildren?: readonly RawXmlElement[];
}

export interface CurrencyDef {
  readonly id: string;
  readonly name: string;
  readonly symbol: string;
  readonly smallestCashFraction: number;
  readonly smallestAccountFraction: number;
  readonly pricePrecision: number;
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

export interface LoanMetadata {
  readonly interestRatePercent: Rational;
  readonly interestRateType: 'fixed' | 'variable';
  readonly termMonths?: number;
  readonly periodicPayment: Rational;
  readonly finalPayment?: Rational;
  readonly compoundingFrequency?: number;
  readonly interestCategoryId?: string;
  readonly scheduleId?: string;
  readonly borrower?: string;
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
  readonly brokerageAccountId?: string;
  readonly lastReconciledDate?: IsoDate;
  readonly reconciliationHistory?: Readonly<Record<IsoDate, Rational>>;
  readonly loan?: LoanMetadata;
  readonly kmyMeta?: KmyPassthroughMeta;
}

export interface Payee {
  readonly id: string;
  readonly uuid: string;
  readonly name: string;
  readonly notes?: string;
  readonly defaultAccountId?: string;
  readonly matchingEnabled?: boolean;
  readonly matchKeys?: readonly string[];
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

export type ReconcileState = 'not-reconciled' | 'cleared' | 'reconciled';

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
  | 'add-shares'
  | 'split-shares';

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
  readonly fixed: boolean;
  readonly autoEnter: boolean;
  readonly finished: boolean;
  readonly recordedDates: readonly IsoDate[];
  readonly templateTransaction: Transaction;
  readonly kmyMeta?: KmyPassthroughMeta;
}

export type ReportKind =
  | 'net-worth'
  | 'income-expense'
  | 'category-breakdown'
  | 'payee-summary'
  | 'tag-summary'
  | 'investment-worth';

export type ReportInterval = 'month' | 'quarter' | 'year';

export interface SavedReportConfig {
  readonly id: string;
  readonly uuid: string;
  readonly name: string;
  readonly kind: ReportKind;
  readonly startDate?: IsoDate;
  readonly endDate?: IsoDate;
  readonly interval: ReportInterval;
  readonly accountIds?: readonly string[];
  readonly categoryIds?: readonly string[];
  readonly comment?: string;
  readonly kmyMeta?: KmyPassthroughMeta;
}

export type KmyXmlDialect = 'kmy-5.1-upper' | 'kmy-5.2-lower';

export interface EntityIdCounters {
  readonly institution: number;
  readonly account: number;
  readonly transaction: number;
  readonly payee: number;
  readonly tag: number;
  readonly security: number;
  readonly schedule: number;
  readonly report: number;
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
}

export const COMMON_CURRENCIES: readonly CurrencyDef[] = Object.freeze([
  {
    id: 'USD',
    name: 'US Dollar',
    symbol: '$',
    smallestCashFraction: 100,
    smallestAccountFraction: 100,
    pricePrecision: 4,
  },
  {
    id: 'EUR',
    name: 'Euro',
    symbol: '€',
    smallestCashFraction: 100,
    smallestAccountFraction: 100,
    pricePrecision: 4,
  },
  {
    id: 'CAD',
    name: 'Canadian Dollar',
    symbol: 'CA$',
    smallestCashFraction: 100,
    smallestAccountFraction: 100,
    pricePrecision: 4,
  },
  {
    id: 'GBP',
    name: 'British Pound',
    symbol: '£',
    smallestCashFraction: 100,
    smallestAccountFraction: 100,
    pricePrecision: 4,
  },
  {
    id: 'CHF',
    name: 'Swiss Franc',
    symbol: 'CHF',
    smallestCashFraction: 100,
    smallestAccountFraction: 100,
    pricePrecision: 4,
  },
  {
    id: 'JPY',
    name: 'Japanese Yen',
    symbol: '¥',
    smallestCashFraction: 1,
    smallestAccountFraction: 1,
    pricePrecision: 4,
  },
]);

export function formatKmyId(
  prefix: 'I' | 'A' | 'T' | 'P' | 'G' | 'E' | 'SCH' | 'R' | 'S',
  index: number,
  padWidth?: number
): string {
  const defaultWidth =
    prefix === 'T' ? 18 : prefix === 'S' ? 4 : 6;
  const width = padWidth ?? defaultWidth;
  return `${prefix}${String(Math.max(1, Math.trunc(index))).padStart(width, '0')}`;
}

export function generateEntityUuid(): string {
  const g = globalThis as { crypto?: { randomUUID?: () => string } };
  if (g.crypto && typeof g.crypto.randomUUID === 'function') {
    return g.crypto.randomUUID();
  }
  const hex = () => Math.floor(Math.random() * 0x10000).toString(16).padStart(4, '0');
  return `${hex()}${hex()}-${hex()}-4${hex().slice(1)}-a${hex().slice(1)}-${hex()}${hex()}${hex()}`;
}

export function createEmptyLedgerState(
  baseCurrencyId: string = 'USD',
  createdDate: IsoDate = '2026-01-01'
): LedgerState {
  const currencies: Record<string, CurrencyDef> = {};
  for (const c of COMMON_CURRENCIES) {
    currencies[c.id] = c;
  }
  if (!currencies[baseCurrencyId]) {
    currencies[baseCurrencyId] = {
      id: baseCurrencyId,
      name: baseCurrencyId,
      symbol: baseCurrencyId,
      smallestCashFraction: 100,
      smallestAccountFraction: 100,
      pricePrecision: 4,
    };
  }

  const accounts: Record<string, Account> = {
    [STANDARD_ACCOUNT_IDS.asset]: {
      id: STANDARD_ACCOUNT_IDS.asset,
      uuid: 'std-root-asset',
      name: 'Asset',
      type: 'asset',
      parentId: null,
      institutionId: null,
      currencyId: baseCurrencyId,
      closed: false,
      favorite: false,
    },
    [STANDARD_ACCOUNT_IDS.liability]: {
      id: STANDARD_ACCOUNT_IDS.liability,
      uuid: 'std-root-liability',
      name: 'Liability',
      type: 'liability',
      parentId: null,
      institutionId: null,
      currencyId: baseCurrencyId,
      closed: false,
      favorite: false,
    },
    [STANDARD_ACCOUNT_IDS.expense]: {
      id: STANDARD_ACCOUNT_IDS.expense,
      uuid: 'std-root-expense',
      name: 'Expense',
      type: 'expense',
      parentId: null,
      institutionId: null,
      currencyId: baseCurrencyId,
      closed: false,
      favorite: false,
    },
    [STANDARD_ACCOUNT_IDS.income]: {
      id: STANDARD_ACCOUNT_IDS.income,
      uuid: 'std-root-income',
      name: 'Income',
      type: 'income',
      parentId: null,
      institutionId: null,
      currencyId: baseCurrencyId,
      closed: false,
      favorite: false,
    },
    [STANDARD_ACCOUNT_IDS.equity]: {
      id: STANDARD_ACCOUNT_IDS.equity,
      uuid: 'std-root-equity',
      name: 'Equity',
      type: 'equity',
      parentId: null,
      institutionId: null,
      currencyId: baseCurrencyId,
      closed: false,
      favorite: false,
    },
  };

  return {
    fileMeta: {
      baseCurrencyId,
      createdDate,
      lastModifiedDate: createdDate,
      fixVersion: '5',
      appVersion: '5.1.3',
      xmlDialect: 'kmy-5.1-upper',
      doctype: '<!DOCTYPE KMYMONEY-FILE>',
      nextCounters: {
        institution: 1,
        account: 1,
        transaction: 1,
        payee: 1,
        tag: 1,
        security: 1,
        schedule: 1,
        report: 1,
      },
      passthroughBlocks: [],
    },
    currencies,
    securities: {},
    prices: [],
    institutions: {},
    accounts,
    payees: {},
    tags: {},
    transactions: {},
    schedules: {},
    reports: {},
  };
}
