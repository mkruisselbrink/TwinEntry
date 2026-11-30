// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, test } from './test-fixture.js';
import { TwinEntryPageDriver } from './te-page-driver.js';

test.describe('Reports Hub, Itemized Transactions & Global Find Transactions', () => {
  test('navigates categorized Reports Hub, configures & saves custom report, and drills down from Itemized Transactions', async ({
    page,
  }) => {
    const driver = new TwinEntryPageDriver(page);
    await driver.gotoDemo('', 'reports', '2026-04-15');

    // Catalog sidebar & search
    await expect(page.getByTestId('reports-catalog')).toBeVisible();
    await page.getByTestId('reports-catalog-search').fill('Itemized');
    await expect(page.getByTestId('report-tab-transactions')).toBeVisible();
    await page.getByTestId('reports-catalog-search').fill('');

    // Open Itemized Transactions report -> grouped by Account with automatic Running Balance
    await page.getByTestId('report-tab-transactions').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('report-active-title')).toHaveText('Itemized Transactions');
    await expect(page.getByTestId('tx-report-running-bal-badge')).toBeVisible();
    await expect(page.getByTestId('tx-report-grand-total')).toBeVisible();

    // Switching Group By to Category hides Running Balance; switching back restores it
    await page.getByTestId('tx-report-group-by').selectOption('category');
    await driver.waitForUiSettled();
    await expect(page.getByTestId('tx-report-running-bal-badge')).not.toBeVisible();
    await page.getByTestId('tx-report-group-by').selectOption('account');
    await driver.waitForUiSettled();
    await expect(page.getByTestId('tx-report-running-bal-badge')).toBeVisible();

    // Configure & Save custom report (unfavorited first -> appears in Transactions & Audits, NOT Favorites)
    await page.getByTestId('report-configure-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('report-config-modal')).toBeVisible();
    await page.getByTestId('filter-text-input').fill('Ballard');
    await page.getByTestId('filter-date-from').fill('2026-02-01');
    await page.getByTestId('filter-date-to').fill('2026-03-31');
    await page.getByTestId('report-cfg-tab-layout').click();
    await page.getByTestId('report-cfg-name').fill('Grocery Audit');
    await page.getByTestId('report-cfg-save-btn').click();
    await driver.waitForUiSettled();

    await expect(page.getByTestId('report-config-modal')).not.toBeVisible();
    await expect(page.getByTestId('report-active-title')).toHaveText('Grocery Audit');
    await expect(page.getByTestId('report-active-filter-pill')).toBeVisible();
    await expect(page.getByTestId('catalog-group-transactions')).toContainText('Grocery Audit');
    await expect(page.getByTestId('catalog-group-favorites')).not.toContainText('Grocery Audit');

    // Switch away to a built-in report (clears filter), then click saved report -> restores filter & dates!
    await page.getByTestId('report-tab-income-expense').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('report-active-filter-pill')).not.toBeVisible();

    await page
      .getByTestId('catalog-group-transactions')
      .getByTestId('saved-report-R000001')
      .click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('report-active-title')).toHaveText('Grocery Audit');
    await expect(page.getByTestId('report-active-filter-pill')).toBeVisible();
    // Filtered to Ballard + Feb–Mar 2026 -> exactly 2 transactions
    await expect(page.getByTestId('tx-report-row')).toHaveCount(2);

    // Pinning favorite adds it to ★ Favorites as well
    await page.getByTestId('report-favorite-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('catalog-group-favorites')).toContainText('★ Grocery Audit');

    // Click a matching transaction row -> 1-click jump to its account ledger
    await page.getByTestId('tx-report-row').first().click();
    await driver.waitForUiSettled();
    await expect(page.locator('te-ledger-pane')).toBeVisible();
  });

  test('opens Global Find Transactions via topbar & shortcut, filters live, and bridges to Save as Report', async ({
    page,
  }) => {
    const driver = new TwinEntryPageDriver(page);
    await driver.gotoDemo('', 'home', '2026-04-15');

    // Open via topbar Find button
    await page.getByTestId('find-transactions-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('find-transactions-modal')).toBeVisible();

    // Live filter by text
    await page.getByTestId('filter-text-input').fill('Ballard');
    await driver.waitForUiSettled();
    const rowCount = await page.getByTestId('find-result-row').count();
    expect(rowCount).toBeGreaterThan(0);

    // Bridge to Save as Report…
    await page.getByTestId('find-save-as-report-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('find-transactions-modal')).not.toBeVisible();
    await expect(page.getByTestId('report-config-modal')).toBeVisible();
    await page.keyboard.press('Escape');
    await driver.waitForUiSettled();

    // Open via Ctrl+Shift+F shortcut
    await page.keyboard.press('Control+Shift+F');
    await driver.waitForUiSettled();
    await expect(page.getByTestId('find-transactions-modal')).toBeVisible();
  });

  test('renders 2D Pivot Grid, adaptive Timeline fallback, Chart toggle, single-sided chart scaling, and Account Balances report', async ({
    page,
  }) => {
    const driver = new TwinEntryPageDriver(page);
    await driver.gotoDemo('', 'reports', '2026-04-15');

    // 1. Built-in Income & Expenses defaults: Chart visible + 2D Pivot Grid at YTD (<= 24 periods)
    await expect(page.getByTestId('report-active-title')).toHaveText('Income & Expenses');
    await expect(page.getByTestId('report-toggle-chart-btn')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.locator('te-financial-chart')).toBeVisible();
    await expect(page.getByTestId('pivot-report-table')).toBeVisible();

    // Header Chart button toggles chart off and back on
    await page.getByTestId('report-toggle-chart-btn').click();
    await driver.waitForUiSettled();
    await expect(page.locator('te-financial-chart')).not.toBeVisible();
    await page.getByTestId('report-toggle-chart-btn').click();
    await driver.waitForUiSettled();
    await expect(page.locator('te-financial-chart')).toBeVisible();

    // 2. Adaptive Auto layout: > 24 monthly periods (5Y + Monthly = 60 periods) switches to Timeline Summary; manual toggle overrides
    await page.getByTestId('report-range-5y').click();
    await page.getByTestId('report-interval-select').selectOption('month');
    await driver.waitForUiSettled();
    await expect(page.getByTestId('pivot-report-table')).not.toBeVisible();

    await page.getByTestId('report-layout-pivot').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('pivot-report-table')).toBeVisible();

    await page.getByTestId('report-layout-timeline').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('pivot-report-table')).not.toBeVisible();

    // Return to YTD + Pivot Grid and test single-sided Expense-only chart scaling
    await page.getByTestId('report-range-ytd').click();
    await page.getByTestId('report-interval-select').selectOption('auto');
    await page.getByTestId('report-layout-pivot').click();
    await driver.waitForUiSettled();

    await page.getByTestId('report-configure-btn').click();
    await driver.waitForUiSettled();
    // Filter to Ballard (Groceries) so report becomes Expense-only
    await page.getByTestId('filter-text-input').fill('Ballard');
    await page.getByTestId('report-cfg-apply-btn').click();
    await driver.waitForUiSettled();

    // Expense-only single-sided chart omits "Income" legend stub
    const chartText = await page.locator('te-financial-chart').innerText();
    expect(chartText).not.toContain('Income');

    // Clicking a drillable pivot data cell navigates to Ledgers
    const drillCell = page
      .getByTestId('pivot-report-table')
      .locator('tr.item-row td.clickable:not(.muted-zero)')
      .first();
    await drillCell.click();
    await driver.waitForUiSettled();
    await expect(page.locator('te-ledger-pane')).toBeVisible();

    // 3. Account Balances report: save custom report, verify toolbar/Configure sync + Undo/Redo, and open ledger
    await driver.navigate('reports');
    await page.getByTestId('report-tab-account-balances').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('report-active-title')).toHaveText('Account Balances');
    await expect(page.locator('te-account-balances-report')).toBeVisible();
    await expect(page.getByTestId('acct-balances-grand-total')).toBeVisible();

    await page.getByTestId('report-save-as-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('report-cfg-col-totals')).toBeVisible();
    await expect(page.getByTestId('report-cfg-skip-zero')).toBeVisible();
    await page.getByTestId('report-cfg-name').fill('Custom Balance Sheet');
    await page.getByTestId('report-cfg-save-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('report-active-title')).toHaveText('Custom Balance Sheet');

    // Toolbar Group-by edit survives re-opening Configure… and Undo reverts saved changes cleanly
    await page.getByTestId('acct-balances-group-by').selectOption('institution');
    await driver.waitForUiSettled();
    await page.getByTestId('report-configure-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('report-cfg-tab-layout').click();
    await expect(page.getByTestId('report-cfg-acct-group-by')).toHaveValue('institution');
    await page.getByTestId('report-cfg-save-btn').click();
    await driver.waitForUiSettled();

    await page.keyboard.press('Control+z');
    await driver.waitForUiSettled();
    await expect(page.getByTestId('acct-balances-group-by')).toHaveValue('type');

    await page.locator('te-account-balances-report tr.drill-row').first().click();
    await driver.waitForUiSettled();
    await expect(page.locator('te-ledger-pane')).toBeVisible();
  });
});
