// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { TwinEntryPageDriver } from './te-page-driver.js';
import { expect, test } from './test-fixture.js';

test.describe('Milestone M5: Home Widgets, Unified Settings Dialog & Payee Link Matching', () => {
  test('customizes & persists Home widgets across reload and navigates to Forecast & Favorite Reports', async ({
    page,
  }) => {
    const driver = new TwinEntryPageDriver(page);
    await driver.gotoDemo('', 'home', '2026-04-15');

    // 1. All 4 new widgets + 3 existing widgets render by default
    for (const id of [
      'net-worth-summary',
      'preferred-accounts',
      'upcoming-schedules',
      'favorite-reports',
      'budget-overruns',
      'cash-flow-summary',
      'net-worth-forecast',
    ]) {
      await expect(page.getByTestId(`home-widget-${id}`)).toBeVisible();
    }

    // Open widget customizer: hide Preferred Accounts and move ★ Favorite Reports to the top
    await page.getByTestId('home-customize-widgets-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('home-widget-customizer')).toBeVisible();

    await page.getByTestId('home-widget-toggle-preferred-accounts').uncheck();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('home-widget-preferred-accounts')).toHaveCount(0);

    // Move favorite-reports up from index 3 to index 0
    for (let i = 0; i < 3; i++) {
      await page.getByTestId('home-widget-up-favorite-reports').click();
      await driver.waitForUiSettled();
    }
    await expect(page.getByTestId('home-widget-up-favorite-reports')).toBeDisabled();

    await page.getByTestId('home-widgets-done-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('home-widget-customizer')).toHaveCount(0);

    const favBoxBefore = await page.getByTestId('home-widget-favorite-reports').boundingBox();
    const nwBoxBefore = await page.getByTestId('home-widget-net-worth-summary').boundingBox();
    expect(favBoxBefore).not.toBeNull();
    expect(nwBoxBefore).not.toBeNull();
    expect(favBoxBefore!.y).toBeLessThan(nwBoxBefore!.y);

    const storedWidgets = await page.evaluate(() =>
      localStorage.getItem('twin-entry:home-widgets:v1'),
    );
    expect(storedWidgets).not.toBeNull();
    const parsedWidgets = JSON.parse(storedWidgets!) as {
      widgets: Array<{ id: string; enabled: boolean }>;
    };
    expect(parsedWidgets.widgets[0]).toEqual({ id: 'favorite-reports', enabled: true });
    expect(parsedWidgets.widgets.find((w) => w.id === 'preferred-accounts')?.enabled).toBe(false);

    // Reload and verify widget visibility & order persist from localStorage
    await page.reload();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('home-widget-preferred-accounts')).toHaveCount(0);
    const favBoxAfter = await page.getByTestId('home-widget-favorite-reports').boundingBox();
    const nwBoxAfter = await page.getByTestId('home-widget-net-worth-summary').boundingBox();
    expect(favBoxAfter).not.toBeNull();
    expect(nwBoxAfter).not.toBeNull();
    expect(favBoxAfter!.y).toBeLessThan(nwBoxAfter!.y);

    // Click Forecast link on Account / Net Worth Forecast Summary -> jumps directly to Reports -> Forecast
    await page.getByTestId('home-open-forecast-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('report-active-title')).toHaveText('Cash Flow Forecast');
    await expect(page.locator('te-forecast-report-panel')).toBeVisible();

    // Star/save a favorite report, return to Home, verify it appears in ★ Favorite Reports, and jump back
    await page.getByTestId('report-tab-income-expense').click();
    await driver.waitForUiSettled();
    await page.getByTestId('report-save-as-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('report-cfg-name').fill('Home Pinned Income');
    await page.getByTestId('report-cfg-favorite').check();
    await page.getByTestId('report-cfg-save-btn').click();
    await driver.waitForUiSettled();

    await driver.navigate('home');
    const favWidget = page.getByTestId('home-widget-favorite-reports');
    const favBtn = favWidget.locator('button.fav-btn', { hasText: 'Home Pinned Income' });
    await expect(favBtn).toBeVisible();
    await favBtn.click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('report-active-title')).toHaveText('Home Pinned Income');
  });

  test('persists Unified Settings across reload, rejects unsafe quote URLs, and applies register defaults', async ({
    page,
  }) => {
    const driver = new TwinEntryPageDriver(page);
    await driver.gotoDemo('', 'home', '2026-04-15');

    // 2. Open Settings via topbar button, then verify Jump ⌘K quick-open-settings-btn too
    await page.getByTestId('open-settings-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('settings-modal')).toBeVisible();
    await page.getByTestId('settings-cancel-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('settings-modal')).not.toBeVisible();

    await page.getByTestId('quick-switch-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('quick-open-settings-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('settings-modal')).toBeVisible();

    // Configure General tab settings
    await expect(page.getByTestId('settings-tab-general')).toHaveAttribute('aria-selected', 'true');
    await page.getByTestId('settings-sort-key-0').selectOption('amount');
    await page.getByTestId('settings-sort-dir-0').selectOption('desc');
    await page.getByTestId('settings-default-hide-reconciled').uncheck();
    await page.getByTestId('settings-schedule-preview-days-input').fill('60');
    await page.getByTestId('settings-holiday-region-select').selectOption('us-federal');

    // Quotes tab: reject http:// and javascript: endpoints, then enter valid https:// endpoint
    await page.getByTestId('settings-tab-quotes').click();
    await driver.waitForUiSettled();
    const endpointInput = page.getByTestId('settings-custom-quote-endpoint-input');
    await endpointInput.fill('http://insecure.example.com/quote?symbol={symbol}');
    await page.getByTestId('settings-save-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('settings-modal')).toBeVisible();
    await expect(page.getByTestId('settings-error')).toContainText('must use https://');

    await endpointInput.fill('javascript:alert(1)');
    await page.getByTestId('settings-save-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('settings-error')).toContainText('must use https://');

    await endpointInput.fill('https://quotes.example.com/v1/quote?symbol={symbol}');

    // Cloud / Google Drive tab
    await page.getByTestId('settings-tab-cloud').click();
    await driver.waitForUiSettled();
    await page
      .getByTestId('settings-gdrive-client-id-input')
      .fill('123456-test.apps.googleusercontent.com');

    await page.getByTestId('settings-save-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('settings-modal')).not.toBeVisible();

    // Schedule preview horizon takes effect immediately on Home KPI card
    await expect(page.locator('[data-doc-region="home-kpis"]')).toContainText(
      'Scheduled (Next 60d)',
    );

    // Reload and verify twin-entry:settings:v1 persists & takes effect in Ledgers
    await page.reload();
    await driver.waitForUiSettled();
    await expect(page.locator('[data-doc-region="home-kpis"]')).toContainText(
      'Scheduled (Next 60d)',
    );

    const storedSettings = await page.evaluate(() =>
      localStorage.getItem('twin-entry:settings:v1'),
    );
    expect(storedSettings).not.toBeNull();
    const parsed = JSON.parse(storedSettings!) as {
      defaultRegisterSort: Array<{ key: string; direction: string }>;
      defaultHideReconciled: boolean;
      schedulePreviewDays: number;
      holidayRegion: string;
      customQuoteEndpoint: string;
      googleDriveClientId: string;
    };
    expect(parsed.defaultRegisterSort).toEqual([{ key: 'amount', direction: 'desc' }]);
    expect(parsed.defaultHideReconciled).toBe(false);
    expect(parsed.schedulePreviewDays).toBe(60);
    expect(parsed.holidayRegion).toBe('us-federal');
    expect(parsed.customQuoteEndpoint).toBe('https://quotes.example.com/v1/quote?symbol={symbol}');
    expect(parsed.googleDriveClientId).toBe('123456-test.apps.googleusercontent.com');

    // Re-open Settings dialog to verify UI restores persisted values
    await page.getByTestId('open-settings-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('settings-sort-key-0')).toHaveValue('amount');
    await expect(page.getByTestId('settings-sort-dir-0')).toHaveValue('desc');
    await expect(page.getByTestId('settings-default-hide-reconciled')).not.toBeChecked();
    await expect(page.getByTestId('settings-schedule-preview-days-input')).toHaveValue('60');
    await expect(page.getByTestId('settings-holiday-region-select')).toHaveValue('us-federal');
    await page.getByTestId('settings-tab-quotes').click();
    await expect(page.getByTestId('settings-custom-quote-endpoint-input')).toHaveValue(
      'https://quotes.example.com/v1/quote?symbol={symbol}',
    );
    await page.getByTestId('settings-tab-cloud').click();
    await expect(page.getByTestId('settings-gdrive-client-id-input')).toHaveValue(
      '123456-test.apps.googleusercontent.com',
    );
    await page.getByTestId('settings-cancel-btn').click();
    await driver.waitForUiSettled();

    // Navigate to Ledgers and verify defaultRegisterSort + defaultHideReconciled take effect
    await driver.navigate('ledgers');
    const firstAmtCell = page.locator('tr.data-row').first().locator('td.col-amt').nth(1);
    await expect(firstAmtCell).toHaveText('$8,500.00');

    await page.getByTestId('ledger-sort-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('sort-key-select-0')).toHaveValue('amount');
    await expect(page.getByTestId('sort-dir-select-0')).toHaveValue('desc');
    await page.getByTestId('sort-done-btn').click();
    await driver.waitForUiSettled();

    await page.getByTestId('start-reconcile-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('reconcile-setup-hide-reconciled')).not.toBeChecked();
    await page.getByTestId('reconcile-setup-cancel-btn').click();
    await driver.waitForUiSettled();
  });

  test('validates https://-only Payee Link Matching and renders clickable memo links without triggering row selection', async ({
    page,
  }) => {
    const driver = new TwinEntryPageDriver(page);
    await driver.gotoDemo('', 'payees', '2026-04-15');

    // 3. Configure Payee Link Rule on Metro City Light & Gas
    await page.getByTestId('payee-filter-input').fill('Metro City');
    await driver.waitForUiSettled();
    await page
      .getByTestId('payee-master-scroll')
      .locator('tr.selectable-row', { hasText: 'Metro City Light & Gas' })
      .click();
    await driver.waitForUiSettled();

    const patternInput = page.getByTestId('payee-link-pattern-input');
    const urlInput = page.getByTestId('payee-link-url-input');
    await patternInput.fill('INV-(\\d+)');

    // Reject http:// and javascript: URL templates
    await urlInput.fill('http://example.com/invoices/{1}');
    await driver.waitForUiSettled();
    await expect(page.getByTestId('payee-link-validation-error')).toHaveText(
      'URL must use https://',
    );
    await expect(page.getByTestId('save-payee-link-rule-btn')).toBeDisabled();

    await urlInput.fill('javascript:alert({1})');
    await driver.waitForUiSettled();
    await expect(page.getByTestId('payee-link-validation-error')).toHaveText(
      'URL must use https://',
    );
    await expect(page.getByTestId('save-payee-link-rule-btn')).toBeDisabled();

    // Enter valid https:// URL template, preview, and save
    await urlInput.fill('https://example.com/invoices/{1}');
    await page.getByTestId('payee-link-preview-input').fill('Invoice INV-4821');
    await driver.waitForUiSettled();
    const previewAnchor = page.getByTestId('payee-link-preview-result').locator('a');
    await expect(previewAnchor).toHaveAttribute('href', 'https://example.com/invoices/4821');
    await expect(page.getByTestId('save-payee-link-rule-btn')).toBeEnabled();
    await page.getByTestId('save-payee-link-rule-btn').click();
    await driver.waitForUiSettled();

    // Enter a transaction in Pacific Checking with matching memo "Invoice INV-4821"
    await driver.navigate('ledgers');
    await page.getByTestId('new-transaction-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('entry-date-input').fill('2026-04-15');
    const payeeInput = page.getByTestId('entry-payee-input');
    await payeeInput.click();
    await payeeInput.pressSequentially('Metro City Light');
    await payeeInput.press('Tab');
    await driver.waitForUiSettled();
    await expect(payeeInput).toHaveValue('Metro City Light & Gas');
    await page.getByTestId('entry-amount-input').fill('125.00');
    await page.getByTestId('entry-memo-input').fill('Invoice INV-4821');
    await page.getByTestId('entry-save-btn').click();
    await driver.waitForUiSettled();

    // Select a different row first so the Invoice row starts unselected
    const coopRow = page.locator('tr.data-row', { hasText: 'Northwest Co-op Wholesale' });
    await coopRow.locator('td.col-date').click();
    await driver.waitForUiSettled();

    const invoiceRow = page.locator('tr.data-row', { hasText: 'Invoice INV-4821' });
    await expect(invoiceRow).toBeVisible();
    await expect(invoiceRow).toHaveAttribute('aria-selected', 'false');

    const ledgerLink = invoiceRow.locator('a.memo-link');
    await expect(ledgerLink).toHaveText('INV-4821');
    await expect(ledgerLink).toHaveAttribute('href', 'https://example.com/invoices/4821');
    await expect(ledgerLink).toHaveAttribute('target', '_blank');
    await expect(ledgerLink).toHaveAttribute('rel', 'noopener noreferrer');

    // Prevent browser popup navigation on the link element itself without stopping propagation,
    // so we prove TeVirtualLedger's own stopPropagation() prevents row selection on click.
    await ledgerLink.evaluate((el) => {
      el.addEventListener('click', (ev) => ev.preventDefault(), { once: true });
    });
    await ledgerLink.click();
    await driver.waitForUiSettled();
    await expect(invoiceRow).toHaveAttribute('aria-selected', 'false');
    await expect(page.getByTestId('entry-modal')).not.toBeVisible();
    await expect(page.locator('te-transaction-entry-form')).not.toBeVisible();

    // Verify clickable memo link also renders in Payees (<te-entity-transactions-table>)
    await driver.navigate('payees');
    await page.getByTestId('payee-filter-input').fill('Metro City');
    await driver.waitForUiSettled();
    await page
      .getByTestId('payee-master-scroll')
      .locator('tr.selectable-row', { hasText: 'Metro City Light & Gas' })
      .click();
    await driver.waitForUiSettled();

    const payeeTxLink = page
      .locator('te-entity-transactions-table tr', { hasText: 'Invoice INV-4821' })
      .locator('a.memo-link');
    await expect(payeeTxLink).toHaveText('INV-4821');
    await expect(payeeTxLink).toHaveAttribute('href', 'https://example.com/invoices/4821');
    await expect(payeeTxLink).toHaveAttribute('target', '_blank');
    await expect(payeeTxLink).toHaveAttribute('rel', 'noopener noreferrer');
  });
});
