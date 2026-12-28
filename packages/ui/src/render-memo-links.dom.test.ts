// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { rational, type Payee, type RegisterRow } from '@twinentry/core';
import { render } from 'lit';
import { afterEach, describe, expect, it } from 'vitest';
import './define/te-virtual-ledger.js';
import { renderMemoWithPayeeLinks } from './render-memo-links.js';
import type { TeVirtualLedger } from './te-virtual-ledger.js';

const mounted: HTMLElement[] = [];

afterEach(() => {
  while (mounted.length > 0) {
    mounted.pop()!.remove();
  }
});

function makePayee(overrides: Partial<Payee> = {}): Payee {
  return {
    id: 'P000001',
    uuid: 'payee-uuid-1',
    name: 'Cloud Hosting',
    linkRule: {
      pattern: 'INV-(\\d+)',
      urlTemplate: 'https://billing.example.com/invoices/{1}',
    },
    ...overrides,
  };
}

function makeRow(txId: string, memo: string, payeeId = 'P000001'): RegisterRow {
  return {
    transactionId: txId,
    splitId: 'S0001',
    accountId: 'A000001',
    postDate: '2026-04-10',
    number: '',
    payeeId,
    payeeName: 'Cloud Hosting',
    counterAccountId: 'A000005',
    counterAccountLabel: 'Hosting',
    counterSplits: [{ splitId: 'S0002', accountId: 'A000005', label: 'Hosting' }],
    isMultiSplit: false,
    tagIds: [],
    memo,
    reconcileState: 'not-reconciled',
    action: '',
    amount: rational(-45, 1),
    valueInTxCurrency: rational(-45, 1),
    runningBalance: rational(500, 1),
  };
}

describe('renderMemoWithPayeeLinks & <te-virtual-ledger> memo links', () => {
  it('renders https:// links with target="_blank" rel="noopener noreferrer" and stops click propagation', async () => {
    const payee = makePayee();
    const ledger = document.createElement('te-virtual-ledger') as TeVirtualLedger;
    ledger.rows = [makeRow('T000001', 'Paid INV-1042 online')];
    ledger.payeesById = { [payee.id]: payee };

    const selectedIds: string[] = [];
    const bulkEvents: string[][] = [];
    ledger.addEventListener('select-row', (e: Event) => {
      selectedIds.push((e as CustomEvent<RegisterRow>).detail.transactionId);
    });
    ledger.addEventListener('bulk-selection-change', (e: Event) => {
      bulkEvents.push([
        ...(e as CustomEvent<{ selectedKeys: readonly string[] }>).detail.selectedKeys,
      ]);
    });

    document.body.appendChild(ledger);
    mounted.push(ledger);
    await ledger.updateComplete;

    const memoCell = ledger.renderRoot.querySelector<HTMLElement>('td.col-memo .memo-text')!;
    expect(memoCell.textContent).toBe('Paid INV-1042 online');

    const anchor = memoCell.querySelector<HTMLAnchorElement>('a.memo-link')!;
    expect(anchor).not.toBeNull();
    expect(anchor.textContent).toBe('INV-1042');
    expect(anchor.getAttribute('href')).toBe('https://billing.example.com/invoices/1042');
    expect(anchor.getAttribute('target')).toBe('_blank');
    expect(anchor.getAttribute('rel')).toBe('noopener noreferrer');

    // Prevent navigation in happy-dom while verifying click stops propagation before reaching <tr>
    let defaultPrevented = false;
    anchor.addEventListener('click', (e) => {
      e.preventDefault();
      defaultPrevented = e.defaultPrevented;
    });
    anchor.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(defaultPrevented).toBe(true);
    expect(selectedIds).toEqual([]);
    expect(bulkEvents).toEqual([]);

    // Clicking non-link text in the same cell still emits select-row
    memoCell.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(selectedIds).toEqual(['T000001']);
  });

  it('falls back to plain text with zero <a> tags for unsafe http://, javascript:, and data: templates', async () => {
    const unsafeTemplates = [
      'http://billing.example.com/invoices/{1}',
      'javascript:alert({1})',
      'data:text/html,<script>alert({1})</script>',
      'https://user:pass@billing.example.com/invoices/{1}',
    ];

    for (const urlTemplate of unsafeTemplates) {
      const container = document.createElement('div');
      document.body.appendChild(container);
      mounted.push(container);

      const payee = makePayee({
        linkRule: { pattern: 'INV-(\\d+)', urlTemplate },
      });
      render(renderMemoWithPayeeLinks('Paid INV-999 today', payee), container);

      expect(container.textContent).toBe('Paid INV-999 today');
      expect(container.querySelectorAll('a')).toHaveLength(0);
    }

    const ledger = document.createElement('te-virtual-ledger') as TeVirtualLedger;
    ledger.rows = [makeRow('T000002', 'Paid INV-999 today')];
    ledger.payeesById = {
      P000001: makePayee({
        linkRule: { pattern: 'INV-(\\d+)', urlTemplate: 'javascript:alert({1})' },
      }),
    };
    document.body.appendChild(ledger);
    mounted.push(ledger);
    await ledger.updateComplete;

    const memoCell = ledger.renderRoot.querySelector<HTMLElement>('td.col-memo .memo-text')!;
    expect(memoCell.textContent).toBe('Paid INV-999 today');
    expect(memoCell.querySelectorAll('a')).toHaveLength(0);
  });
});
