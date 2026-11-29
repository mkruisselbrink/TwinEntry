// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  STANDARD_ACCOUNT_IDS,
  applyLedgerCommand,
  computeItemizedTransactionReport,
  computeNetWorthTimeline,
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
    parentId: string,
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
      { groupBy: 'account' },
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

  it('emits both transfer legs under groupBy account, deduplicates tag grand totals, and hides running balance on partial filters', () => {
    let state = buildSampleLedger();
    // Add a second tag and attach both tags to the Groceries transaction
    state = applyLedgerCommand(state, {
      type: 'upsert-tag',
      tag: { id: 'G000002', name: 'Food' },
    });
    const tx2 = state.transactions['T000000000000000002'];
    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        ...tx2,
        splits: tx2.splits.map((s) => ({ ...s, tagIds: ['G000001', 'G000002'] })),
      },
    });

    // All accounts grouped by account: transfer T000000000000000003 should appear in BOTH Checking (-500) and Savings (+500)
    const allByAcct = computeItemizedTransactionReport(state, {}, { groupBy: 'account' });
    expect(allByAcct.showRunningBalance).toBe(true);
    const checkingGroup = allByAcct.groups.find((g) => g.groupKey === 'A000001');
    const savingsGroup = allByAcct.groups.find((g) => g.groupKey === 'A000002');
    expect(checkingGroup?.rows).toHaveLength(3);
    expect(savingsGroup?.rows).toHaveLength(1);
    expect(formatDecimal(savingsGroup!.rows[0].runningBalance!, 2)).toBe('500.00');

    // Partial filter (payee) hides running balance because intermediate rows are omitted
    const filteredByPayee = computeItemizedTransactionReport(
      state,
      { accountIds: ['A000001'], payeeIds: ['P000001'] },
      { groupBy: 'account' },
    );
    expect(filteredByPayee.showRunningBalance).toBe(false);

    // Grouping by tag duplicates the row into both tag groups, but grandTotalBase & totalRowCount must not double-count
    const byTag = computeItemizedTransactionReport(
      state,
      { tagIds: ['G000001', 'G000002'] },
      { groupBy: 'tag' },
    );
    expect(byTag.groups).toHaveLength(2);
    expect(byTag.totalRowCount).toBe(1);
    expect(formatDecimal(byTag.grandTotalBase, 2)).toBe('-85.50');
  });

  it('keeps liabilities signed negative in filtered Net Worth timelines', () => {
    let state = buildSampleLedger();
    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        id: 'A000010',
        name: 'Credit Card',
        type: 'credit-card',
        parentId: STANDARD_ACCOUNT_IDS.liability,
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: false,
      },
    });
    // Charge $300 on credit card
    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000004',
        postDate: '2026-02-20',
        commodity: 'USD',
        splits: [
          {
            accountId: 'A000010',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(-300, 1),
            shares: rational(-300, 1),
          },
          {
            accountId: 'A000003',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(300, 1),
            shares: rational(300, 1),
          },
        ],
      },
    });

    const unfiltered = computeNetWorthTimeline(state, '2026-02-01', '2026-02-28', 'month');
    const filtered = computeNetWorthTimeline(state, '2026-02-01', '2026-02-28', 'month', 1, {
      accountIds: ['A000001', 'A000002', 'A000010'],
    });
    expect(formatDecimal(unfiltered[0].liabilities, 2)).toBe('-300.00');
    expect(formatDecimal(filtered[0].liabilities, 2)).toBe('-300.00');
    expect(formatDecimal(filtered[0].netWorth, 2)).toBe(formatDecimal(unfiltered[0].netWorth, 2));
  });

  it('attributes multi-split categories individually, keeps totalRowCount consistent, and escapes/formats CSV', () => {
    let state = buildSampleLedger();
    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        id: 'A000006',
        name: 'Home Supplies',
        type: 'expense',
        parentId: STANDARD_ACCOUNT_IDS.expense,
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: false,
      },
    });
    // Multi-split transaction: -$100 Checking -> +$70 Groceries, +$30 Home Supplies, formula payee
    state = applyLedgerCommand(state, {
      type: 'upsert-payee',
      payee: { id: 'P000009', name: '=SUM(A1:A2)' },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000009',
        postDate: '2026-02-22',
        commodity: 'USD',
        memo: '+cmd',
        splits: [
          {
            accountId: 'A000001',
            payeeId: 'P000009',
            tagIds: [],
            reconcileState: 'cleared',
            value: rational(-100, 1),
            shares: rational(-100, 1),
          },
          {
            accountId: 'A000003',
            payeeId: 'P000009',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(70, 1),
            shares: rational(70, 1),
          },
          {
            accountId: 'A000006',
            payeeId: 'P000009',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(30, 1),
            shares: rational(30, 1),
          },
        ],
      },
    });

    const byCat = computeItemizedTransactionReport(
      state,
      { dateFrom: '2026-02-22', dateTo: '2026-02-22' },
      { groupBy: 'category' },
    );
    expect(byCat.totalRowCount).toBe(1);
    const groc = byCat.groups.find((g) => g.groupKey === 'A000003');
    const home = byCat.groups.find((g) => g.groupKey === 'A000006');
    expect(formatDecimal(groc!.subtotalBase, 2)).toBe('-70.00');
    expect(formatDecimal(home!.subtotalBase, 2)).toBe('-30.00');

    // totalRowCount matches between groupBy='account' and groupBy='month' (even with transfers)
    const byAcct = computeItemizedTransactionReport(state, {}, { groupBy: 'account' });
    const byMonth = computeItemizedTransactionReport(state, {}, { groupBy: 'month' });
    expect(byAcct.totalRowCount).toBe(byMonth.totalRowCount);

    // CSV escapes formula-prefixed cells and respects 0-decimal commodities like JPY
    const csv = exportItemizedTransactionReportCsv(byCat, state);
    expect(csv).toContain("'=SUM(A1:A2)");
    expect(csv).toContain("'+cmd");

    let jpyState = createEmptyLedgerState('JPY', '2026-01-01');
    jpyState = applyLedgerCommand(jpyState, {
      type: 'upsert-account',
      account: {
        id: 'A000001',
        name: 'Tokyo Cash',
        type: 'cash',
        parentId: STANDARD_ACCOUNT_IDS.asset,
        institutionId: null,
        currencyId: 'JPY',
        closed: false,
        favorite: false,
      },
    });
    jpyState = applyLedgerCommand(jpyState, {
      type: 'upsert-account',
      account: {
        id: 'A000002',
        name: 'Dining',
        type: 'expense',
        parentId: STANDARD_ACCOUNT_IDS.expense,
        institutionId: null,
        currencyId: 'JPY',
        closed: false,
        favorite: false,
      },
    });
    jpyState = applyLedgerCommand(jpyState, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000001',
        postDate: '2026-02-01',
        commodity: 'JPY',
        splits: [
          {
            accountId: 'A000001',
            tagIds: [],
            reconcileState: 'cleared',
            value: rational(-1500, 1),
            shares: rational(-1500, 1),
          },
          {
            accountId: 'A000002',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(1500, 1),
            shares: rational(1500, 1),
          },
        ],
      },
    });
    const jpyReport = computeItemizedTransactionReport(jpyState, {}, { groupBy: 'account' });
    const jpyCsv = exportItemizedTransactionReportCsv(jpyReport, jpyState);
    expect(jpyCsv).toContain(',cleared,-1500,-1500');
  });
});
