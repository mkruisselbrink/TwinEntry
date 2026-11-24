// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  STANDARD_ACCOUNT_IDS,
  applyLedgerCommand,
  applyResolvedLedgerCommand,
  createEmptyLedgerState,
  deserializeWithRationals,
  normalizeAndApplyLedgerCommand,
  normalizeLedgerCommand,
  normalizeSplits,
  rational,
  serializeWithRationals,
  type LedgerState,
  type ResolvedLedgerCommand,
} from '../index.js';

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) {
      deepFreeze(child);
    }
  }
  return value;
}

describe('ResolvedLedgerCommand determinism, purity & accounting invariants', () => {
  it('never mutates deep-frozen LedgerState and produces identical output before and after JSON round-trip', () => {
    let seq = 0;
    const nextUuid = () => `det-uuid-${++seq}`;

    const s0 = deepFreeze(createEmptyLedgerState('USD', '2026-01-01'));
    const step1 = normalizeAndApplyLedgerCommand(
      s0,
      {
        type: 'upsert-account',
        account: {
          name: 'Checking',
          type: 'checking',
          parentId: STANDARD_ACCOUNT_IDS.asset,
          institutionId: null,
          currencyId: 'USD',
          description: 'Initial note',
          closed: false,
          favorite: false,
        },
      },
      { uuidGenerator: nextUuid, commandId: 'cmd-1' }
    );
    expect(step1.createdIds.accountId).toBe('A000001');
    deepFreeze(step1.state);

    // Clear optional `description` by passing `description: undefined`
    const clearDescCmd = normalizeLedgerCommand(
      step1.state,
      {
        type: 'upsert-account',
        account: {
          id: 'A000001',
          name: 'Checking',
          type: 'checking',
          parentId: STANDARD_ACCOUNT_IDS.asset,
          institutionId: null,
          currencyId: 'USD',
          description: undefined,
          closed: false,
          favorite: false,
        },
      },
      { uuidGenerator: nextUuid, commandId: 'cmd-2' }
    );

    const directState = applyResolvedLedgerCommand(step1.state, clearDescCmd);
    const deserializedCmd = deserializeWithRationals<ResolvedLedgerCommand>(
      serializeWithRationals(clearDescCmd)
    );
    const replayState = applyResolvedLedgerCommand(step1.state, deserializedCmd);

    expect(directState.accounts['A000001'].description).toBeUndefined();
    expect(replayState.accounts['A000001'].description).toBeUndefined();
    expect(serializeWithRationals(directState)).toBe(serializeWithRationals(replayState));
  });

  it('allocates collision-free split IDs when earlier splits were deleted', () => {
    const normalized = normalizeSplits([
      {
        id: 'S0002',
        accountId: 'A000001',
        tagIds: [],
        reconcileState: 'cleared',
        value: rational(-100, 1),
        shares: rational(-100, 1),
      },
      {
        accountId: 'A000002',
        tagIds: [],
        reconcileState: 'not-reconciled',
        value: rational(60, 1),
        shares: rational(60, 1),
      },
      {
        accountId: 'A000003',
        tagIds: [],
        reconcileState: 'not-reconciled',
        value: rational(40, 1),
        shares: rational(40, 1),
      },
    ]);

    expect(normalized.map((s) => s.id)).toEqual(['S0002', 'S0003', 'S0004']);
  });

  it('enforces account parent cycles, reconciliation balance equality, clean favorite toggling, and cascade delete guards', () => {
    let state: LedgerState = createEmptyLedgerState('USD', '2026-01-01');
    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        id: 'A000001',
        name: 'Parent Asset',
        type: 'asset',
        parentId: STANDARD_ACCOUNT_IDS.asset,
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: false,
        kmyMeta: { kvp: { customKey: 'keep-me' } },
      },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        id: 'A000002',
        name: 'Child Checking',
        type: 'checking',
        parentId: 'A000001',
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: false,
      },
    });

    // Reject self-parent and ancestor-child cycle
    expect(() =>
      applyLedgerCommand(state, {
        type: 'upsert-account',
        account: {
          ...state.accounts['A000001'],
          parentId: 'A000001',
        },
      })
    ).toThrow(/cycle/i);

    expect(() =>
      applyLedgerCommand(state, {
        type: 'upsert-account',
        account: {
          ...state.accounts['A000001'],
          parentId: 'A000002',
        },
      })
    ).toThrow(/cycle/i);

    // toggle-account-favorite flips boolean without polluting kmyMeta.kvp
    state = applyLedgerCommand(state, {
      type: 'toggle-account-favorite',
      accountId: 'A000001',
    });
    expect(state.accounts['A000001'].favorite).toBe(true);
    expect(state.accounts['A000001'].kmyMeta?.kvp).toEqual({ customKey: 'keep-me' });

    // Reject finish-reconciliation when endingBalance does not match cleared balance
    expect(() =>
      applyLedgerCommand(state, {
        type: 'finish-reconciliation',
        accountId: 'A000002',
        statementDate: '2026-04-01',
        endingBalance: rational(500, 1),
      })
    ).toThrow(/differs from statement ending balance/i);

    // Cascade delete-payee & delete-tag across schedule templates, and block delete-account referenced by schedule
    state = applyLedgerCommand(state, {
      type: 'upsert-payee',
      payee: { id: 'P000001', name: 'ISP', defaultAccountId: 'A000002' },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-tag',
      tag: { id: 'G000001', name: 'Home' },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-schedule',
      schedule: {
        id: 'SCH000001',
        name: 'Fiber Bill',
        type: 'bill',
        occurrence: 'monthly',
        occurrenceMultiplier: 1,
        startDate: '2026-04-01',
        nextDueDate: '2026-04-01',
        weekendOption: 'move-nothing',
        fixed: true,
        autoEnter: false,
        finished: false,
        recordedDates: [],
        templateTransaction: {
          id: '',
          uuid: 'tmpl-fiber',
          postDate: '2026-04-01',
          commodity: 'USD',
          splits: [
            {
              id: 'S0001',
              accountId: 'A000002',
              payeeId: 'P000001',
              tagIds: ['G000001'],
              reconcileState: 'not-reconciled',
              value: rational(-80, 1),
              shares: rational(-80, 1),
            },
            {
              id: 'S0002',
              accountId: STANDARD_ACCOUNT_IDS.expense,
              payeeId: 'P000001',
              tagIds: ['G000001'],
              reconcileState: 'not-reconciled',
              value: rational(80, 1),
              shares: rational(80, 1),
            },
          ],
        },
      },
    });

    expect(() =>
      applyLedgerCommand(state, { type: 'delete-account', accountId: 'A000002' })
    ).toThrow(/scheduled transactions reference it/i);

    state = applyLedgerCommand(state, { type: 'delete-payee', payeeId: 'P000001' });
    state = applyLedgerCommand(state, { type: 'delete-tag', tagId: 'G000001' });
    expect(state.schedules['SCH000001'].templateTransaction.splits[0].payeeId).toBeUndefined();
    expect(state.schedules['SCH000001'].templateTransaction.splits[0].tagIds).toEqual([]);
  });

  it('replays enter-schedule-occurrence idempotently, preserves older overdue dates when entering out of order, and supports atomic loan/trade commands', () => {
    let state = createEmptyLedgerState('USD', '2026-01-01');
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
        id: 'A000002',
        name: 'Mortgage Interest',
        type: 'expense',
        parentId: STANDARD_ACCOUNT_IDS.expense,
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: false,
      },
    });

    // Atomic create-amortized-loan links loan.scheduleId and creates initial disbursement + schedule
    const loanExec = normalizeAndApplyLedgerCommand(state, {
      type: 'create-amortized-loan',
      spec: {
        name: 'Home Mortgage',
        openingDate: '2026-01-01',
        principalAmount: rational(200_000, 1),
        annualRatePercent: rational(6, 1),
        termMonths: 360,
        firstDueDate: '2026-02-01',
        paymentAccountId: 'A000001',
        interestCategoryId: 'A000002',
        disbursementAccountId: 'A000001',
      },
    });
    state = loanExec.state;
    const loanId = loanExec.createdIds.accountId!;
    const schId = loanExec.createdIds.scheduleId!;
    expect(state.accounts[loanId].loan?.scheduleId).toBe(schId);
    expect(state.schedules[schId]).toBeDefined();

    // Entering March (2026-03-01) out of order must NOT skip unpaid February (2026-02-01)!
    const enterMarch = normalizeAndApplyLedgerCommand(state, {
      type: 'enter-schedule-occurrence',
      scheduleId: schId,
      rawDueDate: '2026-03-01',
      postDate: '2026-03-01',
    });
    state = enterMarch.state;
    expect(state.schedules[schId].nextDueDate).toBe('2026-02-01');
    expect(state.schedules[schId].recordedDates).toEqual(['2026-03-01']);

    // Replaying enterMarch onto `state` is idempotent (no duplicate transaction created)
    const txCountBeforeReplay = Object.keys(state.transactions).length;
    state = applyResolvedLedgerCommand(state, enterMarch.command);
    expect(Object.keys(state.transactions).length).toBe(txCountBeforeReplay);

    // Now entering February (2026-02-01) advances past both Feb and already-recorded Mar to 2026-04-01!
    state = applyLedgerCommand(state, {
      type: 'enter-schedule-occurrence',
      scheduleId: schId,
      rawDueDate: '2026-02-01',
      postDate: '2026-02-01',
    });
    expect(state.schedules[schId].nextDueDate).toBe('2026-04-01');
  });
});
