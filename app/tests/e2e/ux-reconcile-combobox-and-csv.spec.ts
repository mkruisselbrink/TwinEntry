// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { TwinEntryPageDriver } from './te-page-driver.ts';
import { expect, test } from './test-fixture.ts';

const SAMPLE_TOLL_REPORT_CSV = [
  'POSTED DATE,TRANSACTION DATE,TRANSACTION TYPE,ENTRY TIME,ENTRY PLAZA,EXIT TIME,EXIT PLAZA,TAG/PLATE #,VEHICLE CLASS,DEBIT(-),CREDIT(+),BALANCE,,,,,,,,,,,,,,,,,',
  '04/12/2026,04/11/2026,TOLL,08:14:05,GOLDEN GATE,08:22:40,BAY BRIDGE WEST,TAG 0000000000,2,$19.50,-,$30.50,,,,,,,,,,,,,,,,,',
  '04/13/2026,04/13/2026,REPLENISHMENT,-,-,-,AUTO REPLENISH,-,0,-,$50.00,$80.50,,,,,,,,,,,,,,,,,',
].join('\n');

test.describe('Credit-Card Balance Owed, Combobox Keyboard Completion, 30m Sticky Date, Reconcile Anchor & CSV Toll Import', () => {
  test('reconciles credit card with positive Balance Owed & custom payee, defaults Hide reconciled, renders in-progress cutoff bar, and preserves scroll on Finish', async ({
    page,
  }) => {
    const driver = new TwinEntryPageDriver(page);
    await driver.gotoDemo('', 'ledgers', '2026-04-15');

    // Pacific Checking (checking) uses Payment / Deposit / Balance in both register headers and + New modal
    await expect(page.getByRole('columnheader', { name: 'Payment' })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Deposit' })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Balance' })).toBeVisible();

    // Cascade Residence Property (pure asset) uses Decrease / Increase / Balance in both register and + New modal
    await driver.pickAccount('ledger-account-select', 'A000010', 'cascade residence');
    await expect(page.getByRole('columnheader', { name: 'Decrease' })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Increase' })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Balance' })).toBeVisible();
    await page.getByTestId('new-transaction-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('entry-direction-decrease')).toContainText('Decrease');
    await expect(page.getByTestId('entry-direction-increase')).toContainText('Increase');
    await page.keyboard.press('Escape');
    await driver.waitForUiSettled();

    // Switch to Summit Rewards Visa (A000008) and verify Charge / Payment / Balance Owed headers
    await driver.pickAccount('ledger-account-select', 'A000008', 'summit rewards');
    await expect(page.getByRole('columnheader', { name: 'Charge' })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Payment' })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Balance Owed' })).toBeVisible();

    // Seed 25 historical reconciled charges above + 22 post-statement May uncleared charges below so viewport scrolls
    await page.evaluate(() => {
      const pane = document
        .querySelector('te-app')
        ?.shadowRoot?.querySelector('te-workspace-outlet')
        ?.shadowRoot?.querySelector('te-ledger-pane');
      for (let i = 1; i <= 25; i++) {
        const day = String(((i - 1) % 28) + 1).padStart(2, '0');
        pane?.dispatchEvent(
          new CustomEvent('ledger-command', {
            bubbles: true,
            composed: true,
            detail: {
              __teCommandEnvelope: true,
              command: {
                type: 'upsert-transaction',
                transaction: {
                  postDate: `2026-02-${day}`,
                  commodity: 'USD',
                  memo: `Historical Visa Charge ${i}`,
                  splits: [
                    {
                      accountId: 'A000008',
                      tagIds: [],
                      reconcileState: 'reconciled',
                      value: { num: -10n, denom: 1n },
                      shares: { num: -10n, denom: 1n },
                    },
                    {
                      accountId: 'A000025',
                      tagIds: [],
                      reconcileState: 'not-reconciled',
                      value: { num: 10n, denom: 1n },
                      shares: { num: 10n, denom: 1n },
                    },
                  ],
                },
              },
            },
          }),
        );
      }
      for (let i = 1; i <= 22; i++) {
        const day = String(((i - 1) % 28) + 1).padStart(2, '0');
        pane?.dispatchEvent(
          new CustomEvent('ledger-command', {
            bubbles: true,
            composed: true,
            detail: {
              __teCommandEnvelope: true,
              command: {
                type: 'upsert-transaction',
                transaction: {
                  postDate: `2026-05-${day}`,
                  commodity: 'USD',
                  memo: `May Uncleared Charge ${i}`,
                  splits: [
                    {
                      accountId: 'A000008',
                      tagIds: [],
                      reconcileState: 'not-reconciled',
                      value: { num: -15n, denom: 1n },
                      shares: { num: -15n, denom: 1n },
                    },
                    {
                      accountId: 'A000025',
                      tagIds: [],
                      reconcileState: 'not-reconciled',
                      value: { num: 15n, denom: 1n },
                      shares: { num: 15n, denom: 1n },
                    },
                  ],
                },
              },
            },
          }),
        );
      }
    });
    await driver.waitForUiSettled();

    // Open Reconcile Setup on Summit Rewards Visa
    await page.getByTestId('start-reconcile-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('reconcile-setup-modal')).toBeVisible();
    await expect(page.getByText('Ending Statement Balance Owed (USD)')).toBeVisible();

    // Payee defaults to linked institution ("Summit Rewards Card"); override with a new payee & $12.50 finance charge
    const adjPayeeInput = page.getByTestId('reconcile-adjustment-payee-input');
    await expect(adjPayeeInput).toHaveValue('Summit Rewards Card');
    await adjPayeeInput.fill('Summit Card Finance Dept');
    await adjPayeeInput.press('Escape');

    const currentPrefilled = Number(await page.getByTestId('reconcile-ending-input').inputValue());
    expect(currentPrefilled).toBeGreaterThan(0); // Positive Balance Owed!
    const targetOwedNum = currentPrefilled + 12.5;
    const targetOwed = targetOwedNum.toFixed(2);
    const formattedTargetOwed = targetOwedNum.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    await page.getByTestId('reconcile-ending-input').fill(targetOwed);
    await page.getByTestId('reconcile-charge-amount-input').fill('12.50');

    await page.getByTestId('reconcile-setup-continue-btn').click();
    await driver.waitForUiSettled();

    // Hide reconciled defaults to checked!
    const hideRecCheckbox = page.locator(
      'te-reconcile-bar label.hide-rec-toggle input[type="checkbox"]',
    );
    await expect(hideRecCheckbox).toBeChecked();
    await expect(page.getByText('Historical Visa Charge 1')).toHaveCount(0);

    // Scroll up to the in-progress cutoff bar (pinnedToBottom = false) so May rows remain below it
    await page.evaluate(() => {
      const vp = document
        .querySelector('te-app')
        ?.shadowRoot?.querySelector('te-workspace-outlet')
        ?.shadowRoot?.querySelector('te-ledger-pane')
        ?.shadowRoot?.querySelector('te-virtual-ledger')
        ?.shadowRoot?.querySelector<HTMLElement>('.viewport');
      if (vp) {
        vp.scrollTop = 34;
        vp.dispatchEvent(new Event('scroll'));
      }
    });
    await driver.waitForUiSettled();

    // Live in-progress cutoff bar & .reconcile-included tint on Cleared ('C') rows <= statementDate
    const inProgDivider = page.getByTestId('reconcile-divider-in-progress');
    await expect(inProgDivider).toBeVisible();
    await expect(inProgDivider).toContainText('Reconciling through 2026-04-30');
    await expect(inProgDivider).toContainText('Target Owed:');

    const chargeRow = page.locator('tr.data-row', { hasText: 'Summit Card Finance Dept' });
    await expect(chargeRow).toBeVisible();
    await expect(chargeRow).toHaveClass(/reconcile-included/);

    // Record offset of the cutoff divider inside .viewport before finishing reconciliation (which unhides 25+ reconciled rows above!)
    const ledgerViewport = page.locator('te-virtual-ledger .viewport');
    const beforeVpBox = await ledgerViewport.boundingBox();
    const beforeDivBox = await inProgDivider.boundingBox();
    expect(beforeVpBox).not.toBeNull();
    expect(beforeDivBox).not.toBeNull();
    const beforeOffsetInVp = (beforeDivBox?.y ?? 0) - (beforeVpBox?.y ?? 0);

    await expect(page.getByTestId('finish-reconcile-btn')).toBeEnabled();
    await page.getByTestId('finish-reconcile-btn').click();
    await driver.waitForUiSettled();

    const completedDivider = page.getByTestId('reconcile-divider-2026-04-30');
    await expect(completedDivider).toBeVisible();
    await expect(completedDivider).toContainText('Statement Balance Owed:');
    await expect(completedDivider).toContainText(`$${formattedTargetOwed}`);

    const afterVpBox = await ledgerViewport.boundingBox();
    const afterDivBox = await completedDivider.boundingBox();
    expect(afterVpBox).not.toBeNull();
    expect(afterDivBox).not.toBeNull();
    const afterOffsetInVp = (afterDivBox?.y ?? 0) - (afterVpBox?.y ?? 0);
    // Viewport scroll anchor keeps the completed divider at the exact same pixel offset within .viewport!
    expect(Math.abs(afterOffsetInVp - beforeOffsetInVp)).toBeLessThanOrEqual(4);
  });

  test('completes partial combobox match on Tab, preserves shorter new payee on Escape, sticks per-account date for 30m, imports 12+17-col toll CSV, and renders Home Total <Parent> subtotals', async ({
    page,
  }) => {
    const driver = new TwinEntryPageDriver(page);
    await driver.gotoDemo('', 'ledgers', '2026-04-15');

    // 1. + New Transaction focuses Date first and defaults to referenceDate (2026-04-15)
    await page.getByTestId('new-transaction-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('entry-date-input')).toBeFocused();
    await expect(page.getByTestId('entry-date-input')).toHaveValue('2026-04-15');

    // Set custom date 2026-04-10, type partial "Ballard Town" in Payee, and press Tab -> selects & autofills!
    await page.getByTestId('entry-date-input').fill('2026-04-10');
    await page.getByTestId('entry-date-input').dispatchEvent('change');
    const payeeInput = page.getByTestId('entry-payee-input');
    await payeeInput.click();
    await payeeInput.pressSequentially('Ballard Town');
    await payeeInput.press('Tab');
    await driver.waitForUiSettled();

    await expect(payeeInput).toHaveValue('Ballard Town Market');
    await expect(page.getByTestId('entry-category-select')).toHaveAttribute(
      'data-selected-id',
      'A000025',
    );
    await page.getByTestId('entry-amount-input').fill('33.40');
    await page.getByTestId('entry-memo-input').fill('Partial Tab Autofill');
    await page.getByTestId('entry-save-btn').click();
    await driver.waitForUiSettled();

    const tabRow = page.locator('tr.data-row', { hasText: 'Partial Tab Autofill' });
    await expect(tabRow).toBeVisible();
    await expect(tabRow.locator('button.rec-pill')).toHaveText('·');

    // 2. Re-opening + New on Pacific Checking remembers 2026-04-10; Escape keeps shorter new payee "Metro"
    await page.getByTestId('new-transaction-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('entry-date-input')).toHaveValue('2026-04-10');

    await payeeInput.click();
    await payeeInput.pressSequentially('Metro');
    await payeeInput.press('Escape');
    await payeeInput.press('Tab');
    await driver.waitForUiSettled();
    await expect(payeeInput).toHaveValue('Metro');

    // Partial match + Tab on Category combobox too!
    const catInput = page.getByTestId('entry-category-select');
    await catInput.click();
    await catInput.pressSequentially('utilities');
    await catInput.press('Tab');
    await driver.waitForUiSettled();
    await expect(catInput).toHaveAttribute('data-selected-id', 'A000024');

    await page.getByTestId('entry-amount-input').fill('15.00');
    await page.getByTestId('entry-memo-input').fill('Shorter Escape Payee');
    await page.getByTestId('entry-save-btn').click();
    await driver.waitForUiSettled();
    await expect(page.locator('tr.data-row', { hasText: 'Shorter Escape Payee' })).toContainText(
      'Metro',
    );
    await expect(
      page.locator('tr.data-row', { hasText: 'Shorter Escape Payee' }),
    ).not.toContainText('Metro City Light & Gas');

    // Switching to High-Yield Emergency Savings (A000002) keeps its own independent default date (2026-04-15)
    await driver.pickAccount('ledger-account-select', 'A000002', 'savings');
    await page.getByTestId('new-transaction-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('entry-date-input')).toHaveValue('2026-04-15');
    await page.getByTestId('entry-cancel-btn').click();
    await driver.waitForUiSettled();

    // 3. Import 12+17-column toll CSV with "-" placeholders in DEBIT(-)/CREDIT(+) and ENTRY PLAZA
    await driver.pickAccount('ledger-account-select', 'A000001', 'pacific checking');
    await page.getByTestId('ledger-import-statement-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('statement-file-input').setInputFiles({
      name: 'Transactions_toll_report.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(SAMPLE_TOLL_REPORT_CSV, 'utf8'),
    });
    await driver.waitForUiSettled();

    await expect(page.getByTestId('import-new-count')).toHaveText('2 new');
    await expect(page.getByTestId('import-row-0')).toContainText('BAY BRIDGE WEST');
    await expect(page.getByTestId('import-row-0')).toContainText('GOLDEN GATE');
    await expect(page.getByTestId('import-row-1')).toContainText('AUTO REPLENISH');
    await page.getByTestId('confirm-statement-import-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByText('BAY BRIDGE WEST').first()).toBeVisible();

    // 4. Create a child credit-card sub-account with positive Opening Balance Owed and verify Home Total <Parent> subtotal row
    await driver.navigate('accounts');
    await page.getByTestId('new-account-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('account-modal-name-input').fill('Authorized User Visa');
    await page.getByTestId('account-modal-type-select').selectOption('credit-card');
    await driver.waitForUiSettled();
    await driver.pickAccount('account-modal-parent-select', 'A000008', 'summit rewards');
    await expect(page.getByText('Opening Balance Owed (USD)')).toBeVisible();
    await page.getByTestId('account-modal-opening-balance').fill('150.00');
    await page.getByTestId('account-modal-save-btn').click();
    await driver.waitForUiSettled();

    await driver.navigate('home');
    await expect(page.getByText('Total Liabilities Owed')).toBeVisible();
    await expect(page.getByText('Authorized User Visa')).toBeVisible();
    const totalSubRow = page.getByTestId('home-subtotal-row-A000008');
    await expect(totalSubRow).toBeVisible();
    await expect(totalSubRow).toContainText('Total Summit Rewards Visa');
  });

  test('shows overdue and in-progress reconciliation indicators on Home and Accounts once a cadence is established', async ({
    page,
  }) => {
    const driver = new TwinEntryPageDriver(page);
    await driver.gotoDemo('', 'home', '2026-06-15');

    // A000001 only has 1 historical reconciliation (2026-03-31) initially -> no Due badge yet
    await expect(page.getByTestId('home-preferred-reconcile-badge-A000001')).toHaveCount(0);
    await expect(page.getByTestId('home-summary-reconcile-dot-A000001')).toHaveCount(0);

    // Complete a second monthly statement reconciliation (2026-04-30) via the real Reconcile flow
    await driver.navigate('ledgers');
    await driver.pickAccount('ledger-account-select', 'A000001', 'pacific checking');
    await page.getByTestId('start-reconcile-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('reconcile-setup-continue-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('finish-reconcile-btn').click();
    await driver.waitForUiSettled();

    // Return to Home: A000001 now has a monthly cadence (2026-03-31 -> 2026-04-30),
    // expected ~2026-05-31, and referenceDate is 2026-06-15 (15 days overdue) with unreconciled activity.
    await driver.navigate('home');
    const preferredBadge = page.getByTestId('home-preferred-reconcile-badge-A000001');
    await expect(preferredBadge).toBeVisible();
    await expect(preferredBadge).toHaveText('Due');
    await expect(preferredBadge).toHaveAttribute(
      'title',
      /Last reconciled 2026-04-30 · usually monthly · expected ~2026-05-31 \(15 days overdue\)/,
    );

    const summaryDot = page.getByTestId('home-summary-reconcile-dot-A000001');
    await expect(summaryDot).toBeVisible();
    await expect(summaryDot).toHaveAttribute('title', /15 days overdue/);

    // Verify Accounts hierarchy view also shows the Reconciled column + Due badge
    await driver.navigate('accounts');
    const accountsBadge = page.getByTestId('account-reconcile-badge-A000001');
    await expect(accountsBadge).toBeVisible();
    await expect(accountsBadge).toHaveText('Due');

    // Start an in-progress reconciliation on A000001 -> indicators switch to In progress
    await driver.navigate('ledgers');
    await driver.pickAccount('ledger-account-select', 'A000001', 'pacific checking');
    await page.getByTestId('start-reconcile-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('reconcile-setup-continue-btn').click();
    await driver.waitForUiSettled();

    await driver.navigate('home');
    await expect(page.getByTestId('home-preferred-reconcile-badge-A000001')).toHaveText(
      'In progress',
    );
    await expect(page.getByTestId('home-summary-reconcile-dot-A000001')).toHaveAttribute(
      'title',
      /Reconciliation in progress/,
    );

    await driver.navigate('accounts');
    await expect(page.getByTestId('account-reconcile-badge-A000001')).toHaveText('In progress');
  });
});
