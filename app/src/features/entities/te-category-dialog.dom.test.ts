// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * DOM tests for `<te-category-dialog>` `Tax-related (Tax=Yes)` hydration and
 * persistence via `upsert-account` under `happy-dom`.
 */

import {
  applyLedgerCommand,
  createEmptyLedgerState,
  type LedgerCommandInput,
  type LedgerState,
} from '@twinentry/core';
import { afterEach, describe, expect, it } from 'vitest';
import './te-category-dialog.js';
import type { TeCategoryDialog } from './te-category-dialog.js';

describe('<te-category-dialog> Tax-related flag', () => {
  const mounted: HTMLElement[] = [];

  afterEach(() => {
    while (mounted.length > 0) mounted.pop()?.remove();
  });

  it('hydrates and persists Tax-related checkbox on create and edit', async () => {
    let currentState = createEmptyLedgerState('USD', '2026-04-15');
    currentState = applyLedgerCommand(currentState, {
      type: 'upsert-account',
      account: {
        name: 'Charitable Donations',
        type: 'expense',
        parentId: 'AStd::Expense',
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: false,
        taxRelated: true,
      },
    });
    const charityId = Object.keys(currentState.accounts).find(
      (id) => currentState.accounts[id].name === 'Charitable Donations',
    )!;

    currentState = applyLedgerCommand(currentState, {
      type: 'upsert-account',
      account: {
        name: 'Groceries',
        type: 'expense',
        parentId: 'AStd::Expense',
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: false,
      },
    });
    const groceriesId = Object.keys(currentState.accounts).find(
      (id) => currentState.accounts[id].name === 'Groceries',
    )!;

    const dlg = document.createElement('te-category-dialog') as TeCategoryDialog;
    dlg.ledgerState = currentState;
    dlg.referenceDate = '2026-04-15';
    dlg.addEventListener('ledger-command', (ev) => {
      const detail = (
        ev as CustomEvent<{
          command: LedgerCommandInput;
          resolve?: (res: {
            ok: boolean;
            result?: { state: LedgerState; createdIds: Record<string, string> };
          }) => void;
        }>
      ).detail;
      currentState = applyLedgerCommand(currentState, detail.command);
      detail.resolve?.({ ok: true, result: { state: currentState, createdIds: {} } });
    });
    document.body.appendChild(dlg);
    mounted.push(dlg);

    dlg.openEdit(charityId);
    await dlg.updateComplete;
    const chk = dlg.renderRoot.querySelector<HTMLInputElement>(
      '[data-testid="category-tax-related-checkbox"]',
    )!;
    expect(chk).not.toBeNull();
    expect(chk.checked).toBe(true);

    chk.checked = false;
    chk.dispatchEvent(new Event('change'));
    dlg.renderRoot
      .querySelector<HTMLButtonElement>('[data-testid="category-modal-save-btn"]')!
      .click();
    await dlg.updateComplete;
    expect(currentState.accounts[charityId]?.taxRelated).toBeUndefined();

    dlg.ledgerState = currentState;
    dlg.openEdit(groceriesId);
    await dlg.updateComplete;
    const chk2 = dlg.renderRoot.querySelector<HTMLInputElement>(
      '[data-testid="category-tax-related-checkbox"]',
    )!;
    expect(chk2.checked).toBe(false);
    chk2.checked = true;
    chk2.dispatchEvent(new Event('change'));
    dlg.renderRoot
      .querySelector<HTMLButtonElement>('[data-testid="category-modal-save-btn"]')!
      .click();
    await dlg.updateComplete;
    expect(currentState.accounts[groceriesId]?.taxRelated).toBe(true);

    // Create new category with Tax-related checked
    dlg.ledgerState = currentState;
    dlg.openNew('income');
    await dlg.updateComplete;
    const nameInput = dlg.renderRoot.querySelector<HTMLInputElement>(
      '[data-testid="category-modal-name-input"]',
    )!;
    nameInput.value = 'Taxable Dividends';
    nameInput.dispatchEvent(new Event('input'));
    const newChk = dlg.renderRoot.querySelector<HTMLInputElement>(
      '[data-testid="category-tax-related-checkbox"]',
    )!;
    newChk.checked = true;
    newChk.dispatchEvent(new Event('change'));
    dlg.renderRoot
      .querySelector<HTMLButtonElement>('[data-testid="category-modal-save-btn"]')!
      .click();
    await dlg.updateComplete;
    const created = Object.values(currentState.accounts).find(
      (a) => a.name === 'Taxable Dividends',
    );
    expect(created?.taxRelated).toBe(true);
  });
});
