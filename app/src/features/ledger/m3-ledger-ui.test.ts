// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  DEFAULT_REGISTER_SORT,
  applyLedgerCommand,
  buildScheduleDraftFromTransaction,
  buildTemplateDraftFromTransaction,
  isRegisterDataRow,
  isRegisterReconciliationDivider,
  isRegisterScheduledRow,
  normalizeAndApplyLedgerCommand,
} from '@twinentry/core';
import { createHouseholdDemoLedger } from '@twinentry/kmy/fixtures';
import { describe, expect, it } from 'vitest';
import { hydrateScheduleEditorDraftFromRecord } from '../../shared/schedule-editor-commands.js';
import { computeLedgerDisplaySlice } from './ledger-display-slice.js';
import { hydrateDraftFromTemplate } from './transaction-entry-draft.js';

describe('M3.3 ledger display sort, schedule draft hydration, and template recall', () => {
  const demo = createHouseholdDemoLedger();

  it('sorts register rows with multi-key criteria and disables divider/scheduled interleaving when non-default', () => {
    const acctId = 'A000001';
    const defaultSlice = computeLedgerDisplaySlice({
      state: demo,
      accountId: acctId,
      referenceDate: '2026-04-15',
      searchAllAccounts: false,
      statusFilter: 'all',
      searchQuery: '',
      externalFilter: {},
      isReconciling: false,
      hideReconciledDuringReconcile: false,
      showReconciliationDividers: true,
      sortCriteria: DEFAULT_REGISTER_SORT,
    });
    expect(defaultSlice.displayItems.some(isRegisterReconciliationDivider)).toBe(true);
    expect(defaultSlice.displayItems.some(isRegisterScheduledRow)).toBe(true);

    const customSlice = computeLedgerDisplaySlice({
      state: demo,
      accountId: acctId,
      referenceDate: '2026-04-15',
      searchAllAccounts: false,
      statusFilter: 'all',
      searchQuery: '',
      externalFilter: {},
      isReconciling: false,
      hideReconciledDuringReconcile: false,
      showReconciliationDividers: true,
      sortCriteria: [
        { key: 'amount', direction: 'asc' },
        { key: 'payee', direction: 'asc' },
      ],
    });
    expect(customSlice.displayItems.every(isRegisterDataRow)).toBe(true);
    expect(customSlice.rows.length).toBe(defaultSlice.rows.length);
  });

  it('hydrates schedule editor drafts from transactions and templates into transaction entry drafts', () => {
    const txId = Object.keys(demo.transactions).find((id) =>
      demo.transactions[id]!.splits.some((s) => s.accountId === 'A000001'),
    )!;
    const schedDraft = buildScheduleDraftFromTransaction(demo, txId, 'A000001');
    const editorDraft = hydrateScheduleEditorDraftFromRecord(demo, schedDraft);
    expect(editorDraft).not.toBeNull();
    expect(editorDraft!.editingId).toBe('');
    expect(editorDraft!.primaryAccountId).toBe('A000001');

    const tmplDraft = buildTemplateDraftFromTransaction(demo, txId, 'Saved Row Template');
    const exec = normalizeAndApplyLedgerCommand(demo, {
      type: 'upsert-transaction-template',
      template: tmplDraft,
    });
    const tmplId = exec.createdIds.templateId!;
    const recalled = hydrateDraftFromTemplate({
      ledgerState: exec.state,
      account: exec.state.accounts['A000003']!,
      templateId: tmplId,
      postDate: '2026-04-20',
    });
    expect(recalled).not.toBeNull();
    expect(recalled!.hydrated.editingTransactionId).toBe('');
    expect(recalled!.hydrated.entryDate).toBe('2026-04-20');

    const afterDel = applyLedgerCommand(exec.state, {
      type: 'delete-transaction-template',
      templateId: tmplId,
    });
    expect(afterDel.transactionTemplates?.[tmplId]).toBeUndefined();
  });
});
