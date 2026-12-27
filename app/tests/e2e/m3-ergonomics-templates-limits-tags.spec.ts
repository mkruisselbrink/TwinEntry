// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { TwinEntryPageDriver } from './te-page-driver.ts';
import { expect, test } from './test-fixture.ts';

test.describe('M3.3 Register Ergonomics, Multi-Key Sort, Templates, Balance Limits & Tag Lifecycle', () => {
  test('supports duplicate, move-account with guards, create schedule from tx, multi-key sort persistence, and memorized templates', async ({
    page,
  }) => {
    const driver = new TwinEntryPageDriver(page);
    await page.goto('/?view=ledgers');
    await driver.waitForUiSettled();
    await page.getByTestId('welcome-load-demo-btn').click();
    await driver.waitForUiSettled();

    // 1. Duplicate Transaction (Cmd/Ctrl+D + toolbar button + Undo)
    const coopRow = page.locator('tr.data-row', { hasText: 'Northwest Co-op Wholesale' });
    await expect(coopRow).toHaveCount(1);
    await coopRow.locator('td.col-date').click();
    await driver.waitForUiSettled();

    await page.keyboard.press('ControlOrMeta+d');
    await driver.waitForUiSettled();
    await expect(coopRow).toHaveCount(2);
    await expect(page.locator('te-ledger-pane sbus-toast')).toContainText('Duplicated transaction');

    await page.keyboard.press('ControlOrMeta+z');
    await driver.waitForUiSettled();
    await expect(coopRow).toHaveCount(1);

    await coopRow.locator('td.col-date').click();
    await driver.waitForUiSettled();
    await page.getByTestId('duplicate-selected-tx-btn').click();
    await driver.waitForUiSettled();
    await expect(coopRow).toHaveCount(2);
    await page.keyboard.press('ControlOrMeta+z');
    await driver.waitForUiSettled();
    await expect(coopRow).toHaveCount(1);

    // 2. Move Transaction to Another Account (<te-move-account-dialog>) + Reconciled & Investment guards
    // Guard A: Reconciled transaction cannot be moved
    const marUtilityRow = page
      .locator('tr.data-row', { hasText: 'Metro City Light & Gas' })
      .filter({ hasText: '2026-03-18' });
    await marUtilityRow.scrollIntoViewIfNeeded();
    await marUtilityRow.locator('td.col-date').click();
    await driver.waitForUiSettled();
    await page.getByTestId('move-selected-tx-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('move-account-modal')).toBeVisible();
    await driver.pickAccount('move-account-picker', 'A000002', 'emergency savings');
    await page.getByTestId('move-account-submit-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('move-account-error')).toContainText(
      'Cannot move a reconciled or frozen transaction to another account.',
    );
    await page.getByTestId('move-account-cancel-btn').click();
    await driver.waitForUiSettled();

    // Guard B: Investment transaction cannot be moved
    await driver.pickAccount('ledger-account-select', 'A000004', 'vanguard cash');
    const trimVxusRow = page.locator('tr.data-row', { hasText: 'Trim 20 VXUS' });
    await expect(trimVxusRow).toBeVisible();
    await trimVxusRow.locator('td.col-date').click();
    await driver.waitForUiSettled();
    await page.getByTestId('move-selected-tx-btn').click();
    await driver.waitForUiSettled();
    await driver.pickAccount('move-account-picker', 'A000001', 'pacific checking');
    await page.getByTestId('move-account-submit-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('move-account-error')).toContainText(
      'Cannot move an investment transaction to another account.',
    );
    await page.getByTestId('move-account-cancel-btn').click();
    await driver.waitForUiSettled();

    // Happy path Move: create an unreconciled transaction in Pacific Checking and move to High-Yield Emergency Savings
    await page.locator('te-topbar .acct-tab', { hasText: 'Pacific Checking' }).click();
    await driver.waitForUiSettled();
    await page.getByTestId('new-transaction-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('entry-date-input').fill('2026-04-13');
    const movePayee = page.getByTestId('entry-payee-input');
    await movePayee.fill('Fremont Roasters Cafe');
    await movePayee.press('Escape');
    await driver.pickAccount('entry-category-select', 'A000026', 'dining');
    await page.getByTestId('entry-amount-input').fill('14.50');
    await page.getByTestId('entry-memo-input').fill('Move to savings test');
    await page.getByTestId('entry-save-btn').click();
    await driver.waitForUiSettled();

    const moveSourceRow = page.locator('tr.data-row', { hasText: 'Move to savings test' });
    await expect(moveSourceRow).toBeVisible();
    await moveSourceRow.locator('td.col-date').click();
    await driver.waitForUiSettled();
    await page.getByTestId('move-selected-tx-btn').click();
    await driver.waitForUiSettled();
    await driver.pickAccount('move-account-picker', 'A000002', 'emergency savings');
    await page.getByTestId('move-account-submit-btn').click();
    await driver.waitForUiSettled();

    await expect(page.getByTestId('move-account-modal')).not.toBeVisible();
    await expect(moveSourceRow).toHaveCount(0);

    await driver.pickAccount('ledger-account-select', 'A000002', 'emergency savings');
    await expect(page.locator('tr.data-row', { hasText: 'Move to savings test' })).toBeVisible();

    // Return to Pacific Checking
    await page.locator('te-topbar .acct-tab', { hasText: 'Pacific Checking' }).click();
    await driver.waitForUiSettled();

    // 3. Create Schedule from Transaction (<te-schedule-editor-dialog>)
    await coopRow.locator('td.col-date').click();
    await driver.waitForUiSettled();
    await page.getByTestId('schedule-selected-tx-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('schedule-editor-dialog')).toBeVisible();
    await expect(page.getByTestId('se-name-input')).toHaveValue('Northwest Co-op Wholesale');
    await page.getByTestId('se-name-input').fill('Monthly Co-op Order');
    await page.getByTestId('se-save-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('schedule-editor-dialog')).not.toBeVisible();

    await driver.navigate('scheduled');
    await expect(
      page.locator('[data-doc-region="schedules-directory"]', { hasText: 'Monthly Co-op Order' }),
    ).toBeVisible();
    await driver.navigate('ledgers');

    // 4. Per-Account Multi-Key Register Sort Persistence (twin-entry:workspace:v1)
    await page.getByTestId('ledger-sort-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('register-sort-popover')).toBeVisible();

    await page.getByTestId('sort-key-select-0').selectOption('amount');
    await page.getByTestId('sort-dir-select-0').selectOption('desc');
    await page.getByTestId('sort-add-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('sort-key-select-1').selectOption('payee');
    await page.getByTestId('sort-dir-select-1').selectOption('asc');
    await page.getByTestId('sort-done-btn').click();
    await driver.waitForUiSettled();

    await expect(page.getByTestId('ledger-sort-active-badge')).toHaveText('2');

    // Verify largest positive row (Opening Balance +$8,500.00) sorts to the top under amount desc
    const firstAmtCell = page.locator('tr.data-row').first().locator('td.col-amt').nth(1);
    await expect(firstAmtCell).toHaveText('$8,500.00');

    // Switch to Summit Rewards Visa tab -> still has default sort (no custom sort badge)
    await page.locator('te-topbar .acct-tab', { hasText: 'Summit Rewards Visa' }).click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('ledger-sort-active-badge')).toHaveCount(0);

    // Switch back to Pacific Checking -> custom 2-key sort restored & verified in twin-entry:workspace:v1
    await page.locator('te-topbar .acct-tab', { hasText: 'Pacific Checking' }).click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('ledger-sort-active-badge')).toHaveText('2');

    const storedWorkspace = await page.evaluate(() =>
      localStorage.getItem('twin-entry:workspace:v1'),
    );
    expect(storedWorkspace).toContain('"key":"amount"');
    expect(storedWorkspace).toContain('"key":"payee"');

    // Reload page -> Checking's multi-key sort persists across reload!
    await page.waitForTimeout(350);
    await page.reload();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('ledger-sort-active-badge')).toHaveText('2');

    await page.getByTestId('ledger-sort-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('sort-key-select-0')).toHaveValue('amount');
    await expect(page.getByTestId('sort-dir-select-0')).toHaveValue('desc');
    await expect(page.getByTestId('sort-key-select-1')).toHaveValue('payee');
    await expect(page.getByTestId('sort-dir-select-1')).toHaveValue('asc');

    // Reset sort back to default cleanly
    await page.getByTestId('sort-reset-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('ledger-sort-active-badge')).toHaveCount(0);
    await page.getByTestId('sort-done-btn').click();
    await driver.waitForUiSettled();

    // 5. Memorized Transaction Templates (<te-save-template-dialog> + <te-tx-template-bar>)
    await coopRow.locator('td.col-date').click();
    await driver.waitForUiSettled();
    await page.getByTestId('save-template-selected-tx-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('save-template-modal')).toBeVisible();
    await page.getByTestId('save-template-name-input').fill('Weekly Co-op Multi-Split');
    await page.getByTestId('save-template-submit-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('save-template-modal')).not.toBeVisible();

    // Reload page to verify template persists in IndexedDB
    await page.waitForTimeout(350);
    await page.reload();
    await driver.waitForUiSettled();

    // Open + New, recall template via <te-tx-template-bar>, verify pre-fill, and submit
    await page.getByTestId('new-transaction-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('tx-template-bar')).toBeVisible();
    await page.getByTestId('tx-template-apply-btn').click();
    await driver.waitForUiSettled();

    await expect(page.getByTestId('entry-payee-input')).toHaveValue('Northwest Co-op Wholesale');
    await expect(page.getByTestId('entry-amount-input')).toHaveValue('248.60');
    await expect(page.getByTestId('split-unassigned-badge')).toContainText('$0.00');
    await page.getByTestId('entry-memo-input').fill('From Memorized Template');
    await page.getByTestId('entry-save-btn').click();
    await driver.waitForUiSettled();

    await expect(page.locator('tr.data-row', { hasText: 'From Memorized Template' })).toBeVisible();

    // Delete memorized template cleanly via <te-tx-template-bar> + <sbus-confirm-dialog>
    await page.getByTestId('new-transaction-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('tx-template-bar')).toBeVisible();
    await page.getByTestId('tx-template-delete-btn').click();
    await driver.waitForUiSettled();
    await page
      .locator('sbus-confirm-dialog')
      .getByRole('button', { name: 'Delete Template' })
      .click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('tx-template-bar')).toHaveCount(0);
    await page.getByTestId('entry-cancel-btn').click();
    await driver.waitForUiSettled();
  });

  test('enforces account balance limit badges across views & reload and completes tag closed/reassign lifecycle', async ({
    page,
  }) => {
    const driver = new TwinEntryPageDriver(page);
    await page.goto('/?view=accounts');
    await driver.waitForUiSettled();
    await page.getByTestId('welcome-load-demo-btn').click();
    await driver.waitForUiSettled();

    // 1. Account Balance Limits: set minBalanceEarly/minBalanceAbsolute on Checking & maxCredit on Visa
    await page.getByTestId('edit-account-btn-A000001').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('account-modal')).toBeVisible();
    await page.getByTestId('account-min-balance-early-input').fill('30000');
    await page.getByTestId('account-min-balance-absolute-input').fill('20000');
    await page.getByTestId('account-modal-save-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('account-limit-badge-A000001')).toHaveText('Near Limit');

    await page.getByTestId('edit-account-btn-A000008').click();
    await driver.waitForUiSettled();
    await page.getByTestId('account-max-credit-early-input').fill('100');
    await page.getByTestId('account-max-credit-absolute-input').fill('200');
    await page.getByTestId('account-modal-save-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('account-limit-badge-A000008')).toHaveText('Limit Exceeded');

    // Verify limit badges render in <te-ledger-toolbar> and persist across reload
    await driver.navigate('ledgers');
    await expect(page.getByTestId('ledger-limit-badge')).toHaveText('Near Limit');

    await page.locator('te-topbar .acct-tab', { hasText: 'Summit Rewards Visa' }).click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('ledger-limit-badge')).toHaveText('Limit Exceeded');

    await page.waitForTimeout(350);
    await page.reload();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('ledger-limit-badge')).toHaveText('Limit Exceeded');

    await page.locator('te-topbar .acct-tab', { hasText: 'Pacific Checking' }).click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('ledger-limit-badge')).toHaveText('Near Limit');

    // 2. Tag Lifecycle: Close tag, verify hidden in <te-tag-picker> & revealed via Show closed, and Delete with Reassign
    await driver.navigate('tags');
    await expect(page.getByTestId('tag-row-G000002')).toBeVisible();
    await page.getByTestId('tag-row-G000002').click();
    await driver.waitForUiSettled();

    // Mark Europe Trip (G000002) closed -> disappears from default list, revealed by Show closed
    await page.getByTestId('tag-closed-checkbox').check();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('tag-row-G000002')).toHaveCount(0);

    await page.getByTestId('tags-show-closed-checkbox').check();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('tag-row-G000002')).toBeVisible();
    await expect(page.getByTestId('tag-closed-badge-G000002')).toHaveText('Closed');

    // Verify closed tag is hidden by default in <te-tag-picker> inside + New
    await driver.navigate('ledgers');
    await page.getByTestId('new-transaction-btn').click();
    await driver.waitForUiSettled();
    const tagInput = page
      .locator('te-transaction-entry-form te-tag-picker input.inline-input')
      .first();
    await tagInput.click();
    await driver.waitForUiSettled();
    const tagPickerMenu = page.locator('te-transaction-entry-form te-tag-picker .menu').first();
    await expect(tagPickerMenu.locator('button.opt', { hasText: 'Joint Household' })).toBeVisible();
    await expect(tagPickerMenu.locator('button.opt', { hasText: 'Tax Relevant' })).toBeVisible();
    await expect(tagPickerMenu.locator('button.opt', { hasText: 'Europe Trip' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await driver.waitForUiSettled();
    await page.getByTestId('entry-cancel-btn').click();
    await driver.waitForUiSettled();

    // Delete Tax Relevant (G000003) and reassign tagged transactions to Joint Household (G000001)
    await driver.navigate('tags');
    await page.getByTestId('tag-row-G000001').click();
    await driver.waitForUiSettled();
    await expect(
      page.locator('te-entity-transactions-table', { hasText: 'Q1 VTI Dividend Reinvestment' }),
    ).toHaveCount(0);

    await page.getByTestId('delete-tag-btn-G000003').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('delete-tag-modal')).toBeVisible();

    const reassignInput = page.locator('te-tags-view te-tag-picker input.inline-input');
    await reassignInput.click();
    await reassignInput.fill('Joint Household');
    await driver.waitForUiSettled();
    await page
      .locator('te-tags-view te-tag-picker button.opt', { hasText: 'Joint Household' })
      .click();
    await driver.waitForUiSettled();

    await page.getByTestId('delete-tag-confirm-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('delete-tag-modal')).not.toBeVisible();
    await expect(page.getByTestId('tag-row-G000003')).toHaveCount(0);

    await page.getByTestId('tag-row-G000001').click();
    await driver.waitForUiSettled();
    await expect(
      page.locator('te-entity-transactions-table', { hasText: 'Q1 VTI Dividend Reinvestment' }),
    ).toBeVisible();
  });
});
