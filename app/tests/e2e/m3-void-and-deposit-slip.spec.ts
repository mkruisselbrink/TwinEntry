// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Page } from '@playwright/test';
import { TwinEntryPageDriver } from './te-page-driver.ts';
import { expect, test } from './test-fixture.ts';

async function seedCheckingCheck(
  page: Page,
  tx: {
    readonly postDate: string;
    readonly number: string;
    readonly memo: string;
    readonly amountNum: number;
    readonly categoryId: string;
    readonly payeeId: string;
    readonly reconcileState: 'not-reconciled' | 'cleared' | 'reconciled';
  },
): Promise<void> {
  await page.evaluate((arg) => {
    const pane = document
      .querySelector('te-app')
      ?.shadowRoot?.querySelector('te-workspace-outlet')
      ?.shadowRoot?.querySelector('te-ledger-pane');
    const neg = BigInt(-Math.round(arg.amountNum * 100));
    const pos = -neg;
    pane?.dispatchEvent(
      new CustomEvent('ledger-command', {
        bubbles: true,
        composed: true,
        detail: {
          __teCommandEnvelope: true,
          command: {
            type: 'upsert-transaction',
            transaction: {
              postDate: arg.postDate,
              commodity: 'USD',
              memo: arg.memo,
              splits: [
                {
                  accountId: 'A000001',
                  payeeId: arg.payeeId,
                  number: arg.number,
                  tagIds: [],
                  reconcileState: arg.reconcileState,
                  reconcileDate: arg.reconcileState === 'reconciled' ? '2026-03-31' : undefined,
                  value: { num: neg, denom: 100n },
                  shares: { num: neg, denom: 100n },
                  memo: arg.memo,
                },
                {
                  accountId: arg.categoryId,
                  payeeId: arg.payeeId,
                  tagIds: [],
                  reconcileState: 'not-reconciled',
                  value: { num: pos, denom: 100n },
                  shares: { num: pos, denom: 100n },
                },
              ],
            },
          },
        },
      }),
    );
  }, tx);
}

test.describe('M3.2 Audit-Safe Voiding & Batch Deposit Slip', () => {
  test('voids & unvoids uncleared/cleared checks in-place and reconciled checks via linked reversal with error guard', async ({
    page,
  }) => {
    const driver = new TwinEntryPageDriver(page);
    await driver.gotoDemo('', 'ledgers', '2026-04-15');

    // 1. Path A: In-place $0.00 VOID on uncleared Check #1042 (Northwest Co-op Wholesale, -$248.60)
    const coopRow = page.locator('tr.data-row', { hasText: 'Northwest Co-op Wholesale' });
    await expect(coopRow).toBeVisible();
    const coopTxId = await coopRow.getAttribute('data-tx-id');
    expect(coopTxId).toBeTruthy();

    const balSummary = page.locator('te-ledger-toolbar .bal-summary');
    const initialBalText = (await balSummary.textContent())?.trim();

    await coopRow.locator('td.col-date').click();
    await driver.waitForUiSettled();
    await page.getByTestId('void-selected-tx-btn').click();
    await driver.waitForUiSettled();

    const confirmDialog = page.locator('sbus-confirm-dialog');
    await expect(page.getByTestId('confirm-modal')).toBeVisible();
    await expect(confirmDialog).toContainText('zeroed to $0.00 and marked VOID');
    await confirmDialog.getByRole('button', { name: 'Void Transaction' }).click();
    await driver.waitForUiSettled();

    const voidedCoopRow = page.locator(`tr.data-row[data-tx-id="${coopTxId}"]`);
    await expect(page.getByTestId(`ledger-void-pill-${coopTxId}`)).toHaveText('VOID');
    await expect(voidedCoopRow.locator('td.col-date')).toHaveText('2026-04-11');
    await expect(voidedCoopRow.locator('td.col-num')).toHaveText('1042');
    await expect(voidedCoopRow.locator('td.col-payee')).toContainText('Northwest Co-op Wholesale');
    await expect(voidedCoopRow.locator('td.col-memo')).toContainText(
      'VOID — Weekend co-op run (groceries + home supplies)',
    );
    await expect(voidedCoopRow.locator('td.col-amt').nth(0)).toHaveText('');
    await expect(voidedCoopRow.locator('td.col-amt').nth(1)).toHaveText('');
    expect((await balSummary.textContent())?.trim()).not.toBe(initialBalText);

    // Unvoid via toolbar restores exact original $248.60 amount, memo, and balance
    await expect(page.getByTestId('unvoid-selected-tx-btn')).toBeVisible();
    await page.getByTestId('unvoid-selected-tx-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId(`ledger-void-pill-${coopTxId}`)).toHaveCount(0);
    await expect(voidedCoopRow.locator('td.col-amt').nth(0)).toHaveText('$248.60');
    await expect(voidedCoopRow.locator('td.col-memo')).toContainText(
      'Weekend co-op run (groceries + home supplies)',
    );
    expect((await balSummary.textContent())?.trim()).toBe(initialBalText);

    // Also void via Edit dialog & verify Cmd/Ctrl+Z Undo restores exact original amount cleanly
    await voidedCoopRow.locator('td.col-date').dblclick();
    await driver.waitForUiSettled();
    await page.getByTestId('entry-void-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('confirm-modal')).toBeVisible();
    await confirmDialog.getByRole('button', { name: 'Void Transaction' }).click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId(`ledger-void-pill-${coopTxId}`)).toHaveText('VOID');

    await page.keyboard.press('ControlOrMeta+z');
    await driver.waitForUiSettled();
    await expect(page.getByTestId(`ledger-void-pill-${coopTxId}`)).toHaveCount(0);
    await expect(voidedCoopRow.locator('td.col-amt').nth(0)).toHaveText('$248.60');
    expect((await balSummary.textContent())?.trim()).toBe(initialBalText);

    // Path A regression check on a `+ New` transaction with split-level memo
    await page.getByTestId('new-transaction-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('entry-date-input').fill('2026-04-12');
    const newPayee = page.getByTestId('entry-payee-input');
    await newPayee.fill('Fremont Roasters Cafe');
    await newPayee.press('Escape');
    await driver.pickAccount('entry-category-select', 'A000026', 'dining');
    await page.getByTestId('entry-amount-input').fill('19.75');
    await page.getByTestId('entry-memo-input').fill('Coffee Beans');
    await page.getByTestId('entry-save-btn').click();
    await driver.waitForUiSettled();

    const coffeeRow = page.locator('tr.data-row', { hasText: 'Coffee Beans' });
    const coffeeTxId = await coffeeRow.getAttribute('data-tx-id');
    expect(coffeeTxId).toBeTruthy();
    await coffeeRow.locator('td.col-date').click();
    await driver.waitForUiSettled();
    await page.getByTestId('void-selected-tx-btn').click();
    await driver.waitForUiSettled();
    await confirmDialog.getByRole('button', { name: 'Void Transaction' }).click();
    await driver.waitForUiSettled();
    const voidedCoffeeRow = page.locator(`tr.data-row[data-tx-id="${coffeeTxId}"]`);
    await expect(page.getByTestId(`ledger-void-pill-${coffeeTxId}`)).toHaveText('VOID');
    await expect(voidedCoffeeRow.locator('td.col-memo')).toContainText('VOID — Coffee Beans');
    await page.getByTestId('unvoid-selected-tx-btn').click();
    await driver.waitForUiSettled();
    await expect(voidedCoffeeRow.locator('td.col-memo')).toContainText('Coffee Beans');
    await expect(voidedCoffeeRow.locator('td.col-memo')).not.toContainText('VOID');

    // 2. Path B: Voiding a reconciled (R) check opens <te-void-transaction-dialog>, creates linked reversal,
    //    leaves original R row untouched, and guards against unvoiding once reversal is reconciled
    await seedCheckingCheck(page, {
      postDate: '2026-03-20',
      number: '501',
      memo: 'March water bill',
      amountNum: 125,
      categoryId: 'A000024',
      payeeId: 'P000005',
      reconcileState: 'reconciled',
    });
    await driver.waitForUiSettled();

    const origCheck501Row = page.locator('tr.data-row', { hasText: 'March water bill' });
    await origCheck501Row.scrollIntoViewIfNeeded();
    await expect(origCheck501Row.locator('button.rec-pill')).toHaveText('R');
    const origCheck501TxId = await origCheck501Row.getAttribute('data-tx-id');
    expect(origCheck501TxId).toBeTruthy();

    // Void with default memo ("Void of Check #501") and custom date 2026-04-15
    await origCheck501Row.locator('td.col-date').click();
    await driver.waitForUiSettled();
    await page.getByTestId('void-selected-tx-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('void-transaction-modal')).toBeVisible();
    await page.getByTestId('void-date-input').fill('2026-04-15');
    await page.getByTestId('void-confirm-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('void-transaction-modal')).not.toBeVisible();

    // Original R row stays untouched with $125.00 Decrease & R status, plus VOID pill
    const origCheck501ById = page.locator(`tr.data-row[data-tx-id="${origCheck501TxId}"]`);
    await expect(origCheck501ById.locator('button.rec-pill')).toHaveText('R');
    await expect(origCheck501ById.locator('td.col-amt').nth(0)).toHaveText('$125.00');
    await expect(page.getByTestId(`ledger-void-pill-${origCheck501TxId}`)).toHaveText('VOID');

    // Linked reversing transaction appears on 2026-04-15 with Void Reversal pill & "Void of Check #501"
    const defaultReversalRow = page.locator('tr.data-row', { hasText: 'Void of Check #501' });
    await expect(defaultReversalRow).toBeVisible();
    await expect(defaultReversalRow.locator('td.col-date')).toHaveText('2026-04-15');
    await expect(defaultReversalRow.locator('span.void-reversal-pill')).toHaveText('Void Reversal');
    await expect(defaultReversalRow.locator('td.col-amt').nth(1)).toHaveText('$125.00');

    // Unvoid while reversal is still uncleared removes the reversing entry cleanly
    await defaultReversalRow.locator('td.col-date').click();
    await driver.waitForUiSettled();
    await page.getByTestId('unvoid-selected-tx-btn').click();
    await driver.waitForUiSettled();
    await expect(defaultReversalRow).toHaveCount(0);
    await expect(page.getByTestId(`ledger-void-pill-${origCheck501TxId}`)).toHaveCount(0);

    // Void again with custom date + custom memo
    await origCheck501ById.locator('td.col-date').click();
    await driver.waitForUiSettled();
    await page.getByTestId('void-selected-tx-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('void-date-input').fill('2026-04-14');
    await page.getByTestId('void-memo-input').fill('Stop payment check #501');
    await page.getByTestId('void-confirm-btn').click();
    await driver.waitForUiSettled();

    const customReversalRow = page.locator('tr.data-row', {
      hasText: 'Stop payment check #501',
    });
    await expect(customReversalRow).toBeVisible();
    await expect(customReversalRow.locator('td.col-date')).toHaveText('2026-04-14');
    await expect(customReversalRow.locator('span.void-reversal-pill')).toHaveText('Void Reversal');

    // Mark reversal split Cleared (C) and finish statement reconciliation so it becomes Reconciled (R)
    await customReversalRow.locator('button.rec-pill').click();
    await driver.waitForUiSettled();
    await expect(customReversalRow.locator('button.rec-pill')).toHaveText('C');

    await page.getByTestId('start-reconcile-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('reconcile-setup-continue-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('finish-reconcile-btn').click();
    await driver.waitForUiSettled();
    await expect(customReversalRow.locator('button.rec-pill')).toHaveText('R');

    // Attempting Unvoid on a reconciled reversal is rejected & surfaces error feedback
    await customReversalRow.locator('td.col-date').click();
    await driver.waitForUiSettled();
    await page.getByTestId('unvoid-selected-tx-btn').click();
    await driver.waitForUiSettled();

    await expect(page.locator('te-ledger-pane sbus-toast')).toContainText(
      'Cannot unvoid: the void-reversal transaction has reconciled or frozen splits.',
    );
    await expect(customReversalRow).toBeVisible();
  });

  test('shows + Deposit Slip only on deposit-eligible accounts, records multi-item deposit slip, and undoes in 1 step', async ({
    page,
  }) => {
    const driver = new TwinEntryPageDriver(page);
    await driver.gotoDemo('', 'ledgers', '2026-04-15');

    // 1. Visibility check across deposit-eligible vs non-deposit accounts
    const depositBtn = page.getByTestId('deposit-slip-btn');
    await expect(depositBtn).toBeVisible();

    await driver.pickAccount('ledger-account-select', 'A000005', 'vanguard taxable');
    await expect(depositBtn).toHaveCount(0);

    await driver.pickAccount('ledger-account-select', 'A000009', 'cascade residence mortgage');
    await expect(depositBtn).toHaveCount(0);

    await driver.pickAccount('ledger-account-select', 'A000020', 'salary');
    await expect(depositBtn).toHaveCount(0);

    await driver.pickAccount('ledger-account-select', 'A000001', 'pacific checking');
    await expect(depositBtn).toBeVisible();

    // 2. Open <te-deposit-slip-dialog> & enter multiple check/cash items (existing + new payee)
    await depositBtn.click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('deposit-slip-modal')).toBeVisible();

    await page.getByTestId('deposit-slip-date-input').fill('2026-04-15');
    await page.getByTestId('deposit-slip-number-input').fill('DEP-204');
    await page.getByTestId('deposit-slip-memo-input').fill('April check & refund batch');

    // Line 0: existing payee (Northwind Engineering)
    const payee0 = page.getByTestId('deposit-line-payee-0');
    await payee0.click();
    await payee0.fill('Northwind');
    await driver.waitForUiSettled();
    await page.getByTestId('payee-opt-P000001').first().click();
    await driver.waitForUiSettled();
    await page.getByTestId('deposit-line-check-0').fill('8811');
    await driver.pickAccount('deposit-line-category-0', 'A000020', 'salary');
    await page.getByTestId('deposit-line-memo-0').fill('Expense reimbursement');
    await page.getByTestId('deposit-line-amount-0').fill('325.40');
    await driver.waitForUiSettled();
    await expect(page.getByTestId('deposit-slip-total')).toHaveText('$325.40');

    // Add Line 1: new payee (Oakwood Insurance Co)
    await page.getByTestId('deposit-add-line-btn').click();
    await driver.waitForUiSettled();
    const payee1 = page.getByTestId('deposit-line-payee-1');
    await payee1.fill('Oakwood Insurance Co');
    await payee1.press('Escape');
    await page.getByTestId('deposit-line-check-1').fill('4490');
    await driver.pickAccount('deposit-line-category-1', 'A000028', 'home supplies');
    await page.getByTestId('deposit-line-memo-1').fill('Claim refund check');
    await page.getByTestId('deposit-line-amount-1').fill('174.60');
    await driver.waitForUiSettled();
    await expect(page.getByTestId('deposit-slip-total')).toHaveText('$500.00');

    // Commit -> single balanced multi-split deposit transaction appears in Pacific Checking
    await page.getByTestId('deposit-slip-commit-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('deposit-slip-modal')).not.toBeVisible();

    const depositRow = page.locator('tr.data-row', { hasText: 'April check & refund batch' });
    await expect(depositRow).toHaveCount(1);
    await expect(depositRow.locator('td.col-date')).toHaveText('2026-04-15');
    await expect(depositRow.locator('td.col-num')).toHaveText('DEP-204');
    await expect(depositRow.locator('td.col-cat')).toContainText('Salary & Wages');
    await expect(depositRow.locator('td.col-cat')).toContainText('Home Supplies');
    await expect(depositRow.locator('td.col-amt').nth(1)).toHaveText('$500.00');

    // 3. Single Ctrl/Cmd+Z undoes the entire deposit slip (transaction + new payee) in 1 step
    await page.keyboard.press('ControlOrMeta+z');
    await driver.waitForUiSettled();
    await expect(depositRow).toHaveCount(0);
  });
});
