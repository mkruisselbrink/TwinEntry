// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { validateAccountDialogDraft } from './account-hierarchy.js';
import { evaluateAccountBalanceLimits } from './balances.js';
import { applyLedgerCommand, normalizeAndApplyLedgerCommand } from './commands/normalize.js';
import { buildConsistencyRepairCommand, checkLedgerConsistency } from './consistency.js';
import { createEmptyLedgerState } from './defaults.js';
import type { Account, LedgerState } from './entities.js';
import { parseRational, rational } from './rational.js';
import {
  buildDuplicateTransactionCommand,
  buildScheduleDraftFromTransaction,
  buildTemplateDraftFromTransaction,
  buildTransactionDraftFromTemplate,
} from './register-actions.js';

function createBaseLedger(): LedgerState {
  let s = createEmptyLedgerState('USD', '2026-01-01');
  const accounts: Array<Omit<Account, 'uuid'>> = [
    {
      id: 'A000001',
      name: 'Checking',
      type: 'checking',
      parentId: 'AStd::Asset',
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: true,
    },
    {
      id: 'A000002',
      name: 'Savings',
      type: 'savings',
      parentId: 'AStd::Asset',
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
    {
      id: 'A000003',
      name: 'Euro Checking',
      type: 'checking',
      parentId: 'AStd::Asset',
      institutionId: null,
      currencyId: 'EUR',
      closed: false,
      favorite: false,
    },
    {
      id: 'A000004',
      name: 'Brokerage',
      type: 'investment',
      parentId: 'AStd::Asset',
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
    {
      id: 'A000005',
      name: 'Visa Card',
      type: 'credit-card',
      parentId: 'AStd::Liability',
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
    {
      id: 'A000006',
      name: 'Closed Checking',
      type: 'checking',
      parentId: 'AStd::Asset',
      institutionId: null,
      currencyId: 'USD',
      closed: true,
      favorite: false,
    },
    {
      id: 'A000020',
      name: 'Groceries',
      type: 'expense',
      parentId: 'AStd::Expense',
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
    {
      id: 'A000021',
      name: 'Supplies',
      type: 'expense',
      parentId: 'AStd::Expense',
      institutionId: null,
      currencyId: 'USD',
      closed: false,
      favorite: false,
    },
  ];
  for (const acct of accounts) {
    s = applyLedgerCommand(s, { type: 'upsert-account', account: acct });
  }
  s = applyLedgerCommand(s, {
    type: 'upsert-payee',
    payee: { id: 'P000001', name: 'Co-op Market' },
  });
  s = applyLedgerCommand(s, {
    type: 'upsert-payee',
    payee: { id: 'P000002', name: 'Co-op Alias' },
  });
  s = applyLedgerCommand(s, {
    type: 'upsert-tag',
    tag: { id: 'G000001', name: 'Household', closed: false },
  });
  s = applyLedgerCommand(s, {
    type: 'upsert-tag',
    tag: { id: 'G000002', name: 'Reimbursable', closed: false },
  });
  s = applyLedgerCommand(s, {
    type: 'upsert-security',
    security: {
      id: 'E000001',
      name: 'ACME Corp',
      symbol: 'ACME',
      type: 'stock',
      tradingCurrency: 'USD',
      smallestAccountFraction: 10000,
      pricePrecision: 4,
    },
  });
  s = applyLedgerCommand(s, {
    type: 'upsert-account',
    account: {
      id: 'A000007',
      name: 'ACME Corp',
      type: 'stock',
      parentId: 'A000004',
      institutionId: null,
      currencyId: 'E000001',
      closed: false,
      favorite: false,
    },
  });
  s = applyLedgerCommand(s, {
    type: 'upsert-transaction',
    transaction: {
      id: 'T000000000000000001',
      postDate: '2026-03-15',
      commodity: 'USD',
      memo: 'Weekly market',
      bankId: 'FIT-TX-1',
      kmyMeta: {
        kvp: {
          'te-import-review': 'pending',
          'te-matched-import': '[]',
          'te-voided': 'yes',
          'te-void-date': '2026-03-20',
          'te-check-print-status': 'printed',
          'custom-user-kvp': 'keep-me',
        },
      },
      splits: [
        {
          id: 'S0001',
          accountId: 'A000001',
          payeeId: 'P000001',
          tagIds: ['G000001'],
          reconcileState: 'cleared',
          reconcileDate: '2026-03-31',
          bankId: 'FIT-SP-1',
          number: '105',
          value: parseRational('-85.50'),
          shares: parseRational('-85.50'),
          kmyMeta: { kvp: { 'te-check-print-status': 'printed', 'note-extra': 'yes' } },
        },
        {
          id: 'S0002',
          accountId: 'A000020',
          tagIds: ['G000001'],
          reconcileState: 'not-reconciled',
          value: parseRational('60.00'),
          shares: parseRational('60.00'),
        },
        {
          id: 'S0003',
          accountId: 'A000021',
          tagIds: ['G000002'],
          reconcileState: 'not-reconciled',
          value: parseRational('25.50'),
          shares: parseRational('25.50'),
        },
      ],
    },
  });
  return s;
}

describe('Single-row ergonomics', () => {
  it('duplicates transactions stripping IDs, UUIDs, bankId, reconcileDate, and transient te-* KVPs', () => {
    const state = createBaseLedger();
    const dupCmd = buildDuplicateTransactionCommand(state, 'T000000000000000001', '2026-04-15');
    const exec = normalizeAndApplyLedgerCommand(state, dupCmd);
    const createdId = exec.createdIds.transactionId!;
    expect(createdId).not.toBe('T000000000000000001');

    const dup = exec.state.transactions[createdId];
    expect(dup.postDate).toBe('2026-04-15');
    expect(dup.uuid).not.toBe(state.transactions['T000000000000000001'].uuid);
    expect(dup.bankId).toBeUndefined();
    expect(dup.memo).toBe('Weekly market');
    expect(dup.kmyMeta?.kvp).toEqual({ 'custom-user-kvp': 'keep-me' });
    expect(dup.splits).toHaveLength(3);
    expect(dup.splits[0].reconcileState).toBe('not-reconciled');
    expect(dup.splits[0].reconcileDate).toBeUndefined();
    expect(dup.splits[0].bankId).toBeUndefined();
    expect(dup.splits[0].payeeId).toBe('P000001');
    expect(dup.splits[0].tagIds).toEqual(['G000001']);
    expect(dup.splits[0].kmyMeta?.kvp).toEqual({ 'note-extra': 'yes' });
  });

  it('moves a transaction split between accounts and enforces all guards including FX', () => {
    let state = createBaseLedger();

    // Same-currency move succeeds
    const moved = applyLedgerCommand(state, {
      type: 'move-transaction-account',
      transactionId: 'T000000000000000001',
      fromAccountId: 'A000001',
      toAccountId: 'A000002',
    });
    expect(moved.transactions['T000000000000000001'].splits[0].accountId).toBe('A000002');

    // Cross-currency without FX rate throws
    expect(() =>
      applyLedgerCommand(state, {
        type: 'move-transaction-account',
        transactionId: 'T000000000000000001',
        fromAccountId: 'A000001',
        toAccountId: 'A000003',
      }),
    ).toThrow(/exchange rate/i);

    // Cross-currency WITH FX rate succeeds cleanly
    state = applyLedgerCommand(state, {
      type: 'upsert-price',
      price: {
        fromId: 'USD',
        toId: 'EUR',
        date: '2026-03-01',
        rate: rational(9, 10),
        source: 'Manual',
      },
    });
    const movedFx = applyLedgerCommand(state, {
      type: 'move-transaction-account',
      transactionId: 'T000000000000000001',
      fromAccountId: 'A000001',
      toAccountId: 'A000003',
    });
    const movedSplit = movedFx.transactions['T000000000000000001'].splits[0];
    expect(movedSplit.accountId).toBe('A000003');
    expect(movedSplit.shares).toEqual(parseRational('-76.95'));
    expect(movedSplit.price).toBeDefined();

    // Guard: closed, missing, category, investment, stock, duplicate-split
    for (const badTarget of ['A999999', 'A000006', 'A000020', 'A000004', 'A000007', 'A000001']) {
      expect(() =>
        applyLedgerCommand(state, {
          type: 'move-transaction-account',
          transactionId: 'T000000000000000001',
          fromAccountId: 'A000001',
          toAccountId: badTarget,
        }),
      ).toThrow();
    }

    // Guard: reconciled or frozen split
    const recState = applyLedgerCommand(state, {
      type: 'finish-reconciliation',
      accountId: 'A000001',
      statementDate: '2026-03-31',
      endingBalance: parseRational('-85.50'),
    });
    expect(() =>
      applyLedgerCommand(recState, {
        type: 'move-transaction-account',
        transactionId: 'T000000000000000001',
        fromAccountId: 'A000001',
        toAccountId: 'A000002',
      }),
    ).toThrow(/reconciled or frozen/i);

    // Guard: investment transaction
    const invExec = normalizeAndApplyLedgerCommand(state, {
      type: 'upsert-transaction',
      transaction: {
        postDate: '2026-03-20',
        commodity: 'USD',
        splits: [
          {
            accountId: 'A000007',
            tagIds: [],
            reconcileState: 'not-reconciled',
            action: 'buy-shares',
            value: parseRational('100.00'),
            shares: parseRational('2.00'),
          },
          {
            accountId: 'A000001',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: parseRational('-100.00'),
            shares: parseRational('-100.00'),
          },
        ],
      },
    });
    expect(() =>
      applyLedgerCommand(invExec.state, {
        type: 'move-transaction-account',
        transactionId: invExec.createdIds.transactionId!,
        fromAccountId: 'A000001',
        toAccountId: 'A000002',
      }),
    ).toThrow(/investment/i);
  });

  it('builds a clean monthly schedule draft from an existing transaction', () => {
    const state = createBaseLedger();
    const draft = buildScheduleDraftFromTransaction(state, 'T000000000000000001', 'A000001');
    expect(draft.occurrence).toBe('monthly');
    expect(draft.nextDueDate).toBe('2026-04-15');
    expect(draft.type).toBe('bill');
    expect(draft.templateTransaction.bankId).toBeUndefined();
    expect(draft.templateTransaction.kmyMeta?.kvp).toEqual({ 'custom-user-kvp': 'keep-me' });
    expect(draft.templateTransaction.splits[0].reconcileState).toBe('not-reconciled');
    expect(draft.templateTransaction.splits[0].bankId).toBeUndefined();

    const exec = normalizeAndApplyLedgerCommand(state, {
      type: 'upsert-schedule',
      schedule: draft,
    });
    expect(exec.createdIds.scheduleId).toBe('SCH000001');
  });
});

describe('Memorized Transaction Templates & Tag Lifecycle', () => {
  it('supports template CRUD, recall, entity lifecycle guards/remaps, tag reassignment, and consistency audit', () => {
    let state = createBaseLedger();
    const draft = buildTemplateDraftFromTransaction(state, 'T000000000000000001', 'Weekly Co-op');
    const created = normalizeAndApplyLedgerCommand(state, {
      type: 'upsert-transaction-template',
      template: draft,
    });
    const tmplId = created.createdIds.templateId!;
    expect(tmplId).toBe('TMPL000001');
    state = created.state;
    expect(state.fileMeta.nextCounters.transactionTemplate).toBe(2);

    // Recall onto another account rewires primary split to Savings
    const recalledInput = buildTransactionDraftFromTemplate(state, tmplId, 'A000002', '2026-04-20');
    expect(recalledInput.postDate).toBe('2026-04-20');
    expect(recalledInput.splits[0].accountId).toBe('A000002');
    expect(recalledInput.splits[1].accountId).toBe('A000020');

    // delete-account rejects account referenced only in template.splits
    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        id: 'A000022',
        name: 'Template Only Category',
        type: 'expense',
        parentId: 'AStd::Expense',
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: false,
      },
    });
    const tmplOnlyExec = normalizeAndApplyLedgerCommand(state, {
      type: 'upsert-transaction-template',
      template: {
        name: 'Template Only Ref',
        defaultAccountId: 'A000006',
        commodity: 'USD',
        splits: [
          {
            accountId: 'A000001',
            tagIds: [],
            value: parseRational('-10'),
            shares: parseRational('-10'),
          },
          {
            accountId: 'A000022',
            tagIds: [],
            value: parseRational('10'),
            shares: parseRational('10'),
          },
        ],
      },
    });
    state = tmplOnlyExec.state;
    const tmplOnlyId = tmplOnlyExec.createdIds.templateId!;

    expect(() =>
      applyLedgerCommand(state, { type: 'delete-account', accountId: 'A000022' }),
    ).toThrow(/transaction templates/i);

    // delete-account clears template.defaultAccountId when account is unused in splits
    state = applyLedgerCommand(state, { type: 'delete-account', accountId: 'A000006' });
    expect(state.transactionTemplates![tmplOnlyId].defaultAccountId).toBeUndefined();
    state = applyLedgerCommand(state, {
      type: 'delete-transaction-template',
      templateId: tmplOnlyId,
    });

    // merge-payees remaps template split payeeId
    state = applyLedgerCommand(state, {
      type: 'upsert-transaction-template',
      template: {
        ...state.transactionTemplates![tmplId],
        splits: state.transactionTemplates![tmplId].splits.map((sp, i) =>
          i === 0 ? { ...sp, payeeId: 'P000002' } : sp,
        ),
      },
    });
    state = applyLedgerCommand(state, {
      type: 'merge-payees',
      targetPayeeId: 'P000001',
      sourcePayeeIds: ['P000002'],
    });
    expect(state.transactionTemplates![tmplId].splits[0].payeeId).toBe('P000001');

    // delete-payee clears template split payeeId
    state = applyLedgerCommand(state, { type: 'delete-payee', payeeId: 'P000001' });
    expect(state.transactionTemplates![tmplId].splits[0].payeeId).toBeUndefined();

    // delete-tag with reassignToTagId deduplicates and updates tx, schedules, templates, reports
    state = applyLedgerCommand(state, {
      type: 'upsert-transaction-template',
      template: {
        ...state.transactionTemplates![tmplId],
        splits: state.transactionTemplates![tmplId].splits.map((sp, i) =>
          i === 0 ? { ...sp, tagIds: ['G000001', 'G000002'] } : sp,
        ),
      },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-report',
      report: {
        id: 'R000001',
        name: 'Tagged',
        kind: 'transactions',
        interval: 'month',
        filter: { tagIds: ['G000001', 'G000002'] },
      },
    });
    state = applyLedgerCommand(state, {
      type: 'delete-tag',
      tagId: 'G000002',
      reassignToTagId: 'G000001',
    });
    expect(state.tags['G000002']).toBeUndefined();
    expect(state.transactionTemplates![tmplId].splits[0].tagIds).toEqual(['G000001']);
    expect(state.transactions['T000000000000000001'].splits[2].tagIds).toEqual(['G000001']);
    expect(state.reports['R000001'].filter?.tagIds).toEqual(['G000001']);

    // Consistency check flags dangling defaultAccountId, payeeId, tagIds, and accountId
    const corrupted: LedgerState = {
      ...state,
      transactionTemplates: {
        ...state.transactionTemplates,
        [tmplId]: {
          ...state.transactionTemplates![tmplId],
          defaultAccountId: 'A999999',
          splits: state.transactionTemplates![tmplId].splits.map((sp, i) =>
            i === 0 ? { ...sp, payeeId: 'P999999', tagIds: ['G000001', 'G999999'] } : sp,
          ),
        },
      },
    };
    const report = checkLedgerConsistency(corrupted);
    expect(report.findings.map((f) => f.id)).toContain(`tmpl-default-acct:${tmplId}`);
    expect(report.findings.map((f) => f.id)).toContain(`tmpl-split-refs:${tmplId}`);
    const repairCmd = buildConsistencyRepairCommand(corrupted)!;
    const repaired = applyLedgerCommand(corrupted, repairCmd);
    expect(repaired.transactionTemplates![tmplId].defaultAccountId).toBeUndefined();
    expect(repaired.transactionTemplates![tmplId].splits[0].payeeId).toBeUndefined();
    expect(repaired.transactionTemplates![tmplId].splits[0].tagIds).toEqual(['G000001']);

    // Delete template
    const afterDelete = applyLedgerCommand(repaired, {
      type: 'delete-transaction-template',
      templateId: tmplId,
    });
    expect(afterDelete.transactionTemplates?.[tmplId]).toBeUndefined();
  });
});

describe('Account Balance Limits', () => {
  it('validates minBalance and maxCredit rules in AccountDialogDraft', () => {
    const state = createBaseLedger();
    const baseDraft = {
      categoryMode: false,
      editingAccountId: null,
      name: 'Checking',
      accountType: 'checking' as const,
      parentId: 'AStd::Asset',
      currencyId: 'USD',
      institutionId: '',
      brokerageAccountId: '',
      openingDate: '2026-01-01',
      openingBalanceInput: '',
      accountNumber: '',
      description: '',
      favorite: false,
      closed: false,
    };

    const okRes = validateAccountDialogDraft(state, {
      ...baseDraft,
      minBalanceEarlyInput: '500.00',
      minBalanceAbsoluteInput: '100.00',
      maxCreditEarlyInput: '4000',
      maxCreditAbsoluteInput: '5000',
    });
    expect(okRes.ok).toBe(true);
    if (okRes.ok) {
      expect(okRes.balanceLimits).toEqual({
        minBalanceEarly: rational(500, 1),
        minBalanceAbsolute: rational(100, 1),
        maxCreditEarly: rational(4000, 1),
        maxCreditAbsolute: rational(5000, 1),
      });
    }

    expect(
      validateAccountDialogDraft(state, {
        ...baseDraft,
        minBalanceEarlyInput: '50',
        minBalanceAbsoluteInput: '100',
      }).ok,
    ).toBe(false);

    expect(
      validateAccountDialogDraft(state, {
        ...baseDraft,
        maxCreditEarlyInput: '-10',
      }).ok,
    ).toBe(false);

    expect(
      validateAccountDialogDraft(state, {
        ...baseDraft,
        maxCreditEarlyInput: '6000',
        maxCreditAbsoluteInput: '5000',
      }).ok,
    ).toBe(false);
  });

  it('evaluates early and absolute limits for asset and liability accounts using exact Rational', () => {
    const state = createBaseLedger();
    const checking: Account = {
      ...state.accounts['A000001'],
      balanceLimits: {
        minBalanceEarly: rational(500, 1),
        minBalanceAbsolute: rational(100, 1),
      },
    };
    expect(evaluateAccountBalanceLimits(checking, rational(500, 1)).level).toBe('ok');
    expect(evaluateAccountBalanceLimits(checking, rational(49999, 100))).toMatchObject({
      level: 'early',
      kind: 'min-early',
    });
    expect(evaluateAccountBalanceLimits(checking, rational(9999, 100))).toMatchObject({
      level: 'absolute',
      kind: 'min-absolute',
    });

    const card: Account = {
      ...state.accounts['A000005'],
      balanceLimits: {
        maxCreditEarly: rational(4000, 1),
        maxCreditAbsolute: rational(5000, 1),
      },
    };
    // Internal nativeBalance -4000 -> display owed +4000 -> ok
    expect(evaluateAccountBalanceLimits(card, rational(-4000, 1)).level).toBe('ok');
    // Internal nativeBalance -4000.01 -> display owed +4000.01 -> early
    expect(evaluateAccountBalanceLimits(card, rational(-400001, 100))).toMatchObject({
      level: 'early',
      kind: 'max-credit-early',
    });
    // Internal nativeBalance -5000.01 -> display owed +5000.01 -> absolute
    expect(evaluateAccountBalanceLimits(card, rational(-500001, 100))).toMatchObject({
      level: 'absolute',
      kind: 'max-credit-absolute',
    });
  });
});
