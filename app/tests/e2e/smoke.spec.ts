// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, test } from './test-fixture.ts';
import { TwinEntryPageDriver } from './te-page-driver.ts';

test.describe('TwinEntry End-to-End Financial Workflows', () => {
  test('Home Dashboard enters overdue schedule, supports Undo, and navigates to Ledger', async ({
    page,
  }) => {
    const driver = new TwinEntryPageDriver(page);
    await driver.gotoDemo('', 'home', '2026-04-15');

    await expect(page.getByText('$250,568.34').first()).toBeVisible();
    await expect(page.getByText('Pacific Fiber Gigabit Internet').first()).toBeVisible();

    await page.getByTestId('home-enter-schedule-SCH000001').first().click();
    await driver.waitForUiSettled();

    // Net worth decreases by $79.99 -> $250,488.35 and Unexported badge appears
    await expect(page.getByText('$250,488.35').first()).toBeVisible();
    await expect(page.getByTestId('unsaved-badge')).toBeVisible();

    // Cmd/Ctrl+Z undoes schedule entry
    await page.keyboard.press('ControlOrMeta+z');
    await driver.waitForUiSettled();
    await expect(page.getByText('$250,568.34').first()).toBeVisible();
  });

  test('Ledger payee autofill, multi-split entry, 2-pane split view, and statement reconciliation', async ({
    page,
  }) => {
    const driver = new TwinEntryPageDriver(page);
    await driver.gotoDemo('', 'ledgers', '2026-04-15');

    // Open + New Transaction modal, verify Payee autofill populates last category & amount
    await page.getByTestId('new-transaction-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('transaction-modal')).toBeVisible();

    // Typing a payee without committing does not prematurely lock autofill;
    // committing via Tab/Enter autofills category & amount, and switching payees updates them until manually edited.
    await page.getByTestId('entry-payee-input').fill('Pacific Fiber Networks');
    await page.getByTestId('entry-payee-input').press('Enter');
    await driver.waitForUiSettled();
    await expect(page.getByTestId('entry-category-select')).toHaveAttribute(
      'data-selected-id',
      'A000024',
    );

    await page.getByTestId('entry-payee-input').fill('Ballard Town Market');
    await page.getByTestId('entry-payee-input').press('Tab');
    await driver.waitForUiSettled();
    await expect(page.getByTestId('entry-category-select')).toHaveAttribute(
      'data-selected-id',
      'A000025',
    );
    await expect(
      page.getByTestId('entry-direction-decrease').locator('input[type="radio"]'),
    ).toBeChecked();

    // Typing part of a category name filters the unified combobox and auto-switches Direction
    await driver.pickAccount('entry-category-select', 'A000020', 'salary');
    await expect(
      page.getByTestId('entry-direction-increase').locator('input[type="radio"]'),
    ).toBeChecked();
    await driver.pickAccount('entry-category-select', 'A000025', 'grocer');
    await expect(
      page.getByTestId('entry-direction-decrease').locator('input[type="radio"]'),
    ).toBeChecked();

    // Override amount with inline calculator expression, verify opt-in memo suggestions, and submit
    await page.getByTestId('entry-amount-input').fill('40.25 + 9.75');
    const memoInput = page.getByTestId('entry-memo-input');
    await memoInput.fill('Weekend');
    await driver.waitForUiSettled();
    await expect(page.getByTestId('memo-suggestion-0')).toContainText('Weekend co-op run');
    // ArrowDown + Enter accepts the suggestion without prematurely submitting the form
    await memoInput.press('ArrowDown');
    await memoInput.press('Enter');
    await driver.waitForUiSettled();
    await expect(page.getByTestId('transaction-modal')).toBeVisible();
    await expect(memoInput).toHaveValue('Weekend co-op run (groceries + home supplies)');

    // Typing a literal memo and pressing Enter submits without hijacking the text
    await memoInput.fill('Midweek groceries');
    await memoInput.press('Enter');
    await driver.waitForUiSettled();
    await expect(page.getByTestId('transaction-modal')).not.toBeVisible();
    await expect(page.getByText('Midweek groceries')).toBeVisible();

    // Overdue scheduled transaction appears inline at the bottom of Pacific Checking ledger
    await expect(page.getByTestId('ledger-sched-row-SCH000001')).toBeVisible();
    await expect(page.getByTestId('ledger-inline-post-SCH000001')).toBeVisible();

    // Selecting a transaction row enables Edit without wrapping or shifting the ledger toolbar
    const toolbar = page.locator('te-ledger-pane .toolbar');
    const beforeClickBox = await toolbar.boundingBox();
    await page.locator('tr.data-row', { hasText: 'Midweek groceries' }).click();
    await driver.waitForUiSettled();
    const afterClickBox = await toolbar.boundingBox();
    expect(afterClickBox?.height).toBe(beforeClickBox?.height);
    await expect(page.getByTestId('edit-selected-tx-btn')).toBeEnabled();

    // Reconcile statement via KMyMoney-style setup modal (including statement bank interest)
    await page.getByTestId('start-reconcile-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('reconcile-setup-modal')).toBeVisible();
    await expect(page.getByTestId('reconcile-statement-date-input')).toHaveValue('2026-04-30');
    // Cleared balance before interest is $25,596.00; add $4.00 statement interest -> $25,600.00 ending balance
    await page.getByTestId('reconcile-ending-input').fill('25600.00');
    await page.getByTestId('reconcile-interest-amount-input').fill('4.00');
    await page.getByTestId('reconcile-setup-continue-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('reconcile-setup-modal')).not.toBeVisible();
    await expect(page.getByText('Bank statement interest')).toBeVisible();
    // Overdue scheduled row remains visible during reconciliation (even with Hide reconciled checked)
    await expect(page.getByTestId('ledger-sched-row-SCH000001')).toBeVisible();
    await page.locator('te-reconcile-bar label.hide-rec-toggle input[type="checkbox"]').check();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('ledger-sched-row-SCH000001')).toBeVisible();

    // Switching to another account tab and another workspace view preserves in-progress reconciliation
    await page.locator('te-topbar button.acct-tab', { hasText: 'Summit Rewards Visa' }).click();
    await driver.waitForUiSettled();
    await expect(page.locator('te-reconcile-bar')).toHaveCount(0);
    await driver.navigate('home');
    await page.locator('te-topbar button.acct-tab', { hasText: 'Pacific Checking' }).click();
    await driver.waitForUiSettled();
    await expect(page.locator('te-reconcile-bar')).toContainText(
      'Reconciling Pacific Checking (2026-04-30)',
    );
    await expect(
      page.locator('te-reconcile-bar label.hide-rec-toggle input[type="checkbox"]'),
    ).toBeChecked();
    await expect(page.getByTestId('ledger-sched-row-SCH000001')).toBeVisible();

    await expect(page.getByTestId('finish-reconcile-btn')).toBeEnabled();
    await page.getByTestId('finish-reconcile-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('reconcile-divider-2026-04-30')).toBeVisible();

    // Open Reconciliations history modal, filter ledger to 2026-04-30 statement splits, then clear filter
    await page.getByTestId('open-reconciliations-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('reconciliations-modal')).toBeVisible();
    await page.getByTestId('filter-reconciliation-btn-2026-04-30').click();
    await driver.waitForUiSettled();
    await expect(page.getByText('Bank statement interest')).toBeVisible();
    await expect(page.getByText('Midweek groceries')).toHaveCount(0);
    await page.getByRole('button', { name: /Clear Filter/ }).click();
    await driver.waitForUiSettled();
    await expect(page.getByText('Midweek groceries')).toBeVisible();

    // Overdue scheduled transaction appears inline at the bottom of Pacific Checking ledger
    await expect(page.getByTestId('ledger-sched-row-SCH000001')).toBeVisible();
    await expect(page.getByTestId('ledger-inline-post-SCH000001')).toBeVisible();

    // Clicking Report -> on the inline statement divider opens the Reconciliation Statement Report in Reports
    await page.getByTestId('reconcile-divider-report-btn-2026-04-30').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('reconciliation-report-sheet')).toBeVisible();
    await expect(page.getByTestId('rec-report-beginning-bal')).toContainText('$20,931.40');
    await expect(page.getByTestId('rec-report-ending-bal')).toContainText('$25,600.00');
    await expect(page.getByTestId('rec-report-uncleared-disbursements')).toContainText(
      'Midweek groceries',
    );

    await driver.navigate('ledgers');

    // Toggle 2-pane split ledger
    await page.getByTestId('split-pane-btn').click();
    await driver.waitForUiSettled();
    await expect(page.locator('te-ledger-pane')).toHaveCount(2);
  });

  test('Investments trade entry, Prices FX rate save, and Reports click-to-drilldown', async ({
    page,
  }) => {
    const driver = new TwinEntryPageDriver(page);
    await driver.gotoDemo('', 'investments', '2026-04-15');

    await expect(page.getByText('Vanguard Total Stock Market ETF').first()).toBeVisible();
    await page.getByTestId('new-investment-tx-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('investment-tx-modal')).toBeVisible();

    await page.getByTestId('inv-shares-input').fill('5');
    await page.getByTestId('inv-price-input').fill('290.00');
    await page.getByTestId('inv-memo-input').fill('April ETF purchase');
    await page.getByTestId('inv-submit-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByText('45.5')).toBeVisible(); // 40.5 + 5 shares of VTI

    // Switching to Ledgers -> Vanguard Cash Settlement (A000004) shows the brokerage split & double-click opens Investment Transaction modal
    await driver.navigate('ledgers');
    await driver.pickAccount('ledger-account-select', 'A000004', 'settlement');
    await driver.waitForUiSettled();
    const cashBuyRow = page.locator('tr.data-row', { hasText: 'April ETF purchase' });
    await expect(cashBuyRow).toBeVisible();
    await cashBuyRow.dblclick();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('investment-tx-modal')).toBeVisible();
    await expect(page.getByTestId('inv-shares-input')).toHaveValue('5');
    await page.getByTestId('inv-cancel-btn').click();
    await driver.waitForUiSettled();

    // Selecting parent Vanguard Taxable Portfolio (A000005) shows unified investment register and + New opens Investment Transaction modal
    await driver.pickAccount('ledger-account-select', 'A000005', 'taxable');
    await driver.waitForUiSettled();
    await expect(page.locator('tr.data-row', { hasText: 'VTI · Buy' }).first()).toBeVisible();
    await page.getByTestId('new-transaction-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('investment-tx-modal')).toBeVisible();
    await page.getByTestId('inv-cancel-btn').click();
    await driver.waitForUiSettled();

    // Prices / FX view + Finnhub API key setup & one-click quote fetch (mocked simple GET)
    await page.route('https://finnhub.io/api/v1/quote*', async (route) => {
      const reqUrl = new URL(route.request().url());
      const sym = reqUrl.searchParams.get('symbol');
      const quotes: Record<string, number> = { VTI: 298.5, VXUS: 66.25 };
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify({
          c: quotes[sym ?? ''] ?? 0,
          pc: quotes[sym ?? ''] ?? 0,
          t: 1776211200,
        }),
      });
    });

    await driver.navigate('prices');
    await page.getByTestId('fetch-finnhub-quotes-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('finnhub-settings-modal')).toBeVisible();
    await page.getByTestId('finnhub-api-key-input').fill('demo_finnhub_token');
    await page.getByTestId('finnhub-save-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByText('298.5000')).toBeVisible();
    await expect(page.getByText('66.2500')).toBeVisible();

    await page.getByTestId('price-rate-input').fill('1.1200');
    await page.getByTestId('price-save-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByText('1.1200')).toBeVisible();

    // Reports view: verify Capital Gains tab (FIFO & Average Cost) + category drilldown into Ledger
    await driver.navigate('reports');
    await page.getByTestId('report-tab-capital-gains').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('capital-gains-controls')).toBeVisible();
    await page.getByTestId('cg-method-avg').click();
    await driver.waitForUiSettled();
    await page.getByTestId('cg-method-fifo').click();
    await driver.waitForUiSettled();

    // Investments view: verify Open Tax Lots panel renders open lots and Trade… uses linked brokerage
    await driver.navigate('investments');
    await page.getByTestId('inv-tab-lots').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('investment-lots-panel')).toBeVisible();
    await page.getByTestId('inv-tab-holdings').click();
    await driver.waitForUiSettled();
    await page.getByRole('button', { name: 'Trade…' }).first().click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('investment-tx-modal')).toBeVisible();
    await expect(page.getByTestId('inv-brokerage-select')).toHaveAttribute(
      'data-selected-id',
      'A000004',
    );
    await page.keyboard.press('Escape');
    await driver.waitForUiSettled();

    // Scheduled view: verify loan dialog is closed by default and schedule editor opens as a real modal
    await driver.navigate('scheduled');
    await expect(page.getByTestId('loan-dialog')).not.toBeVisible();
    await expect(page.getByTestId('schedule-editor-dialog')).not.toBeVisible();
    await page.getByTestId('edit-schedule-btn-SCH000001').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('schedule-editor-dialog')).toBeVisible();
    await page.getByTestId('se-save-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('schedule-editor-dialog')).not.toBeVisible();

    // Review & Post variable schedule: adjust amount & date, verify multi-split sum & Remainder check, and propagate to recurring schedule
    await page.getByTestId('sched-enter-SCH000002').first().click();
    await driver.waitForUiSettled();
    const enterDlg = page.getByTestId('enter-schedule-dialog');
    await expect(enterDlg).toBeVisible();
    await expect(page.getByTestId('es-primary-account-select')).toBeVisible();
    await expect(page.getByTestId('es-split-account-0')).toBeVisible();
    await page.getByTestId('es-post-date-input').fill('2026-04-20');
    await page.getByTestId('es-split-amount-0').fill('168.50');
    await driver.waitForUiSettled();
    await expect(page.getByTestId('es-splits-sum-badge')).toContainText('-$168.50');

    // Expand to 2 splits: Expected Net seeds to 168.50; mismatch blocks submit; Remainder balances
    await page.getByTestId('es-add-split-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('es-total-bar')).toBeVisible();
    await expect(page.getByTestId('es-total-expected-input')).toHaveValue('168.50');
    await page.getByTestId('es-split-amount-0').fill('120.00');
    await driver.waitForUiSettled();
    await expect(page.getByTestId('es-total-status-badge')).toContainText('Unassigned:');
    await page.getByTestId('es-confirm-btn').click();
    await driver.waitForUiSettled();
    await expect(enterDlg).toBeVisible();
    await expect(page.getByTestId('es-form-error')).toContainText('does not match expected net');

    await page.locator('te-enter-schedule-dialog').getByTestId('split-remainder-1').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('es-split-amount-1')).toHaveValue('48.50');
    await expect(page.getByTestId('es-total-status-badge')).toContainText('Matched');

    await expect(page.getByTestId('es-update-schedule-box')).toBeVisible();
    await page.getByTestId('es-update-template-checkbox').check();
    await page.getByTestId('es-update-dates-checkbox').check();
    await page.getByTestId('es-confirm-btn').click();
    await driver.waitForUiSettled();
    await expect(enterDlg).not.toBeVisible();
    await expect(page.getByText('2026-05-20').first()).toBeVisible();
    await expect(page.getByText('-$168.50').first()).toBeVisible();

    // Budgets view: inspect 2026 Household Budget, edit an allocation, and jump to Budget vs. Actual report
    await driver.navigate('budgets');
    await expect(page.getByTestId('budgets-workspace')).toBeVisible();
    await page.getByTestId('budget-cat-A000025').click();
    await driver.waitForUiSettled();
    await page.getByTestId('budget-monthly-input').fill('700.00');
    await page.getByTestId('budget-save-allocation').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('budget-cat-A000025')).toContainText('$8,400.00');

    await page.getByTestId('open-budget-report-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('bva-controls')).toBeVisible();
    await expect(page.getByTestId('bva-row-A000025')).toBeVisible();
    await page.getByTestId('bva-period-select').selectOption('full-year');
    await driver.waitForUiSettled();
    await page.getByTestId('bva-show-unbudgeted').uncheck();
    await driver.waitForUiSettled();
    await page.getByTestId('bva-show-unbudgeted').check();
    await driver.waitForUiSettled();

    await driver.navigate('reports');
    await page.getByTestId('report-tab-category-breakdown').click();
    await driver.waitForUiSettled();
    await page.getByTestId('report-cat-row-A000024').click();
    await driver.waitForUiSettled();

    // Should navigate into Ledgers filtered to Utilities & Fiber
    await expect(page.locator('te-ledger-pane')).toHaveCount(1);
    await expect(page.getByText('Metro City Light & Gas').first()).toBeVisible();

    // Payees view uses unified te-account-picker (Default Category) & te-payee-picker (Merge target),
    // and jumps directly to the selected transaction in either ledger
    await driver.navigate('payees');
    await page.locator('tr.selectable-row', { hasText: 'Ballard Town Market' }).click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('payee-default-category-picker')).toBeVisible();
    await expect(page.getByTestId('payee-merge-target-picker')).toBeVisible();
    await driver.pickAccount('payee-default-category-picker', 'A000025', 'grocer');
    await expect(page.getByTestId('payee-default-category-picker')).toHaveAttribute(
      'data-selected-id',
      'A000025',
    );

    const acctLink = page.locator('[data-testid^="entity-tx-acct-link-"]').first();
    const catLink = page.locator('[data-testid^="entity-tx-cat-link-"]').first();
    await expect(acctLink).toBeVisible();
    await expect(catLink).toBeVisible();

    await catLink.click();
    await driver.waitForUiSettled();
    await expect(page.locator('te-ledger-pane')).toHaveCount(1);
    await expect(page.locator('tr.data-row.selected')).toContainText('Ballard Town Market');

    await driver.navigate('payees');
    await page.locator('tr.selectable-row', { hasText: 'Ballard Town Market' }).click();
    await driver.waitForUiSettled();
    await page.locator('[data-testid^="entity-tx-acct-link-"]').first().click();
    await driver.waitForUiSettled();
    await expect(page.locator('tr.data-row.selected')).toContainText('Ballard Town Market');
  });
});
