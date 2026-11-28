// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  STANDARD_ACCOUNT_IDS,
  applyLedgerCommand,
  computeItemizedTransactionReport,
  createEmptyLedgerState,
  exportItemizedTransactionReportCsv,
  formatDecimal,
  isEmptyTransactionFilter,
  parseRational,
  queryFilteredTransactions,
  rational,
} from './index.js';

function buildSampleLedger() {
  let state = createEmptyLedgerState('USD', '2026-01-01');
  const addAccount = (
    id: string,
    name: string,
    type: 'checking' | 'savings' | 'expense' | 'income',
    parentId: string
  ) => {
    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        id,
        name,
        type,
        parentId,
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: false,
      },
    });
  };

  addAccount('A000001', 'Checking', 'checking', STANDARD_ACCOUNT_IDS.asset);
  addAccount('A000002', 'Savings', 'savings', STANDARD_ACCOUNT_IDS.asset);
  addAccount('A000003', 'Groceries', 'expense', STANDARD_ACCOUNT_IDS.expense);
  addAccount('A000004', 'Salary', 'income', STANDARD_ACCOUNT_IDS.income);

  state = applyLedgerCommand(state, {
    type: 'upsert-payee',
    payee: { id: 'P000001', name: 'Ballard Market' },
  });
  state = applyLedgerCommand(state, {
    type: 'upsert-payee',
    payee: { id: 'P000002', name: 'Acme Corp' },
  });
  state = applyLedgerCommand(state, {
    type: 'upsert-tag',
    tag: { id: 'G000001', name: 'Household' },
  });

  // 1. Salary deposit +$2000 on 2026-01-05 (Reconciled)
  state = applyLedgerCommand(state, {
    type: 'upsert-transaction',
    transaction: {
      id: 'T000000000000000001',
      postDate: '2026-01-05',
      commodity: 'USD',
      splits: [
        {
          accountId: 'A000001',
          payeeId: 'P000002',
          tagIds: [],
          reconcileState: 'reconciled',
          value: rational(2000, 1),
          shares: rational(2000, 1),
          memo: 'Jan paycheck',
        },
        {
          accountId: 'A000004',
          payeeId: 'P000002',
          tagIds: [],
          reconcileState: 'not-reconciled',
          value: rational(-2000, 1),
          shares: rational(-2000, 1),
        },
      ],
    },
  });

  // 2. Groceries -$85.50 on 2026-02-10 (Cleared, Household tag)
  state = applyLedgerCommand(state, {
    type: 'upsert-transaction',
    transaction: {
      id: 'T000000000000000002',
      postDate: '2026-02-10',
      commodity: 'USD',
      splits: [
        {
          accountId: 'A000001',
          payeeId: 'P000001',
          tagIds: ['G000001'],
          reconcileState: 'cleared',
          value: parseRational('-85.50'),
          shares: parseRational('-85.50'),
          memo: 'Weekly produce #42',
        },
        {
          accountId: 'A000003',
          payeeId: 'P000001',
          tagIds: ['G000001'],
          reconcileState: 'not-reconciled',
          value: parseRational('85.50'),
          shares: parseRational('85.50'),
        },
      ],
    },
  });

  // 3. Transfer Checking -> Savings $500 on 2026-02-15 (Not reconciled, no payee)
  state = applyLedgerCommand(state, {
    type: 'upsert-transaction',
    transaction: {
      id: 'T000000000000000003',
      postDate: '2026-02-15',
      commodity: 'USD',
      splits: [
        {
          accountId: 'A000001',
          tagIds: [],
          reconcileState: 'not-reconciled',
          value: rational(-500, 1),
          shares: rational(-500, 1),
          memo: 'Monthly savings transfer',
        },
        {
          accountId: 'A000002',
          tagIds: [],
          reconcileState: 'not-reconciled',
          value: rational(500, 1),
          shares: rational(500, 1),
        },
      ],
    },
  });

  return state;
}

describe('TransactionFilterSpec & Itemized Transaction Report', () => {
  it('filters transactions across text/regex, date, amount, account, category, payee, tag, state, and type', () => {
    const state = buildSampleLedger();
    expect(isEmptyTransactionFilter({})).toBe(true);
    expect(queryFilteredTransactions(state)).toHaveLength(3);

    // Regex text filter
    const regexHits = queryFilteredTransactions(state, {
      text: '#\\d+',
      textRegex: true,
    });
    expect(regexHits.map((h) => h.transactionId)).toEqual(['T000000000000000002']);

    // Inverted text filter
    const invertedHits = queryFilteredTransactions(state, {
      text: 'paycheck',
      textInvert: true,
    });
    expect(invertedHits).toHaveLength(2);

    // Amount range filter
    const amountHits = queryFilteredTransactions(state, {
      minAmount: rational(100, 1),
      maxAmount: rational(1000, 1),
    });
    expect(amountHits.map((h) => h.transactionId)).toEqual(['T000000000000000003']);

    // Transaction type = transfer + includeNoPayee
    const transferHits = queryFilteredTransactions(state, {
      transactionTypes: ['transfer'],
      includeNoPayee: true,
    });
    expect(transferHits.map((h) => h.transactionId)).toEqual(['T000000000000000003']);

    // Tag + reconcile state filter
    const tagHits = queryFilteredTransactions(state, {
      tagIds: ['G000001'],
      reconcileStates: ['cleared'],
    });
    expect(tagHits.map((h) => h.transactionId)).toEqual(['T000000000000000002']);
  });

  it('computes itemized transaction reports with per-group subtotals, automatic running balance, and CSV export', () => {
    const state = buildSampleLedger();

    // Grouped by account with dateFrom -> includes prior opening balance ($2000) in running balance!
    const byAcct = computeItemizedTransactionReport(
      state,
      { dateFrom: '2026-02-01', accountIds: ['A000001'] },
      { groupBy: 'account' }
    );
    expect(byAcct.showRunningBalance).toBe(true);
    expect(byAcct.groups).toHaveLength(1);
    expect(byAcct.groups[0].rows).toHaveLength(2);
    // $2000.00 - $85.50 = $1914.50, then - $500.00 = $1414.50
    expect(formatDecimal(byAcct.groups[0].rows[0].runningBalance!, 2)).toBe('1,914.50');
    expect(formatDecimal(byAcct.groups[0].rows[1].runningBalance!, 2)).toBe('1,414.50');
    expect(formatDecimal(byAcct.grandTotalBase, 2)).toBe('-585.50');

    // Grouped by payee across all accounts -> no running balance
    const byPayee = computeItemizedTransactionReport(state, {}, { groupBy: 'payee' });
    expect(byPayee.showRunningBalance).toBe(false);
    expect(byPayee.groups.map((g) => g.groupLabel)).toEqual([
      '(No Payee)',
      'Acme Corp',
      'Ballard Market',
    ]);

    const csv = exportItemizedTransactionReportCsv(byAcct);
    expect(csv).toContain('Running Balance');
    expect(csv).toContain('Ballard Market');
    expect(csv).toContain('1914.50');
  });
});
