// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  STANDARD_ACCOUNT_IDS,
  applyLedgerCommand,
  convertCommodityAmount,
  convertCommodityAmountWithStatus,
  createEmptyLedgerState,
  eqRational,
  extractImpliedLedgerPrices,
  findExchangeRate,
  parsePriceCsv,
  rational,
} from './index.js';

function makeMultiCurrencyState() {
  let s = createEmptyLedgerState('USD');
  s = applyLedgerCommand(s, {
    type: 'upsert-currency',
    currency: {
      id: 'EUR',
      name: 'Euro',
      symbol: '€',
      smallestCashFraction: 100,
      smallestAccountFraction: 100,
      pricePrecision: 4,
    },
  });
  s = applyLedgerCommand(s, {
    type: 'upsert-security',
    security: {
      id: 'E000001',
      name: 'Vanguard Total Market',
      symbol: 'VTI',
      type: 'stock',
      tradingCurrency: 'USD',
      smallestAccountFraction: 10000,
      pricePrecision: 4,
    },
  });
  s = applyLedgerCommand(s, {
    type: 'upsert-account',
    account: {
      id: 'A000001',
      name: 'Checking',
      type: 'checking',
      parentId: STANDARD_ACCOUNT_IDS.asset,
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
  });
  s = applyLedgerCommand(s, {
    type: 'upsert-account',
    account: {
      id: 'A000002',
      name: 'Euro Wallet',
      type: 'checking',
      parentId: STANDARD_ACCOUNT_IDS.asset,
      institutionId: null,
      currencyId: 'EUR',
      closed: false,
      favorite: false,
    },
  });
  return s;
}

describe('price lookup, CSV import, and implied ledger rates', () => {
  it('resolves direct, inverse, and hub-routed rates without future-date leakage', () => {
    let state = makeMultiCurrencyState();
    state = applyLedgerCommand(state, {
      type: 'import-prices',
      prices: [
        {
          fromId: 'EUR',
          toId: 'USD',
          date: '2026-01-01',
          rate: rational(110, 100),
          source: 'test',
        },
        {
          fromId: 'EUR',
          toId: 'USD',
          date: '2026-03-01',
          rate: rational(120, 100),
          source: 'test',
        },
        {
          fromId: 'E000001',
          toId: 'USD',
          date: '2026-02-01',
          rate: rational(250, 1),
          source: 'test',
        },
      ],
    });

    expect(
      eqRational(findExchangeRate(state, 'EUR', 'USD', '2026-02-15')!, rational(110, 100)),
    ).toBe(true);
    expect(
      eqRational(findExchangeRate(state, 'USD', 'EUR', '2026-03-10')!, rational(100, 120)),
    ).toBe(true);

    // Hub-routed: VTI -> USD -> EUR
    const vtiInEur = findExchangeRate(state, 'E000001', 'EUR', '2026-03-10');
    expect(vtiInEur).not.toBeNull();
    expect(eqRational(vtiInEur!, rational(250 * 100, 120))).toBe(true);

    // Never fabricates a 1:1 fallback for unpriced pairs
    const unpriced = convertCommodityAmountWithStatus(state, rational(100, 1), 'GBP', 'USD');
    expect(unpriced.unpriced).toBe(true);
    expect(
      eqRational(convertCommodityAmount(state, rational(100, 1), 'GBP', 'USD'), rational(0, 1)),
    ).toBe(true);
  });

  it('parses YYYY-MM-DD,SYMBOL,RATE CSV lines and extracts implied cross-currency rates', () => {
    let state = makeMultiCurrencyState();
    const csv = parsePriceCsv(
      state,
      'date,symbol,rate,to\n2026-04-01,EUR,1.15,USD\nnot-a-date,BAD,abc,USD\n',
      'CSV',
    );
    expect(csv.length).toBe(1);
    expect(eqRational(csv[0].rate, rational(115, 100))).toBe(true);

    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        postDate: '2026-04-02',
        commodity: 'USD',
        splits: [
          {
            accountId: 'A000001',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(-118, 1),
            shares: rational(-118, 1),
          },
          {
            accountId: 'A000002',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(118, 1),
            shares: rational(100, 1),
          },
        ],
      },
    });
    const implied = extractImpliedLedgerPrices(state);
    expect(
      implied.some(
        (p) => p.fromId === 'EUR' && p.toId === 'USD' && eqRational(p.rate, rational(118, 100)),
      ),
    ).toBe(true);
  });
});
