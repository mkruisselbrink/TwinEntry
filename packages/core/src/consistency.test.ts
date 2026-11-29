// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { applyLedgerCommand } from './commands/normalize.js';
import { buildConsistencyRepairCommand, checkLedgerConsistency } from './consistency.js';
import { createEmptyLedgerState } from './defaults.js';
import { STANDARD_ACCOUNT_IDS, type LedgerState } from './entities.js';
import { parseRational, rational } from './rational.js';

function createBaseFixture(): LedgerState {
  let s = createEmptyLedgerState('USD', '2026-01-01');
  s = applyLedgerCommand(s, {
    type: 'upsert-institution',
    institution: { id: 'I000001', name: 'First Bank' },
  });
  s = applyLedgerCommand(s, {
    type: 'upsert-account',
    account: {
      id: 'A000001',
      name: 'Checking',
      type: 'checking',
      parentId: STANDARD_ACCOUNT_IDS.asset,
      institutionId: 'I000001',
      currencyId: 'USD',
      closed: false,
      favorite: true,
    },
  });
  s = applyLedgerCommand(s, {
    type: 'upsert-account',
    account: {
      id: 'A000002',
      name: 'Groceries',
      type: 'expense',
      parentId: STANDARD_ACCOUNT_IDS.expense,
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
  });
  s = applyLedgerCommand(s, {
    type: 'upsert-account',
    account: {
      id: 'A000003',
      name: 'Euro Wallet',
      type: 'cash',
      parentId: STANDARD_ACCOUNT_IDS.asset,
      institutionId: null,
      currencyId: 'EUR',
      closed: false,
      favorite: false,
    },
  });
  s = applyLedgerCommand(s, {
    type: 'upsert-payee',
    payee: { id: 'P000001', name: 'Corner Market', defaultAccountId: 'A000002' },
  });
  s = applyLedgerCommand(s, {
    type: 'upsert-tag',
    tag: { id: 'G000001', name: 'Household', color: '#2563eb' },
  });
  return s;
}

describe('checkLedgerConsistency & buildConsistencyRepairCommand', () => {
  it('reports zero findings on an empty book and a valid multi-entity book', () => {
    const empty = createEmptyLedgerState('USD', '2026-01-01');
    const emptyRep = checkLedgerConsistency(empty, { asOfDate: '2026-04-15' });
    expect(emptyRep.findings).toEqual([]);
    expect(emptyRep.errorCount).toBe(0);
    expect(emptyRep.warningCount).toBe(0);
    expect(buildConsistencyRepairCommand(empty)).toBeNull();

    let s = createBaseFixture();
    s = applyLedgerCommand(s, {
      type: 'upsert-transaction',
      transaction: {
        postDate: '2026-02-10',
        commodity: 'USD',
        splits: [
          {
            accountId: 'A000001',
            payeeId: 'P000001',
            tagIds: ['G000001'],
            reconcileState: 'not-reconciled',
            value: rational(-4250n, 100n),
            shares: rational(-4250n, 100n),
          },
          {
            accountId: 'A000002',
            payeeId: 'P000001',
            tagIds: ['G000001'],
            reconcileState: 'not-reconciled',
            value: rational(4250n, 100n),
            shares: rational(4250n, 100n),
          },
        ],
      },
    });
    const rep = checkLedgerConsistency(s, { asOfDate: '2026-04-15' });
    expect(rep.findings).toEqual([]);
  });

  it('does not flag valid Return of Capital, stock-split, or add-shares investment transactions', () => {
    let s = createBaseFixture();
    s = applyLedgerCommand(s, {
      type: 'upsert-security',
      security: {
        id: 'E000001',
        name: 'Index ETF',
        symbol: 'VTI',
        type: 'stock',
        tradingCurrency: 'USD',
        smallestAccountFraction: 10000,
        pricePrecision: 4,
      },
    });
    s = applyLedgerCommand(s, {
      type: 'upsert-account',
      account: {
        id: 'A000010',
        name: 'Brokerage Portfolio',
        type: 'investment',
        parentId: STANDARD_ACCOUNT_IDS.asset,
        institutionId: 'I000001',
        currencyId: 'USD',
        brokerageAccountId: 'A000001',
        closed: false,
        favorite: false,
      },
    });
    s = applyLedgerCommand(s, {
      type: 'upsert-account',
      account: {
        id: 'A000011',
        name: 'VTI',
        type: 'stock',
        parentId: 'A000010',
        institutionId: 'I000001',
        currencyId: 'E000001',
        closed: false,
        favorite: false,
      },
    });
    s = applyLedgerCommand(s, {
      type: 'upsert-price',
      price: {
        fromId: 'E000001',
        toId: 'USD',
        date: '2026-01-15',
        rate: rational(250n, 1n),
        source: 'Manual',
      },
    });
    s = applyLedgerCommand(s, {
      type: 'record-investment-trade',
      spec: {
        action: 'buy',
        postDate: '2026-01-15',
        investmentAccountId: 'A000010',
        securityId: 'E000001',
        brokerageAccountId: 'A000001',
        shares: rational(10n, 1n),
        pricePerShare: rational(250n, 1n),
      },
    });
    s = applyLedgerCommand(s, {
      type: 'record-investment-trade',
      spec: {
        action: 'return-of-capital',
        postDate: '2026-02-01',
        investmentAccountId: 'A000010',
        securityId: 'E000001',
        brokerageAccountId: 'A000001',
        dividendCashAmount: rational(50n, 1n),
      },
    });
    s = applyLedgerCommand(s, {
      type: 'record-investment-trade',
      spec: {
        action: 'stock-split',
        postDate: '2026-03-01',
        investmentAccountId: 'A000010',
        securityId: 'E000001',
        shares: rational(2n, 1n),
      },
    });
    s = applyLedgerCommand(s, {
      type: 'record-investment-trade',
      spec: {
        action: 'add-shares',
        postDate: '2026-03-10',
        investmentAccountId: 'A000010',
        securityId: 'E000001',
        shares: rational(5n, 1n),
      },
    });

    const rep = checkLedgerConsistency(s, { asOfDate: '2026-04-15' });
    expect(rep.findings).toEqual([]);
  });

  it('detects unbalanced transactions, zero-split transactions, and missing split accounts without unsafe auto-repair', () => {
    const base = createBaseFixture();
    const broken: LedgerState = {
      ...base,
      transactions: {
        T000000000000000001: {
          id: 'T000000000000000001',
          uuid: 'u-unbal',
          postDate: '2026-02-05',
          commodity: 'USD',
          splits: [
            {
              id: 'S0001',
              accountId: 'A000001',
              payeeId: 'P999999',
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: rational(-100n, 1n),
              shares: rational(-100n, 1n),
            },
            {
              id: 'S0002',
              accountId: 'A000002',
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: rational(90n, 1n),
              shares: rational(90n, 1n),
            },
          ],
        },
        T000000000000000002: {
          id: 'T000000000000000002',
          uuid: 'u-empty',
          postDate: '2026-02-06',
          commodity: 'XYZ',
          splits: [],
        },
        T000000000000000003: {
          id: 'T000000000000000003',
          uuid: 'u-missing-acct',
          postDate: '2026-02-07',
          commodity: 'USD',
          splits: [
            {
              id: 'S0001',
              accountId: 'A000001',
              payeeId: 'P999999',
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: rational(-20n, 1n),
              shares: rational(-20n, 1n),
            },
            {
              id: 'S0002',
              accountId: 'A999999',
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: rational(20n, 1n),
              shares: rational(20n, 1n),
            },
          ],
        },
      },
    };

    const rep = checkLedgerConsistency(broken);
    expect(rep.errorCount).toBe(4);
    expect(rep.findings.some((f) => f.id === 'tx-unbalanced:T000000000000000001')).toBe(true);
    expect(rep.findings.some((f) => f.id === 'tx-unbalanced:T000000000000000002')).toBe(true);
    expect(rep.findings.some((f) => f.id === 'tx-commodity:T000000000000000002')).toBe(true);
    expect(rep.findings.some((f) => f.id === 'tx-missing-acct:T000000000000000003:S0002')).toBe(
      true,
    );
    // Dangling payee on an unbalanced or missing-account transaction must NOT be marked repairable
    expect(rep.repairableCount).toBe(0);
    expect(buildConsistencyRepairCommand(broken)).toBeNull();
  });

  it('composes multiple repairs on the same account and across payees, budgets, reports, transactions, schedules, and implied prices without clobbering', () => {
    let s = createBaseFixture();
    // Create a valid FX transfer without adding a price entry yet -> missing implied EUR->USD price
    s = applyLedgerCommand(s, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000010',
        postDate: '2026-02-12',
        commodity: 'USD',
        splits: [
          {
            accountId: 'A000001',
            payeeId: 'P000001',
            tagIds: ['G000001'],
            reconcileState: 'not-reconciled',
            value: rational(-110n, 1n),
            shares: rational(-110n, 1n),
          },
          {
            accountId: 'A000003',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(110n, 1n),
            shares: rational(100n, 1n),
          },
        ],
      },
    });

    // Inject multiple repairable anomalies, including 3 distinct issues on the SAME account A000005
    const mutated: LedgerState = {
      ...s,
      accounts: {
        ...s.accounts,
        A000005: {
          id: 'A000005',
          uuid: 'u-acct-5',
          name: 'Multi-Issue Portfolio',
          type: 'loan',
          parentId: STANDARD_ACCOUNT_IDS.liability,
          institutionId: 'I999999',
          brokerageAccountId: 'A888888',
          currencyId: 'USD',
          closed: false,
          favorite: false,
          lastReconciledDate: '2026-01-31',
          reconciliationHistory: {
            '2026-01-31': rational(-500n, 1n),
            '2026-02-28': rational(-450n, 1n),
          },
          loan: {
            interestRatePercent: parseRational('5/1'),
            interestRateType: 'fixed',
            periodicPayment: rational(100n, 1n),
            scheduleId: 'SCH999999',
          },
        },
      },
      payees: {
        ...s.payees,
        P000001: { ...s.payees['P000001'], defaultAccountId: 'A777777' },
      },
      transactions: {
        ...s.transactions,
        T000000000000000010: {
          ...s.transactions['T000000000000000010'],
          splits: s.transactions['T000000000000000010'].splits.map((sp, i) =>
            i === 0 ? { ...sp, payeeId: 'P666666', tagIds: ['G000001', 'G666666'] } : sp,
          ),
        },
      },
      schedules: {
        SCH000001: {
          id: 'SCH000001',
          uuid: 'u-sch-1',
          name: 'Monthly Groceries',
          type: 'bill',
          occurrence: 'monthly',
          occurrenceMultiplier: 1,
          startDate: '2026-01-01',
          nextDueDate: '2026-03-01',
          weekendOption: 'move-nothing',
          fixed: true,
          autoEnter: false,
          finished: false,
          recordedDates: [],
          templateTransaction: {
            id: '',
            uuid: 'u-sch-tmpl',
            postDate: '2026-03-01',
            commodity: 'USD',
            splits: [
              {
                id: 'S0001',
                accountId: 'A000001',
                payeeId: 'P555555',
                tagIds: ['G555555'],
                reconcileState: 'not-reconciled',
                value: rational(-50n, 1n),
                shares: rational(-50n, 1n),
              },
              {
                id: 'S0002',
                accountId: 'A000002',
                tagIds: [],
                reconcileState: 'not-reconciled',
                value: rational(50n, 1n),
                shares: rational(50n, 1n),
              },
            ],
          },
        },
      },
      budgets: {
        B000001: {
          id: 'B000001',
          uuid: 'u-bud-1',
          name: '2026 Budget',
          startDate: '2026-01-01',
          allocations: {
            A000002: {
              accountId: 'A000002',
              level: 'monthly',
              includeSubaccounts: false,
              periods: { '2026-01-01': rational(400n, 1n) },
            },
            A444444: {
              accountId: 'A444444',
              level: 'monthly',
              includeSubaccounts: false,
              periods: { '2026-01-01': rational(100n, 1n) },
            },
          },
        },
      },
      reports: {
        R000001: {
          id: 'R000001',
          uuid: 'u-rep-1',
          name: 'Stale Saved Report',
          kind: 'transactions',
          interval: 'month',
          budgetId: 'B999999',
          accountIds: ['A000001', 'A333333'],
          categoryIds: ['A333334'],
          filter: {
            payeeIds: ['P000001', 'P333333'],
            tagIds: ['G333333'],
          },
        },
        R000002: {
          id: 'R000002',
          uuid: 'u-rep-2',
          name: 'All Filters Deleted Report',
          kind: 'transactions',
          interval: 'month',
          filter: {
            tagIds: ['G333333'],
          },
        },
      },
    };

    const initialReport = checkLedgerConsistency(mutated, { asOfDate: '2026-04-15' });
    expect(initialReport.errorCount).toBe(0);
    expect(initialReport.warningCount).toBe(11);
    expect(initialReport.repairableCount).toBe(11);

    const repairCmd = buildConsistencyRepairCommand(mutated, { asOfDate: '2026-04-15' });
    expect(repairCmd).not.toBeNull();
    // Deduped account commands: only 1 upsert-account emitted for A000005 despite 4 repairs on it
    if (repairCmd?.type === 'batch') {
      const acctUpserts = repairCmd.commands.filter(
        (c) => c.type === 'upsert-account' && c.account.id === 'A000005',
      );
      expect(acctUpserts).toHaveLength(1);
    }

    const repaired = applyLedgerCommand(mutated, repairCmd!);
    const afterReport = checkLedgerConsistency(repaired, { asOfDate: '2026-04-15' });
    expect(afterReport.findings).toEqual([]);
    expect(buildConsistencyRepairCommand(repaired, { asOfDate: '2026-04-15' })).toBeNull();

    // Verify scrubbed report arrays omit empty [] properties and collapse empty filter to undefined
    expect(repaired.reports['R000001'].budgetId).toBeUndefined();
    expect(repaired.reports['R000001'].accountIds).toEqual(['A000001']);
    expect(repaired.reports['R000001'].categoryIds).toBeUndefined();
    expect(repaired.reports['R000001'].filter).toEqual({ payeeIds: ['P000001'] });
    expect(repaired.reports['R000002'].filter).toBeUndefined();

    // Verify all 4 fields on A000005 were repaired simultaneously without clobbering
    const fixedAcct = repaired.accounts['A000005'];
    expect(fixedAcct.institutionId).toBeNull();
    expect(fixedAcct.brokerageAccountId).toBeUndefined();
    expect(fixedAcct.loan?.scheduleId).toBeUndefined();
    expect(fixedAcct.lastReconciledDate).toBe('2026-02-28');

    // Verify valid tag G000001 was preserved while G666666 and P666666 were scrubbed
    expect(repaired.transactions['T000000000000000010'].splits[0].payeeId).toBeUndefined();
    expect(repaired.transactions['T000000000000000010'].splits[0].tagIds).toEqual(['G000001']);

    // Verify implied EUR -> USD rate 11/10 on 2026-02-12 was recorded
    expect(repaired.prices).toHaveLength(1);
    expect(repaired.prices[0]).toMatchObject({
      fromId: 'EUR',
      toId: 'USD',
      date: '2026-02-12',
      rate: rational(11n, 10n),
    });
  });

  it('flags reconciled splits dated after latest statement, closed-account active schedules, parent cycles, and unpriced foreign balances', () => {
    let s = createBaseFixture();
    // EUR opening deposit inside EUR-denominated transaction (no implied USD rate!)
    s = applyLedgerCommand(s, {
      type: 'upsert-account',
      account: {
        id: 'A000020',
        name: 'Opening Balances EUR',
        type: 'equity',
        parentId: STANDARD_ACCOUNT_IDS.equity,
        institutionId: null,
        currencyId: 'EUR',
        closed: false,
        favorite: false,
      },
    });
    s = applyLedgerCommand(s, {
      type: 'upsert-transaction',
      transaction: {
        id: 'T000000000000000020',
        postDate: '2026-01-05',
        commodity: 'EUR',
        splits: [
          {
            accountId: 'A000003',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(250n, 1n),
            shares: rational(250n, 1n),
          },
          {
            accountId: 'A000020',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: rational(-250n, 1n),
            shares: rational(-250n, 1n),
          },
        ],
      },
    });

    // Add closed account + active schedule + reconciled split dated after statement date + cyclic accounts
    const mutated: LedgerState = {
      ...s,
      accounts: {
        ...s.accounts,
        A000001: {
          ...s.accounts['A000001'],
          lastReconciledDate: '2026-01-31',
          reconciliationHistory: { '2026-01-31': rational(0n, 1n) },
        },
        A000030: {
          id: 'A000030',
          uuid: 'u-closed',
          name: 'Old Closed Checking',
          type: 'checking',
          parentId: STANDARD_ACCOUNT_IDS.asset,
          institutionId: null,
          currencyId: 'USD',
          closed: true,
          favorite: false,
        },
        A000090: {
          id: 'A000090',
          uuid: 'u-cyc-1',
          name: 'Cycle A',
          type: 'asset',
          parentId: 'A000091',
          institutionId: 'I999999',
          currencyId: 'USD',
          closed: false,
          favorite: false,
        },
        A000091: {
          id: 'A000091',
          uuid: 'u-cyc-2',
          name: 'Cycle B',
          type: 'asset',
          parentId: 'A000090',
          institutionId: null,
          currencyId: 'USD',
          closed: false,
          favorite: false,
        },
      },
      transactions: {
        ...s.transactions,
        T000000000000000021: {
          id: 'T000000000000000021',
          uuid: 'u-rec-late',
          postDate: '2026-02-15',
          commodity: 'USD',
          splits: [
            {
              id: 'S0001',
              accountId: 'A000001',
              tagIds: [],
              reconcileState: 'reconciled',
              reconcileDate: '2026-02-15',
              value: rational(-15n, 1n),
              shares: rational(-15n, 1n),
            },
            {
              id: 'S0002',
              accountId: 'A000002',
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: rational(15n, 1n),
              shares: rational(15n, 1n),
            },
          ],
        },
      },
      schedules: {
        SCH000010: {
          id: 'SCH000010',
          uuid: 'u-sch-closed',
          name: 'Bill on Closed Account',
          type: 'bill',
          occurrence: 'monthly',
          occurrenceMultiplier: 1,
          startDate: '2026-01-01',
          nextDueDate: '2026-04-01',
          weekendOption: 'move-nothing',
          fixed: true,
          autoEnter: false,
          finished: false,
          recordedDates: [],
          templateTransaction: {
            id: '',
            uuid: 'u-sch-closed-tmpl',
            postDate: '2026-04-01',
            commodity: 'USD',
            splits: [
              {
                id: 'S0001',
                accountId: 'A000030',
                tagIds: [],
                reconcileState: 'not-reconciled',
                value: rational(-30n, 1n),
                shares: rational(-30n, 1n),
              },
              {
                id: 'S0002',
                accountId: 'A000002',
                tagIds: [],
                reconcileState: 'not-reconciled',
                value: rational(30n, 1n),
                shares: rational(30n, 1n),
              },
            ],
          },
        },
      },
    };

    const rep = checkLedgerConsistency(mutated, { asOfDate: '2026-04-15' });
    expect(rep.findings.some((f) => f.id === 'acct-cycle:A000090')).toBe(true);
    expect(rep.findings.some((f) => f.id === 'acct-cycle:A000091')).toBe(true);
    // Dangling institution on cyclic account A000090 is guarded against throwing upsert-account
    const cycInst = rep.findings.find((f) => f.id === 'acct-institution:A000090');
    expect(cycInst?.repairable).toBe(false);

    expect(rep.findings.some((f) => f.id === 'unpriced-account:A000003')).toBe(true);
    expect(rep.findings.some((f) => f.id === 'rec-after-stmt:T000000000000000021:S0001')).toBe(
      true,
    );
    expect(rep.findings.some((f) => f.id === 'sch-closed-acct:SCH000010')).toBe(true);
  });

  it('accepts KMyMoney autoCalc loan schedule sentinels without false sch-unbalanced errors and honors endDate completion', () => {
    const base = createBaseFixture();
    const autoCalcSentinel = parseRational('-9223372036854775808/100');
    const stateWithAutoCalc: LedgerState = {
      ...base,
      accounts: {
        ...base.accounts,
        A000040: {
          id: 'A000040',
          uuid: 'u-loan',
          name: 'AutoCalc Mortgage',
          type: 'loan',
          parentId: STANDARD_ACCOUNT_IDS.liability,
          institutionId: null,
          currencyId: 'USD',
          closed: false,
          favorite: false,
        },
        A000041: {
          id: 'A000041',
          uuid: 'u-closed-2',
          name: 'Retired Checking',
          type: 'checking',
          parentId: STANDARD_ACCOUNT_IDS.asset,
          institutionId: null,
          currencyId: 'USD',
          closed: true,
          favorite: false,
        },
      },
      schedules: {
        SCH000020: {
          id: 'SCH000020',
          uuid: 'u-sch-autocalc',
          name: 'KMyMoney AutoCalc Mortgage Payment',
          type: 'loan-payment',
          occurrence: 'monthly',
          occurrenceMultiplier: 1,
          startDate: '2026-01-01',
          nextDueDate: '2026-04-01',
          weekendOption: 'move-nothing',
          fixed: true,
          autoEnter: false,
          finished: false,
          recordedDates: [],
          templateTransaction: {
            id: '',
            uuid: 'u-sch-autocalc-tmpl',
            postDate: '2026-04-01',
            commodity: 'USD',
            splits: [
              {
                id: 'S0001',
                accountId: 'A000001',
                payeeId: 'P999999',
                tagIds: [],
                reconcileState: 'not-reconciled',
                value: rational(-1500n, 1n),
                shares: rational(-1500n, 1n),
              },
              {
                id: 'S0002',
                accountId: 'A000040',
                tagIds: [],
                reconcileState: 'not-reconciled',
                action: 'amortization',
                value: autoCalcSentinel,
                shares: autoCalcSentinel,
              },
              {
                id: 'S0003',
                accountId: 'A000002',
                tagIds: [],
                reconcileState: 'not-reconciled',
                action: 'interest',
                value: autoCalcSentinel,
                shares: autoCalcSentinel,
              },
            ],
          },
        },
        SCH000021: {
          id: 'SCH000021',
          uuid: 'u-sch-ended',
          name: 'Ended Schedule on Closed Account',
          type: 'bill',
          occurrence: 'monthly',
          occurrenceMultiplier: 1,
          startDate: '2025-01-01',
          endDate: '2025-12-31',
          nextDueDate: '2026-01-01',
          weekendOption: 'move-nothing',
          fixed: true,
          autoEnter: false,
          finished: false,
          recordedDates: [],
          templateTransaction: {
            id: '',
            uuid: 'u-sch-ended-tmpl',
            postDate: '2026-01-01',
            commodity: 'USD',
            splits: [
              {
                id: 'S0001',
                accountId: 'A000041',
                tagIds: [],
                reconcileState: 'not-reconciled',
                value: rational(-20n, 1n),
                shares: rational(-20n, 1n),
              },
              {
                id: 'S0002',
                accountId: 'A000002',
                tagIds: [],
                reconcileState: 'not-reconciled',
                value: rational(20n, 1n),
                shares: rational(20n, 1n),
              },
            ],
          },
        },
      },
    };

    const rep = checkLedgerConsistency(stateWithAutoCalc, { asOfDate: '2026-04-15' });
    expect(rep.errorCount).toBe(0);
    expect(rep.findings.some((f) => f.id === 'sch-unbalanced:SCH000020')).toBe(false);
    expect(rep.findings.some((f) => f.id === 'sch-closed-acct:SCH000021')).toBe(false);
    // Dangling payee on autoCalc schedule IS repairable!
    expect(rep.findings.map((f) => f.id)).toEqual(['sch-dangling-meta:SCH000020']);
    expect(rep.repairableCount).toBe(1);

    const cmd = buildConsistencyRepairCommand(stateWithAutoCalc);
    const repaired = applyLedgerCommand(stateWithAutoCalc, cmd!);
    expect(checkLedgerConsistency(repaired, { asOfDate: '2026-04-15' }).findings).toEqual([]);
  });
});
