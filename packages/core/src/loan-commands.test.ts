// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  STANDARD_ACCOUNT_IDS,
  addLoanRateHistoryEntry,
  computeRemainingLoanTermMonths,
  createEmptyLedgerState,
  normalizeAndApplyLedgerCommand,
  rational,
  removeLoanRateHistoryEntry,
  resolveDefaultLoanInterestCategoryId,
  resolveDefaultLoanPaymentAccountId,
  validateAndBuildLoanCommand,
} from './index.js';

function buildLoanFixture() {
  let state = createEmptyLedgerState('USD', '2026-01-01');
  const add = (name: string, type: 'checking' | 'income' | 'expense', parentId: string) => {
    const res = normalizeAndApplyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        name,
        type,
        parentId,
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: false,
      },
    });
    state = res.state;
    return res.createdIds.accountId!;
  };
  add('Checking', 'checking', STANDARD_ACCOUNT_IDS.asset);
  add('Mortgage Interest', 'expense', STANDARD_ACCOUNT_IDS.expense);
  add('Interest Income', 'income', STANDARD_ACCOUNT_IDS.income);
  return state;
}

describe('loan-helpers', () => {
  it('resolves default payment account and interest category', () => {
    const state = buildLoanFixture();
    const payId = resolveDefaultLoanPaymentAccountId(state);
    expect(payId).toBeTruthy();
    expect(state.accounts[payId].type).not.toBe('loan');

    const expCat = resolveDefaultLoanInterestCategoryId(state, 'loan');
    expect(state.accounts[expCat].type).toBe('expense');
    expect(state.accounts[expCat].name.toLowerCase()).toContain('interest');

    const incCat = resolveDefaultLoanInterestCategoryId(state, 'asset-loan');
    expect(state.accounts[incCat].type).toBe('income');
  });

  it('adds/removes variable rate entries without clobbering active historical rate when adding a future ARM step', () => {
    const base = { '2026-01-01': { num: 6n, denom: 1n } };
    expect(addLoanRateHistoryEntry(base, 'not-a-date', '5.5', '2026-04-15').ok).toBe(false);

    // Adding a future ARM step (2026-07-01) while referenceDate is 2026-04-15 must keep active rate at 6.00%
    const addedFuture = addLoanRateHistoryEntry(base, '2026-07-01', '5.25', '2026-04-15');
    expect(addedFuture.ok).toBe(true);
    if (addedFuture.ok) {
      expect(addedFuture.latestRateDisplay).toBe('6.00');
      expect(Object.keys(addedFuture.nextHistory)).toEqual(['2026-01-01', '2026-07-01']);

      const removed = removeLoanRateHistoryEntry(
        addedFuture.nextHistory,
        '2026-07-01',
        '2026-04-15',
      );
      expect(removed?.latestRateDisplay).toBe('6.00');
      expect(
        removeLoanRateHistoryEntry(removed!.nextHistory, '2026-01-01', '2026-04-15'),
      ).toBeNull();
    }
  });

  it('validates loan form inputs and builds create/update commands', () => {
    const state = buildLoanFixture();
    const payId = resolveDefaultLoanPaymentAccountId(state);
    const intCat = resolveDefaultLoanInterestCategoryId(state, 'loan');

    const missingName = validateAndBuildLoanCommand({
      mode: 'create',
      editingAccountId: '',
      accountType: 'loan',
      loanName: '   ',
      institutionId: '',
      borrower: '',
      openingDate: '2026-04-01',
      firstDueDate: '2026-05-01',
      defaultDate: '2026-04-15',
      principalInput: '20000',
      rateInput: '5.5',
      interestRateType: 'fixed',
      rateHistory: {},
      termMonthsInput: '60',
      finalPaymentInput: '',
      periodicPaymentInput: '',
      manualPaymentOverride: false,
      frequency: 'monthly',
      interestCalculation: 'payment-received',
      paymentAccountId: payId,
      interestCategoryId: intCat,
      disbursementAccountId: '',
      additionalSplits: [],
    });
    expect(missingName.ok).toBe(false);

    const validCreate = validateAndBuildLoanCommand({
      mode: 'create',
      editingAccountId: '',
      accountType: 'loan',
      loanName: 'Auto Loan',
      institutionId: '',
      borrower: '',
      openingDate: '2026-04-01',
      firstDueDate: '2026-05-01',
      defaultDate: '2026-04-15',
      principalInput: '20000',
      rateInput: '5.5',
      interestRateType: 'fixed',
      rateHistory: {},
      termMonthsInput: '60',
      finalPaymentInput: '',
      periodicPaymentInput: '',
      manualPaymentOverride: false,
      frequency: 'monthly',
      interestCalculation: 'payment-received',
      paymentAccountId: payId,
      interestCategoryId: intCat,
      disbursementAccountId: '',
      additionalSplits: [{ accountId: intCat, amountInput: '25.00', memo: 'Fee' }],
    });
    expect(validCreate.ok).toBe(true);
    if (validCreate.ok) {
      expect(validCreate.command.type).toBe('create-amortized-loan');
    }

    expect(computeRemainingLoanTermMonths(state, 'create', '', '360', 'monthly')).toBe(360);
  });

  it('preserves future ARM rate entries when editing a variable-rate loan', () => {
    const res = validateAndBuildLoanCommand({
      mode: 'edit',
      editingAccountId: 'A000010',
      accountType: 'loan',
      loanName: 'ARM Mortgage',
      institutionId: '',
      borrower: '',
      openingDate: '2025-01-01',
      firstDueDate: '2026-07-01',
      defaultDate: '2026-06-15',
      principalInput: '300000',
      rateInput: '4.75',
      interestRateType: 'variable',
      rateHistory: {
        '2025-01-01': rational(450, 100),
        '2027-01-01': rational(625, 100),
      },
      termMonthsInput: '360',
      finalPaymentInput: '',
      periodicPaymentInput: '1565.00',
      manualPaymentOverride: true,
      frequency: 'monthly',
      interestCalculation: 'payment-received',
      paymentAccountId: 'A000001',
      interestCategoryId: 'A000002',
      disbursementAccountId: '',
      additionalSplits: [],
    });
    expect(res.ok).toBe(true);
    if (res.ok && res.command.type === 'update-amortized-loan') {
      expect(res.command.spec.interestRateHistory).toEqual({
        '2025-01-01': rational(475, 100),
        '2027-01-01': rational(625, 100),
      });
    }

    // Create mode also forwards multi-step ARM rateHistory
    const createRes = validateAndBuildLoanCommand({
      mode: 'create',
      editingAccountId: '',
      accountType: 'loan',
      loanName: 'New ARM Mortgage',
      institutionId: '',
      borrower: '',
      openingDate: '2026-01-01',
      firstDueDate: '2026-02-01',
      defaultDate: '2026-01-01',
      principalInput: '300000',
      rateInput: '5.5',
      interestRateType: 'variable',
      rateHistory: {
        '2026-01-01': rational(550, 100),
        '2028-01-01': rational(675, 100),
      },
      termMonthsInput: '360',
      finalPaymentInput: '',
      periodicPaymentInput: '',
      manualPaymentOverride: false,
      frequency: 'monthly',
      interestCalculation: 'payment-received',
      paymentAccountId: 'A000001',
      interestCategoryId: 'A000002',
      disbursementAccountId: '',
      additionalSplits: [],
    });
    expect(createRes.ok).toBe(true);
    if (createRes.ok && createRes.command.type === 'create-amortized-loan') {
      expect(createRes.command.spec.interestRateHistory).toEqual({
        '2026-01-01': rational(550, 100),
        '2028-01-01': rational(675, 100),
      });
    }

    // Starting from empty rateHistory in create mode and adding a future ARM step preserves opening rate
    const addedFuture = addLoanRateHistoryEntry({}, '2026-07-01', '5.25', '2026-04-15');
    expect(addedFuture.ok).toBe(true);
    if (addedFuture.ok) {
      expect(addedFuture.latestRateDisplay).toBeUndefined();
      const createFromEmpty = validateAndBuildLoanCommand({
        mode: 'create',
        editingAccountId: '',
        accountType: 'loan',
        loanName: 'New Future ARM',
        institutionId: '',
        borrower: '',
        openingDate: '2026-01-01',
        firstDueDate: '2026-02-01',
        defaultDate: '2026-04-15',
        principalInput: '300000',
        rateInput: '6.00',
        interestRateType: 'variable',
        rateHistory: addedFuture.nextHistory,
        termMonthsInput: '360',
        finalPaymentInput: '',
        periodicPaymentInput: '',
        manualPaymentOverride: false,
        frequency: 'monthly',
        interestCalculation: 'payment-received',
        paymentAccountId: 'A000001',
        interestCategoryId: 'A000002',
        disbursementAccountId: '',
        additionalSplits: [],
      });
      expect(createFromEmpty.ok).toBe(true);
      if (createFromEmpty.ok && createFromEmpty.command.type === 'create-amortized-loan') {
        expect(createFromEmpty.command.spec.interestRateHistory).toEqual({
          '2026-01-01': rational(6, 1),
          '2026-07-01': rational(525, 100),
        });
      }
    }
  });
});
