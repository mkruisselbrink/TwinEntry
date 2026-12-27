// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  STANDARD_ACCOUNT_IDS,
  applyLedgerCommand,
  buildDepositSlipCommands,
  checkLedgerConsistency,
  computeAccountBalances,
  computeAccountRegisterRows,
  createEmptyLedgerState,
  eqRational,
  isDepositEligibleAccountType,
  parseRational,
  rational,
  type LedgerState,
} from './index.js';

function createDepositSlipTestState(): LedgerState {
  let s = createEmptyLedgerState('USD', '2026-01-01');
  const accounts = [
    {
      id: 'A000001',
      name: 'Business Checking',
      type: 'checking' as const,
      parentId: STANDARD_ACCOUNT_IDS.asset,
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: true,
    },
    {
      id: 'A000002',
      name: 'Savings',
      type: 'savings' as const,
      parentId: STANDARD_ACCOUNT_IDS.asset,
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
    {
      id: 'A000003',
      name: 'Closed Checking',
      type: 'checking' as const,
      parentId: STANDARD_ACCOUNT_IDS.asset,
      institutionId: null,
      currencyId: 'USD',
      closed: true,
      favorite: false,
    },
    {
      id: 'A000010',
      name: 'Consulting Income',
      type: 'income' as const,
      parentId: STANDARD_ACCOUNT_IDS.income,
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
    {
      id: 'A000011',
      name: 'Rental Income',
      type: 'income' as const,
      parentId: STANDARD_ACCOUNT_IDS.income,
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
    {
      id: 'A000012',
      name: 'Euro Royalties',
      type: 'income' as const,
      parentId: STANDARD_ACCOUNT_IDS.income,
      institutionId: null,
      currencyId: 'EUR',
      closed: false,
      favorite: false,
    },
    {
      id: 'A000020',
      name: 'Brokerage',
      type: 'investment' as const,
      parentId: STANDARD_ACCOUNT_IDS.asset,
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
    {
      id: 'A000030',
      name: 'Car Loan',
      type: 'loan' as const,
      parentId: STANDARD_ACCOUNT_IDS.liability,
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
    {
      id: 'A000031',
      name: 'Personal Loan Receivable',
      type: 'asset-loan' as const,
      parentId: STANDARD_ACCOUNT_IDS.asset,
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
  ];
  for (const account of accounts) {
    s = applyLedgerCommand(s, { type: 'upsert-account', account });
  }
  s = applyLedgerCommand(s, {
    type: 'upsert-security',
    security: {
      id: 'E000001',
      name: 'Acme ETF',
      symbol: 'ACME',
      type: 'stock',
      tradingCurrency: 'USD',
      smallestAccountFraction: 10000,
      pricePrecision: 4,
    },
  });
  s = applyLedgerCommand(s, {
    type: 'upsert-account',
    account: {
      id: 'A000021',
      name: 'Acme ETF',
      type: 'stock',
      parentId: 'A000020',
      institutionId: null,
      currencyId: 'E000001',
      closed: false,
      favorite: false,
    },
  });
  s = applyLedgerCommand(s, {
    type: 'upsert-payee',
    payee: { id: 'P000001', name: 'Existing Client' },
  });
  s = applyLedgerCommand(s, {
    type: 'upsert-price',
    price: {
      fromId: 'USD',
      toId: 'EUR',
      date: '2026-04-01',
      rate: rational(9, 10),
      source: 'ECB',
    },
  });
  return s;
}

describe('M3.2 batch deposit slips', () => {
  it('builds a balanced multi-check deposit with case-insensitive newPayeeName deduplication and existing payee reuse', () => {
    const s = createDepositSlipTestState();
    const cmds = buildDepositSlipCommands(s, {
      depositAccountId: 'A000001',
      postDate: '2026-04-15',
      slipNumber: 'DEP-204',
      memo: 'Friday bank deposit',
      lines: [
        {
          payeeId: 'P000001',
          number: '1101',
          categoryId: 'A000010',
          memo: 'Invoice #44',
          amount: parseRational('500.00'),
        },
        {
          newPayeeName: '  Tenant Alpha  ',
          number: '882',
          categoryId: 'A000011',
          memo: 'April rent',
          amount: parseRational('1250.25'),
        },
        {
          newPayeeName: 'tenant alpha',
          number: '883',
          categoryId: 'A000011',
          memo: 'Parking fee',
          amount: parseRational('75.00'),
        },
        {
          newPayeeName: 'existing client',
          number: '1102',
          categoryId: 'A000002',
          memo: 'Reimbursement transfer',
          amount: parseRational('100.00'),
        },
      ],
    });

    // Only 1 new payee ('Tenant Alpha') should be allocated; 'existing client' reuses P000001
    expect(cmds).toHaveLength(2);
    expect(cmds[0].type).toBe('upsert-payee');
    expect(cmds[1].type).toBe('upsert-transaction');

    const after = applyLedgerCommand(s, { type: 'batch', commands: cmds });
    expect(Object.keys(after.payees)).toHaveLength(2);
    const newPayee = Object.values(after.payees).find((p) => p.name === 'Tenant Alpha');
    expect(newPayee).toBeDefined();

    const tx = Object.values(after.transactions)[0]!;
    expect(tx.postDate).toBe('2026-04-15');
    expect(tx.memo).toBe('Friday bank deposit');
    expect(tx.splits).toHaveLength(5);

    // Primary deposit split
    expect(tx.splits[0].accountId).toBe('A000001');
    expect(tx.splits[0].action).toBe('deposit');
    expect(tx.splits[0].number).toBe('DEP-204');
    expect(eqRational(tx.splits[0].value, parseRational('1925.25'))).toBe(true);
    expect(eqRational(tx.splits[0].shares, parseRational('1925.25'))).toBe(true);

    // Counter splits preserve payeeId, number, memo, and transfer action
    expect(tx.splits[1].payeeId).toBe('P000001');
    expect(tx.splits[1].number).toBe('1101');
    expect(tx.splits[1].memo).toBe('Invoice #44');
    expect(eqRational(tx.splits[1].value, parseRational('-500.00'))).toBe(true);

    expect(tx.splits[2].payeeId).toBe(newPayee!.id);
    expect(tx.splits[3].payeeId).toBe(newPayee!.id);
    expect(tx.splits[4].payeeId).toBe('P000001');
    expect(tx.splits[4].action).toBe('transfer');

    const balances = computeAccountBalances(after, '2026-04-30');
    expect(eqRational(balances.byAccount['A000001'].nativeTotal, parseRational('1925.25'))).toBe(
      true,
    );
    expect(eqRational(balances.byAccount['A000002'].nativeTotal, parseRational('-100.00'))).toBe(
      true,
    );

    const rows = computeAccountRegisterRows(after, 'A000001');
    expect(rows).toHaveLength(1);
    expect(rows[0].isMultiSplit).toBe(true);
    expect(rows[0].action).toBe('deposit');
    expect(checkLedgerConsistency(after, { asOfDate: '2026-04-30' }).errorCount).toBe(0);
  });

  it('converts foreign-currency counter categories via findExchangeRate and rejects missing FX rates', () => {
    const s = createDepositSlipTestState();
    const cmds = buildDepositSlipCommands(s, {
      depositAccountId: 'A000001',
      postDate: '2026-04-10',
      lines: [
        {
          categoryId: 'A000012',
          memo: 'EU publisher check',
          amount: parseRational('100.00'),
        },
      ],
    });

    const after = applyLedgerCommand(s, { type: 'batch', commands: cmds });
    const tx = Object.values(after.transactions)[0]!;
    expect(eqRational(tx.splits[0].value, parseRational('100.00'))).toBe(true);
    expect(eqRational(tx.splits[1].value, parseRational('-100.00'))).toBe(true);
    expect(eqRational(tx.splits[1].shares, parseRational('-90.00'))).toBe(true);
    expect(eqRational(tx.splits[1].price!, rational(10, 9))).toBe(true);

    // Date prior to any known FX rate must fail cleanly
    expect(() =>
      buildDepositSlipCommands(s, {
        depositAccountId: 'A000001',
        postDate: '2026-03-15',
        lines: [{ categoryId: 'A000012', amount: parseRational('100.00') }],
      }),
    ).toThrow(/exchange rate/i);
  });

  it('validates deposit account eligibility, open status, line amounts, and counter accounts', () => {
    const s = createDepositSlipTestState();

    expect(isDepositEligibleAccountType('checking')).toBe(true);
    expect(isDepositEligibleAccountType('savings')).toBe(true);
    expect(isDepositEligibleAccountType('cash')).toBe(true);
    expect(isDepositEligibleAccountType('expense')).toBe(false);
    expect(isDepositEligibleAccountType('income')).toBe(false);
    expect(isDepositEligibleAccountType('investment')).toBe(false);
    expect(isDepositEligibleAccountType('stock')).toBe(false);
    expect(isDepositEligibleAccountType('loan')).toBe(false);
    expect(isDepositEligibleAccountType('asset-loan')).toBe(false);

    // Invalid date
    expect(() =>
      buildDepositSlipCommands(s, {
        depositAccountId: 'A000001',
        postDate: '2026-02-30',
        lines: [{ categoryId: 'A000010', amount: parseRational('10.00') }],
      }),
    ).toThrow(/valid YYYY-MM-DD/i);

    // Closed / ineligible deposit account
    expect(() =>
      buildDepositSlipCommands(s, {
        depositAccountId: 'A000003',
        postDate: '2026-04-10',
        lines: [{ categoryId: 'A000010', amount: parseRational('10.00') }],
      }),
    ).toThrow(/closed/i);

    for (const badId of ['A000010', 'A000020', 'A000021', 'A000030', 'A000031']) {
      expect(() =>
        buildDepositSlipCommands(s, {
          depositAccountId: badId,
          postDate: '2026-04-10',
          lines: [{ categoryId: 'A000011', amount: parseRational('10.00') }],
        }),
      ).toThrow(/not eligible/i);
    }

    // Empty lines
    expect(() =>
      buildDepositSlipCommands(s, {
        depositAccountId: 'A000001',
        postDate: '2026-04-10',
        lines: [],
      }),
    ).toThrow(/at least one/i);

    // Zero or negative line amount
    expect(() =>
      buildDepositSlipCommands(s, {
        depositAccountId: 'A000001',
        postDate: '2026-04-10',
        lines: [{ categoryId: 'A000010', amount: parseRational('0.00') }],
      }),
    ).toThrow(/greater than zero/i);
    expect(() =>
      buildDepositSlipCommands(s, {
        depositAccountId: 'A000001',
        postDate: '2026-04-10',
        lines: [{ categoryId: 'A000010', amount: parseRational('-5.00') }],
      }),
    ).toThrow(/greater than zero/i);

    // Counter account same as deposit account / closed / investment / stock
    expect(() =>
      buildDepositSlipCommands(s, {
        depositAccountId: 'A000001',
        postDate: '2026-04-10',
        lines: [{ categoryId: 'A000001', amount: parseRational('10.00') }],
      }),
    ).toThrow(/cannot be the deposit account/i);

    for (const badCounter of ['A000003', 'A000020', 'A000021', STANDARD_ACCOUNT_IDS.expense]) {
      expect(() =>
        buildDepositSlipCommands(s, {
          depositAccountId: 'A000001',
          postDate: '2026-04-10',
          lines: [{ categoryId: badCounter, amount: parseRational('10.00') }],
        }),
      ).toThrow(/open, non-investment/i);
    }

    // Non-existent payeeId
    expect(() =>
      buildDepositSlipCommands(s, {
        depositAccountId: 'A000001',
        postDate: '2026-04-10',
        lines: [{ payeeId: 'P999', categoryId: 'A000010', amount: parseRational('10.00') }],
      }),
    ).toThrow(/does not exist/i);
  });
});
