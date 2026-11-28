// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { createHouseholdDemoLedger } from '@twinentry/kmy';
import { describe, expect, it } from 'vitest';
import {
  addLoanRateHistoryEntry,
  computeRemainingLoanTermMonths,
  removeLoanRateHistoryEntry,
  resolveDefaultLoanInterestCategoryId,
  resolveDefaultLoanPaymentAccountId,
  validateAndBuildLoanCommand,
} from './loan-dialog-helpers.js';

describe('loan-dialog-helpers', () => {
  it('resolves default payment account and interest category from demo ledger', () => {
    const state = createHouseholdDemoLedger();
    const payId = resolveDefaultLoanPaymentAccountId(state);
    expect(payId).toBeTruthy();
    expect(state.accounts[payId].type).not.toBe('loan');

    const expCat = resolveDefaultLoanInterestCategoryId(state, 'loan');
    expect(state.accounts[expCat].type).toBe('expense');
    expect(state.accounts[expCat].name.toLowerCase()).toContain('interest');

    const incCat = resolveDefaultLoanInterestCategoryId(state, 'asset-loan');
    expect(state.accounts[incCat].type).toBe('income');
  });

  it('adds and removes variable interest rate history entries safely', () => {
    const base = { '2026-01-01': { num: 6n, denom: 1n } };
    const bad = addLoanRateHistoryEntry(base, 'not-a-date', '5.5');
    expect(bad.ok).toBe(false);

    const added = addLoanRateHistoryEntry(base, '2026-07-01', '5.25');
    expect(added.ok).toBe(true);
    if (added.ok) {
      expect(added.latestRateDisplay).toBe('5.25');
      expect(Object.keys(added.nextHistory)).toEqual(['2026-01-01', '2026-07-01']);

      const removed = removeLoanRateHistoryEntry(added.nextHistory, '2026-07-01');
      expect(removed?.latestRateDisplay).toBe('6.00');
      expect(removeLoanRateHistoryEntry(removed!.nextHistory, '2026-01-01')).toBeNull();
    }
  });

  it('validates loan form inputs and builds create/update commands', () => {
    const state = createHouseholdDemoLedger();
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

    expect(
      computeRemainingLoanTermMonths(state, 'create', '', '360', 'monthly')
    ).toBe(360);
  });
});
