// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Download } from '@playwright/test';
import { TwinEntryPageDriver } from './te-page-driver.js';
import { expect, test } from './test-fixture.js';

async function readDownloadCsv(download: Download): Promise<string> {
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString('utf8');
}

test.describe('Phase B Integrated Cross-Feature Regression', () => {
  test('connects Home Forecast widget -> M3 Balance Limit alerts -> CSV export, Categories Tax=Yes -> Tax Transactions -> Ledger Payee https:// link, and Settings across reload', async ({
    page,
  }) => {
    const driver = new TwinEntryPageDriver(page);
    await driver.gotoDemo('', 'accounts', '2026-04-15');

    // -------------------------------------------------------------------------
    // 1. M3 Balance Limits -> Home Forecast Widget -> Reports -> Forecast + CSV
    // -------------------------------------------------------------------------
    // Pacific Checking starts above $25,250 on 2026-04-15; scheduled Metro City Light & Gas (-$155,
    // move-before weekend -> 2026-04-17) drops it below $25,200.
    await page.getByTestId('edit-account-btn-A000001').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('account-modal')).toBeVisible();
    await page.getByTestId('account-min-balance-early-input').fill('25250');
    await page.getByTestId('account-min-balance-absolute-input').fill('25200');
    await page.getByTestId('account-modal-save-btn').click();
    await driver.waitForUiSettled();

    await driver.navigate('home');
    const forecastWidget = page.getByTestId('home-widget-net-worth-forecast');
    await expect(forecastWidget).toBeVisible();
    await expect(forecastWidget).toContainText('1 balance limit alert');
    await expect(forecastWidget).toContainText('Pacific Checking (2026-04-17)');

    await page.getByTestId('home-open-forecast-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('report-active-title')).toHaveText('Cash Flow Forecast');
    await expect(page.locator('te-forecast-report-panel')).toBeVisible();

    const alertsBanner = page.getByTestId('forecast-alerts-banner');
    await expect(alertsBanner).toBeVisible();
    const limitAlertChip = alertsBanner.getByTestId('forecast-alert-A000001-min-absolute');
    await expect(limitAlertChip).toBeVisible();
    await expect(limitAlertChip).toContainText('Below Minimum');
    await expect(limitAlertChip).toContainText('Pacific Checking');
    await expect(limitAlertChip).toContainText('2026-04-17');

    const downloadPromise = page.waitForEvent('download');
    await page.getByTestId('forecast-export-csv').click();
    const forecastDownload = await downloadPromise;
    expect(forecastDownload.suggestedFilename()).toBe('cash-flow-forecast-2026-07-14.csv');
    const forecastCsv = await readDownloadCsv(forecastDownload);
    expect(forecastCsv).toContain('Account,Currency,Starting Balance,');
    expect(forecastCsv).toContain('Pacific Checking');

    // -------------------------------------------------------------------------
    // 2. Payee https:// link + Categories Tax=Yes -> Tax Transactions -> Ledger drilldown
    // -------------------------------------------------------------------------
    await driver.navigate('payees');
    await page.getByTestId('payee-filter-input').fill('Metro City');
    await driver.waitForUiSettled();
    await page
      .getByTestId('payee-master-scroll')
      .locator('tr.selectable-row', { hasText: 'Metro City Light & Gas' })
      .click();
    await driver.waitForUiSettled();

    await page.getByTestId('payee-link-pattern-input').fill('INV-(\\d+)');
    await page.getByTestId('payee-link-url-input').fill('https://billing.example.com/inv/{1}');
    await expect(page.getByTestId('save-payee-link-rule-btn')).toBeEnabled();
    await page.getByTestId('save-payee-link-rule-btn').click();
    await driver.waitForUiSettled();

    await driver.navigate('categories');
    await page.getByTestId('edit-category-btn-A000024').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('category-modal')).toBeVisible();
    await page.getByTestId('category-tax-related-checkbox').check();
    await page.getByTestId('category-modal-save-btn').click();
    await driver.waitForUiSettled();

    // Record a transaction touching Metro City Light & Gas (P000005) and Utilities & Fiber (A000024)
    await driver.navigate('ledgers');
    await page.locator('te-topbar .acct-tab', { hasText: 'Pacific Checking' }).click();
    await driver.waitForUiSettled();
    await page.getByTestId('new-transaction-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('entry-date-input').fill('2026-04-15');
    const payeeInput = page.getByTestId('entry-payee-input');
    await payeeInput.click();
    await payeeInput.pressSequentially('Metro City Light');
    await payeeInput.press('Tab');
    await driver.waitForUiSettled();
    await expect(payeeInput).toHaveValue('Metro City Light & Gas');
    await driver.pickAccount('entry-category-select', 'A000024', 'utilities');
    await page.getByTestId('entry-amount-input').fill('125.00');
    await page.getByTestId('entry-memo-input').fill('Monthly electric INV-7742');
    await page.getByTestId('entry-save-btn').click();
    await driver.waitForUiSettled();

    await driver.navigate('reports');
    await page.getByTestId('report-tab-tax-transactions').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('report-active-title')).toHaveText('Tax Transactions');

    const taxReport = page.locator('te-tax-transactions-report');
    await expect(taxReport.getByTestId('tax-report-group-A000024')).toContainText(
      'Utilities & Fiber',
    );
    const invTaxRow = taxReport
      .getByTestId('tax-report-row')
      .filter({ hasText: 'Monthly electric INV-7742' });
    await expect(invTaxRow).toHaveCount(1);
    await expect(invTaxRow).toContainText('-$125.00');

    // Drill down directly from Tax Transactions -> Ledgers and verify Payee https:// link renders on that row
    await invTaxRow.click();
    await driver.waitForUiSettled();
    await expect(page.locator('te-ledger-pane')).toBeVisible();
    await expect(page.getByTestId('ledger-account-select')).toHaveAttribute(
      'data-selected-id',
      'A000001',
    );

    const drilledRow = page.locator('tr.data-row', { hasText: 'Monthly electric INV-7742' });
    await expect(drilledRow).toBeVisible();
    await expect(drilledRow).toHaveAttribute('aria-selected', 'true');
    const memoLink = drilledRow.locator('a.memo-link');
    await expect(memoLink).toHaveText('INV-7742');
    await expect(memoLink).toHaveAttribute('href', 'https://billing.example.com/inv/7742');
    await expect(memoLink).toHaveAttribute('target', '_blank');
    await expect(memoLink).toHaveAttribute('rel', 'noopener noreferrer');

    // -------------------------------------------------------------------------
    // 3. Unified Settings (<te-settings-dialog>): defaultRegisterSort + schedulePreviewDays
    //    + holidayRegion affecting Home & Ledgers across reload
    // -------------------------------------------------------------------------
    // Create a schedule due on Memorial Day (2026-05-25, Monday) with Move Before Weekend
    await driver.navigate('scheduled');
    await page.getByTestId('open-schedule-editor-btn').click();
    await driver.waitForUiSettled();
    const schedModal = page.getByTestId('schedule-editor-dialog');
    await expect(schedModal).toBeVisible();
    const schedDlg = page.locator('te-schedule-editor-dialog');

    await page.getByTestId('se-name-input').fill('Memorial Day Tax Reserve');
    await schedDlg.locator('#se-weekend').selectOption('move-before');
    await schedDlg.getByLabel('Start Date').fill('2026-05-25');
    await schedDlg.getByLabel('Next Due Date').fill('2026-05-25');
    await page.getByTestId('se-split-amount-0').fill('50.00');
    await page.getByTestId('se-save-btn').click();
    await driver.waitForUiSettled();
    await expect(schedModal).not.toBeVisible();

    // Baseline Home (schedulePreviewDays = 30, holidayRegion = 'none'): 2026-05-25 is outside 30d window
    await driver.navigate('home');
    await expect(page.locator('[data-doc-region="home-kpis"]')).toContainText(
      'Scheduled (Next 30d)',
    );
    await expect(
      page
        .getByTestId('home-widget-upcoming-schedules')
        .locator('tr', { hasText: 'Memorial Day Tax Reserve' }),
    ).toHaveCount(0);

    // Open <te-settings-dialog> and configure defaultRegisterSort + schedulePreviewDays=60 + holidayRegion=us-federal
    await page.getByTestId('open-settings-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('settings-modal')).toBeVisible();
    await page.getByTestId('settings-sort-key-0').selectOption('amount');
    await page.getByTestId('settings-sort-dir-0').selectOption('desc');
    await page.getByTestId('settings-schedule-preview-days-input').fill('60');
    await page.getByTestId('settings-holiday-region-select').selectOption('us-federal');
    await page.getByTestId('settings-save-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('settings-modal')).not.toBeVisible();

    // Home immediately reflects 60d preview horizon & US Federal holiday shift (2026-05-25 -> 2026-05-22)
    await expect(page.locator('[data-doc-region="home-kpis"]')).toContainText(
      'Scheduled (Next 60d)',
    );
    const homeSchedRow = page
      .getByTestId('home-widget-upcoming-schedules')
      .locator('tr', { hasText: 'Memorial Day Tax Reserve' });
    await expect(homeSchedRow).toBeVisible();
    await expect(homeSchedRow.locator('td.due-date-cell')).toHaveText('2026-05-22');

    // Navigate to Ledgers before reload -> verify defaultRegisterSort (amount desc) & Upcoming strip (+60d & 2026-05-22)
    await driver.navigate('ledgers');
    const firstAmtCell = page.locator('tr.data-row').first().locator('td.col-amt').nth(1);
    await expect(firstAmtCell).toHaveText('$8,500.00');

    await page.getByTestId('ledger-sort-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('sort-key-select-0')).toHaveValue('amount');
    await expect(page.getByTestId('sort-dir-select-0')).toHaveValue('desc');
    await page.getByTestId('sort-done-btn').click();
    await driver.waitForUiSettled();

    await page.getByTestId('toggle-upcoming-schedules-checkbox').check();
    await driver.waitForUiSettled();
    const upcomingStrip = page.getByTestId('ledger-upcoming-strip');
    await expect(upcomingStrip).toBeVisible();
    await expect(upcomingStrip).toContainText('Through +60d');
    const stripSchedRow = upcomingStrip.locator('.upcoming-strip-row', {
      hasText: 'Memorial Day Tax Reserve',
    });
    await expect(stripSchedRow).toBeVisible();
    await expect(stripSchedRow).toContainText('2026-05-22');

    // Reload on Home -> settings in localStorage persist across reload in Home & Ledgers
    // (Note: gotoDemo uses InMemorySnapshotRepository, so demo ledger mutations reset on reload.)
    await driver.navigate('home');
    await page.reload();
    await driver.waitForUiSettled();
    await expect(page.locator('[data-doc-region="home-kpis"]')).toContainText(
      'Scheduled (Next 60d)',
    );

    await driver.navigate('ledgers');
    await expect(page.locator('tr.data-row').first().locator('td.col-amt').nth(1)).toHaveText(
      '$8,500.00',
    );
    await page.getByTestId('ledger-sort-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('sort-key-select-0')).toHaveValue('amount');
    await expect(page.getByTestId('sort-dir-select-0')).toHaveValue('desc');
    await page.getByTestId('sort-done-btn').click();
    await driver.waitForUiSettled();

    await page.getByTestId('toggle-upcoming-schedules-checkbox').check();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('ledger-upcoming-strip')).toContainText('Through +60d');
  });
});
