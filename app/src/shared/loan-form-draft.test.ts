// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { createHouseholdDemoLedger } from '@twinentry/kmy/fixtures';
import { describe, expect, it } from 'vitest';
import {
  computeLoanEscrowTotal,
  createEmptyLoanDraft,
  hydrateLoanDraftFromAccount,
  withRecomputedPeriodicPayment,
} from './loan-form-draft.js';

describe('loan-form-draft helpers', () => {
  const demo = createHouseholdDemoLedger();

  it('creates an empty loan draft with computed periodic payment and defaults', () => {
    const draft = createEmptyLoanDraft(demo, '2026-04-15', 'loan');
    expect(draft.mode).toBe('create');
    expect(draft.accountType).toBe('loan');
    expect(draft.principalInput).toBe('250000');
    expect(draft.periodicPaymentInput).toBe('1,498.88');
    expect(draft.paymentAccountId).not.toBe('');
    expect(draft.interestCategoryId).not.toBe('');
  });

  it('respects manualPaymentOverride unless force=true', () => {
    const draft = {
      ...createEmptyLoanDraft(demo, '2026-04-15', 'loan'),
      principalInput: '100000',
      periodicPaymentInput: '999.00',
      manualPaymentOverride: true,
    };
    const preserved = withRecomputedPeriodicPayment(demo, draft, false);
    expect(preserved.periodicPaymentInput).toBe('999.00');

    const forced = withRecomputedPeriodicPayment(demo, draft, true);
    expect(forced.periodicPaymentInput).toBe('599.55');
  });

  it('hydrates an existing demo loan account and sums escrow splits with Rational math', () => {
    const hydrated = hydrateLoanDraftFromAccount(demo, 'A000009', '2026-04-15');
    expect(hydrated).not.toBeNull();
    expect(hydrated?.mode).toBe('edit');
    expect(hydrated?.editingAccountId).toBe('A000009');
    expect(hydrated?.rateInput).not.toBe('');
    expect(computeLoanEscrowTotal(hydrated!.additionalSplits).num).toBeGreaterThanOrEqual(0n);

    expect(
      computeLoanEscrowTotal([
        { accountId: 'A1', amountInput: '250.25', memo: 'Tax' },
        { accountId: 'A2', amountInput: '99.75', memo: 'Insurance' },
      ]),
    ).toEqual({ num: 350n, denom: 1n });
  });
});
