// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  STANDARD_ACCOUNT_IDS,
  applyLedgerCommand,
  createEmptyLedgerState,
  normalizeAndApplyLedgerCommand,
  rational,
} from '@twinentry/core';
import { describe, expect, it } from 'vitest';
import {
  resolveDefaultBrokerageAccountId,
  resolveLinkedBrokerageAccountId,
} from './investment-dialog-helpers.js';

describe('investment brokerage account resolution', () => {
  it('resolves KMyMoney "<Name> (Brokerage)" accounts even without kmm-brokerage-account KVP', () => {
    let state = createEmptyLedgerState('USD', '2026-01-01');

    const addAcct = (acct: {
      name: string;
      type: 'checking' | 'investment' | 'stock';
      parentId: string;
      currencyId?: string;
      institutionId?: string | null;
      brokerageAccountId?: string;
    }) => {
      const res = normalizeAndApplyLedgerCommand(state, {
        type: 'upsert-account',
        account: {
          name: acct.name,
          type: acct.type,
          parentId: acct.parentId,
          institutionId: acct.institutionId ?? null,
          currencyId: acct.currencyId ?? 'USD',
          brokerageAccountId: acct.brokerageAccountId,
          closed: false,
          favorite: false,
        },
      });
      state = res.state;
      return res.createdIds.accountId!;
    };

    // Unrelated checking account listed first
    addAcct({ name: 'Personal Checking', type: 'checking', parentId: STANDARD_ACCOUNT_IDS.asset });
    const fidelityInv = addAcct({
      name: 'Fidelity IRA',
      type: 'investment',
      parentId: STANDARD_ACCOUNT_IDS.asset,
    });
    const fidelityBrok = addAcct({
      name: 'Fidelity IRA (Brokerage)',
      type: 'checking',
      parentId: STANDARD_ACCOUNT_IDS.asset,
    });

    expect(resolveLinkedBrokerageAccountId(state, fidelityInv)).toBe(fidelityBrok);
    expect(resolveDefaultBrokerageAccountId(state, fidelityInv)).toBe(fidelityBrok);
  });

  it('falls back to the settlement account used in the most recent trade for that portfolio', () => {
    let state = createEmptyLedgerState('USD', '2026-01-01');

    const secRes = normalizeAndApplyLedgerCommand(state, {
      type: 'upsert-security',
      security: {
        name: 'Index ETF',
        symbol: 'IDX',
        type: 'stock',
        tradingCurrency: 'USD',
        smallestAccountFraction: 10000,
        pricePrecision: 4,
      },
    });
    state = secRes.state;
    const secId = secRes.createdIds.securityId!;

    const addAcct = (
      name: string,
      type: 'checking' | 'investment' | 'stock',
      parentId: string,
      currencyId = 'USD',
    ) => {
      const res = normalizeAndApplyLedgerCommand(state, {
        type: 'upsert-account',
        account: {
          name,
          type,
          parentId,
          institutionId: null,
          currencyId,
          closed: false,
          favorite: false,
        },
      });
      state = res.state;
      return res.createdIds.accountId!;
    };

    addAcct('Primary Checking', 'checking', STANDARD_ACCOUNT_IDS.asset);
    const customCash = addAcct('Schwab Sweep Cash', 'checking', STANDARD_ACCOUNT_IDS.asset);
    const schwabInv = addAcct('Schwab Taxable', 'investment', STANDARD_ACCOUNT_IDS.asset);
    const stockSub = addAcct('IDX', 'stock', schwabInv, secId);

    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        postDate: '2026-02-01',
        commodity: 'USD',
        splits: [
          {
            accountId: stockSub,
            action: 'buy-shares',
            value: rational(1000n, 1n),
            shares: rational(10n, 1n),
            reconcileState: 'not-reconciled',
            tagIds: [],
          },
          {
            accountId: customCash,
            value: rational(-1000n, 1n),
            shares: rational(-1000n, 1n),
            reconcileState: 'not-reconciled',
            tagIds: [],
          },
        ],
      },
    });

    // No explicit link or "(Brokerage)" name, so KPI linked brokerage is empty,
    // while Trade dialog defaults to the sweep cash account from the last trade.
    expect(resolveLinkedBrokerageAccountId(state, schwabInv)).toBe('');
    expect(resolveDefaultBrokerageAccountId(state, schwabInv, secId)).toBe(customCash);
  });
});
