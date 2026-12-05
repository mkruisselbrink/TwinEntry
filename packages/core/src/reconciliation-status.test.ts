// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  STANDARD_ACCOUNT_IDS,
  computeAccountReconciliationStatus,
  computeAllAccountReconciliationStatuses,
  createEmptyLedgerState,
  formatReconciliationStatusTooltip,
  isReconcilableAccount,
  rational,
  type Account,
  type LedgerState,
  type Transaction,
} from './index.js';

function makeState(accounts: Account[], transactions: Transaction[] = []): LedgerState {
  const base = createEmptyLedgerState('USD');
  const acctMap: Record<string, Account> = { ...base.accounts };
  for (const a of accounts) {
    acctMap[a.id] = a;
  }
  const txMap: Record<string, Transaction> = {};
  for (const tx of transactions) {
    txMap[tx.id] = tx;
  }
  return {
    ...base,
    accounts: acctMap,
    transactions: txMap,
  };
}

function makeAccount(overrides: Partial<Account> & { id: string }): Account {
  return {
    uuid: `uuid-${overrides.id}`,
    name: `Account ${overrides.id}`,
    type: 'checking',
    currencyId: 'USD',
    parentId: STANDARD_ACCOUNT_IDS.asset,
    institutionId: null,
    closed: false,
    favorite: false,
    ...overrides,
  };
}

function makeTx(
  id: string,
  accountId: string,
  postDate: string,
  reconcileState: 'not-reconciled' | 'cleared' | 'reconciled' | 'frozen' = 'not-reconciled',
  reconcileDate?: string,
): Transaction {
  return {
    id,
    uuid: `uuid-${id}`,
    postDate,
    entryDate: postDate,
    commodity: 'USD',
    splits: [
      {
        id: 'S0001',
        accountId,
        reconcileState,
        reconcileDate,
        tagIds: [],
        shares: rational(-50n, 1n),
        value: rational(-50n, 1n),
      },
      {
        id: 'S0002',
        accountId: STANDARD_ACCOUNT_IDS.expense,
        reconcileState: 'not-reconciled',
        tagIds: [],
        shares: rational(50n, 1n),
        value: rational(50n, 1n),
      },
    ],
  };
}

describe('reconciliation-status', () => {
  it('identifies reconcilable vs non-reconcilable account types', () => {
    expect(isReconcilableAccount(makeAccount({ id: 'A1', type: 'checking' }))).toBe(true);
    expect(isReconcilableAccount(makeAccount({ id: 'A2', type: 'credit-card' }))).toBe(true);
    expect(isReconcilableAccount(makeAccount({ id: 'A3', type: 'savings' }))).toBe(true);
    expect(isReconcilableAccount(makeAccount({ id: 'A4', type: 'checking', closed: true }))).toBe(
      false,
    );
    expect(isReconcilableAccount(makeAccount({ id: 'A5', type: 'investment' }))).toBe(false);
    expect(isReconcilableAccount(makeAccount({ id: 'A6', type: 'stock' }))).toBe(false);
    expect(isReconcilableAccount(makeAccount({ id: 'A7', type: 'equity' }))).toBe(false);
    expect(isReconcilableAccount(makeAccount({ id: 'A8', type: 'expense' }))).toBe(false);
    expect(
      isReconcilableAccount(makeAccount({ id: STANDARD_ACCOUNT_IDS.asset, type: 'asset' })),
    ).toBe(false);
  });

  it('returns no-cadence when an account has 0 or 1 historical reconciliation', () => {
    const neverAcct = makeAccount({ id: 'A1' });
    const onceAcct = makeAccount({
      id: 'A2',
      lastReconciledDate: '2026-01-31',
      reconciliationHistory: { '2026-01-31': rational(1000n, 1n) },
    });
    const state = makeState(
      [neverAcct, onceAcct],
      [makeTx('T1', 'A2', '2026-03-10', 'not-reconciled')],
    );

    const statuses = computeAllAccountReconciliationStatuses(state, '2026-04-20');
    expect(statuses['A1']?.kind).toBe('no-cadence');
    expect(statuses['A1']?.historyCount).toBe(0);
    expect(statuses['A2']?.kind).toBe('no-cadence');
    expect(statuses['A2']?.historyCount).toBe(1);
    expect(statuses['A2']?.lastReconciledDate).toBe('2026-01-31');
  });

  it('detects monthly month-end overdue accounts after the default 5-day grace window', () => {
    const checking = makeAccount({
      id: 'A1',
      lastReconciledDate: '2026-03-31',
      reconciliationHistory: {
        '2026-01-31': rational(1000n, 1n),
        '2026-02-28': rational(1200n, 1n),
        '2026-03-31': rational(1500n, 1n),
      },
    });
    const state = makeState([checking], [makeTx('T1', 'A1', '2026-04-15', 'cleared')]);

    // Expected next statement date is 2026-04-30.
    // On 2026-05-05 (5 days past expected = within 5-day grace window): still current.
    const withinGrace = computeAccountReconciliationStatus(state, 'A1', '2026-05-05');
    expect(withinGrace?.kind).toBe('current');
    expect(withinGrace?.expectedNextDate).toBe('2026-04-30');
    expect(withinGrace?.typicalIntervalMonths).toBe(1);
    expect(withinGrace?.daysOverdue).toBe(5);

    // On 2026-05-06 (6 days past expected): overdue!
    const pastGrace = computeAccountReconciliationStatus(state, 'A1', '2026-05-06');
    expect(pastGrace?.kind).toBe('overdue');
    expect(pastGrace?.expectedNextDate).toBe('2026-04-30');
    expect(pastGrace?.daysOverdue).toBe(6);
    expect(pastGrace?.unreconciledCount).toBe(1);

    expect(formatReconciliationStatusTooltip(pastGrace!)).toBe(
      'Last reconciled 2026-03-31 · usually monthly · expected ~2026-04-30 (6 days overdue)',
    );
  });

  it('suppresses overdue flag for dormant accounts with no unreconciled transactions', () => {
    const dormant = makeAccount({
      id: 'A1',
      lastReconciledDate: '2026-03-31',
      reconciliationHistory: {
        '2026-02-28': rational(500n, 1n),
        '2026-03-31': rational(500n, 1n),
      },
    });
    const state = makeState(
      [dormant],
      [
        makeTx('T1', 'A1', '2026-03-10', 'reconciled', '2026-03-31'),
        // Future-dated transaction after referenceDate should not trigger overdue.
        makeTx('T2', 'A1', '2026-06-01', 'not-reconciled'),
      ],
    );

    const status = computeAccountReconciliationStatus(state, 'A1', '2026-05-20');
    expect(status?.kind).toBe('current');
    expect(status?.unreconciledCount).toBe(0);

    // Opting out of requireUnreconciledActivity flags it as overdue.
    const forced = computeAccountReconciliationStatus(state, 'A1', '2026-05-20', {
      requireUnreconciledActivity: false,
    });
    expect(forced?.kind).toBe('overdue');
  });

  it('supports quarterly cadence and does not flag prematurely after 1 month', () => {
    const savings = makeAccount({
      id: 'A1',
      type: 'savings',
      lastReconciledDate: '2026-06-30',
      reconciliationHistory: {
        '2025-12-31': rational(5000n, 1n),
        '2026-03-31': rational(5200n, 1n),
        '2026-06-30': rational(5400n, 1n),
      },
    });
    const state = makeState([savings], [makeTx('T1', 'A1', '2026-07-15', 'not-reconciled')]);

    // 2 months later: still current (expected 2026-09-30)
    const midQuarter = computeAccountReconciliationStatus(state, 'A1', '2026-08-31');
    expect(midQuarter?.kind).toBe('current');
    expect(midQuarter?.typicalIntervalMonths).toBe(3);
    expect(midQuarter?.expectedNextDate).toBe('2026-09-30');

    // Past 2026-09-30 + 5 days: overdue
    const afterQuarter = computeAccountReconciliationStatus(state, 'A1', '2026-10-10');
    expect(afterQuarter?.kind).toBe('overdue');
    expect(formatReconciliationStatusTooltip(afterQuarter!)).toContain('usually quarterly');
  });

  it('handles irregular long gaps without falsely assuming monthly cadence', () => {
    const rare = makeAccount({
      id: 'A1',
      lastReconciledDate: '2026-03-01',
      reconciliationHistory: {
        '2024-11-01': rational(100n, 1n),
        '2026-03-01': rational(200n, 1n),
      },
    });
    const state = makeState([rare], [makeTx('T1', 'A1', '2026-04-05', 'not-reconciled')]);

    // 45 days after 2026-03-01 should NOT be flagged overdue since prior gap was 485 days.
    const status = computeAccountReconciliationStatus(state, 'A1', '2026-04-15');
    expect(status?.kind).toBe('current');
    expect(status?.typicalIntervalMonths).toBeUndefined();
    expect(status?.typicalIntervalDays).toBe(485);
  });

  it('reports in-progress when the account has an active reconciliation draft', () => {
    const checking = makeAccount({
      id: 'A1',
      lastReconciledDate: '2026-02-28',
      reconciliationHistory: {
        '2026-01-31': rational(1000n, 1n),
        '2026-02-28': rational(1100n, 1n),
      },
    });
    const state = makeState([checking], [makeTx('T1', 'A1', '2026-03-15', 'cleared')]);

    const status = computeAccountReconciliationStatus(state, 'A1', '2026-04-15', {
      inProgressAccountIds: new Set(['A1']),
    });
    expect(status?.kind).toBe('in-progress');
    expect(formatReconciliationStatusTooltip(status!)).toBe(
      'Reconciliation in progress · last reconciled 2026-02-28',
    );
  });

  it('ignores sub-week reconciliation pairs to avoid nagging during initial setup', () => {
    const setupAcct = makeAccount({
      id: 'A1',
      lastReconciledDate: '2026-04-03',
      reconciliationHistory: {
        '2026-04-01': rational(100n, 1n),
        '2026-04-03': rational(150n, 1n),
      },
    });
    const state = makeState([setupAcct], [makeTx('T1', 'A1', '2026-04-12', 'not-reconciled')]);

    const status = computeAccountReconciliationStatus(state, 'A1', '2026-04-20');
    expect(status?.kind).toBe('no-cadence');
  });

  it('picks up reconciled dates from splits even when reconciliationHistory is absent', () => {
    const checking = makeAccount({
      id: 'A1',
      lastReconciledDate: '2026-02-28',
    });
    const state = makeState(
      [checking],
      [
        makeTx('T1', 'A1', '2026-01-15', 'reconciled', '2026-01-31'),
        makeTx('T2', 'A1', '2026-02-15', 'reconciled', '2026-02-28'),
        makeTx('T3', 'A1', '2026-03-15', 'not-reconciled'),
      ],
    );

    const status = computeAccountReconciliationStatus(state, 'A1', '2026-04-10');
    expect(status?.kind).toBe('overdue');
    expect(status?.historyCount).toBe(2);
    expect(status?.expectedNextDate).toBe('2026-03-31');
  });

  it('treats frozen splits as reconciled so dormant accounts with frozen splits do not nag', () => {
    const frozenAcct = makeAccount({
      id: 'A1',
      lastReconciledDate: '2026-03-31',
      reconciliationHistory: {
        '2026-02-28': rational(500n, 1n),
        '2026-03-31': rational(500n, 1n),
      },
    });
    const state = makeState(
      [frozenAcct],
      [makeTx('T1', 'A1', '2026-03-10', 'frozen', '2026-03-31')],
    );

    const status = computeAccountReconciliationStatus(state, 'A1', '2026-05-20');
    expect(status?.kind).toBe('current');
    expect(status?.unreconciledCount).toBe(0);
  });

  it('preserves clamped non-month-end cycle day across February (30th -> Feb 28 -> Mar 30)', () => {
    const card = makeAccount({
      id: 'A1',
      type: 'credit-card',
      lastReconciledDate: '2026-02-28',
      reconciliationHistory: {
        '2026-01-30': rational(-100n, 1n),
        '2026-02-28': rational(-150n, 1n),
      },
    });
    const state = makeState([card], [makeTx('T1', 'A1', '2026-03-15', 'not-reconciled')]);

    const status = computeAccountReconciliationStatus(state, 'A1', '2026-04-06');
    expect(status?.expectedNextDate).toBe('2026-03-30');
    expect(status?.kind).toBe('overdue');
    expect(status?.daysOverdue).toBe(7);
  });
});
