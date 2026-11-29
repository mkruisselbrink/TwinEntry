// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  STANDARD_ACCOUNT_IDS,
  advanceScheduleDate,
  appendDueScheduledRowsToRegister,
  applyLedgerCommand,
  buildLoanPaymentSplits,
  computeAccountRegisterRows,
  computeLoanAmortizationBreakdown,
  computeLoanPeriodicPayment,
  createEmptyLedgerState,
  eqRational,
  generateAmortizationSchedule,
  getOverdueAutoEnterOccurrences,
  getScheduleOccurrencesInRange,
  isRegisterScheduledRow,
  normalizeAndApplyLedgerCommand,
  rational,
  resolveLoanInterestRate,
  sumRationals,
} from './index.js';

function makeBaseState() {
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
  state = applyLedgerCommand(state, {
    type: 'upsert-account',
    account: {
      id: 'A000003',
      name: 'Property Tax Escrow',
      type: 'expense',
      parentId: STANDARD_ACCOUNT_IDS.expense,
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
  });
  state = applyLedgerCommand(state, {
    type: 'upsert-account',
    account: {
      id: 'A000004',
      name: 'Interest Income',
      type: 'income',
      parentId: STANDARD_ACCOUNT_IDS.income,
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
  });
  return state;
}

describe('Loans: variable rates, escrow splits, balloon solver, asset-loan, amortization schedule', () => {
  it('resolves effective rate from interestRateHistory (ir-YYYY-MM-DD)', () => {
    const loan = {
      interestRatePercent: rational(650, 100),
      interestRateHistory: {
        '2024-01-01': rational(500, 100),
        '2025-06-01': rational(600, 100),
        '2026-01-01': rational(650, 100),
      },
    };
    expect(eqRational(resolveLoanInterestRate(loan, '2023-12-01'), rational(500, 100))).toBe(true);
    expect(eqRational(resolveLoanInterestRate(loan, '2025-05-31'), rational(500, 100))).toBe(true);
    expect(eqRational(resolveLoanInterestRate(loan, '2025-06-01'), rational(600, 100))).toBe(true);
    expect(eqRational(resolveLoanInterestRate(loan, '2026-03-15'), rational(650, 100))).toBe(true);
  });

  it('solves periodic payment with a balloon finalPayment accurately', () => {
    // $100,000 at 6% for 60 months with $50,000 balloon:
    // Monthly rate = 0.005; PMT = (100000*(1.005^60) - 50000)*0.005 / (1.005^60 - 1) = $1,216.64
    const pmt = computeLoanPeriodicPayment(
      rational(100000, 1),
      rational(6, 1),
      60,
      12,
      100,
      rational(50000, 1),
    );
    expect(eqRational(pmt, rational(121664, 100))).toBe(true);

    const schedule = generateAmortizationSchedule({
      startingPrincipal: rational(100000, 1),
      annualRatePercent: rational(6, 1),
      periodicPayment: pmt,
      finalPayment: rational(50000, 1),
      termMonths: 60,
      startDate: '2026-01-01',
    });
    expect(schedule.paymentCount).toBe(60);
    expect(schedule.payoffDate).toBe('2030-12-01');
    expect(eqRational(schedule.totalPrincipal, rational(100000, 1))).toBe(true);
    expect(eqRational(schedule.rows[59].endingBalance, rational(0, 1))).toBe(true);
  });

  it('computes extra principal savings in generateAmortizationSchedule', () => {
    const pmt = computeLoanPeriodicPayment(rational(200000, 1), rational(6, 1), 360, 12, 100);
    const baseline = generateAmortizationSchedule({
      startingPrincipal: rational(200000, 1),
      annualRatePercent: rational(6, 1),
      periodicPayment: pmt,
      startDate: '2026-01-01',
      termMonths: 360,
    });
    const accelerated = generateAmortizationSchedule({
      startingPrincipal: rational(200000, 1),
      annualRatePercent: rational(6, 1),
      periodicPayment: pmt,
      startDate: '2026-01-01',
      termMonths: 360,
      extraPrincipalPerPeriod: rational(250, 1),
    });
    expect(accelerated.paymentCount).toBeLessThan(baseline.paymentCount);
    expect(accelerated.totalInterest.num * baseline.totalInterest.denom).toBeLessThan(
      baseline.totalInterest.num * accelerated.totalInterest.denom,
    );
    expect(eqRational(accelerated.totalPrincipal, rational(200000, 1))).toBe(true);
  });

  it('creates a mortgage with escrow splits, enters payment with extra principal, and updates rate history', () => {
    const base = makeBaseState();
    const created = normalizeAndApplyLedgerCommand(base, {
      type: 'create-amortized-loan',
      spec: {
        name: 'Home Mortgage',
        accountType: 'loan',
        openingDate: '2026-01-01',
        principalAmount: rational(300000, 1),
        annualRatePercent: rational(6, 1),
        interestRateType: 'variable',
        termMonths: 360,
        firstDueDate: '2026-02-01',
        paymentAccountId: 'A000001',
        interestCategoryId: 'A000002',
        disbursementAccountId: 'A000001',
        additionalSplits: [
          {
            accountId: 'A000003',
            amount: rational(450, 1),
            memo: 'Monthly property tax escrow',
          },
        ],
      },
    });

    const loanId = created.createdIds.accountId!;
    const schId = created.createdIds.scheduleId!;
    const sch = created.state.schedules[schId];
    expect(sch.templateTransaction.splits.length).toBe(4);
    expect(
      eqRational(sumRationals(sch.templateTransaction.splits.map((s) => s.value)), rational(0, 1)),
    ).toBe(true);

    // Build dynamic splits with $200 extra principal
    const splits = buildLoanPaymentSplits(created.state, sch, '2026-02-01', rational(200, 1));
    expect(splits).not.toBeNull();
    expect(splits!.length).toBe(4);
    expect(eqRational(sumRationals(splits!.map((s) => s.value)), rational(0, 1))).toBe(true);
    // Interest on $300,000 at 6%/12 = $1,500.00
    const interestSplit = splits!.find((s) => s.accountId === 'A000002')!;
    expect(eqRational(interestSplit.value, rational(1500, 1))).toBe(true);
    // Escrow split preserved at $450.00
    const escrowSplit = splits!.find((s) => s.accountId === 'A000003')!;
    expect(eqRational(escrowSplit.value, rational(450, 1))).toBe(true);
    // Extra $200 increases principal by $200 over base breakdown
    const baseBreak = computeLoanAmortizationBreakdown(
      rational(300000, 1),
      rational(6, 1),
      created.state.accounts[loanId].loan!.periodicPayment,
      12,
      100,
    );
    const loanSplit = splits!.find((s) => s.accountId === loanId)!;
    expect(
      eqRational(
        loanSplit.value,
        rational(
          baseBreak.principalPortion.num + 200n * baseBreak.principalPortion.denom,
          baseBreak.principalPortion.denom,
        ),
      ),
    ).toBe(true);

    // Update loan with a variable rate change on 2026-06-01
    const updated = applyLedgerCommand(created.state, {
      type: 'update-amortized-loan',
      spec: {
        accountId: loanId,
        name: 'Home Mortgage (ARM)',
        annualRatePercent: rational(550, 100),
        interestRateType: 'variable',
        interestRateHistory: {
          '2026-01-01': rational(6, 1),
          '2026-06-01': rational(550, 100),
        },
        termMonths: 360,
        periodicPayment: rational(170337, 100),
        interestCategoryId: 'A000002',
        paymentAccountId: 'A000001',
        additionalSplits: [
          { accountId: 'A000003', amount: rational(500, 1), memo: 'Updated escrow' },
        ],
      },
    });
    expect(updated.accounts[loanId].name).toBe('Home Mortgage (ARM)');
    expect(Object.keys(updated.accounts[loanId].loan!.interestRateHistory!)).toEqual([
      '2026-01-01',
      '2026-06-01',
    ]);
    // Split calculation on 2026-06-01 uses 5.5% ($1,375 interest on $300k) and $500 escrow
    const juneSplits = buildLoanPaymentSplits(updated, updated.schedules[schId], '2026-06-01')!;
    expect(
      eqRational(juneSplits.find((s) => s.accountId === 'A000002')!.value, rational(1375, 1)),
    ).toBe(true);
    expect(
      eqRational(juneSplits.find((s) => s.accountId === 'A000003')!.value, rational(500, 1)),
    ).toBe(true);
  });

  it('supports asset-loan (lending) with inverted payment/principal/interest signs', () => {
    const base = makeBaseState();
    const created = normalizeAndApplyLedgerCommand(base, {
      type: 'create-amortized-loan',
      spec: {
        name: 'Family Note Receivable',
        accountType: 'asset-loan',
        openingDate: '2026-01-01',
        principalAmount: rational(12000, 1),
        annualRatePercent: rational(6, 1),
        termMonths: 24,
        firstDueDate: '2026-02-01',
        paymentAccountId: 'A000001',
        interestCategoryId: 'A000004',
        disbursementAccountId: 'A000001',
      },
    });
    const loanId = created.createdIds.accountId!;
    const schId = created.createdIds.scheduleId!;
    const splits = buildLoanPaymentSplits(
      created.state,
      created.state.schedules[schId],
      '2026-02-01',
    )!;
    // Payment into checking should be positive, principal reduction negative, interest income negative
    expect(splits.find((s) => s.accountId === 'A000001')!.value.num > 0n).toBe(true);
    expect(splits.find((s) => s.accountId === loanId)!.value.num < 0n).toBe(true);
    expect(splits.find((s) => s.accountId === 'A000004')!.value.num < 0n).toBe(true);
    expect(eqRational(sumRationals(splits.map((s) => s.value)), rational(0, 1))).toBe(true);
  });
});

describe('Schedules: overdue autoEnter and calendar range helpers', () => {
  it('collects overdue autoEnter occurrences and calendar range occurrences accurately', () => {
    let state = makeBaseState();
    state = applyLedgerCommand(state, {
      type: 'upsert-schedule',
      schedule: {
        name: 'Auto Rent',
        type: 'bill',
        occurrence: 'monthly',
        occurrenceMultiplier: 1,
        startDate: '2026-01-01',
        nextDueDate: '2026-01-01',
        weekendOption: 'move-nothing',
        fixed: true,
        autoEnter: true,
        finished: false,
        recordedDates: [],
        templateTransaction: {
          id: '',
          uuid: '',
          postDate: '2026-01-01',
          commodity: 'USD',
          splits: [
            {
              id: 'S0001',
              accountId: 'A000001',
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: rational(-1500, 1),
              shares: rational(-1500, 1),
            },
            {
              id: 'S0002',
              accountId: 'A000002',
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: rational(1500, 1),
              shares: rational(1500, 1),
            },
          ],
        },
      },
    });

    const overdue = getOverdueAutoEnterOccurrences(state, '2026-03-05');
    expect(overdue.map((o) => o.rawDueDate)).toEqual(['2026-01-01', '2026-02-01', '2026-03-01']);

    const marchRange = getScheduleOccurrencesInRange(
      state,
      '2026-03-01',
      '2026-03-31',
      '2026-03-05',
    );
    expect(marchRange.length).toBe(1);
    expect(marchRange[0].adjustedDueDate).toBe('2026-03-01');
    expect(marchRange[0].touchedAccountIds).toEqual(['A000001', 'A000002']);
  });

  it('replaces KMyMoney INT64_MIN/100 autoCalc sentinel splits when entering a loan schedule', () => {
    const autoCalc = rational(-9223372036854775808n, 100n);
    let state = makeBaseState();

    // Loan account without interestCategoryId in KVP (real-world KMyMoney file)
    const loanRes = normalizeAndApplyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        name: 'KMyMoney Mortgage',
        type: 'loan',
        parentId: STANDARD_ACCOUNT_IDS.liability,
        institutionId: null,
        currencyId: 'USD',
        openingDate: '2026-01-01',
        closed: false,
        favorite: false,
        loan: {
          interestRatePercent: rational(6, 1),
          interestRateType: 'fixed',
          termMonths: 360,
          periodicPayment: rational(1500, 1),
          compoundingFrequency: 12,
        },
      },
    });
    state = loanRes.state;
    const loanId = loanRes.createdIds.accountId!;

    // Initial principal balance -$200,000
    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        postDate: '2026-01-01',
        commodity: 'USD',
        splits: [
          {
            accountId: loanId,
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(-200000, 1),
            shares: rational(-200000, 1),
          },
          {
            accountId: 'A000001',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(200000, 1),
            shares: rational(200000, 1),
          },
        ],
      },
    });

    // KMyMoney schedule template with INT64_MIN/100 autoCalc on loan + interest splits
    const schRes = normalizeAndApplyLedgerCommand(state, {
      type: 'upsert-schedule',
      schedule: {
        name: 'Mortgage Payment',
        type: 'loan-payment',
        occurrence: 'monthly',
        occurrenceMultiplier: 1,
        startDate: '2026-02-01',
        nextDueDate: '2026-02-01',
        weekendOption: 'move-nothing',
        fixed: true,
        autoEnter: false,
        finished: false,
        recordedDates: [],
        templateTransaction: {
          id: '',
          uuid: '',
          postDate: '2026-02-01',
          commodity: 'USD',
          splits: [
            {
              id: 'S0001',
              accountId: loanId,
              action: 'amortization',
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: autoCalc,
              shares: autoCalc,
            },
            {
              id: 'S0002',
              accountId: 'A000002',
              action: 'interest',
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: autoCalc,
              shares: autoCalc,
            },
            {
              id: 'S0003',
              accountId: 'A000001',
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: rational(-1500, 1),
              shares: rational(-1500, 1),
            },
          ],
        },
      },
    });
    state = schRes.state;
    const schId = schRes.createdIds.scheduleId!;

    // Entering the schedule must compute balanced P&I splits ($1,000 interest + $500 principal = $1,500)
    const entered = normalizeAndApplyLedgerCommand(state, {
      type: 'enter-schedule-occurrence',
      scheduleId: schId,
      rawDueDate: '2026-02-01',
      postDate: '2026-02-01',
    });
    const tx = entered.state.transactions[entered.createdIds.transactionId!]!;
    expect(eqRational(sumRationals(tx.splits.map((s) => s.value)), rational(0, 1))).toBe(true);
    expect(
      eqRational(tx.splits.find((s) => s.accountId === 'A000002')!.value, rational(1000, 1)),
    ).toBe(true);
    expect(eqRational(tx.splits.find((s) => s.accountId === loanId)!.value, rational(500, 1))).toBe(
      true,
    );
    expect(
      eqRational(tx.splits.find((s) => s.accountId === 'A000001')!.value, rational(-1500, 1)),
    ).toBe(true);
  });

  it('appends overdue and due-today scheduled rows inline into an account register with projected balances', () => {
    let state = makeBaseState();
    state = applyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        postDate: '2026-03-01',
        commodity: 'USD',
        splits: [
          {
            accountId: 'A000001',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(5000, 1),
            shares: rational(5000, 1),
          },
          {
            accountId: 'A000004',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(-5000, 1),
            shares: rational(-5000, 1),
          },
        ],
      },
    });
    // Overdue schedule (2026-03-10)
    state = applyLedgerCommand(state, {
      type: 'upsert-schedule',
      schedule: {
        name: 'Overdue Internet',
        type: 'bill',
        occurrence: 'monthly',
        occurrenceMultiplier: 1,
        startDate: '2026-03-10',
        nextDueDate: '2026-03-10',
        weekendOption: 'move-nothing',
        fixed: true,
        autoEnter: false,
        finished: false,
        recordedDates: [],
        templateTransaction: {
          id: '',
          uuid: '',
          postDate: '2026-03-10',
          commodity: 'USD',
          splits: [
            {
              id: 'S0001',
              accountId: 'A000001',
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: rational(-80, 1),
              shares: rational(-80, 1),
            },
            {
              id: 'S0002',
              accountId: 'A000002',
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: rational(80, 1),
              shares: rational(80, 1),
            },
          ],
        },
      },
    });
    // Future schedule (2026-03-25 — should NOT appear on referenceDate 2026-03-15)
    state = applyLedgerCommand(state, {
      type: 'upsert-schedule',
      schedule: {
        name: 'Future Rent',
        type: 'bill',
        occurrence: 'monthly',
        occurrenceMultiplier: 1,
        startDate: '2026-03-25',
        nextDueDate: '2026-03-25',
        weekendOption: 'move-nothing',
        fixed: true,
        autoEnter: false,
        finished: false,
        recordedDates: [],
        templateTransaction: {
          id: '',
          uuid: '',
          postDate: '2026-03-25',
          commodity: 'USD',
          splits: [
            {
              id: 'S0001',
              accountId: 'A000001',
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: rational(-1500, 1),
              shares: rational(-1500, 1),
            },
            {
              id: 'S0002',
              accountId: 'A000002',
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: rational(1500, 1),
              shares: rational(1500, 1),
            },
          ],
        },
      },
    });

    const baseRows = computeAccountRegisterRows(state, 'A000001');
    const items = appendDueScheduledRowsToRegister(
      state,
      state.accounts['A000001'],
      baseRows,
      '2026-03-15',
    );
    const schedRows = items.filter(isRegisterScheduledRow);
    expect(schedRows).toHaveLength(1);
    expect(schedRows[0].name).toBe('Overdue Internet');
    expect(schedRows[0].isOverdue).toBe(true);
    expect(eqRational(schedRows[0].amount, rational(-80, 1))).toBe(true);
    expect(eqRational(schedRows[0].projectedBalance, rational(4920, 1))).toBe(true);
  });

  it('advances every-half-month anchored on day 31 across 24 dates per year without skipping months', () => {
    let cur: string | null = '2026-01-31';
    const dates: string[] = [cur];
    for (let i = 0; i < 6; i++) {
      cur = advanceScheduleDate(cur!, 'every-half-month', 1, '2026-01-31', true);
      expect(cur).not.toBeNull();
      dates.push(cur!);
    }
    expect(dates).toEqual([
      '2026-01-31',
      '2026-02-15',
      '2026-02-28',
      '2026-03-15',
      '2026-03-31',
      '2026-04-15',
      '2026-04-30',
    ]);

    // Starting on 2026-02-28 with lastDayInMonth=true must step 15th / last-day (not 13th / 28th)
    let febCur: string | null = '2026-02-28';
    const febDates: string[] = [febCur];
    for (let i = 0; i < 4; i++) {
      febCur = advanceScheduleDate(febCur!, 'every-half-month', 1, '2026-02-28', true);
      expect(febCur).not.toBeNull();
      febDates.push(febCur!);
    }
    expect(febDates).toEqual([
      '2026-02-28',
      '2026-03-15',
      '2026-03-31',
      '2026-04-15',
      '2026-04-30',
    ]);
  });

  it('generates full amortization schedule for an interest-only balloon loan through final payoff', () => {
    // $100,000 at 6% APR ($500/mo interest-only) for 12 months with $100,000 balloon
    const result = generateAmortizationSchedule({
      startingPrincipal: rational(100000, 1),
      annualRatePercent: rational(6, 1),
      periodicPayment: rational(500, 1),
      paymentsPerYear: 12,
      smallestFraction: 100,
      startDate: '2026-02-01',
      frequency: 'monthly',
      termMonths: 12,
      finalPayment: rational(100000, 1),
    });
    expect(result.rows).toHaveLength(12);
    expect(eqRational(result.rows[0].principal, rational(0, 1))).toBe(true);
    expect(eqRational(result.rows[0].interest, rational(500, 1))).toBe(true);
    expect(eqRational(result.rows[11].endingBalance, rational(0, 1))).toBe(true);
    expect(eqRational(result.rows[11].principal, rational(100000, 1))).toBe(true);
  });
});
