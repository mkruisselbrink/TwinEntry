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

test.describe('Milestone M4.1: Reports -> Forecast (5-Tab Cash Flow Forecast & Forecast Pivot)', () => {
  test('opens Cash Flow Forecast, switches all 5 tabs via click & keyboard arrows, recalculates method/cycle/horizon, and exports CSV', async ({
    page,
  }) => {
    const driver = new TwinEntryPageDriver(page);
    await driver.gotoDemo('', 'reports', '2026-04-15');

    // 1. Left Nav Rail remains 12 items and Forecast catalog group opens <te-forecast-report-panel>
    await expect(page.locator('te-nav-rail nav.rail button.nav-btn')).toHaveCount(12);
    const forecastGroup = page.getByTestId('catalog-group-forecast');
    await expect(forecastGroup).toBeVisible();
    await expect(forecastGroup.getByTestId('report-tab-forecast')).toHaveText('Cash Flow Forecast');

    await page.getByTestId('report-tab-forecast').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('report-active-title')).toHaveText('Cash Flow Forecast');
    await expect(page.locator('te-forecast-report-panel')).toBeVisible();
    await expect(page.getByTestId('forecast-tablist').getByRole('tab')).toHaveCount(5);

    // 2. Verify all 5 tabs switch cleanly (including keyboard arrow navigation on tablist)
    // Tab 1: Summary (default)
    await expect(page.getByTestId('forecast-tab-summary')).toHaveAttribute('aria-selected', 'true');
    const summaryPanel = page.getByTestId('forecast-panel-summary');
    await expect(summaryPanel).toBeVisible();
    await expect(summaryPanel.getByTestId('forecast-summary-row-A000001')).toContainText(
      'Pacific Checking',
    );
    await expect(summaryPanel.getByTestId('forecast-summary-total')).toContainText(
      'Net Worth (USD)',
    );
    await expect(summaryPanel.getByRole('columnheader', { name: /Cycle 1/ })).toBeVisible();
    await expect(summaryPanel.getByRole('columnheader', { name: /Cycle 2/ })).toBeVisible();
    await expect(summaryPanel.getByRole('columnheader', { name: /Cycle 3/ })).toBeVisible();

    // Keyboard ArrowRight -> Tab 2: Details
    await page.getByTestId('forecast-tab-summary').focus();
    await page.keyboard.press('ArrowRight');
    await driver.waitForUiSettled();
    await expect(page.getByTestId('forecast-tab-details')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('forecast-tab-details')).toBeFocused();
    const detailsPanel = page.getByTestId('forecast-panel-details');
    await expect(detailsPanel).toBeVisible();
    await expect(detailsPanel.locator('te-forecast-details-table')).toBeVisible();
    await expect(detailsPanel.getByRole('columnheader', { name: '2026-04-15' })).toBeVisible();
    await expect(detailsPanel.getByRole('columnheader', { name: '2026-04-18' })).toBeVisible();
    await expect(detailsPanel.getByTestId('forecast-detail-row-A000001')).toContainText(
      'Pacific Checking',
    );
    expect(await detailsPanel.locator('.cell-delta').count()).toBeGreaterThan(0);

    // Keyboard ArrowRight -> Tab 3: Advanced
    await page.keyboard.press('ArrowRight');
    await driver.waitForUiSettled();
    await expect(page.getByTestId('forecast-tab-advanced')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(page.getByTestId('forecast-tab-advanced')).toBeFocused();
    const advancedPanel = page.getByTestId('forecast-panel-advanced');
    await expect(advancedPanel).toBeVisible();
    await expect(advancedPanel.getByTestId('forecast-advanced-row-A000001')).toContainText(
      'Pacific Checking',
    );
    await expect(advancedPanel.getByRole('columnheader', { name: 'Min' }).first()).toBeVisible();
    await expect(advancedPanel.getByRole('columnheader', { name: 'Max' }).first()).toBeVisible();
    await expect(advancedPanel.getByRole('columnheader', { name: 'Avg' }).first()).toBeVisible();

    // Keyboard ArrowRight -> Tab 4: Budget Forecast
    await page.keyboard.press('ArrowRight');
    await driver.waitForUiSettled();
    await expect(page.getByTestId('forecast-tab-budget')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('forecast-tab-budget')).toBeFocused();
    const budgetPanel = page.getByTestId('forecast-panel-budget');
    await expect(budgetPanel).toBeVisible();
    await expect(budgetPanel.locator('te-forecast-budget-table')).toContainText(
      '2026 Household Budget',
    );
    await expect(budgetPanel.getByRole('columnheader', { name: 'Horizon Total' })).toBeVisible();
    await expect(budgetPanel.getByRole('columnheader', { name: 'Var.' }).first()).toBeVisible();
    await expect(budgetPanel.getByTestId('forecast-budget-row-A000024')).toContainText(
      'Utilities & Fiber',
    );

    // Keyboard ArrowRight -> Tab 5: Chart
    await page.keyboard.press('ArrowRight');
    await driver.waitForUiSettled();
    await expect(page.getByTestId('forecast-tab-chart')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('forecast-tab-chart')).toBeFocused();
    const chartPanel = page.getByTestId('forecast-panel-chart');
    await expect(chartPanel).toBeVisible();
    const chartEl = chartPanel.locator('te-financial-chart');
    await expect(chartEl).toBeVisible();
    await expect(chartEl).toContainText('Projected Account & Net Worth Curves (USD)');
    const chartSvg = chartEl.locator('svg');
    await expect(chartSvg).toBeVisible();
    const svgBox = await chartSvg.boundingBox();
    expect(svgBox).not.toBeNull();
    expect(svgBox!.width).toBeGreaterThan(100);
    expect(svgBox!.height).toBeGreaterThan(100);
    expect(await chartSvg.locator('path, line').count()).toBeGreaterThan(0);

    // Keyboard ArrowLeft -> back to Budget Forecast, then click Summary
    await page.keyboard.press('ArrowLeft');
    await driver.waitForUiSettled();
    await expect(page.getByTestId('forecast-tab-budget')).toHaveAttribute('aria-selected', 'true');

    await page.getByTestId('forecast-tab-summary').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('forecast-tab-summary')).toHaveAttribute('aria-selected', 'true');

    // 3. Switch Forecast Method (Scheduled & Future vs History Moving Average) & Cycle/Horizon
    await expect(page.getByTestId('forecast-method-scheduled')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByTestId('forecast-history-select')).toHaveCount(0);
    await expect(page.locator('te-forecast-report-panel .horizon-range')).toHaveText(
      '2026-04-15 → 2026-07-14',
    );

    const scheduledCheckingText = await summaryPanel
      .getByTestId('forecast-summary-row-A000001')
      .innerText();
    const scheduledTotalText = await summaryPanel.getByTestId('forecast-summary-total').innerText();

    // Switch to History Moving Average -> exposes History window selector and recalculates projections
    await page.getByTestId('forecast-method-moving-average').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('forecast-method-moving-average')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByTestId('forecast-history-select')).toBeVisible();
    await page.getByTestId('forecast-history-select').selectOption('60');
    await driver.waitForUiSettled();

    const maCheckingText = await summaryPanel
      .getByTestId('forecast-summary-row-A000001')
      .innerText();
    const maTotalText = await summaryPanel.getByTestId('forecast-summary-total').innerText();
    expect(maCheckingText).not.toBe(scheduledCheckingText);
    expect(maTotalText).not.toBe(scheduledTotalText);

    // Switch back to Scheduled & Future -> restores exact scheduled totals
    await page.getByTestId('forecast-method-scheduled').click();
    await driver.waitForUiSettled();
    await expect(summaryPanel.getByTestId('forecast-summary-total')).toHaveText(
      scheduledTotalText,
      {
        useInnerText: true,
      },
    );

    // Change Cycle Days (30 -> 14) and Horizon (90 -> 180)
    await page.getByTestId('forecast-cycle-select').selectOption('14');
    await page.getByTestId('forecast-horizon-select').selectOption('180');
    await driver.waitForUiSettled();

    await expect(page.locator('te-forecast-report-panel .horizon-range')).toHaveText(
      '2026-04-15 → 2026-10-12',
    );
    await expect(summaryPanel.getByRole('columnheader', { name: /Cycle 13/ })).toBeVisible();
    const extendedTotalText = await summaryPanel.getByTestId('forecast-summary-total').innerText();
    expect(extendedTotalText).not.toBe(scheduledTotalText);

    // Built-in Forecast CSV Export
    const downloadPromise = page.waitForEvent('download');
    await page.getByTestId('forecast-export-csv').click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('cash-flow-forecast-2026-10-12.csv');
    const csv = await readDownloadCsv(download);
    expect(csv).toContain('Account,Currency,Starting Balance,');
    expect(csv).toContain('Pacific Checking');
  });

  test('displays M3 Balance Limit alerts in Forecast Summary and saves a Forecast Pivot report with chart & CSV export', async ({
    page,
  }) => {
    const driver = new TwinEntryPageDriver(page);
    await driver.gotoDemo('', 'accounts', '2026-04-15');

    // 4. Configure M3 Balance Limits on Pacific Checking (A000001):
    // Starting balance on 2026-04-15 is above $25,250; scheduled Metro City Light & Gas (-$155, move-before weekend -> 2026-04-17) crosses $25,200.
    await page.getByTestId('edit-account-btn-A000001').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('account-modal')).toBeVisible();
    await page.getByTestId('account-min-balance-early-input').fill('25250');
    await page.getByTestId('account-min-balance-absolute-input').fill('25200');
    await page.getByTestId('account-modal-save-btn').click();
    await driver.waitForUiSettled();

    // Navigate to Reports -> Cash Flow Forecast and verify Balance Limit alert badge renders in Summary
    await driver.navigate('reports');
    await page.getByTestId('report-tab-forecast').click();
    await driver.waitForUiSettled();

    const alertsBanner = page.getByTestId('forecast-alerts-banner');
    await expect(alertsBanner).toBeVisible();
    const alertChip = alertsBanner.getByTestId('forecast-alert-A000001-min-absolute');
    await expect(alertChip).toBeVisible();
    await expect(alertChip).toContainText('Below Minimum');
    await expect(alertChip).toContainText('Pacific Checking');
    await expect(alertChip).toContainText('2026-04-17');

    const checkingRow = page.getByTestId('forecast-summary-row-A000001');
    await expect(checkingRow).toContainText('Below Minimum (2026-04-17)');

    // 5. Open Report Configure -> create saved Forecast Pivot report (Include Forecast, Include Schedules, Show Chart)
    await page.getByTestId('report-configure-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('report-config-modal')).toBeVisible();

    // Set future-spanning date range (2026-04-01 .. 2026-07-31) on Filters tab
    await page.getByTestId('filter-date-from').fill('2026-04-01');
    await page.getByTestId('filter-date-to').fill('2026-07-31');

    // Configure Layout & Chart options
    await page.getByTestId('report-cfg-tab-layout').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('report-cfg-kind')).toHaveValue('forecast');
    await page.getByTestId('report-cfg-name').fill('90-Day Forecast Pivot');
    await page.getByTestId('report-cfg-interval').selectOption('month');
    await page.getByTestId('report-cfg-chart').selectOption('line');

    const showChartCheck = page.getByTestId('report-cfg-show-chart');
    if (!(await showChartCheck.isChecked())) await showChartCheck.check();
    await expect(showChartCheck).toBeChecked();

    const includeForecastCheck = page.getByTestId('report-cfg-include-forecast');
    if (!(await includeForecastCheck.isChecked())) await includeForecastCheck.check();
    await expect(includeForecastCheck).toBeChecked();

    const includeSchedulesCheck = page.getByTestId('report-cfg-include-schedules');
    if (!(await includeSchedulesCheck.isChecked())) await includeSchedulesCheck.check();
    await expect(includeSchedulesCheck).toBeChecked();

    await page.getByTestId('report-cfg-save-btn').click();
    await driver.waitForUiSettled();

    // Verify saved Forecast Pivot renders in catalog, pivot table, and chart
    await expect(page.getByTestId('report-config-modal')).not.toBeVisible();
    await expect(page.getByTestId('report-active-title')).toHaveText('90-Day Forecast Pivot');
    await expect(page.getByTestId('catalog-group-forecast')).toContainText('90-Day Forecast Pivot');

    const pivotTable = page.getByTestId('pivot-report-table');
    await expect(pivotTable).toBeVisible();
    await expect(pivotTable.getByRole('columnheader', { name: '2026-04' })).toBeVisible();
    await expect(pivotTable.getByRole('columnheader', { name: '2026-05' })).toBeVisible();
    await expect(pivotTable.getByRole('columnheader', { name: '2026-06' })).toBeVisible();
    await expect(pivotTable.getByRole('columnheader', { name: '2026-07' })).toBeVisible();
    await expect(pivotTable.getByTestId('pivot-grand-total-row')).toContainText('Net Worth');

    const pivotChart = page.locator('te-summary-report-panel te-financial-chart');
    await expect(pivotChart).toBeVisible();
    await expect(pivotChart).toContainText('90-Day Forecast Pivot');
    const pivotSvg = pivotChart.locator('svg');
    await expect(pivotSvg).toBeVisible();
    const pivotSvgBox = await pivotSvg.boundingBox();
    expect(pivotSvgBox).not.toBeNull();
    expect(pivotSvgBox!.width).toBeGreaterThan(100);
    expect(pivotSvgBox!.height).toBeGreaterThan(100);

    // Verify CSV export for the saved Forecast Pivot report
    const downloadPromise = page.waitForEvent('download');
    await page.getByTestId('report-export-csv-btn').click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('90-day-forecast-pivot-2026-07-31.csv');
    const exportedCsv = await readDownloadCsv(download);
    expect(exportedCsv).toContain('Account,2026-04,2026-05,2026-06,2026-07');
    expect(exportedCsv).toContain('Pacific Checking');
    expect(exportedCsv).toContain('Net Worth');
  });
});
