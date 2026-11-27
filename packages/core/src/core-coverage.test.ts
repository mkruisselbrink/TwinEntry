// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  STANDARD_ACCOUNT_IDS,
  applyLedgerCommand,
  buildAccountHierarchyRows,
  buildInvestmentTrade,
  computeAccountReconciliationEntries,
  computeAccountRegisterRows,
  convertCommodityAmount,
  convertCommodityAmountWithStatus,
  createEmptyLedgerState,
  currencySpecForCommodity,
  defaultParentForAccountType,
  detectReconciledSplitImpact,
  eqRational,
  extractImpliedLedgerPrices,
  findExchangeRate,
  findPayeeAutofillTemplate,
  findPayeeByName,
  formatAccountPath,
  formatInvestmentActionLabel,
  hasAccountParentCycle,
  interleaveReconciliationDividers,
  isInvestmentTransaction,
  parseInvestmentTransaction,
  parsePriceCsv,
  rational,
  smallestFractionForCommodity,
} from './index.js';

function makeFixtureLedger() {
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
      favorite: true,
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
  s = applyLedgerCommand(s, {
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
  s = applyLedgerCommand(s, {
    type: 'upsert-account',
    account: {
      id: 'A000004',
      name: 'Food',
      type: 'expense',
      parentId: STANDARD_ACCOUNT_IDS.expense,
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
  });
  s = applyLedgerCommand(s, {
    type: 'upsert-account',
    account: {
      id: 'A000005',
      name: 'Groceries',
      type: 'expense',
      parentId: 'A000004',
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
  });
  s = applyLedgerCommand(s, {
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
  s = applyLedgerCommand(s, {
    type: 'upsert-account',
    account: {
      id: 'A000007',
      name: 'Closed Savings',
      type: 'savings',
      parentId: STANDARD_ACCOUNT_IDS.asset,
      institutionId: null,
      currencyId: 'USD',
      closed: true,
      favorite: false,
    },
  });
  s = applyLedgerCommand(s, {
    type: 'upsert-payee',
    payee: { id: 'P000001', name: 'Corner Market', defaultAccountId: 'A000005' },
  });
  s = applyLedgerCommand(s, {
    type: 'upsert-payee',
    payee: { id: 'P000002', name: 'Corner Market LLC' },
  });
  return s;
}

describe('lookup.ts: hierarchy, paths, commodity specs, cycle detection', () => {
  it('resolves currency/security specs, account paths, parent cycles, and collapsible hierarchy', () => {
    const state = makeFixtureLedger();
    expect(smallestFractionForCommodity(state, 'USD')).toBe(100);
    expect(smallestFractionForCommodity(state, 'E000001')).toBe(10000);
    expect(smallestFractionForCommodity(state, 'JPY')).toBe(1);
    expect(currencySpecForCommodity(state, 'E000001').symbol).toBe('VTI ');
    expect(currencySpecForCommodity(state, 'JPY').smallestAccountFraction).toBe(1);

    expect(formatAccountPath(state.accounts, 'A000005')).toBe('Food:Groceries');
    expect(findPayeeByName(state, '  corner market  ')?.id).toBe('P000001');
    expect(findPayeeByName(state, '')).toBeUndefined();

    expect(defaultParentForAccountType('checking')).toBe(STANDARD_ACCOUNT_IDS.asset);
    expect(defaultParentForAccountType('credit-card')).toBe(STANDARD_ACCOUNT_IDS.liability);
    expect(defaultParentForAccountType('income')).toBe(STANDARD_ACCOUNT_IDS.income);
    expect(defaultParentForAccountType('expense')).toBe(STANDARD_ACCOUNT_IDS.expense);
    expect(defaultParentForAccountType('equity')).toBe(STANDARD_ACCOUNT_IDS.equity);

    expect(hasAccountParentCycle(state.accounts, 'A000004', 'A000004')).toBe(true);
    expect(hasAccountParentCycle(state.accounts, 'A000004', 'A000005')).toBe(true);
    expect(hasAccountParentCycle(state.accounts, 'A000005', 'A000004')).toBe(false);
    expect(hasAccountParentCycle(state.accounts, 'A000005', null)).toBe(false);

    const expanded = buildAccountHierarchyRows(state, {
      rootIds: [STANDARD_ACCOUNT_IDS.asset, STANDARD_ACCOUNT_IDS.expense],
      includeRootNodes: true,
      includeClosed: false,
    });
    expect(expanded.some((r) => r.account.id === 'A000007')).toBe(false);
    expect(expanded.some((r) => r.account.id === 'A000005')).toBe(true);

    const collapsed = buildAccountHierarchyRows(state, {
      rootIds: [STANDARD_ACCOUNT_IDS.expense],
      includeRootNodes: false,
      collapsedIds: new Set(['A000004']),
    });
    expect(collapsed.map((r) => r.account.id)).toEqual(['A000004']);
  });
});

describe('prices.ts: direct, inverse, hub-routed rates, CSV import, and implied rates', () => {
  it('resolves direct, inverse, and hub-routed FX rates without future leakage', () => {
    let state = makeFixtureLedger();
    state = applyLedgerCommand(state, {
      type: 'import-prices',
      prices: [
        { fromId: 'EUR', toId: 'USD', date: '2026-01-01', rate: rational(110, 100), source: 'test' },
        { fromId: 'EUR', toId: 'USD', date: '2026-03-01', rate: rational(120, 100), source: 'test' },
        { fromId: 'E000001', toId: 'USD', date: '2026-02-01', rate: rational(250, 1), source: 'test' },
      ],
    });

    // Respects asOfDate (no future leakage)
    expect(eqRational(findExchangeRate(state, 'EUR', 'USD', '2026-02-15')!, rational(110, 100))).toBe(true);
    // Inverse lookup
    expect(eqRational(findExchangeRate(state, 'USD', 'EUR', '2026-03-10')!, rational(100, 120))).toBe(true);
    // Hub-routed lookup: VTI -> USD -> EUR
    const vtiInEur = findExchangeRate(state, 'E000001', 'EUR', '2026-03-10');
    expect(vtiInEur).not.toBeNull();
    expect(eqRational(vtiInEur!, rational(250 * 100, 120))).toBe(true);
    // Unpriced returns unpriced: true & ZERO
    const unpriced = convertCommodityAmountWithStatus(state, rational(100, 1), 'GBP', 'USD');
    expect(unpriced.unpriced).toBe(true);
    expect(eqRational(convertCommodityAmount(state, rational(100, 1), 'GBP', 'USD'), rational(0, 1))).toBe(true);

    // CSV price parsing (YYYY-MM-DD,SYMBOL,RATE[,QUOTE_CURRENCY])
    const csv = parsePriceCsv(
      state,
      'date,symbol,rate,to\n2026-04-01,EUR,1.15,USD\nnot-a-date,BAD,abc,USD\n',
      'CSV'
    );
    expect(csv.length).toBe(1);
    expect(eqRational(csv[0].rate, rational(115, 100))).toBe(true);

    // Implied price extraction from multi-currency transfer
    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        postDate: '2026-04-02',
        commodity: 'USD',
        splits: [
          { accountId: 'A000001', tagIds: [], reconcileState: 'not-reconciled', value: rational(-118, 1), shares: rational(-118, 1) },
          { accountId: 'A000002', tagIds: [], reconcileState: 'not-reconciled', value: rational(118, 1), shares: rational(100, 1) },
        ],
      },
    });
    const implied = extractImpliedLedgerPrices(state);
    expect(implied.some((p) => p.fromId === 'EUR' && p.toId === 'USD' && eqRational(p.rate, rational(118, 100)))).toBe(true);
  });
});

describe('autofill.ts, entity-reducers.ts, investments, and reconciliation helpers', () => {
  it('computes payee autofill templates and merges payees cleanly', () => {
    let state = makeFixtureLedger();
    // Before any transaction, falls back to payee.defaultAccountId
    const fallback = findPayeeAutofillTemplate(state, 'P000001', 'A000001');
    expect(fallback?.defaultCategoryOrAccountId).toBe('A000005');
    expect(fallback?.lastAmountInCurrentAccount).toBeNull();

    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        postDate: '2026-03-01',
        commodity: 'USD',
        memo: 'Weekly produce',
        splits: [
          { accountId: 'A000001', payeeId: 'P000002', tagIds: [], reconcileState: 'not-reconciled', value: rational(-45, 1), shares: rational(-45, 1) },
          { accountId: 'A000005', payeeId: 'P000002', tagIds: [], reconcileState: 'not-reconciled', value: rational(45, 1), shares: rational(45, 1) },
        ],
      },
    });

    // Merge P000002 into P000001
    state = applyLedgerCommand(state, {
      type: 'merge-payees',
      targetPayeeId: 'P000001',
      sourcePayeeIds: ['P000002'],
    });
    expect(state.payees['P000002']).toBeUndefined();

    const tmpl = findPayeeAutofillTemplate(state, 'P000001', 'A000001');
    expect(tmpl?.lastMemo).toBe('Weekly produce');
    expect(eqRational(tmpl!.lastAmountInCurrentAccount!, rational(-45, 1))).toBe(true);
  });

  it('builds and parses investment buy, dividend, reinvest, and split trades', () => {
    let state = makeFixtureLedger();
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
  });

  it('detects reconciled split impacts and interleaves reconciliation dividers', () => {
    let state = makeFixtureLedger();
    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000001',
        postDate: '2026-03-10',
        commodity: 'USD',
        splits: [
          { id: 'S0001', accountId: 'A000001', tagIds: [], reconcileState: 'cleared', value: rational(-100, 1), shares: rational(-100, 1) },
          { id: 'S0002', accountId: 'A000005', tagIds: [], reconcileState: 'not-reconciled', value: rational(100, 1), shares: rational(100, 1) },
        ],
      },
    });
    state = applyLedgerCommand(state, {
      type: 'finish-reconciliation',
      accountId: 'A000001',
      statementDate: '2026-03-31',
      endingBalance: rational(-100, 1),
    });

    const entries = computeAccountReconciliationEntries(state, 'A000001');
    expect(entries.length).toBe(1);
    expect(entries[0].statementDate).toBe('2026-03-31');

    const tx = state.transactions['T000000000000000001'];
    const impact = detectReconciledSplitImpact(state, tx.id, {
      postDate: '2026-04-01',
      splits: tx.splits,
    });
    expect(impact).not.toBeNull();
    expect(impact).toContain('Checking');

    const rows = computeAccountRegisterRows(state, 'A000001');
    const display = interleaveReconciliationDividers(state, state.accounts['A000001'], rows);
    expect(display.length).toBe(2);
  });
});
