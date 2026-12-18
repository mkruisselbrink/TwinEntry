// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  applyLedgerCommand,
  isRegisterReconciliationDivider,
  isRegisterScheduledRow,
  rational,
} from '@twinentry/core';
import { createHouseholdDemoLedger } from '@twinentry/kmy/fixtures';
import { describe, expect, it } from 'vitest';
import { computeLedgerDisplaySlice } from '../features/ledger/ledger-display-slice.js';
import { ReconciliationDraftStore } from './reconciliation-drafts.js';

describe('ReconciliationDraftStore & overdue schedules during reconciliation', () => {
  it('retains per-account reconciliation drafts across tab/view switches and prunes stale/finished entries', () => {
    const store = new ReconciliationDraftStore();
    let notifications = 0;
    store.subscribe(() => {
      notifications += 1;
    });

    store.set('A000001', {
      statementDate: '2026-04-30',
      endingBalance: rational(25600, 1),
      hideReconciled: true,
    });
    expect(notifications).toBe(1);
    expect(store.get('A000001')).toEqual({
      statementDate: '2026-04-30',
      endingBalance: rational(25600, 1),
      hideReconciled: true,
    });
    expect(store.get('A000008')).toBeNull();

    // Idempotent write with equal Rational does not re-notify
    store.set('A000001', {
      statementDate: '2026-04-30',
      endingBalance: rational(51200, 2),
      hideReconciled: true,
    });
    expect(notifications).toBe(1);

    // Independent draft on a second account coexists cleanly
    store.set('A000008', {
      statementDate: '2026-04-30',
      endingBalance: rational(-1950, 1),
      hideReconciled: false,
    });
    expect(notifications).toBe(2);

    let state = createHouseholdDemoLedger();
    store.pruneStale(state);
    expect(store.get('A000001')).not.toBeNull();
    expect(store.get('A000008')).not.toBeNull();

    // Finishing reconciliation on A000001 advances lastReconciledDate to 2026-04-30 -> prunes A000001 only
    state = applyLedgerCommand(state, {
      type: 'finish-reconciliation',
      accountId: 'A000001',
      statementDate: '2026-04-30',
      endingBalance: rational(25596, 1),
    });
    store.pruneStale(state);
    expect(store.get('A000001')).toBeNull();
    expect(store.get('A000008')).not.toBeNull();

    store.clearAll();
    expect(store.get('A000008')).toBeNull();
  });

  it('keeps overdue scheduled rows and exact projected balances visible during reconciliation (including when Hide reconciled is active)', () => {
    const state = createHouseholdDemoLedger();

    // Unfiltered baseline projectedBalance on overdue schedule SCH000001
    const baseline = computeLedgerDisplaySlice({
      state,
      accountId: 'A000001',
      referenceDate: '2026-04-15',
      searchAllAccounts: false,
      statusFilter: 'all',
      searchQuery: '',
      externalFilter: {},
      isReconciling: false,
      hideReconciledDuringReconcile: false,
      showReconciliationDividers: true,
    });
    const baselineSched = baseline.displayItems.filter(isRegisterScheduledRow);
    expect(baselineSched.length).toBeGreaterThan(0);
    expect(baseline.displayItems.some(isRegisterReconciliationDivider)).toBe(true);

    // Active reconciliation with Hide reconciled = true hides R rows & dividers, but keeps overdue scheduled rows with identical projectedBalance
    const reconcilingHidden = computeLedgerDisplaySlice({
      state,
      accountId: 'A000001',
      referenceDate: '2026-04-15',
      searchAllAccounts: false,
      statusFilter: 'all',
      searchQuery: '',
      externalFilter: {},
      isReconciling: true,
      hideReconciledDuringReconcile: true,
      showReconciliationDividers: true,
    });
    expect(reconcilingHidden.rows.every((r) => r.reconcileState !== 'reconciled')).toBe(true);
    expect(reconcilingHidden.displayItems.some(isRegisterReconciliationDivider)).toBe(false);

    const recSched = reconcilingHidden.displayItems.filter(isRegisterScheduledRow);
    expect(recSched.map((s) => s.scheduleId)).toEqual(baselineSched.map((s) => s.scheduleId));
    expect(recSched[0]!.projectedBalance).toEqual(baselineSched[0]!.projectedBalance);
  });
});
