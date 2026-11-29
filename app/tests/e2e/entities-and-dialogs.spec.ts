// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, test } from './test-fixture.ts';
import { TwinEntryPageDriver } from './te-page-driver.ts';

test.describe('TwinEntry Entities, Dialogs & Reports Coverage', () => {
  test('exercises Institutions, Categories, Tags, New Budget modal, New Security form, Split Editor, and Report tabs', async ({
    page,
  }) => {
    const driver = new TwinEntryPageDriver(page);
    await driver.gotoDemo('', 'institutions', '2026-04-15');

    // 1. Institutions: create & edit via <te-institution-dialog>
    await page.getByTestId('new-institution-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('inst-modal-name-input').fill('Cascade Credit Union');
    await page.getByTestId('inst-modal-save-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByText('Cascade Credit Union')).toBeVisible();

    // 2. Categories: create via <te-category-dialog> & verify in tree
    await driver.navigate('categories');
    await page.getByTestId('new-category-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('category-modal-name-input').fill('Pet Care');
    await page.getByTestId('category-modal-save-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByText('Pet Care')).toBeVisible();

    // 3. Tags: add a new tag and select it
    await driver.navigate('tags');
    await page.getByLabel('New tag name').fill('Tax Deductible');
    await page.getByRole('button', { name: 'Add Tag' }).click();
    await driver.waitForUiSettled();
    await expect(page.getByText('Tax Deductible', { exact: true })).toBeVisible();

    // 4. Budgets: open unified <te-modal> New Budget dialog and create a seeded budget
    await driver.navigate('budgets');
    await page.getByTestId('new-budget-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('new-budget-modal')).toBeVisible();
    await page.locator('#nb-name').fill('FY 2027 Plan');
    await page.locator('#nb-mode').selectOption('seed-monthly');
    await page.getByTestId('new-budget-submit').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('new-budget-modal')).not.toBeVisible();
    await expect(page.getByTestId('budget-selector')).toContainText('FY 2027 Plan');

    // 5. Investments: add a new security via <te-new-security-form>
    await driver.navigate('investments');
    await page.getByRole('button', { name: /\+ New Security/ }).click();
    await driver.waitForUiSettled();
    await page.getByTestId('new-sec-symbol').fill('BND');
    await page.getByTestId('new-sec-name').fill('Vanguard Total Bond Market ETF');
    await page.getByTestId('save-security-btn').click();
    await driver.waitForUiSettled();

    // 6. Ledger multi-split editor: toggle splits, pick categories, use Remainder, and save
    await driver.navigate('ledgers');
    await page.getByTestId('new-transaction-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('entry-amount-input').fill('100.00');
    await page.getByTestId('toggle-splits-btn').click();
    await driver.waitForUiSettled();
    await driver.pickAccount('split-account-0', 'A000025', 'grocer');
    await page.getByTestId('split-amount-0').fill('60.00');
    await driver.pickAccount('split-account-1', 'A000024', 'util');
    await page.getByRole('button', { name: 'Remainder' }).nth(1).click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('split-amount-1')).toHaveValue('40.00');
    await page.getByTestId('entry-memo-input').fill('E2E Split Coverage Check');
    await page.getByTestId('entry-save-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByText('E2E Split Coverage Check')).toBeVisible();

    // 7. Reports: exercise Net Worth, Payee Summary, Tag Summary, and Capital Gains tabs
    await driver.navigate('reports');
    for (const tabId of [
      'report-tab-net-worth',
      'report-tab-payee-summary',
      'report-tab-tag-summary',
      'report-tab-capital-gains',
    ]) {
      await page.getByTestId(tabId).click();
      await driver.waitForUiSettled();
    }
    await expect(page.locator('te-capital-gains-report')).toBeVisible();
  });

  test('tag picker adds multi-tags, keeps modal open on Escape, and removes chips on × click', async ({
    page,
  }) => {
    const driver = new TwinEntryPageDriver(page);
    await driver.gotoDemo('', 'ledgers', '2026-04-15');
    await page.getByRole('button', { name: '+ New' }).first().click();
    const modal = page.getByTestId('transaction-modal');
    await expect(modal).toBeVisible();

    const tagPicker = page.locator('te-transaction-entry-form te-tag-picker').first();
    const tagInput = tagPicker.locator('input.inline-input');
    await tagInput.click();
    // Pick the first available tag option from the top-layer popover menu
    const firstOpt = tagPicker.locator('.menu .opt').first();
    await expect(firstOpt).toBeVisible();
    await firstOpt.click();

    // Chip should appear; focus input again so dropdown is open, then press Escape
    await expect(tagPicker.locator('.chip')).toHaveCount(1);
    await tagInput.focus();
    await expect(tagPicker.locator('.menu')).toBeVisible();
    await page.keyboard.press('Escape');

    // Escape closes only the tag dropdown — the enclosing transaction modal MUST stay open
    await expect(modal).toBeVisible();

    // Clicking the chip × button removes the tag
    await tagPicker.locator('.chip-rm').first().click();
    await expect(tagPicker.locator('.chip')).toHaveCount(0);
  });
});
