// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Default ISO currencies, KMyMoney entity ID formatting, UUID generation, and
 * initial `createEmptyLedgerState` factory.
 */

import type { IsoDate } from './calendar.js';
import {
  STANDARD_ACCOUNT_IDS,
  type Account,
  type CurrencyDef,
  type LedgerState,
} from './entities.js';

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

export type KmyEntityPrefix = 'I' | 'A' | 'T' | 'P' | 'G' | 'E' | 'SCH' | 'R' | 'B' | 'S' | 'TMPL';

export function formatKmyId(prefix: KmyEntityPrefix, index: number, padWidth?: number): string {
  const defaultWidth = prefix === 'T' ? 18 : prefix === 'S' ? 4 : 6;
  const width = padWidth ?? defaultWidth;
  return `${prefix}${String(Math.max(1, Math.trunc(index))).padStart(width, '0')}`;
}

export function parseNumericIdSuffix(id: string): number {
  const m = /(\d+)$/.exec(id);
  return m ? parseInt(m[1], 10) : 0;
}

export function generateEntityUuid(): string {
  const g = globalThis as { crypto?: { randomUUID?: () => string } };
  if (g.crypto && typeof g.crypto.randomUUID === 'function') {
    return g.crypto.randomUUID();
  }
  const hex = () =>
    Math.floor(Math.random() * 0x10000)
      .toString(16)
      .padStart(4, '0');
  return `${hex()}${hex()}-${hex()}-4${hex().slice(1)}-a${hex().slice(1)}-${hex()}${hex()}${hex()}`;
}

export function createEmptyLedgerState(
  baseCurrencyId: string = 'USD',
  createdDate: IsoDate = '2026-01-01',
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
        budget: 1,
        transactionTemplate: 1,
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
    budgets: {},
    transactionTemplates: {},
  };
}
