// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  STANDARD_ACCOUNT_IDS,
  addRational,
  applyLedgerCommand,
  computeReconciliationReport,
  createEmptyLedgerState,
  rational,
} from './index.js';

describe('computeReconciliationReport', () => {
  it('reconstructs historical statements accurately even after later statements clear prior outstanding checks, and detects post-reconciliation edits', () => {
    let state = createEmptyLedgerState('USD', '2026-01-01');
    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        id: 'A000001',
        name: 'Operating Checking',
        type: 'checking',
        parentId: STANDARD_ACCOUNT_IDS.asset,
        institutionId: null,
        currencyId: 'USD',
        number: '11694',
        closed: false,
        favorite: true,
      },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        id: 'A000002',
        name: 'Donations',
        type: 'income',
        parentId: STANDARD_ACCOUNT_IDS.income,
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
        name: 'Program Supplies',
        type: 'expense',
        parentId: STANDARD_ACCOUNT_IDS.expense,
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: false,
      },
    });

    // T1 (2026-03-05): +$5,000 deposit (clears in March)
    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000001',
        postDate: '2026-03-05',
        commodity: 'USD',
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            tagIds: [],
            reconcileState: 'cleared',
            value: rational(5000, 1),
            shares: rational(5000, 1),
          },
          {
            id: 'S0002',
            accountId: 'A000002',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(-5000, 1),
            shares: rational(-5000, 1),
          },
        ],
      },
    });

    // T2 (2026-03-18): -$400 check #101 (clears in March)
    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000002',
        postDate: '2026-03-18',
        commodity: 'USD',
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            number: '101',
            tagIds: [],
            reconcileState: 'cleared',
            value: rational(-400, 1),
            shares: rational(-400, 1),
          },
          {
            id: 'S0002',
            accountId: 'A000003',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(400, 1),
            shares: rational(400, 1),
          },
        ],
      },
    });

    // T3 (2026-03-25): -$150 check #102 (written in March, does NOT clear until April!)
    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000003',
        postDate: '2026-03-25',
        commodity: 'USD',
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            number: '102',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(-150, 1),
            shares: rational(-150, 1),
          },
          {
            id: 'S0002',
            accountId: 'A000003',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(150, 1),
            shares: rational(150, 1),
          },
        ],
      },
    });

    // Reconcile March (2026-03-31) at $4,600.00
    state = applyLedgerCommand(state, {
      type: 'finish-reconciliation',
      accountId: 'A000001',
      statementDate: '2026-03-31',
      endingBalance: rational(4600, 1),
    });

    // In April: Check #102 finally clears, plus T4 (+$1,200 deposit clears) -> Reconcile 2026-04-30 at $5,650.00
    state = applyLedgerCommand(state, {
      type: 'set-split-reconcile-state',
      transactionId: 'T000000000000000003',
      splitId: 'S0001',
      reconcileState: 'cleared',
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000004',
        postDate: '2026-04-12',
        commodity: 'USD',
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            tagIds: [],
            reconcileState: 'cleared',
            value: rational(1200, 1),
            shares: rational(1200, 1),
          },
          {
            id: 'S0002',
            accountId: 'A000002',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(-1200, 1),
            shares: rational(-1200, 1),
          },
        ],
      },
    });
    state = applyLedgerCommand(state, {
      type: 'finish-reconciliation',
      accountId: 'A000001',
      statementDate: '2026-04-30',
      endingBalance: rational(5650, 1),
    });

    // Inspect March (2026-03-31) report AFTER April is already reconciled!
    const marchReport = computeReconciliationReport(state, 'A000001', '2026-03-31')!;
    expect(marchReport).not.toBeNull();
    expect(marchReport.statementBeginningBalance).toEqual(rational(0, 1));
    expect(marchReport.statementEndingBalance).toEqual(rational(4600, 1));
    expect(marchReport.totalClearedDeposits).toEqual(rational(5000, 1));
    expect(marchReport.totalClearedDisbursements).toEqual(rational(-400, 1));
    expect(marchReport.computedClearedBalance).toEqual(rational(4600, 1));
    expect(marchReport.discrepancy.num).toBe(0n);

    // Check #102 (-$150) is STILL shown as uncleared as of 2026-03-31, annotated with laterReconciledDate = 2026-04-30!
    expect(marchReport.unclearedDisbursements).toHaveLength(1);
    expect(marchReport.unclearedDisbursements[0].number).toBe('102');
    expect(marchReport.unclearedDisbursements[0].laterReconciledDate).toBe('2026-04-30');
    expect(marchReport.totalUncleared).toEqual(rational(-150, 1));
    expect(marchReport.registerEndingBalance).toEqual(rational(4450, 1));
    expect(addRational(marchReport.computedClearedBalance, marchReport.totalUncleared)).toEqual(
      marchReport.registerEndingBalance,
    );

    // Inspect April (2026-04-30) report: starts at $4,600, clears Check #102 (-$150) + $1,200 deposit = $5,650
    const aprilReport = computeReconciliationReport(state, 'A000001', '2026-04-30')!;
    expect(aprilReport.previousStatementDate).toBe('2026-03-31');
    expect(aprilReport.statementBeginningBalance).toEqual(rational(4600, 1));
    expect(aprilReport.totalClearedDisbursements).toEqual(rational(-150, 1));
    expect(aprilReport.totalClearedDeposits).toEqual(rational(1200, 1));
    expect(aprilReport.computedClearedBalance).toEqual(rational(5650, 1));
    expect(aprilReport.discrepancy.num).toBe(0n);

    // Force-editing T2 from -$400 to -$425 surfaces a +$25 discrepancy on March's report
    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        ...state.transactions['T000000000000000002'],
        splits: [
          {
            ...state.transactions['T000000000000000002'].splits[0],
            value: rational(-425, 1),
            shares: rational(-425, 1),
          },
          {
            ...state.transactions['T000000000000000002'].splits[1],
            value: rational(425, 1),
            shares: rational(425, 1),
          },
        ],
      },
    });
    const editedMarch = computeReconciliationReport(state, 'A000001', '2026-03-31')!;
    expect(editedMarch.computedClearedBalance).toEqual(rational(4575, 1));
    expect(editedMarch.discrepancy).toEqual(rational(25, 1));
  });
});
