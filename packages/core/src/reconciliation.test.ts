// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  STANDARD_ACCOUNT_IDS,
  applyLedgerCommand,
  computeAccountReconciliationEntries,
  computeAccountRegisterRows,
  createEmptyLedgerState,
  detectReconciledSplitImpact,
  interleaveInProgressReconciliationDivider,
  interleaveReconciliationDividers,
  isRegisterReconciliationDivider,
  predictNextStatementDate,
  rational,
} from './index.js';

describe('reconciliation history, dividers, and reconciled-split impact checks', () => {
  it('computes statement entries, detects reconciled-split edits, and interleaves statement dividers', () => {
    let state = createEmptyLedgerState('USD');
    state = applyLedgerCommand(state, {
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
    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        id: 'A000005',
        name: 'Groceries',
        type: 'expense',
        parentId: STANDARD_ACCOUNT_IDS.expense,
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: false,
      },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000001',
        postDate: '2026-03-10',
        commodity: 'USD',
        splits: [
          {
            id: 'S0001',
            accountId: 'A000001',
            tagIds: [],
            reconcileState: 'cleared',
            value: rational(-100, 1),
            shares: rational(-100, 1),
          },
          {
            id: 'S0002',
            accountId: 'A000005',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(100, 1),
            shares: rational(100, 1),
          },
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
    expect(isRegisterReconciliationDivider(display[1])).toBe(true);
  });

  it('predicts next statement date across month-end, mid-month/clamped cycles, quarterly/annual cadences, and never-reconciled accounts', () => {
    const base = createEmptyLedgerState('USD');
    const withAcct = (
      lastReconciledDate?: string,
      reconciliationHistory?: Record<string, ReturnType<typeof rational>>,
    ) =>
      applyLedgerCommand(base, {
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
          lastReconciledDate,
          reconciliationHistory,
        },
      });

    // 1. Never reconciled -> falls back to referenceDate
    expect(predictNextStatementDate(withAcct(), 'A000001', '2026-04-15')).toBe('2026-04-15');

    // 2. Single month-end statement (31-day, non-leap Feb, leap Feb) -> next month-end
    expect(predictNextStatementDate(withAcct('2026-03-31'), 'A000001', '2026-04-15')).toBe(
      '2026-04-30',
    );
    expect(predictNextStatementDate(withAcct('2026-02-28'), 'A000001', '2026-03-05')).toBe(
      '2026-03-31',
    );
    expect(predictNextStatementDate(withAcct('2024-02-29'), 'A000001', '2024-03-05')).toBe(
      '2024-03-31',
    );

    // 3. Consecutive month-end statements (Jan 31 -> Feb 28) -> Mar 31
    expect(
      predictNextStatementDate(
        withAcct('2026-02-28', {
          '2026-01-31': rational(1000, 1),
          '2026-02-28': rational(1200, 1),
        }),
        'A000001',
        '2026-03-05',
      ),
    ).toBe('2026-03-31');

    // 4. Fixed 28th cycle day (Jan 28 -> Feb 28) -> Mar 28 (not Mar 31)
    expect(
      predictNextStatementDate(
        withAcct('2026-02-28', {
          '2026-01-28': rational(1000, 1),
          '2026-02-28': rational(1200, 1),
        }),
        'A000001',
        '2026-03-05',
      ),
    ).toBe('2026-03-28');

    // 5. Fixed 30th cycle day clamped in February (Jan 30 -> Feb 28) -> snaps back to Mar 30, and Mar 30 -> Apr 30 -> May 30
    expect(
      predictNextStatementDate(
        withAcct('2026-02-28', {
          '2026-01-30': rational(1000, 1),
          '2026-02-28': rational(1200, 1),
        }),
        'A000001',
        '2026-03-05',
      ),
    ).toBe('2026-03-30');
    expect(
      predictNextStatementDate(
        withAcct('2026-04-30', {
          '2026-03-30': rational(1000, 1),
          '2026-04-30': rational(1200, 1),
        }),
        'A000001',
        '2026-05-05',
      ),
    ).toBe('2026-05-30');

    // 6. Mid-month credit card closing date (Mar 18) -> Apr 18
    expect(predictNextStatementDate(withAcct('2026-03-18'), 'A000001', '2026-04-20')).toBe(
      '2026-04-18',
    );

    // 7. Quarterly statement cadence (Dec 31 -> Mar 31) -> Jun 30
    expect(
      predictNextStatementDate(
        withAcct('2026-03-31', {
          '2025-12-31': rational(5000, 1),
          '2026-03-31': rational(5500, 1),
        }),
        'A000001',
        '2026-07-02',
      ),
    ).toBe('2026-06-30');

    // 8. Annual statement cadence (2024-12-31 -> 2025-12-31) -> 2026-12-31
    expect(
      predictNextStatementDate(
        withAcct('2025-12-31', {
          '2024-12-31': rational(5000, 1),
          '2025-12-31': rational(5500, 1),
        }),
        'A000001',
        '2027-01-04',
      ),
    ).toBe('2026-12-31');

    // 9. Irregular multi-month catch-up gap (Oct 31 -> Mar 31) -> defaults safely to next month Apr 30
    expect(
      predictNextStatementDate(
        withAcct('2026-03-31', {
          '2025-10-31': rational(5000, 1),
          '2026-03-31': rational(5500, 1),
        }),
        'A000001',
        '2026-11-29',
      ),
    ).toBe('2026-04-30');
  });

  it('interleaves an in-progress reconciliation cutoff bar at statementDate alongside post-statement rows', () => {
    let state = createEmptyLedgerState('USD');
    state = applyLedgerCommand(state, {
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
    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        id: 'A000005',
        name: 'Groceries',
        type: 'expense',
        parentId: STANDARD_ACCOUNT_IDS.expense,
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: false,
      },
    });
    for (const [id, postDate, amt, rec] of [
      ['T000000000000000001', '2026-04-10', -40, 'cleared'],
      ['T000000000000000002', '2026-04-30', -60, 'not-reconciled'],
      ['T000000000000000003', '2026-05-03', -25, 'not-reconciled'],
    ] as const) {
      state = applyLedgerCommand(state, {
        type: 'upsert-transaction',
        transaction: {
          id,
          postDate,
          commodity: 'USD',
          splits: [
            {
              accountId: 'A000001',
              tagIds: [],
              reconcileState: rec,
              value: rational(amt, 1),
              shares: rational(amt, 1),
            },
            {
              accountId: 'A000005',
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: rational(-amt, 1),
              shares: rational(-amt, 1),
            },
          ],
        },
      });
    }

    const rows = computeAccountRegisterRows(state, 'A000001');
    const items = interleaveInProgressReconciliationDivider(rows, {
      statementDate: '2026-04-30',
      endingBalance: rational(-100, 1),
      clearedBalance: rational(-40, 1),
    });

    expect(items).toHaveLength(4);
    expect(isRegisterReconciliationDivider(items[2])).toBe(true);
    if (isRegisterReconciliationDivider(items[2])) {
      expect(items[2].key).toBe('rec-div:in-progress');
      expect(items[2].status).toBe('in-progress');
      expect(items[2].statementDate).toBe('2026-04-30');
      expect(items[2].clearedBalance).toEqual(rational(-40, 1));
    }
    // When all visible rows are after statementDate, divider sits at index 0
    const beforeAll = interleaveInProgressReconciliationDivider(rows.slice(2), {
      statementDate: '2026-04-30',
      endingBalance: rational(-100, 1),
      clearedBalance: rational(-40, 1),
    });
    expect(isRegisterReconciliationDivider(beforeAll[0])).toBe(true);

    // Overdue unentered scheduled preview rows at the bottom remain AFTER the in-progress cutoff bar
    const withOverdueSched = interleaveInProgressReconciliationDivider(
      [
        rows[0],
        {
          kind: 'scheduled-due',
          key: 'sched-due:SCH001',
          scheduleId: 'SCH001',
          name: 'Rent',
          rawDueDate: '2026-04-15',
          adjustedDueDate: '2026-04-15',
          isOverdue: true,
          overdueCount: 1,
          daysFromReference: -5,
          fixed: true,
          payeeName: 'Landlord',
          counterAccountLabel: 'Rent',
          memo: '',
          amount: rational(-1500, 1),
          projectedBalance: rational(-1540, 1),
        },
      ],
      {
        statementDate: '2026-04-30',
        endingBalance: rational(-100, 1),
        clearedBalance: rational(-40, 1),
      },
    );
    expect(isRegisterReconciliationDivider(withOverdueSched[1])).toBe(true);

    // Legacy inferred statement dividers exclude checks dated <= stmtDate that cleared on a later statement
    let legacyState = createEmptyLedgerState('USD');
    legacyState = applyLedgerCommand(legacyState, {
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
        lastReconciledDate: '2026-04-30',
      },
    });
    legacyState = applyLedgerCommand(legacyState, {
      type: 'upsert-account',
      account: {
        id: 'A000005',
        name: 'Groceries',
        type: 'expense',
        parentId: STANDARD_ACCOUNT_IDS.expense,
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: false,
      },
    });
    for (const [id, postDate, recDate, amt] of [
      ['T1', '2026-03-15', '2026-03-31', -100],
      ['T2', '2026-03-29', '2026-04-30', -60],
    ] as const) {
      legacyState = applyLedgerCommand(legacyState, {
        type: 'upsert-transaction',
        transaction: {
          id,
          postDate,
          commodity: 'USD',
          splits: [
            {
              accountId: 'A000001',
              tagIds: [],
              reconcileState: 'reconciled',
              reconcileDate: recDate,
              value: rational(amt, 1),
              shares: rational(amt, 1),
            },
            {
              accountId: 'A000005',
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: rational(-amt, 1),
              shares: rational(-amt, 1),
            },
          ],
        },
      });
    }
    const legacyDivs = interleaveReconciliationDividers(
      legacyState,
      legacyState.accounts['A000001'],
      computeAccountRegisterRows(legacyState, 'A000001'),
    ).filter(isRegisterReconciliationDivider);
    expect(legacyDivs).toHaveLength(2);
    expect(legacyDivs[0].endingBalance).toEqual(rational(-100, 1));
    expect(legacyDivs[1].endingBalance).toEqual(rational(-160, 1));
  });
});
