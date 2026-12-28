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

test.describe('Milestone M4.2: Tax Transactions, Cash Flow (Liquidity) & Investment Holdings & IRR', () => {
  test('toggles Tax-related category flags, views Tax Transactions by Category/Payee across ranges, exports CSV, and drills down to Ledgers', async ({
    page,
  }) => {
    const driver = new TwinEntryPageDriver(page);
    await driver.gotoDemo('', 'categories', '2026-04-15');

    // 1. Toggle Tax-related (Tax=Yes) on Salary & Wages (A000020) and verify persistence across reopen
    await page.getByTestId('edit-category-btn-A000020').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('category-modal')).toBeVisible();
    const salaryTaxCheck = page.getByTestId('category-tax-related-checkbox');
    await expect(salaryTaxCheck).not.toBeChecked();
    await salaryTaxCheck.check();
    await page.getByTestId('category-modal-save-btn').click();
    await driver.waitForUiSettled();

    await page.getByTestId('edit-category-btn-A000020').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('category-tax-related-checkbox')).toBeChecked();
    await page.getByTestId('category-modal-cancel-btn').click();
    await driver.waitForUiSettled();

    // Also flag Mortgage Interest (A000023) as Tax-related
    await page.getByTestId('edit-category-btn-A000023').click();
    await driver.waitForUiSettled();
    await page.getByTestId('category-tax-related-checkbox').check();
    await page.getByTestId('category-modal-save-btn').click();
    await driver.waitForUiSettled();

    // Navigate to Reports -> Tax Transactions
    await driver.navigate('reports');
    await page.getByTestId('report-tab-tax-transactions').click();
    await driver.waitForUiSettled();

    await expect(page.getByTestId('report-active-title')).toHaveText('Tax Transactions');
    const taxReport = page.locator('te-tax-transactions-report');
    await expect(taxReport).toBeVisible();

    // Default YTD (2026-01-01 .. 2026-04-15): 4 payrolls ($27,400.00) + 4 mortgage interest splits ($5,438.86)
    await expect(taxReport.getByTestId('tax-report-kpi-income')).toHaveText('$27,400.00');
    await expect(taxReport.getByTestId('tax-report-kpi-expense')).toHaveText('$5,438.86');
    await expect(taxReport.getByTestId('tax-report-kpi-net')).toHaveText('$21,961.14');
    await expect(taxReport.getByTestId('tax-report-row')).toHaveCount(8);
    await expect(taxReport.getByTestId('tax-report-group-A000020')).toContainText(
      'Salary & Wages (4)',
    );
    await expect(taxReport.getByTestId('tax-report-group-A000023')).toContainText(
      'Mortgage Interest (4)',
    );

    // Switch Period/Range: This Month -> narrows to April transactions (2 rows)
    await page.getByTestId('report-range-this-month').click();
    await driver.waitForUiSettled();
    await expect(taxReport.getByTestId('tax-report-kpi-income')).toHaveText('$6,850.00');
    await expect(taxReport.getByTestId('tax-report-kpi-expense')).toHaveText('$1,353.78');
    await expect(taxReport.getByTestId('tax-report-kpi-net')).toHaveText('$5,496.22');
    await expect(taxReport.getByTestId('tax-report-row')).toHaveCount(2);

    // Switch to custom range 2026-01-01 .. 2026-04-30 -> restores all 8 rows
    await page.getByTestId('report-start-date-input').fill('2026-01-01');
    await page.getByTestId('report-end-date-input').fill('2026-04-30');
    await driver.waitForUiSettled();
    await expect(taxReport.getByTestId('tax-report-kpi-income')).toHaveText('$27,400.00');
    await expect(taxReport.getByTestId('tax-report-row')).toHaveCount(8);

    // Toggle grouping between Category and Payee
    await taxReport.getByTestId('tax-report-group-payee').click();
    await driver.waitForUiSettled();
    await expect(taxReport.getByTestId('tax-report-group-payee')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(taxReport.getByTestId('tax-report-group-P000001')).toContainText(
      'Northwind Engineering (4)',
    );
    await expect(taxReport.getByTestId('tax-report-group-P000003')).toContainText(
      'Cascade Home Mortgage (4)',
    );

    await taxReport.getByTestId('tax-report-group-category').click();
    await driver.waitForUiSettled();
    await expect(taxReport.getByTestId('tax-report-group-category')).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    // Verify CSV export
    const downloadPromise = page.waitForEvent('download');
    await page.getByTestId('report-export-csv-btn').click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('tax-transactions-2026-04-30.csv');
    const csv = await readDownloadCsv(download);
    expect(csv).toContain('Category / Account,Date,Number,Tax Category / Account');
    expect(csv).toContain('Salary & Wages');
    expect(csv).toContain('Mortgage Interest');
    expect(csv).toContain('27400.00');

    // Click a row -> drills down directly to Ledgers
    await taxReport.getByTestId('tax-report-row').first().click();
    await driver.waitForUiSettled();
    await expect(page.locator('te-ledger-pane')).toBeVisible();
  });

  test('renders Cash Flow (Liquidity) inflows/outflows, excludes internal liquid-account transfers, and exports CSV', async ({
    page,
  }) => {
    const driver = new TwinEntryPageDriver(page);
    await driver.gotoDemo('', 'reports', '2026-04-15');

    // 2. Open Reports -> Cash Flow (Liquidity)
    await page.getByTestId('report-tab-cash-flow').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('report-active-title')).toHaveText('Cash Flow (Liquidity)');

    // Exclude 2026-01-01 Opening Balances multi-split transaction by starting at 2026-01-02
    await page.getByTestId('report-start-date-input').fill('2026-01-02');
    await page.getByTestId('report-end-date-input').fill('2026-04-15');
    await driver.waitForUiSettled();

    const cashFlow = page.locator('te-cash-flow-report');
    await expect(cashFlow).toBeVisible();
    await expect(cashFlow.getByTestId('cash-flow-kpis')).toBeVisible();
    await expect(cashFlow.getByTestId('cash-flow-inflows-section')).toBeVisible();
    await expect(cashFlow.getByTestId('cash-flow-outflows-section')).toBeVisible();
    await expect(cashFlow.getByTestId('cash-flow-group-A000020')).toContainText('Salary & Wages');
    await expect(cashFlow.getByTestId('cash-flow-group-A000020')).toContainText('$20,550.00');

    // Existing internal liquid transfer (Pacific Checking -> Euro Travel Account) is excluded
    await expect(cashFlow.getByTestId('cash-flow-excluded-count')).toContainText(
      'Excluded 1 internal liquid-account transfer',
    );
    await expect(
      cashFlow.locator('[data-testid="cash-flow-row"]', { hasText: 'Fund Euro Travel Account' }),
    ).toHaveCount(0);

    const inflowsBefore = await cashFlow.getByTestId('cash-flow-kpi-inflows').innerText();
    const outflowsBefore = await cashFlow.getByTestId('cash-flow-kpi-outflows').innerText();
    const netBefore = await cashFlow.getByTestId('cash-flow-kpi-net').innerText();
    expect(inflowsBefore).toBe('$21,850.00');

    // Record a new internal transfer (Pacific Checking -> High-Yield Emergency Savings) and verify inflows/outflows remain invariant
    await driver.navigate('ledgers');
    await page.getByTestId('new-transaction-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('entry-date-input').fill('2026-04-15');
    const payeeInput = page.getByTestId('entry-payee-input');
    await payeeInput.fill('Internal Savings Transfer');
    await payeeInput.press('Escape');
    await driver.pickAccount('entry-category-select', 'A000002', 'emergency savings');
    await page.getByTestId('entry-amount-input').fill('500.00');
    await page.getByTestId('entry-memo-input').fill('Checking to Savings internal transfer');
    await page.getByTestId('entry-save-btn').click();
    await driver.waitForUiSettled();

    await driver.navigate('reports');
    await page.getByTestId('report-tab-cash-flow').click();
    await driver.waitForUiSettled();
    await page.getByTestId('report-start-date-input').fill('2026-01-02');
    await page.getByTestId('report-end-date-input').fill('2026-04-15');
    await driver.waitForUiSettled();

    await expect(cashFlow.getByTestId('cash-flow-kpi-inflows')).toHaveText(inflowsBefore);
    await expect(cashFlow.getByTestId('cash-flow-kpi-outflows')).toHaveText(outflowsBefore);
    await expect(cashFlow.getByTestId('cash-flow-kpi-net')).toHaveText(netBefore);
    await expect(cashFlow.getByTestId('cash-flow-excluded-count')).toContainText(
      'Excluded 2 internal liquid-account transfers',
    );
    await expect(
      cashFlow.locator('[data-testid="cash-flow-row"]', {
        hasText: 'Checking to Savings internal transfer',
      }),
    ).toHaveCount(0);

    // Verify CSV export
    const downloadPromise = page.waitForEvent('download');
    await page.getByTestId('report-export-csv-btn').click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('cash-flow-liquidity-2026-04-15.csv');
    const csv = await readDownloadCsv(download);
    expect(csv).toContain('Direction,Category / Counter-Account,Date,Number,Liquid Account');
    expect(csv).toContain('Total Inflows');
    expect(csv).toContain('Total Outflows');
    expect(csv).toContain('Net Cash Flow');
    expect(csv).not.toContain('Checking to Savings internal transfer');
  });

  test('renders Investment Holdings & IRR metrics, toggles grouping by Investment Account / Security Type, and exports CSV', async ({
    page,
  }) => {
    const driver = new TwinEntryPageDriver(page);
    await driver.gotoDemo('', 'reports', '2026-04-15');

    // 3. Open Reports -> Investment Holdings & IRR
    await page.getByTestId('report-tab-investment-performance').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('report-active-title')).toHaveText('Investment Holdings & IRR');

    const invPerf = page.locator('te-investment-performance-report');
    await expect(invPerf).toBeVisible();
    await expect(invPerf.getByTestId('inv-perf-group-account')).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    // Verify required performance & IRR/XIRR columns
    for (const colHeader of [
      'Security',
      'Shares',
      'Starting Value (USD)',
      'Net Invested (USD)',
      'Dividends / Income (USD)',
      'Ending Value (USD)',
      'Total Return (USD)',
      'Return %',
      'Annualized IRR (XIRR) %',
    ]) {
      await expect(invPerf.getByRole('columnheader', { name: colHeader })).toBeVisible();
    }

    // Grouped by Investment Account: Vanguard Taxable Portfolio -> VTI & VXUS rows + subtotal + total
    await expect(invPerf.getByTestId('inv-perf-group-A000005')).toContainText(
      'Vanguard Taxable Portfolio (2)',
    );
    const vtiRow = invPerf.getByTestId('inv-perf-row-A000006');
    await expect(vtiRow).toContainText('VTI');
    await expect(vtiRow).toContainText('40.5000');
    await expect(vtiRow).toContainText('$138.00');
    await expect(vtiRow).toContainText('$11,522.25');
    // Return % (col 7) and Annualized IRR (XIRR) % (col 8) both display formatted percentages
    await expect(vtiRow.locator('td').nth(7)).toHaveText(/^-?[\d,]+\.\d{2}%$/);
    await expect(vtiRow.locator('td').nth(8)).toHaveText(/^-?[\d,]+\.\d{2}%$/);

    const vxusRow = invPerf.getByTestId('inv-perf-row-A000007');
    await expect(vxusRow).toContainText('VXUS');
    await expect(vxusRow).toContainText('80.0000');
    await expect(vxusRow.locator('td').nth(7)).toHaveText(/^-?[\d,]+\.\d{2}%$/);
    await expect(vxusRow.locator('td').nth(8)).toHaveText(/^-?[\d,]+\.\d{2}%$/);

    await expect(invPerf.getByTestId('inv-perf-subtotal-A000005')).toContainText(
      'Subtotal — Vanguard Taxable Portfolio',
    );
    await expect(invPerf.getByTestId('inv-perf-portfolio-total')).toContainText('Total Portfolio');

    // Toggle grouping to Security Type -> ETFs
    await invPerf.getByTestId('inv-perf-group-security-type').click();
    await driver.waitForUiSettled();
    await expect(invPerf.getByTestId('inv-perf-group-security-type')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(invPerf.getByTestId('inv-perf-group-etf')).toContainText('ETFs (2)');
    await expect(invPerf.getByTestId('inv-perf-subtotal-etf')).toContainText('Subtotal — ETFs');

    // Verify CSV export
    const downloadPromise = page.waitForEvent('download');
    await page.getByTestId('report-export-csv-btn').click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('investment-holdings-irr-2026-04-15.csv');
    const csv = await readDownloadCsv(download);
    expect(csv).toContain(
      'Security Type,Symbol,Security,Starting Value (USD),Net Invested (USD),Dividends/Income (USD),Ending Value (USD),Total Return (USD),Return %,Annualized IRR (XIRR) %',
    );
    expect(csv).toContain('VTI');
    expect(csv).toContain('VXUS');
    expect(csv).toContain('Total Portfolio');
  });
});
