// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, test } from './test-fixture.ts';
import { TwinEntryPageDriver } from './te-page-driver.ts';

test.describe('Multi-Tab Offline Document Sessions & Start Picker', () => {
  test('supports concurrent editing of two ledgers across tabs, shows Start Picker for 2+ drafts with live presence, and isolates ?demoDate', async ({
    context,
    page,
  }) => {
    const driver1 = new TwinEntryPageDriver(page);
    await page.goto('/');
    await driver1.waitForUiSettled();

    // 0 drafts -> Start Picker shown
    await expect(page.getByTestId('welcome-screen')).toBeVisible();
    await page.getByTestId('welcome-new-book-btn').click();
    await driver1.waitForUiSettled();

    // URL now carries ?doc=<uuid>
    await expect.poll(() => new URL(page.url()).searchParams.get('doc')).toBeTruthy();
    const docAId = new URL(page.url()).searchParams.get('doc');
    expect(docAId).toBeTruthy();

    // Make an edit in Ledger A and wait past 400ms IDB autosave
    await driver1.navigate('payees');
    await page.getByLabel('New payee name').fill('Alpha Tab Payee');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await driver1.waitForUiSettled();
    await page.waitForTimeout(500);

    // Click book pill in topbar to return to Start Picker
    await page.getByTestId('book-pill').click();
    await driver1.waitForUiSettled();
    await expect(page.getByTestId('welcome-screen')).toBeVisible();
    await expect(page.getByTestId('welcome-reopen-last-btn')).toBeVisible();
    await expect(page.getByTestId('recent-ledger-card')).toHaveCount(1);

    // Create a second ledger (Demo Book copy stored as a real local draft)
    await page.getByTestId('welcome-load-demo-btn').click();
    await driver1.waitForUiSettled();
    await expect
      .poll(() => {
        const id = new URL(page.url()).searchParams.get('doc');
        return id && id !== docAId ? id : null;
      })
      .toBeTruthy();
    const docBId = new URL(page.url()).searchParams.get('doc');
    expect(docBId).toBeTruthy();
    expect(docBId).not.toBe(docAId);
    await page.waitForTimeout(500);

    // Open Tab 2 at bare '/' -> 2+ drafts exist, so Start Picker is shown with live presence badge on Ledger B
    const page2 = await context.newPage();
    const driver2 = new TwinEntryPageDriver(page2);
    await page2.goto('/');
    await driver2.waitForUiSettled();

    await expect(page2.getByTestId('welcome-screen')).toBeVisible();
    await expect(page2.getByTestId('recent-ledger-card')).toHaveCount(2);
    const ledgerBCard = page2.locator(
      `[data-testid="recent-ledger-card"][data-doc-id="${docBId}"]`,
    );
    await expect(ledgerBCard.getByTestId('open-in-other-tab-badge')).toBeVisible();

    // Open Ledger A in Tab 2 -> both tabs hold distinct ledgers concurrently
    const ledgerACard = page2.locator(
      `[data-testid="recent-ledger-card"][data-doc-id="${docAId}"]`,
    );
    await ledgerACard.getByTestId('recent-open-btn').click();
    await driver2.waitForUiSettled();
    await expect.poll(() => new URL(page2.url()).searchParams.get('doc')).toBe(docAId);

    await driver2.navigate('payees');
    await expect(page2.getByText('Alpha Tab Payee')).toBeVisible();

    // Reload Tab 2 -> stays bound to Ledger A with Alpha Tab Payee intact
    await page2.reload();
    await driver2.waitForUiSettled();
    await expect(page2.getByText('Alpha Tab Payee')).toBeVisible();

    // Opening ?demoDate in Tab 3 never adds a draft to IndexedDB Recent Ledgers
    const page3 = await context.newPage();
    const driver3 = new TwinEntryPageDriver(page3);
    await driver3.gotoDemo('', 'home', '2026-04-15');
    await expect(page3.getByTestId('durability-badge')).toHaveText('Demo');
    await page3.close();

    // Returning to Start Picker in Tab 2 still shows exactly 2 drafts (no demo leakage)
    await page2.getByTestId('book-pill').click();
    await driver2.waitForUiSettled();
    await expect(page2.getByTestId('recent-ledger-card')).toHaveCount(2);

    // Delete Ledger A via Remove + confirmation dialog
    await page2
      .locator(`[data-testid="recent-ledger-card"][data-doc-id="${docAId}"]`)
      .getByTestId('recent-delete-btn')
      .click();
    await driver2.waitForUiSettled();
    await expect(page2.getByTestId('confirm-modal')).toBeVisible();
    await page2.locator('sbus-confirm-dialog').getByRole('button', { name: 'Remove' }).click();
    await driver2.waitForUiSettled();
    await expect(page2.getByTestId('recent-ledger-card')).toHaveCount(1);

    await page2.close();
  });

  test('detects duplicate-tab lock conflict, supports View Read-Only, and hands off lock cleanly on Take Over', async ({
    context,
    page,
  }) => {
    const driver1 = new TwinEntryPageDriver(page);
    await page.goto('/');
    await driver1.waitForUiSettled();
    await page.getByTestId('welcome-new-book-btn').click();
    await driver1.waitForUiSettled();
    await expect.poll(() => new URL(page.url()).searchParams.get('doc')).toBeTruthy();
    const docUrl = page.url();
    expect(new URL(docUrl).searchParams.get('doc')).toBeTruthy();

    // Wait for initial draft to settle in IDB
    await page.waitForTimeout(500);

    // Tab 2 opens the exact same ?doc=<uuid> -> triggers <sbus-session-conflict-dialog>
    const page2 = await context.newPage();
    const driver2 = new TwinEntryPageDriver(page2);
    await page2.goto(docUrl);
    await driver2.waitForUiSettled();
    await expect(page2.getByTestId('conflict-modal')).toBeVisible();

    // Choose View Read-Only -> Read-Only banner + topbar badge shown
    await page2
      .locator('sbus-session-conflict-dialog')
      .getByRole('button', { name: /Read-Only/i })
      .click();
    await driver2.waitForUiSettled();
    await expect(page2.getByTestId('read-only-banner')).toBeVisible();
    await expect(page2.getByTestId('read-only-badge')).toBeVisible();

    // Click Take Over Editing in Tab 2 -> Tab 2 gains edit lock, Tab 1 yields to Read-Only
    await page2.getByTestId('read-only-take-over-btn').click();
    await driver2.waitForUiSettled();
    await expect(page2.getByTestId('read-only-banner')).toHaveCount(0);
    await expect(page2.getByTestId('read-only-badge')).toHaveCount(0);

    await expect(page.getByTestId('read-only-banner')).toBeVisible();
    await expect(page.getByTestId('read-only-banner')).toContainText(
      'Another browser tab took over',
    );

    await page2.close();
  });
});
