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

  it('keeps multi-split draft amounts in the register currency when editing a cross-currency transaction', () => {
    let state = createHouseholdDemoLedger();
    // Add a EUR account and record a USD-denominated multi-split transaction touching it
    const eurAcct = {
      id: 'A000999',
      uuid: 'eur-acct-1',
      name: 'Euro Checking',
      type: 'checking' as const,
      parentId: 'AStd::Asset',
      institutionId: null,
      currencyId: 'EUR',
      closed: false,
      favorite: false,
    };
    state = {
      ...state,
      accounts: { ...state.accounts, [eurAcct.id]: eurAcct },
      transactions: {
        ...state.transactions,
        T_FX_SPLIT: {
          id: 'T_FX_SPLIT',
          uuid: 'fx-split-1',
          postDate: '2026-06-10',
          commodity: 'USD',
          splits: [
            {
              id: 'S0001',
              accountId: 'A000999',
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: rational(-100, 1), // -$100 USD
              shares: rational(-80, 1), // -€80 EUR
            },
            {
              id: 'S0002',
              accountId: Object.values(state.accounts).find((a) => a.type === 'expense')!.id,
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: rational(60, 1), // $60 USD -> €48 EUR
              shares: rational(60, 1),
            },
            {
              id: 'S0003',
              accountId: Object.values(state.accounts).filter((a) => a.type === 'expense')[1]!.id,
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: rational(40, 1), // $40 USD -> €32 EUR
              shares: rational(40, 1),
            },
          ],
        },
      },
    };

    const hydrated = hydrateTransactionDraft(state, eurAcct, 'T_FX_SPLIT');
    expect(hydrated).not.toBeNull();
    expect(hydrated!.entryAmount).toBe('80.00');
    expect(hydrated!.draftSplits.map((s) => s.amountInput)).toEqual(['48.00', '32.00']);
    const unassigned = computeDraftSplitUnassigned(
      rational(-80, 1),
      hydrated!.draftSplits
    );
    expect(unassigned.num).toBe(0n);
  });
});
