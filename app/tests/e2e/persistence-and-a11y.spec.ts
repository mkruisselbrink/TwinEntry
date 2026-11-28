// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, test } from './test-fixture.ts';
import { applyLedgerCommand, parseAmountExpression } from '@twinentry/core';
import { encodeKmyBytes } from '@twinentry/kmy';
import { createHouseholdDemoLedger } from '@twinentry/kmy/fixtures';
import { TwinEntryPageDriver } from './te-page-driver.ts';

test.describe('TwinEntry Persistence, Conflict Merge, Transfer Integrity & Dialog A11y', () => {
  test('shows Welcome screen on empty IndexedDB, persists real working ledger across reloads, and isolates ?demoDate sessions', async ({
    page,
  }) => {
    const driver = new TwinEntryPageDriver(page);
    await page.goto('/?view=ledgers');
    await driver.waitForUiSettled();

    // Normal startup with empty IndexedDB must NOT auto-load demo data
    await expect(page.getByTestId('welcome-screen')).toBeVisible();
    await page.getByTestId('welcome-load-demo-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('welcome-screen')).toHaveCount(0);

    await page.getByTestId('new-transaction-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('entry-payee-input').fill('Reload Persistence Bistro');
    await driver.pickAccount('entry-category-select', 'A000025', 'grocer');
    await page.getByTestId('entry-amount-input').fill('18.50');
    await page.getByTestId('entry-memo-input').fill('Saved in IndexedDB');
    await page.getByTestId('entry-save-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByText('Saved in IndexedDB')).toBeVisible();

    // Wait past the 250ms IDB debounce and reload the real session
    await page.waitForTimeout(320);
    await page.reload();
    await driver.waitForUiSettled();
    await expect(page.getByText('Saved in IndexedDB')).toBeVisible();

    // Opening ?demoDate=... in the same browser context uses InMemorySnapshotRepository
    await driver.gotoDemo('', 'ledgers', '2026-04-15');
    await expect(page.getByText('Saved in IndexedDB')).toHaveCount(0);

    await page.getByTestId('new-transaction-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('entry-payee-input').fill('Demo Ephemeral Shop');
    await driver.pickAccount('entry-category-select', 'A000025', 'grocer');
    await page.getByTestId('entry-amount-input').fill('9.99');
    await page.getByTestId('entry-memo-input').fill('Ephemeral Demo Only');
    await page.getByTestId('entry-save-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByText('Ephemeral Demo Only')).toBeVisible();

    // Returning to the real session preserves Saved in IndexedDB without demo leakage
    await page.goto('/?view=ledgers');
    await driver.waitForUiSettled();
    await expect(page.getByText('Saved in IndexedDB')).toBeVisible();
    await expect(page.getByText('Ephemeral Demo Only')).toHaveCount(0);
  });

  test('saves via FileSystemFileHandle, detects external disk edits, and merges pending edits without resurrecting undone commands', async ({
    page,
  }) => {
    const baseState = createHouseholdDemoLedger();
    const baseXml = new TextDecoder().decode(
      await encodeKmyBytes(baseState, { compress: false })
    );

    const amt = parseAmountExpression('42.00')!;
    const negAmt = { num: -amt.num, denom: amt.denom };
    const remoteState = applyLedgerCommand(baseState, {
      type: 'upsert-transaction',
      transaction: {
        postDate: '2026-04-14',
        commodity: 'USD',
        memo: 'Desktop KMyMoney External Entry',
        splits: [
          {
            accountId: 'A000001',
            value: negAmt,
            shares: negAmt,
            memo: 'Desktop KMyMoney External Entry',
            tagIds: [],
            reconcileState: 'not-reconciled',
          },
          {
            accountId: 'A000025',
            value: amt,
            shares: amt,
            memo: 'Desktop KMyMoney External Entry',
            tagIds: [],
            reconcileState: 'not-reconciled',
          },
        ],
      },
    });
    const remoteXml = new TextDecoder().decode(
      await encodeKmyBytes(remoteState, { compress: false })
    );

    const driver = new TwinEntryPageDriver(page);
    await driver.gotoDemo('', 'ledgers', '2026-04-15');

    // Install mock FileSystemFileHandle backed by an in-memory disk record
    await page.evaluate((initialContent) => {
      const disk = {
        name: 'SharedBook.xml',
        content: initialContent,
        lastModified: 1700000000000,
      };
      (window as unknown as { __mockDisk: typeof disk }).__mockDisk = disk;

      const handle = {
        get name() {
          return disk.name;
        },
        async queryPermission() {
          return 'granted';
        },
        async requestPermission() {
          return 'granted';
        },
        async getFile() {
          const encoded = new TextEncoder().encode(disk.content);
          return {
            name: disk.name,
            lastModified: disk.lastModified,
            size: encoded.byteLength,
            async arrayBuffer() {
              return encoded.buffer.slice(
                encoded.byteOffset,
                encoded.byteOffset + encoded.byteLength
              );
            },
          };
        },
        async createWritable() {
          let nextBytes = new Uint8Array();
          return {
            async write(data: Uint8Array) {
              nextBytes = new Uint8Array(data);
            },
            async close() {
              disk.content = new TextDecoder().decode(nextBytes);
              disk.lastModified += 1000;
            },
          };
        },
      };

      (window as unknown as { showOpenFilePicker: () => Promise<unknown[]> }).showOpenFilePicker =
        async () => [handle];
    }, baseXml);

    await page.getByTestId('open-kmy-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByText('SharedBook.xml', { exact: true })).toBeVisible();

    // Local edit 1 (kept) + Save & New batch entry into Local edit 2 (immediately undone)
    await page.getByTestId('new-transaction-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('entry-payee-input').fill('Ballard Town Market');
    await page.getByTestId('entry-amount-input').fill('25.00');
    await page.getByTestId('entry-memo-input').fill('Keep Local Entry');
    await page.getByTestId('entry-save-and-new-btn').click();
    await driver.waitForUiSettled();

    // Modal stayed open for rapid batch entry!
    await page.getByTestId('entry-payee-input').fill('Ballard Town Market');
    await page.getByTestId('entry-amount-input').fill('99.00');
    await page.getByTestId('entry-memo-input').fill('Undone Mistake Entry');
    await page.getByTestId('entry-save-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByText('Undone Mistake Entry')).toBeVisible();

    await page.keyboard.press('ControlOrMeta+z');
    await driver.waitForUiSettled();
    await expect(page.getByText('Undone Mistake Entry')).toHaveCount(0);

    // Simulate desktop KMyMoney modifying SharedBook.xml on disk
    await page.evaluate((updatedXml) => {
      const disk = (
        window as unknown as {
          __mockDisk: { content: string; lastModified: number };
        }
      ).__mockDisk;
      disk.content = updatedXml;
      disk.lastModified += 50000;
    }, remoteXml);

    // Saving triggers optimistic revision conflict modal
    await page.getByTestId('save-kmy-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('conflict-modal')).toBeVisible();

    // Merge local edits onto updated disk file
    await page.getByTestId('conflict-merge-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByText('Desktop KMyMoney External Entry')).toBeVisible();
    await expect(page.getByText('Keep Local Entry')).toBeVisible();
    await expect(page.getByText('Undone Mistake Entry')).toHaveCount(0);

    // Save merged book back to disk cleanly
    await page.getByTestId('save-kmy-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('unsaved-badge')).toHaveCount(0);

    const savedDiskXml = await page.evaluate(
      () => (window as unknown as { __mockDisk: { content: string } }).__mockDisk.content
    );
    expect(savedDiskXml).toContain('Desktop KMyMoney External Entry');
    expect(savedDiskXml).toContain('Keep Local Entry');
    expect(savedDiskXml).not.toContain('Undone Mistake Entry');
  });

  test('preserves counter-split reconciled status when editing a transfer from the other account', async ({
    page,
  }) => {
    const driver = new TwinEntryPageDriver(page);
    await driver.gotoDemo('', 'ledgers', '2026-04-15');

    // Record transfer from Checking (A000001) -> High-Yield Savings (A000002) using 'n' shortcut
    await page.keyboard.press('n');
    await driver.waitForUiSettled();
    await driver.pickAccount('entry-category-select', 'A000002', 'savings');
    await page.getByTestId('entry-amount-input').fill('125.00');
    await page.getByTestId('entry-memo-input').fill('Transfer Reconcile Guard');
    await page.getByTestId('entry-save-btn').click();
    await driver.waitForUiSettled();

    // Switch to High-Yield Savings (A000002), mark its counter-split Cleared ('C'), and reconcile statement
    await page.locator('te-ledger-pane select[aria-label="Active ledger account"]').selectOption('A000002');
    await driver.waitForUiSettled();

    const savingsRow = page.locator('tr.data-row', { hasText: 'Transfer Reconcile Guard' });
    await expect(savingsRow).toBeVisible();
    const recBtn = savingsRow.locator('button.rec-pill');
    await recBtn.click(); // not-reconciled -> cleared ('C')
    await driver.waitForUiSettled();
    await expect(recBtn).toHaveText('C');

    // Clicking 'C' again toggles back to '·' (cannot promote to 'R' without reconciling!)
    await recBtn.click();
    await driver.waitForUiSettled();
    await expect(recBtn).not.toHaveText('R');
    await recBtn.click();
    await driver.waitForUiSettled();
    await expect(recBtn).toHaveText('C');

    await page.getByTestId('start-reconcile-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('reconcile-setup-continue-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('finish-reconcile-btn').click();
    await driver.waitForUiSettled();
    await expect(recBtn).toHaveText('R');
    await expect(recBtn).toBeDisabled();

    // Switch back to Checking (A000001), verify Cancel discards unsaved edits, then edit memo safely (no prompt)
    await page.locator('te-ledger-pane select[aria-label="Active ledger account"]').selectOption('A000001');
    await driver.waitForUiSettled();

    const checkingRow = page.locator('tr.data-row', { hasText: 'Transfer Reconcile Guard' });
    await checkingRow.dblclick();
    await driver.waitForUiSettled();
    await page.getByTestId('entry-memo-input').fill('Discarded Draft Edit');
    await page.getByTestId('entry-cancel-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByText('Discarded Draft Edit')).toHaveCount(0);

    await checkingRow.dblclick();
    await driver.waitForUiSettled();
    await page.getByTestId('entry-memo-input').fill('Transfer Reconcile Guard Updated');
    await page.getByTestId('entry-save-btn').click();
    await driver.waitForUiSettled();

    // Editing the amount of a transaction with a Reconciled ('R') split warns for confirmation first
    const updatedCheckingRow = page.locator('tr.data-row', {
      hasText: 'Transfer Reconcile Guard Updated',
    });
    await updatedCheckingRow.dblclick();
    await driver.waitForUiSettled();
    await page.getByTestId('entry-amount-input').fill('130.00');
    await page.getByTestId('entry-save-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('confirm-modal')).toBeVisible();
    await page.getByTestId('confirm-cancel-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('entry-cancel-btn').click();
    await driver.waitForUiSettled();

    // Verify High-Yield Savings counter-split kept its Reconciled ('R') status, and deleting the reconciliation reverts it to 'C'
    await page.locator('te-ledger-pane select[aria-label="Active ledger account"]').selectOption('A000002');
    await driver.waitForUiSettled();
    const updatedSavingsRow = page.locator('tr.data-row', {
      hasText: 'Transfer Reconcile Guard Updated',
    });
    await expect(updatedSavingsRow.locator('button.rec-pill')).toHaveText('R');

    await page.getByTestId('open-reconciliations-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('reconciliations-modal')).toBeVisible();
    await page.getByTestId('delete-latest-reconciliation-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('confirm-accept-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('reconciliations-close-btn').click();
    await driver.waitForUiSettled();
    await expect(updatedSavingsRow.locator('button.rec-pill')).toHaveText('C');
  });

  test('creates an amortized loan + schedule atomically and supports keyboard-only <dialog> Escape & Enter navigation', async ({
    page,
  }) => {
    const driver = new TwinEntryPageDriver(page);
    await driver.gotoDemo('', 'scheduled', '2026-04-15');

    await page.getByTestId('open-loan-wizard-btn').click();
    await driver.waitForUiSettled();

    await page.getByTestId('loan-name-input').fill('Solar Roof Loan');
    await page.getByTestId('create-loan-submit-btn').click();
    await driver.waitForUiSettled();

    // Both the amortized loan card and scheduled loan payment exist
    await expect(page.locator('[data-doc-region="loans-summary"]')).toContainText(
      'Solar Roof Loan'
    );
    await expect(page.getByText('Solar Roof Loan Payment').first()).toBeVisible();

    // Switch to Calendar view and verify monthly grid renders cleanly
    await page.getByTestId('sched-view-calendar-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('schedule-calendar')).toBeVisible();
    await page.getByTestId('sched-view-list-btn').click();
    await driver.waitForUiSettled();

    // Keyboard-only Quick Switcher (<dialog>): Cmd/Ctrl+K -> Escape closes cleanly
    await page.keyboard.press('ControlOrMeta+k');
    await driver.waitForUiSettled();
    await expect(page.getByTestId('quick-switch-modal')).toBeVisible();

    await page.keyboard.press('Escape');
    await driver.waitForUiSettled();
    await expect(page.getByTestId('quick-switch-modal')).not.toBeVisible();

    // Re-open Quick Switcher, filter to Solar Roof Loan, and press Enter to jump to its ledger
    await page.keyboard.press('ControlOrMeta+k');
    await driver.waitForUiSettled();
    await page.keyboard.type('Solar Roof Loan');
    await driver.waitForUiSettled();
    await page.keyboard.press('Enter');
    await driver.waitForUiSettled();

    await expect(page.locator('te-ledger-pane')).toHaveCount(1);
    await expect(page.getByRole('tab', { name: 'Solar Roof Loan' })).toHaveAttribute(
      'aria-selected',
      'true'
    );

    // Toggle Upcoming scheduled preview on the Loan Ledger
    await page.getByTestId('toggle-upcoming-schedules-checkbox').check();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('ledger-upcoming-strip')).toContainText(
      'Solar Roof Loan Payment'
    );

    // Open Loan Details from the Loan Ledger header & inspect Amortization tab
    await page.getByTestId('ledger-loan-details-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('loan-tab-amortization').click();
    await driver.waitForUiSettled();
    await page.getByTestId('loan-amort-principal-input').fill('250000');
    await page.getByTestId('loan-whatif-extra-input').fill('250');
    await driver.waitForUiSettled();
    await expect(page.getByTestId('loan-payoff-savings')).toContainText('Interest Saved:');
    await page.keyboard.press('Escape');
    await driver.waitForUiSettled();
  });

  test('scrolls large account ledgers to the most recent transactions by default and jumps to specific historical rows from Payees', async ({
    page,
  }) => {
    // Build a ledger with 90 chronological transactions + 200 payees so both register virtualization and independent Payee scroll panes are exercised
    let bulkState = createHouseholdDemoLedger();
    for (let p = 1; p <= 200; p++) {
      bulkState = applyLedgerCommand(bulkState, {
        type: 'upsert-payee',
        payee: {
          name: `Zeta Vendor #${String(p).padStart(3, '0')}`,
        },
      });
    }
    for (let i = 1; i <= 90; i++) {
      const day = String(((i - 1) % 28) + 1).padStart(2, '0');
      const month = String((Math.floor((i - 1) / 28) % 3) + 1).padStart(2, '0');
      const amt = parseAmountExpression(`${10 + i}.00`)!;
      const negAmt = { num: -amt.num, denom: amt.denom };
      bulkState = applyLedgerCommand(bulkState, {
        type: 'upsert-transaction',
        transaction: {
          postDate: `2025-${month}-${day}`,
          commodity: 'USD',
          memo: `Historical Row #${String(i).padStart(3, '0')}`,
          splits: [
            {
              accountId: 'A000001',
              payeeId: 'P000002',
              value: negAmt,
              shares: negAmt,
              memo: `Historical Row #${String(i).padStart(3, '0')}`,
              tagIds: [],
              reconcileState: 'reconciled',
            },
            {
              accountId: 'A000025',
              payeeId: 'P000002',
              value: amt,
              shares: amt,
              tagIds: [],
              reconcileState: 'not-reconciled',
            },
          ],
        },
      });
    }
    const bulkXml = new TextDecoder().decode(
      await encodeKmyBytes(bulkState, { compress: false })
    );

    const driver = new TwinEntryPageDriver(page);
    await driver.gotoDemo('', 'home', '2026-04-15');

    await page.evaluate((xmlContent) => {
      const encoded = new TextEncoder().encode(xmlContent);
      const handle = {
        name: 'LargeHistory.xml',
        async queryPermission() {
          return 'granted';
        },
        async requestPermission() {
          return 'granted';
        },
        async getFile() {
          return {
            name: 'LargeHistory.xml',
            lastModified: 1700000000000,
            size: encoded.byteLength,
            async arrayBuffer() {
              return encoded.buffer.slice(
                encoded.byteOffset,
                encoded.byteOffset + encoded.byteLength
              );
            },
          };
        },
        async createWritable() {
          return { async write() {}, async close() {} };
        },
      };
      (window as unknown as { showOpenFilePicker: () => Promise<unknown[]> }).showOpenFilePicker =
        async () => [handle];
    }, bulkXml);

    await page.getByTestId('open-kmy-btn').click();
    await driver.waitForUiSettled();

    // Opening Ledgers scrolls automatically to the bottom (2026 newest transactions visible, earliest 2025-01-01 virtualized out)
    await driver.navigate('ledgers');
    await expect(page.getByText('Northwest Co-op Wholesale').first()).toBeVisible();
    await expect(page.getByText('Historical Row #001')).toHaveCount(0);

    // Wheel/touchpad scrolling by small deltas must stay stable (no runaway CSS scroll-anchoring cascade)
    const ledgerViewport = page.locator('te-virtual-ledger .viewport');
    await ledgerViewport.hover();
    const bottomScrollTop = await ledgerViewport.evaluate((el) => el.scrollTop);
    await page.mouse.wheel(0, -140);
    await page.waitForTimeout(200);
    const afterWheelUpTop = await ledgerViewport.evaluate((el) => el.scrollTop);
    expect(afterWheelUpTop).toBeLessThan(bottomScrollTop - 80);
    expect(afterWheelUpTop).toBeGreaterThan(bottomScrollTop - 260);

    await page.mouse.wheel(0, 70);
    await page.waitForTimeout(200);
    const afterWheelDownTop = await ledgerViewport.evaluate((el) => el.scrollTop);
    expect(afterWheelDownTop).toBeGreaterThan(afterWheelUpTop + 30);
    expect(afterWheelDownTop).toBeLessThan(bottomScrollTop);

    // Jumping from Payees to Historical Row #001 unpins from bottom, scrolls to 2025-01-01, and highlights that row
    await driver.navigate('payees');

    // Verify scrolling to the 200th payee scrolls ONLY the left payee pane while the detail pane stays visible in viewport
    const masterScroll = page.getByTestId('payee-master-scroll');
    await masterScroll.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    await page.locator('tr.selectable-row', { hasText: 'Zeta Vendor #200' }).click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('active-payee-name-input')).toBeInViewport();
    await expect(page.getByTestId('active-payee-name-input')).toHaveValue('Zeta Vendor #200');

    // Filter back to Ballard Town Market and jump to Historical Row #001
    await page.getByTestId('payee-filter-input').fill('Ballard');
    await driver.waitForUiSettled();
    await page.locator('tr.selectable-row', { hasText: 'Ballard Town Market' }).click();
    await driver.waitForUiSettled();

    const oldestPayeeRow = page.locator('tr', { hasText: 'Historical Row #001' });
    await oldestPayeeRow.locator('[data-testid^="entity-tx-acct-link-"]').click();
    await driver.waitForUiSettled();

    await expect(page.locator('tr.data-row.selected')).toContainText('Historical Row #001');

    // Bidirectional Ledger links: Account -> Category -> Account, plus Ledger -> Payee
    const focusedRow = page.locator('tr.data-row.selected');
    await focusedRow.locator('[data-testid^="ledger-counter-link-"]').click();
    await driver.waitForUiSettled();

    // Now viewing Groceries & Household category ledger with Historical Row #001 selected
    await expect(
      page.locator('te-ledger-pane select[aria-label="Active ledger account"]')
    ).toHaveValue('A000025');
    await expect(page.locator('tr.data-row.selected')).toContainText('Historical Row #001');

    // Click counter-link (Pacific Checking) inside Category ledger to jump back to Pacific Checking
    await page
      .locator('tr.data-row.selected [data-testid^="ledger-counter-link-"]')
      .click();
    await driver.waitForUiSettled();
    await expect(
      page.locator('te-ledger-pane select[aria-label="Active ledger account"]')
    ).toHaveValue('A000001');
    await expect(page.locator('tr.data-row.selected')).toContainText('Historical Row #001');

    // Click Payee link inside Ledger to jump straight to Ballard Town Market on Payees screen
    await page
      .locator('tr.data-row.selected [data-testid^="ledger-payee-link-"]')
      .click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('active-payee-name-input')).toHaveValue(
      'Ballard Town Market'
    );

    // Accounts & Categories render collapsible trees (e.g. Vanguard Taxable Portfolio -> VTI & VXUS)
    await driver.navigate('accounts');
    await expect(page.getByTestId('acct-tree-row-A000006')).toBeVisible();
    await page.getByTestId('acct-tree-toggle-A000005').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('acct-tree-row-A000006')).toHaveCount(0);
    await page.getByTestId('acct-tree-toggle-A000005').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('acct-tree-row-A000006')).toBeVisible();

    // Create a new sub-account with an Opening Balance via Account Modal, edit an existing account, and verify Cancel/Undo
    await page.getByTestId('new-account-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('account-modal')).toBeVisible();

    await page.getByTestId('account-modal-name-input').fill('Vacation Reserve');
    await page.getByTestId('account-modal-parent-select').selectOption('A000002');
    await page.getByTestId('account-modal-opening-balance').fill('1500.00');
    await page.getByTestId('account-modal-save-btn').click();
    await driver.waitForUiSettled();

    await expect(page.getByRole('button', { name: 'Vacation Reserve', exact: true })).toBeVisible();
    await expect(page.getByText('$1,500.00').first()).toBeVisible();

    // Undo coalesces both new account creation AND its opening balance transaction in a single Cmd/Ctrl+Z step
    await page.keyboard.press('ControlOrMeta+z');
    await driver.waitForUiSettled();
    await expect(page.getByRole('button', { name: 'Vacation Reserve', exact: true })).toHaveCount(0);

    // Edit existing account via modal (Cancel discards, Save persists)
    await page.getByTestId('edit-account-btn-A000002').click();
    await driver.waitForUiSettled();
    await page.getByTestId('account-modal-name-input').fill('Discarded Rename');
    await page.getByTestId('account-modal-cancel-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByText('Discarded Rename')).toHaveCount(0);

    await page.getByTestId('edit-account-btn-A000002').click();
    await driver.waitForUiSettled();
    await page.getByTestId('account-modal-name-input').fill('Emergency Reserve Savings');
    await page.getByTestId('account-modal-save-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('acct-tree-row-A000002')).toContainText('Emergency Reserve Savings');

    // Open Reconciliations modal from Accounts: verify zero horizontal clipping and jump to multi-page PDF report
    await page.getByTestId('account-reconciliations-btn-A000001').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('reconciliations-modal')).toBeVisible();
    const recTableScroll = page.locator('te-reconciliations-dialog .table-wrap');
    const hasHorizOverflow = await recTableScroll.evaluate(
      (el) => el.scrollWidth > el.clientWidth
    );
    expect(hasHorizOverflow).toBe(false);

    await page.getByTestId('open-reconciliation-report-btn-2026-03-31').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('reconciliation-report-sheet')).toBeVisible();
    await expect(page.getByText('Historical Row #090')).toBeVisible();

    const pdfBuffer = await page.pdf({ format: 'Letter' });
    const pdfPageCount = (
      pdfBuffer.toString('latin1').match(/\/Type\s*\/Page\b/g) ?? []
    ).length;
    expect(pdfPageCount).toBeGreaterThanOrEqual(2);

    // Reports All Time Net Worth & Fiscal Year stepper
    await driver.navigate('reports');
    await page.getByTestId('report-tab-net-worth').click();
    await page.getByTestId('report-range-all-time').click();
    await driver.waitForUiSettled();
    await expect(page.getByText('2025-01').first()).toBeVisible();

    // Step to previous year via ‹ button and switch to July Fiscal Year
    await page.getByTestId('report-prev-year-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('report-year-select')).toHaveValue('2025');

    await page.getByTestId('report-fy-month-select').selectOption('7');
    await driver.waitForUiSettled();
    await expect(page.getByTestId('report-year-select')).toContainText('FY 2025–26');
  });
});
