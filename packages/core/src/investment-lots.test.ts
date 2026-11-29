// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  STANDARD_ACCOUNT_IDS,
  applyLedgerCommand,
  computeInvestmentLots,
  createEmptyLedgerState,
  eqRational,
  rational,
} from './index.js';

function makeInvestmentFixture() {
  let s = createEmptyLedgerState('USD');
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
      name: 'Brokerage Cash',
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
      name: 'Taxable Portfolio',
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
      id: 'A000003',
      name: 'Commissions',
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
      id: 'A000004',
      name: 'Dividends',
      type: 'income',
      parentId: STANDARD_ACCOUNT_IDS.income,
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
  });
  return s;
}

describe('computeInvestmentLots (FIFO & Average Cost)', () => {
  it('computes FIFO vs Average Cost realized ST/LT capital gains with fees and stock splits', () => {
    let state = makeInvestmentFixture();
    // Lot 1 (Long-term): 10 shares @ $100 + $10 fee = $1,010 basis
    state = applyLedgerCommand(state, {
      type: 'record-investment-trade',
      spec: {
        investmentAccountId: 'A000002',
        securityId: 'E000001',
        brokerageAccountId: 'A000001',
        feeCategoryId: 'A000003',
        action: 'buy',
        postDate: '2024-01-10',
        shares: rational(10, 1),
        pricePerShare: rational(100, 1),
        feeAmount: rational(10, 1),
      },
    });
    // Lot 2 (Short-term): 10 shares @ $150 = $1,500 basis
    state = applyLedgerCommand(state, {
      type: 'record-investment-trade',
      spec: {
        investmentAccountId: 'A000002',
        securityId: 'E000001',
        brokerageAccountId: 'A000001',
        action: 'buy',
        postDate: '2025-11-01',
        shares: rational(10, 1),
        pricePerShare: rational(150, 1),
      },
    });
    // 2-for-1 stock split -> Lot 1 becomes 20 shares ($1,010 basis), Lot 2 becomes 20 shares ($1,500 basis)
    state = applyLedgerCommand(state, {
      type: 'record-investment-trade',
      spec: {
        investmentAccountId: 'A000002',
        securityId: 'E000001',
        action: 'stock-split',
        postDate: '2026-01-05',
        shares: rational(2, 1),
      },
    });
    // Sell 25 shares @ $100 - $5 fee = $2,495 net proceeds
    state = applyLedgerCommand(state, {
      type: 'record-investment-trade',
      spec: {
        investmentAccountId: 'A000002',
        securityId: 'E000001',
        brokerageAccountId: 'A000001',
        feeCategoryId: 'A000003',
        action: 'sell',
        postDate: '2026-03-01',
        shares: rational(25, 1),
        pricePerShare: rational(100, 1),
        feeAmount: rational(5, 1),
      },
    });

    const fifo = computeInvestmentLots(state, {
      method: 'fifo',
      startDate: '2026-01-01',
      endDate: '2026-12-31',
      asOfDate: '2026-04-01',
    });
    expect(fifo.realizedGains.length).toBe(2);
    // 20 shares from Lot 1 (LT): proceeds = 2495 * 20/25 = 1996, basis = 1010 -> gain = 986
    const ltRow = fifo.realizedGains.find((r) => r.term === 'long-term')!;
    expect(eqRational(ltRow.sharesSold, rational(20, 1))).toBe(true);
    expect(eqRational(ltRow.costBasis, rational(1010, 1))).toBe(true);
    expect(eqRational(ltRow.gainLoss, rational(986, 1))).toBe(true);
    // 5 shares from Lot 2 (ST): proceeds = 2495 * 5/25 = 499, basis = 1500 * 5/20 = 375 -> gain = 124
    const stRow = fifo.realizedGains.find((r) => r.term === 'short-term')!;
    expect(eqRational(stRow.sharesSold, rational(5, 1))).toBe(true);
    expect(eqRational(stRow.costBasis, rational(375, 1))).toBe(true);
    expect(eqRational(stRow.gainLoss, rational(124, 1))).toBe(true);
    // Remaining open lot: 15 shares of Lot 2, basis = 1125
    expect(fifo.openLots.length).toBe(1);
    expect(eqRational(fifo.openLots[0].shares, rational(15, 1))).toBe(true);
    expect(eqRational(fifo.openLots[0].costBasis, rational(1125, 1))).toBe(true);

    // Average Cost: total basis = 2510 across 40 shares -> avg unit cost = 62.75/sh
    // 25 shares sold -> basis = 1568.75, proceeds = 2495 -> total gain = 926.25
    const avg = computeInvestmentLots(state, {
      method: 'average-cost',
      startDate: '2026-01-01',
      endDate: '2026-12-31',
      asOfDate: '2026-04-01',
    });
    expect(eqRational(avg.totalRealizedGainBase, rational(92625, 100))).toBe(true);
  });

  it('reduces cost basis on Return of Capital (recognizing excess as gain) and flags zero-basis Add Shares', () => {
    let state = makeInvestmentFixture();
    state = applyLedgerCommand(state, {
      type: 'record-investment-trade',
      spec: {
        investmentAccountId: 'A000002',
        securityId: 'E000001',
        brokerageAccountId: 'A000001',
        action: 'buy',
        postDate: '2025-01-01',
        shares: rational(10, 1),
        pricePerShare: rational(50, 1), // $500 basis
      },
    });
    // Return of Capital of $600 -> wipes out $500 basis and recognizes $100 long-term gain
    state = applyLedgerCommand(state, {
      type: 'record-investment-trade',
      spec: {
        investmentAccountId: 'A000002',
        securityId: 'E000001',
        brokerageAccountId: 'A000001',
        incomeCategoryId: 'A000004',
        action: 'return-of-capital',
        postDate: '2026-02-01',
        dividendCashAmount: rational(600, 1),
      },
    });
    // Add 5 zero-basis shares (e.g. gift/transfer without price)
    state = applyLedgerCommand(state, {
      type: 'record-investment-trade',
      spec: {
        investmentAccountId: 'A000002',
        securityId: 'E000001',
        action: 'add-shares',
        postDate: '2026-03-01',
        shares: rational(5, 1),
      },
    });

    const report = computeInvestmentLots(state, { asOfDate: '2026-04-01' });
    expect(report.realizedGains.length).toBe(1);
    expect(report.realizedGains[0].eventKind).toBe('return-of-capital-excess');
    expect(report.realizedGains[0].term).toBe('long-term');
    expect(eqRational(report.realizedGains[0].gainLoss, rational(100, 1))).toBe(true);

    expect(report.openLots.length).toBe(2);
    expect(eqRational(report.openLots[0].costBasis, rational(0, 1))).toBe(true);
    expect(report.openLots[1].isZeroBasis).toBe(true);

    // Verify 2-split ROC model: no income category split was credited
    const rocTx = Object.values(state.transactions).find((t) =>
      t.splits.some((s) => s.action === 'return-of-capital'),
    )!;
    expect(rocTx.splits).toHaveLength(2);
    expect(rocTx.splits.some((s) => s.accountId === 'A000004')).toBe(false);
  });

  it('classifies per-lot excess Return of Capital using each lot acquiredDate (LT vs ST)', () => {
    let state = makeInvestmentFixture();
    // Lot 1 (long-term): 10 shares @ $20 = $200 basis
    state = applyLedgerCommand(state, {
      type: 'record-investment-trade',
      spec: {
        investmentAccountId: 'A000002',
        securityId: 'E000001',
        brokerageAccountId: 'A000001',
        action: 'buy',
        postDate: '2024-01-10',
        shares: rational(10, 1),
        pricePerShare: rational(20, 1),
      },
    });
    // Lot 2 (short-term): 10 shares @ $30 = $300 basis
    state = applyLedgerCommand(state, {
      type: 'record-investment-trade',
      spec: {
        investmentAccountId: 'A000002',
        securityId: 'E000001',
        brokerageAccountId: 'A000001',
        action: 'buy',
        postDate: '2025-11-10',
        shares: rational(10, 1),
        pricePerShare: rational(30, 1),
      },
    });
    // $800 ROC -> $400 allocated per lot -> Lot 1 excess $200 (LT), Lot 2 excess $100 (ST)
    state = applyLedgerCommand(state, {
      type: 'record-investment-trade',
      spec: {
        investmentAccountId: 'A000002',
        securityId: 'E000001',
        brokerageAccountId: 'A000001',
        action: 'return-of-capital',
        postDate: '2026-02-15',
        dividendCashAmount: rational(800, 1),
      },
    });

    const report = computeInvestmentLots(state, { asOfDate: '2026-04-01' });
    expect(report.realizedGains).toHaveLength(2);
    const lt = report.realizedGains.find((g) => g.term === 'long-term')!;
    const st = report.realizedGains.find((g) => g.term === 'short-term')!;
    expect(lt.acquiredDate).toBe('2024-01-10');
    expect(eqRational(lt.gainLoss, rational(200, 1))).toBe(true);
    expect(st.acquiredDate).toBe('2025-11-10');
    expect(eqRational(st.gainLoss, rational(100, 1))).toBe(true);
  });
});
