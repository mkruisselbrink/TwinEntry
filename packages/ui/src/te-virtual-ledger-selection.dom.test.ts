// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { rational, type RegisterDisplayItem, type RegisterRow } from '@twinentry/core';
import { afterEach, describe, expect, it } from 'vitest';
import './define/te-virtual-ledger.js';
import type { TeVirtualLedger } from './te-virtual-ledger.js';

const mounted: HTMLElement[] = [];

afterEach(() => {
  while (mounted.length > 0) {
    mounted.pop()!.remove();
  }
});

function makeRow(txId: string, overrides: Partial<RegisterRow> = {}): RegisterRow {
  return {
    transactionId: txId,
    splitId: 'S0001',
    accountId: 'A000001',
    postDate: '2026-04-10',
    number: '',
    payeeId: 'P000001',
    payeeName: `Payee ${txId}`,
    counterAccountId: 'A000005',
    counterAccountLabel: 'Groceries',
    counterSplits: [{ splitId: 'S0002', accountId: 'A000005', label: 'Groceries' }],
    isMultiSplit: false,
    tagIds: [],
    memo: '',
    reconcileState: 'not-reconciled',
    action: '',
    amount: rational(-25, 1),
    valueInTxCurrency: rational(-25, 1),
    runningBalance: rational(500, 1),
    ...overrides,
  };
}

function mountControlledLedger(rows: readonly RegisterDisplayItem[]): {
  ledger: TeVirtualLedger;
  selectionEvents: string[][];
  selectedRowEvents: string[];
  editedRowEvents: string[];
} {
  const ledger = document.createElement('te-virtual-ledger') as TeVirtualLedger;
  ledger.rows = rows;
  const selectionEvents: string[][] = [];
  const selectedRowEvents: string[] = [];
  const editedRowEvents: string[] = [];

  ledger.addEventListener('bulk-selection-change', (e: Event) => {
    const keys = (e as CustomEvent<{ selectedKeys: readonly string[] }>).detail.selectedKeys;
    selectionEvents.push([...keys]);
    ledger.selectedRowKeys = new Set(keys);
  });
  ledger.addEventListener('select-row', (e: Event) => {
    selectedRowEvents.push((e as CustomEvent<RegisterRow>).detail.transactionId);
  });
  ledger.addEventListener('edit-row', (e: Event) => {
    editedRowEvents.push((e as CustomEvent<RegisterRow>).detail.transactionId);
  });

  document.body.appendChild(ledger);
  mounted.push(ledger);
  return { ledger, selectionEvents, selectedRowEvents, editedRowEvents };
}

describe('<te-virtual-ledger> bulk selection & import review pills', () => {
  it('supports checkbox toggle, Cmd/Ctrl+Click, normal click/dblclick, Shift+Click range skipping dividers/scheduled, and Select-All-Filtered', async () => {
    const divider: RegisterDisplayItem = {
      kind: 'reconcile-divider',
      key: 'rec-div:2026-04-05',
      status: 'reconciled',
      statementDate: '2026-04-05',
      endingBalance: rational(500, 1),
    };
    const scheduled: RegisterDisplayItem = {
      kind: 'scheduled-due',
      key: 'sched:SCH000001:2026-04-12',
      scheduleId: 'SCH000001',
      name: 'Rent',
      payeeName: 'Landlord',
      counterAccountLabel: 'Housing:Rent',
      memo: '',
      rawDueDate: '2026-04-12',
      adjustedDueDate: '2026-04-12',
      daysFromReference: 0,
      isOverdue: false,
      overdueCount: 1,
      fixed: true,
      amount: rational(-1500, 1),
      projectedBalance: rational(-1000, 1),
    };

    const r1 = makeRow('T000001');
    const r2 = makeRow('T000002');
    const r3 = makeRow('T000003');
    const r4 = makeRow('T000004');
    const { ledger, selectionEvents, selectedRowEvents, editedRowEvents } = mountControlledLedger([
      r1,
      divider,
      r2,
      scheduled,
      r3,
      r4,
    ]);
    await ledger.updateComplete;

    // Divider colSpan expands to 10 (9 standard + 1 selection column)
    const divCell = ledger.renderRoot.querySelector<HTMLTableCellElement>(
      '[data-testid="reconcile-divider-2026-04-05"] td',
    )!;
    expect(divCell.colSpan).toBe(10);

    // 1. Normal single click emits select-row; dblclick emits edit-row
    const row1Tr = ledger.renderRoot.querySelector<HTMLTableRowElement>(
      'tr[data-tx-id="T000001"]',
    )!;
    row1Tr.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    row1Tr.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    await ledger.updateComplete;
    expect(selectedRowEvents).toEqual(['T000001']);
    expect(editedRowEvents).toEqual(['T000001']);
    expect(selectionEvents).toEqual([]);

    // 2. Checkbox click toggles T000001:S0001 and updates anchor without emitting select-row
    const cb1 = ledger.renderRoot.querySelector<HTMLInputElement>(
      '[data-testid="ledger-row-checkbox-T000001-S0001"]',
    )!;
    cb1.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await ledger.updateComplete;
    expect(selectionEvents.at(-1)).toEqual(['T000001:S0001']);
    expect(selectedRowEvents).toEqual(['T000001']);
    expect(cb1.checked).toBe(true);

    // Header checkbox is indeterminate when 1 of 4 data rows is selected
    const headerCb = ledger.renderRoot.querySelector<HTMLInputElement>(
      '[data-testid="ledger-select-all-checkbox"]',
    )!;
    expect(headerCb.checked).toBe(false);
    expect(headerCb.indeterminate).toBe(true);

    // 3. Shift+Click on T000003 checkbox selects inclusive range [T000001, T000002, T000003], skipping divider & scheduled
    const cb3 = ledger.renderRoot.querySelector<HTMLInputElement>(
      '[data-testid="ledger-row-checkbox-T000003-S0001"]',
    )!;
    cb3.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
    await ledger.updateComplete;
    expect(selectionEvents.at(-1)).toEqual(['T000001:S0001', 'T000002:S0001', 'T000003:S0001']);
    expect(headerCb.indeterminate).toBe(true);

    // 4. Cmd/Ctrl+Click on T000002 row toggles it off without emitting select-row
    const row2Tr = ledger.renderRoot.querySelector<HTMLTableRowElement>(
      'tr[data-tx-id="T000002"]',
    )!;
    row2Tr.dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey: true }));
    await ledger.updateComplete;
    expect(selectionEvents.at(-1)).toEqual(['T000001:S0001', 'T000003:S0001']);
    expect(selectedRowEvents).toEqual(['T000001']);

    // Ctrl+Click on T000004 row toggles it on (and becomes new anchor)
    const row4Tr = ledger.renderRoot.querySelector<HTMLTableRowElement>(
      'tr[data-tx-id="T000004"]',
    )!;
    row4Tr.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }));
    await ledger.updateComplete;
    expect(selectionEvents.at(-1)).toEqual(['T000001:S0001', 'T000003:S0001', 'T000004:S0001']);

    // 5. Shift+Click on T000002 row uses T000004 anchor -> adds T000002, T000003, T000004
    row2Tr.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
    await ledger.updateComplete;
    expect(new Set(selectionEvents.at(-1))).toEqual(
      new Set(['T000001:S0001', 'T000002:S0001', 'T000003:S0001', 'T000004:S0001']),
    );
    expect(headerCb.checked).toBe(true);
    expect(headerCb.indeterminate).toBe(false);

    // 6. Header checkbox clears all when all are selected, then selects all when none are selected
    headerCb.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await ledger.updateComplete;
    expect(selectionEvents.at(-1)).toEqual([]);
    expect(headerCb.checked).toBe(false);
    expect(headerCb.indeterminate).toBe(false);

    headerCb.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await ledger.updateComplete;
    expect(selectionEvents.at(-1)).toEqual([
      'T000001:S0001',
      'T000002:S0001',
      'T000003:S0001',
      'T000004:S0001',
    ]);
    expect(headerCb.checked).toBe(true);
  });

  it('renders Imported pill emitting accept-row-import and Matched/Unmatch indicators', async () => {
    const importedRow = makeRow('T000010', { isImportPending: true });
    const matchedClearedRow = makeRow('T000011', {
      isImportPending: true,
      isMatchedImport: true,
      reconcileState: 'cleared',
    });
    const matchedReconciledRow = makeRow('T000012', {
      isImportPending: false,
      isMatchedImport: true,
      reconcileState: 'reconciled',
    });

    const { ledger, selectedRowEvents } = mountControlledLedger([
      importedRow,
      matchedClearedRow,
      matchedReconciledRow,
    ]);
    await ledger.updateComplete;

    const acceptedIds: string[] = [];
    const unmatched: Array<{ transactionId: string; accountId: string }> = [];
    ledger.addEventListener('accept-row-import', (e: Event) => {
      acceptedIds.push((e as CustomEvent<{ transactionId: string }>).detail.transactionId);
    });
    ledger.addEventListener('unmatch-row-import', (e: Event) => {
      unmatched.push((e as CustomEvent<{ transactionId: string; accountId: string }>).detail);
    });

    const acceptBtn = ledger.renderRoot.querySelector<HTMLButtonElement>(
      '[data-testid="ledger-accept-import-T000010"]',
    )!;
    expect(acceptBtn).not.toBeNull();
    expect(acceptBtn.textContent?.trim()).toBe('Imported');
    acceptBtn.click();
    expect(acceptedIds).toEqual(['T000010']);
    expect(selectedRowEvents).toEqual([]);

    // Matched indicator renders on matched rows; Unmatch renders only on unlocked rows
    expect(
      ledger.renderRoot.querySelector('[data-testid="ledger-matched-pill-T000011"]'),
    ).not.toBeNull();
    const unmatchBtn = ledger.renderRoot.querySelector<HTMLButtonElement>(
      '[data-testid="ledger-unmatch-T000011"]',
    )!;
    expect(unmatchBtn).not.toBeNull();
    unmatchBtn.click();
    expect(unmatched).toEqual([{ transactionId: 'T000011', accountId: 'A000001' }]);

    expect(
      ledger.renderRoot.querySelector('[data-testid="ledger-matched-pill-T000012"]'),
    ).not.toBeNull();
    expect(ledger.renderRoot.querySelector('[data-testid="ledger-unmatch-T000012"]')).toBeNull();
  });
});
