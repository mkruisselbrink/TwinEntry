// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  STANDARD_ACCOUNT_IDS,
  computeDraftSplitUnassigned,
  computeScheduleMultiSplitBalance,
  computeSplitRowRemainderFill,
  computeSplitRowsPrimaryNet,
  createEmptyLedgerState,
  directionLabelsForAccount,
  formatDecimal,
  hydrateTransactionDraft,
  inferredDirectionForCounterAccount,
  normalizeAndApplyLedgerCommand,
  parseSignedPrimaryAmount,
  rational,
} from './index.js';

function buildFixture() {
  let state = createEmptyLedgerState('USD', '2026-01-01');
  const add = (
    name: string,
    type:
      | 'checking'
      | 'savings'
      | 'cash'
      | 'asset'
      | 'asset-loan'
      | 'equity'
      | 'credit-card'
      | 'loan'
      | 'liability'
      | 'income'
      | 'expense',
    parentId: string,
    currencyId = 'USD',
  ) => {
    const res = normalizeAndApplyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        name,
        type,
        parentId,
        institutionId: null,
        currencyId,
        closed: false,
        favorite: false,
      },
    });
    state = res.state;
    return res.createdIds.accountId!;
  };
  const checkingId = add('Checking', 'checking', STANDARD_ACCOUNT_IDS.asset);
  const savingsId = add('Savings', 'savings', STANDARD_ACCOUNT_IDS.asset);
  const cashId = add('Wallet', 'cash', STANDARD_ACCOUNT_IDS.asset);
  const assetId = add('Home Equity', 'asset', STANDARD_ACCOUNT_IDS.asset);
  const assetLoanId = add('Friend Loan', 'asset-loan', STANDARD_ACCOUNT_IDS.asset);
  const equityId = add('Opening Balances', 'equity', STANDARD_ACCOUNT_IDS.equity);
  const ccId = add('Visa', 'credit-card', STANDARD_ACCOUNT_IDS.liability);
  const loanId = add('Mortgage', 'loan', STANDARD_ACCOUNT_IDS.liability);
  const liabilityId = add('Taxes Payable', 'liability', STANDARD_ACCOUNT_IDS.liability);
  const salaryId = add('Salary', 'income', STANDARD_ACCOUNT_IDS.income);
  const groceriesId = add('Groceries', 'expense', STANDARD_ACCOUNT_IDS.expense);
  const utilitiesId = add('Utilities', 'expense', STANDARD_ACCOUNT_IDS.expense);
  return {
    state,
    checkingId,
    savingsId,
    cashId,
    assetId,
    assetLoanId,
    equityId,
    ccId,
    loanId,
    liabilityId,
    salaryId,
    groceriesId,
    utilitiesId,
  };
}

describe('transaction-entry-helpers', () => {
  it('computes account-aware direction labels and infers direction from income/expense categories', () => {
    const {
      state,
      checkingId,
      savingsId,
      cashId,
      assetId,
      assetLoanId,
      equityId,
      ccId,
      loanId,
      liabilityId,
      salaryId,
      groceriesId,
    } = buildFixture();
    const checking = state.accounts[checkingId];
    const cash = state.accounts[cashId];
    const asset = state.accounts[assetId];
    const assetLoan = state.accounts[assetLoanId];
    const equity = state.accounts[equityId];
    const creditCard = state.accounts[ccId];
    const loan = state.accounts[loanId];
    const liability = state.accounts[liabilityId];
    const salaryIncome = state.accounts[salaryId];
    const groceriesExpense = state.accounts[groceriesId];
    const savingsTransfer = state.accounts[savingsId];

    expect(directionLabelsForAccount(checking)).toEqual({
      decrease: 'Payment',
      increase: 'Deposit',
    });
    expect(directionLabelsForAccount(savingsTransfer)).toEqual({
      decrease: 'Payment',
      increase: 'Deposit',
    });
    expect(directionLabelsForAccount(cash)).toEqual({
      decrease: 'Payment',
      increase: 'Deposit',
    });
    expect(directionLabelsForAccount(asset)).toEqual({
      decrease: 'Decrease',
      increase: 'Increase',
    });
    expect(directionLabelsForAccount(assetLoan)).toEqual({
      decrease: 'Decrease',
      increase: 'Increase',
    });
    expect(directionLabelsForAccount(equity)).toEqual({
      decrease: 'Decrease',
      increase: 'Increase',
    });
    expect(directionLabelsForAccount(creditCard)).toEqual({
      decrease: 'Charge',
      increase: 'Payment',
    });
    expect(directionLabelsForAccount(loan)).toEqual({
      decrease: 'Charge',
      increase: 'Payment',
    });
    expect(directionLabelsForAccount(liability)).toEqual({
      decrease: 'Charge',
      increase: 'Payment',
    });
    expect(directionLabelsForAccount(groceriesExpense)).toEqual({
      decrease: 'Credit',
      increase: 'Debit',
    });
    expect(directionLabelsForAccount(salaryIncome)).toEqual({
      decrease: 'Credit',
      increase: 'Debit',
    });

    expect(inferredDirectionForCounterAccount(checking, salaryIncome)).toBe('increase');
    expect(inferredDirectionForCounterAccount(checking, groceriesExpense)).toBe('decrease');
    expect(inferredDirectionForCounterAccount(creditCard, groceriesExpense)).toBe('decrease');
    expect(inferredDirectionForCounterAccount(checking, savingsTransfer)).toBeNull();
  });

  it('parses signed primary amounts with inline expressions and computes paycheck split remainders', () => {
    expect(parseSignedPrimaryAmount('decrease', '50 - 5')).toEqual(rational(-45, 1));
    expect(parseSignedPrimaryAmount('increase', '40.25 + 9.75')).toEqual(rational(50, 1));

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
    const { state: base, checkingId, groceriesId, utilitiesId } = buildFixture();
    const txRes = normalizeAndApplyLedgerCommand(base, {
      type: 'upsert-transaction',
      transaction: {
        postDate: '2026-04-01',
        commodity: 'USD',
        memo: 'Split bill',
        splits: [
          {
            accountId: checkingId,
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(-218540, 100),
            shares: rational(-218540, 100),
          },
          {
            accountId: groceriesId,
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(150000, 100),
            shares: rational(150000, 100),
          },
          {
            accountId: utilitiesId,
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(68540, 100),
            shares: rational(68540, 100),
          },
        ],
      },
    });
    const hydrated = hydrateTransactionDraft(
      txRes.state,
      txRes.state.accounts[checkingId],
      txRes.createdIds.transactionId!,
    );
    expect(hydrated).not.toBeNull();
    expect(hydrated!.entryDirection).toBe('decrease');
    expect(hydrated!.entryAmount).toBe('2185.40');
    expect(hydrated!.splitMode).toBe(true);
    expect(hydrated!.draftSplits).toHaveLength(2);
    expect(hydrated!.draftSplits.every((r) => r.direction === 'out')).toBe(true);
  });

  it('keeps multi-split draft amounts in the register currency when editing a cross-currency transaction', () => {
    const { state: base, groceriesId, utilitiesId } = buildFixture();
    const eurAcct = {
      id: 'A000999',
      uuid: 'eur-acct-1',
      name: 'Euro Checking',
      type: 'checking' as const,
      parentId: STANDARD_ACCOUNT_IDS.asset,
      institutionId: null,
      currencyId: 'EUR',
      closed: false,
      favorite: false,
    };
    const state = {
      ...base,
      accounts: { ...base.accounts, [eurAcct.id]: eurAcct },
      transactions: {
        ...base.transactions,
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
              reconcileState: 'not-reconciled' as const,
              value: rational(-100, 1),
              shares: rational(-80, 1),
            },
            {
              id: 'S0002',
              accountId: groceriesId,
              tagIds: [],
              reconcileState: 'not-reconciled' as const,
              value: rational(60, 1),
              shares: rational(60, 1),
            },
            {
              id: 'S0003',
              accountId: utilitiesId,
              tagIds: [],
              reconcileState: 'not-reconciled' as const,
              value: rational(40, 1),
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
    const unassigned = computeDraftSplitUnassigned(rational(-80, 1), hydrated!.draftSplits);
    expect(unassigned.num).toBe(0n);
  });

  it('evaluates multi-split schedule totals, unassigned remainders, and 1-click remainder fills', () => {
    const paycheckRows = [
      { direction: 'in' as const, amountInput: '6850.00' },
      { direction: 'out' as const, amountInput: '1420.00' },
      { direction: 'out' as const, amountInput: '950.00' },
      { direction: 'out' as const, amountInput: '' },
    ];
    // Current net deposit before filling 4th line: 6850 - 1420 - 950 = +4480
    expect(computeSplitRowsPrimaryNet(paycheckRows)).toEqual(rational(4480, 1));

    // Unconfirmed expected total (blank) -> isBalanced = false, unassigned = null
    const blankCheck = computeScheduleMultiSplitBalance({
      rows: paycheckRows,
      expectedDirection: 'increase',
      expectedAmountInput: '',
      smallestFraction: 100,
    });
    expect(blankCheck.expectedPrimarySigned).toBeNull();
    expect(blankCheck.unassigned).toBeNull();
    expect(blankCheck.isBalanced).toBe(false);

    // Expected net deposit = 4215.80 -> unassigned = 4480 - 4215.80 = +264.20 (needs 264.20 more 'out')
    const partialCheck = computeScheduleMultiSplitBalance({
      rows: paycheckRows,
      expectedDirection: 'increase',
      expectedAmountInput: '4215.80',
      smallestFraction: 100,
    });
    expect(partialCheck.isBalanced).toBe(false);
    expect(partialCheck.unassigned).toEqual(rational(26420, 100));

    // Fill remainder on row index 3 -> 'out' 264.20
    const fill = computeSplitRowRemainderFill({
      rows: paycheckRows,
      rowIndex: 3,
      expectedPrimarySigned: partialCheck.expectedPrimarySigned!,
      decimals: 2,
    });
    expect(fill).toEqual({ direction: 'out', amountInput: '264.20' });

    const completedRows = paycheckRows.map((r, i) => (i === 3 ? fill : r));
    const balancedCheck = computeScheduleMultiSplitBalance({
      rows: completedRows,
      expectedDirection: 'increase',
      expectedAmountInput: '4215.80',
      smallestFraction: 100,
    });
    expect(balancedCheck.isBalanced).toBe(true);
    expect(balancedCheck.unassigned?.num).toBe(0n);

    // Malformed non-empty split expression ("45+") must flag invalidRowIndices and prevent isBalanced
    const malformedCheck = computeScheduleMultiSplitBalance({
      rows: [
        { direction: 'out', amountInput: '120.00' },
        { direction: 'out', amountInput: '45+' },
      ],
      expectedDirection: 'decrease',
      expectedAmountInput: '120.00',
      smallestFraction: 100,
    });
    expect(malformedCheck.invalidRowIndices).toEqual([1]);
    expect(malformedCheck.isBalanced).toBe(false);

    // Per-row minor-unit quantization: three "100/3" splits quantize to 33.33 each (-99.99 != -100.00)
    const quantizedThirds = computeScheduleMultiSplitBalance({
      rows: [
        { direction: 'out', amountInput: '100/3' },
        { direction: 'out', amountInput: '100/3' },
        { direction: 'out', amountInput: '100/3' },
      ],
      expectedDirection: 'decrease',
      expectedAmountInput: '100.00',
      smallestFraction: 100,
    });
    expect(quantizedThirds.splitsPrimaryNet).toEqual(rational(-9999, 100));
    expect(quantizedThirds.unassigned).toEqual(rational(1, 100));
    expect(quantizedThirds.isBalanced).toBe(false);
  });
});
