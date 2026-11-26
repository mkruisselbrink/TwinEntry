// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { formatDecimal, rational } from '@twinentry/core';
import { createHouseholdDemoLedger } from '@twinentry/kmy/fixtures';
import { describe, expect, it } from 'vitest';
import {
  computeDraftSplitUnassigned,
  directionLabelsForAccount,
  hydrateTransactionDraft,
  inferredDirectionForCounterAccount,
  parseSignedPrimaryAmount,
} from './transaction-entry-helpers.js';

describe('transaction-entry-helpers', () => {
  it('computes account-aware direction labels and infers direction from income/expense categories', () => {
    const state = createHouseholdDemoLedger();
    const checking = state.accounts['A000001']; // checking
    const creditCard = state.accounts['A000008']; // credit-card
    const salaryIncome = state.accounts['A000020']; // income
    const groceriesExpense = state.accounts['A000025']; // expense
    const savingsTransfer = state.accounts['A000002']; // savings

    expect(directionLabelsForAccount(checking)).toEqual({
      decrease: 'Payment',
      increase: 'Deposit',
    });
    expect(directionLabelsForAccount(creditCard)).toEqual({
      decrease: 'Charge',
      increase: 'Payment',
    });
    expect(directionLabelsForAccount(groceriesExpense)).toEqual({
      decrease: 'Credit',
      increase: 'Debit',
    });

    expect(inferredDirectionForCounterAccount(checking, salaryIncome)).toBe('increase');
    expect(inferredDirectionForCounterAccount(checking, groceriesExpense)).toBe('decrease');
    expect(inferredDirectionForCounterAccount(creditCard, groceriesExpense)).toBe('decrease');
    expect(inferredDirectionForCounterAccount(checking, savingsTransfer)).toBeNull();
  });

  it('parses signed primary amounts with inline expressions and computes paycheck split remainders', () => {
    const payment = parseSignedPrimaryAmount('decrease', '50 - 5');
    expect(payment).toEqual(rational(-45, 1));

    const deposit = parseSignedPrimaryAmount('increase', '40.25 + 9.75');
    expect(deposit).toEqual(rational(50, 1));

    // $5,000 net paycheck deposit: $6,850 Salary (in) minus $1,350 Taxes (out) leaves +$500 (out to 401k)
    const unassigned = computeDraftSplitUnassigned(rational(5000, 1), [
      {
        key: 's1',
        accountId: 'A000020',
        memo: 'Gross pay',
        direction: 'in',
        amountInput: '6850.00',
        fxTargetSharesInput: '',
      },
      {
        key: 's2',
        accountId: 'A000024',
        memo: 'Taxes',
        direction: 'out',
        amountInput: '1350.00',
        fxTargetSharesInput: '',
      },
    ]);
    expect(formatDecimal(unassigned, 2, { groupThousands: false })).toBe('500.00');
  });

  it('hydrates existing multi-split transactions with per-row direction and magnitude', () => {
    const state = createHouseholdDemoLedger();
    const checking = state.accounts['A000001'];
    const mortgageTx = Object.values(state.transactions).find(
      (t) => t.memo === 'Monthly mortgage payment'
    );
    expect(mortgageTx).toBeDefined();

    const hydrated = hydrateTransactionDraft(state, checking, mortgageTx!.id);
    expect(hydrated).not.toBeNull();
    expect(hydrated!.entryDirection).toBe('decrease');
    expect(hydrated!.entryAmount).toBe('2185.40');
    expect(hydrated!.splitMode).toBe(true);
    expect(hydrated!.draftSplits).toHaveLength(2);
    expect(hydrated!.draftSplits.every((r) => r.direction === 'out')).toBe(true);
  });
});
