// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  STANDARD_ACCOUNT_IDS,
  applyLedgerCommand,
  buildInvestmentTrade,
  createEmptyLedgerState,
  eqRational,
  formatInvestmentActionLabel,
  isInvestmentTransaction,
  parseInvestmentTransaction,
  rational,
} from './index.js';

describe('investment trade building and parsing', () => {
  it('records a buy trade, parses it back, and builds a cash dividend against the stock sub-account', () => {
    let state = createEmptyLedgerState('USD');
    state = applyLedgerCommand(state, {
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
    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        id: 'A000001',
        name: 'Brokerage Cash',
        type: 'checking',
        parentId: STANDARD_ACCOUNT_IDS.asset,
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: false,
      },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        id: 'A000003',
        name: 'Brokerage',
        type: 'investment',
        parentId: STANDARD_ACCOUNT_IDS.asset,
        institutionId: null,
        currencyId: 'USD',
        brokerageAccountId: 'A000001',
        closed: false,
        favorite: false,
      },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        id: 'A000006',
        name: 'Dividends',
        type: 'income',
        parentId: STANDARD_ACCOUNT_IDS.income,
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: false,
      },
    });

    state = applyLedgerCommand(state, {
      type: 'record-investment-trade',
      spec: {
        investmentAccountId: 'A000003',
        securityId: 'E000001',
        brokerageAccountId: 'A000001',
        action: 'buy',
        postDate: '2026-02-01',
        shares: rational(10, 1),
        pricePerShare: rational(250, 1),
        memo: 'Initial VTI buy',
      },
    });

    const buyTx = Object.values(state.transactions)[0];
    expect(isInvestmentTransaction(state, buyTx)).toBe(true);
    const parsedBuy = parseInvestmentTransaction(state, buyTx);
    expect(parsedBuy?.action).toBe('buy');
    expect(eqRational(parsedBuy!.shares!, rational(10, 1))).toBe(true);
    expect(formatInvestmentActionLabel('reinvest-dividend')).toContain('Reinvest');

    const divBuilt = buildInvestmentTrade(state, {
      investmentAccountId: 'A000003',
      securityId: 'E000001',
      brokerageAccountId: 'A000001',
      incomeCategoryId: 'A000006',
      action: 'dividend',
      postDate: '2026-03-15',
      dividendCashAmount: rational(42, 1),
    });
    expect(divBuilt.existingStockAccountId).toBeDefined();

    // Return of Capital & Interest Income round-trip through build + parse
    state = applyLedgerCommand(state, {
      type: 'record-investment-trade',
      spec: {
        investmentAccountId: 'A000003',
        securityId: 'E000001',
        brokerageAccountId: 'A000001',
        incomeCategoryId: 'A000006',
        action: 'return-of-capital',
        postDate: '2026-04-01',
        dividendCashAmount: rational(100, 1),
        memo: 'Q1 ROC',
      },
    });
    state = applyLedgerCommand(state, {
      type: 'record-investment-trade',
      spec: {
        investmentAccountId: 'A000003',
        securityId: 'E000001',
        brokerageAccountId: 'A000001',
        incomeCategoryId: 'A000006',
        action: 'interest-income',
        postDate: '2026-04-02',
        dividendCashAmount: rational(15, 1),
        memo: 'Bond coupon',
      },
    });
    const txs = Object.values(state.transactions);
    const rocTx = txs.find((t) => t.memo === 'Q1 ROC')!;
    const intTx = txs.find((t) => t.memo === 'Bond coupon')!;
    expect(parseInvestmentTransaction(state, rocTx)?.action).toBe('return-of-capital');
    expect(parseInvestmentTransaction(state, intTx)?.action).toBe('interest-income');
    expect(formatInvestmentActionLabel('return-of-capital')).toBe('Return of Capital');
    expect(formatInvestmentActionLabel('interest-income')).toBe('Interest Income');
  });
});
