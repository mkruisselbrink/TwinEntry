// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Page } from '@playwright/test';
import { TwinEntryPageDriver } from './te-page-driver.ts';
import { expect, test } from './test-fixture.ts';

const M3_IMPORT_REVIEW_OFX = `OFXHEADER:100
DATA:OFXSGML
VERSION:102
<OFX>
<BANKMSGSRSV1>
<STMTTRNRS>
<STMTRS>
<CURDEF>USD
<BANKACCTFROM>
<BANKID>325081403
<ACCTID>4490-1821
<ACCTTYPE>CHECKING
</BANKACCTFROM>
<BANKTRANLIST>
<STMTTRN>
<TRNTYPE>CHECK
<DTPOSTED>20260414120000[-7:PDT]
<TRNAMT>-95.50
<FITID>FIT-M3-MATCH-902
<CHECKNUM>204
<NAME>CO-OP MARKET #9
</STMTTRN>
<STMTTRN>
<TRNTYPE>POS
<DTPOSTED>20260414120000[-7:PDT]
<TRNAMT>-18.25
<FITID>FIT-M3-REV-903
<NAME>FREMONT ROASTERS #2
<MEMO>Morning espresso #2
</STMTTRN>
<STMTTRN>
<TRNTYPE>POS
<DTPOSTED>20260415120000[-7:PDT]
<TRNAMT>-42.00
<FITID>FIT-M3-REV-904
<NAME>CORNER HARDWARE
</STMTTRN>
</BANKTRANLIST>
<LEDGERBAL>
<BALAMT>25000.00
<DTASOF>20260415
</LEDGERBAL>
</STMTRS>
</STMTTRNRS>
</BANKMSGSRSV1>
</OFX>
`;

async function seedLedgerTransaction(
  page: Page,
  tx: {
    readonly postDate: string;
    readonly memo: string;
    readonly amountNum: number;
    readonly categoryId: string;
    readonly payeeId?: string;
    readonly reconcileState?: 'not-reconciled' | 'cleared' | 'reconciled' | 'frozen';
  },
): Promise<void> {
  await page.evaluate((arg) => {
    const pane = document
      .querySelector('te-app')
      ?.shadowRoot?.querySelector('te-workspace-outlet')
      ?.shadowRoot?.querySelector('te-ledger-pane');
    const neg = BigInt(-Math.round(arg.amountNum * 100));
    const pos = -neg;
    pane?.dispatchEvent(
      new CustomEvent('ledger-command', {
        bubbles: true,
        composed: true,
        detail: {
          __teCommandEnvelope: true,
          command: {
            type: 'upsert-transaction',
            transaction: {
              postDate: arg.postDate,
              commodity: 'USD',
              memo: arg.memo,
              splits: [
                {
                  accountId: 'A000001',
                  payeeId: arg.payeeId,
                  tagIds: [],
                  reconcileState: arg.reconcileState ?? 'not-reconciled',
                  value: { num: neg, denom: 100n },
                  shares: { num: neg, denom: 100n },
                  memo: arg.memo,
                },
                {
                  accountId: arg.categoryId,
                  payeeId: arg.payeeId,
                  tagIds: [],
                  reconcileState: 'not-reconciled',
                  value: { num: pos, denom: 100n },
                  shares: { num: pos, denom: 100n },
                },
              ],
            },
          },
        },
      }),
    );
  }, tx);
}

test.describe('M3.1 Bulk Register Editing, Frozen Guard & Import Review / Match / Unmatch', () => {
  test('supports multi-select mechanics, atomic undoable bulk bar actions, reconciled confirmations, and frozen split protection', async ({
    page,
  }) => {
    const driver = new TwinEntryPageDriver(page);
    await driver.gotoDemo('', 'ledgers', '2026-04-15');

    // Seed three unreconciled 2-split April transactions so consecutive rows are visible in the viewport
    await seedLedgerTransaction(page, {
      postDate: '2026-04-12',
      memo: 'BulkSample Alpha',
      amountNum: 11,
      categoryId: 'A000026',
      payeeId: 'P000006',
    });
    await seedLedgerTransaction(page, {
      postDate: '2026-04-13',
      memo: 'BulkSample Beta',
      amountNum: 22,
      categoryId: 'A000026',
      payeeId: 'P000006',
    });
    await seedLedgerTransaction(page, {
      postDate: '2026-04-14',
      memo: 'BulkSample Gamma',
      amountNum: 33,
      categoryId: 'A000026',
      payeeId: 'P000006',
    });
    await driver.waitForUiSettled();

    const rowAlpha = page.locator('tr.data-row', { hasText: 'BulkSample Alpha' });
    const rowBeta = page.locator('tr.data-row', { hasText: 'BulkSample Beta' });
    const rowGamma = page.locator('tr.data-row', { hasText: 'BulkSample Gamma' });
    const bulkBar = page.getByTestId('ledger-bulk-bar');
    const selectAll = page.getByTestId('ledger-select-all-checkbox');

    // 1. Normal row click selects single row without bulk bar; dblclick opens edit dialog
    await rowAlpha.locator('td.col-date').click();
    await driver.waitForUiSettled();
    await expect(rowAlpha).toHaveClass(/selected/);
    await expect(bulkBar).toHaveCount(0);

    await rowAlpha.locator('td.col-date').dblclick();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('entry-save-btn')).toBeVisible();
    await page.keyboard.press('Escape');
    await driver.waitForUiSettled();

    // 2. Checkbox toggle, indeterminate header state, Shift+Click range, Cmd/Ctrl+Click toggle
    await rowAlpha.locator('input.sel-checkbox').click();
    await driver.waitForUiSettled();
    await expect(bulkBar).toBeVisible();
    await expect(page.getByTestId('bulk-selection-count')).toHaveText('1 selected');
    await expect(selectAll).toHaveJSProperty('indeterminate', true);

    await rowAlpha.locator('input.sel-checkbox').click();
    await driver.waitForUiSettled();
    await expect(bulkBar).toHaveCount(0);

    // Shift+Click range from Alpha -> Gamma selects Alpha, Beta, Gamma
    await rowAlpha.locator('input.sel-checkbox').click();
    await driver.waitForUiSettled();
    await rowGamma.locator('td.col-date').click({ modifiers: ['Shift'] });
    await driver.waitForUiSettled();
    await expect(page.getByTestId('bulk-selection-count')).toHaveText('3 selected');
    await expect(rowAlpha).toHaveClass(/bulk-selected/);
    await expect(rowBeta).toHaveClass(/bulk-selected/);
    await expect(rowGamma).toHaveClass(/bulk-selected/);

    // Cmd/Ctrl+Click toggles Beta out and back in
    await rowBeta.locator('td.col-date').click({ modifiers: ['ControlOrMeta'] });
    await driver.waitForUiSettled();
    await expect(page.getByTestId('bulk-selection-count')).toHaveText('2 selected');
    await expect(rowBeta).not.toHaveClass(/bulk-selected/);

    await rowBeta.locator('td.col-date').click({ modifiers: ['ControlOrMeta'] });
    await driver.waitForUiSettled();
    await expect(page.getByTestId('bulk-selection-count')).toHaveText('3 selected');

    // Header Select-All-Filtered checkbox selects all filtered rows & clears when clicked again
    await page.getByTestId('bulk-clear-btn').click();
    await page.getByLabel('Filter transactions').fill('BulkSample');
    await driver.waitForUiSettled();
    await selectAll.click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('bulk-selection-count')).toHaveText('3 selected');
    await expect(selectAll).toBeChecked();
    await selectAll.click();
    await driver.waitForUiSettled();
    await expect(bulkBar).toHaveCount(0);

    // 3. Bulk Set Category + Undo
    await rowAlpha.locator('input.sel-checkbox').click();
    await rowBeta.locator('input.sel-checkbox').click();
    await driver.waitForUiSettled();

    await page.getByTestId('bulk-set-category-btn').click();
    await driver.waitForUiSettled();
    await driver.pickAccount('bulk-category-picker', 'A000028', 'home supplies');
    await page.getByTestId('bulk-apply-btn').click();
    await driver.waitForUiSettled();
    await expect(rowAlpha.locator('td.col-cat')).toContainText('Home Supplies');
    await expect(rowBeta.locator('td.col-cat')).toContainText('Home Supplies');

    await page.keyboard.press('ControlOrMeta+z');
    await driver.waitForUiSettled();
    await expect(rowAlpha.locator('td.col-cat')).toContainText('Dining & Coffee');
    await expect(rowBeta.locator('td.col-cat')).toContainText('Dining & Coffee');

    // 4. Bulk Set Payee + Undo
    await page.getByTestId('bulk-set-payee-btn').click();
    await driver.waitForUiSettled();
    const payeeInput = page.getByTestId('bulk-payee-picker');
    await payeeInput.click();
    await payeeInput.fill('ballard town');
    await driver.waitForUiSettled();
    await page.getByTestId('payee-opt-P000002').first().click();
    await driver.waitForUiSettled();
    await page.getByTestId('bulk-apply-btn').click();
    await driver.waitForUiSettled();
    await expect(rowAlpha.locator('td.col-payee')).toContainText('Ballard Town Market');
    await expect(rowBeta.locator('td.col-payee')).toContainText('Ballard Town Market');

    await page.keyboard.press('ControlOrMeta+z');
    await driver.waitForUiSettled();
    await expect(rowAlpha.locator('td.col-payee')).toContainText('Fremont Roasters Cafe');
    await expect(rowBeta.locator('td.col-payee')).toContainText('Fremont Roasters Cafe');

    // 5. Bulk Add Tag / Remove Tag + Undo
    await page.getByTestId('bulk-add-tag-btn').click();
    await driver.waitForUiSettled();
    const addTagInput = page
      .getByTestId('bulk-picker-row')
      .locator('te-tag-picker input.inline-input');
    await addTagInput.click();
    await addTagInput.fill('Tax Relevant');
    await driver.waitForUiSettled();
    await page
      .getByTestId('bulk-picker-row')
      .locator('te-tag-picker button.opt', { hasText: 'Tax Relevant' })
      .click();
    await driver.waitForUiSettled();
    await page.getByTestId('bulk-apply-btn').click();
    await driver.waitForUiSettled();
    await expect(rowAlpha.locator('td.col-memo')).toContainText('Tax Relevant');
    await expect(rowBeta.locator('td.col-memo')).toContainText('Tax Relevant');

    await page.getByTestId('bulk-remove-tag-btn').click();
    await driver.waitForUiSettled();
    const rmTagInput = page
      .getByTestId('bulk-picker-row')
      .locator('te-tag-picker input.inline-input');
    await rmTagInput.click();
    await rmTagInput.fill('Tax Relevant');
    await driver.waitForUiSettled();
    await page
      .getByTestId('bulk-picker-row')
      .locator('te-tag-picker button.opt', { hasText: 'Tax Relevant' })
      .click();
    await driver.waitForUiSettled();
    await page.getByTestId('bulk-apply-btn').click();
    await driver.waitForUiSettled();
    await expect(rowAlpha.locator('td.col-memo')).not.toContainText('Tax Relevant');
    await expect(rowBeta.locator('td.col-memo')).not.toContainText('Tax Relevant');

    // Undo Remove Tag -> Tag restored; Undo Add Tag -> Tag removed
    await page.keyboard.press('ControlOrMeta+z');
    await driver.waitForUiSettled();
    await expect(rowAlpha.locator('td.col-memo')).toContainText('Tax Relevant');
    await page.keyboard.press('ControlOrMeta+z');
    await driver.waitForUiSettled();
    await expect(rowAlpha.locator('td.col-memo')).not.toContainText('Tax Relevant');

    // 6. Bulk Set Status (· -> C -> ·) + Undo
    await page.getByTestId('bulk-mark-cleared-btn').click();
    await driver.waitForUiSettled();
    await expect(rowAlpha.locator('button.rec-pill')).toHaveText('C');
    await expect(rowBeta.locator('button.rec-pill')).toHaveText('C');

    await page.getByTestId('bulk-mark-unreconciled-btn').click();
    await driver.waitForUiSettled();
    await expect(rowAlpha.locator('button.rec-pill')).not.toHaveText('C');
    await expect(rowBeta.locator('button.rec-pill')).not.toHaveText('C');

    await page.keyboard.press('ControlOrMeta+z');
    await driver.waitForUiSettled();
    await expect(rowAlpha.locator('button.rec-pill')).toHaveText('C');
    await page.keyboard.press('ControlOrMeta+z');
    await driver.waitForUiSettled();
    await expect(rowAlpha.locator('button.rec-pill')).not.toHaveText('C');

    // Clear filter so reconciled March rows are visible again
    await page.getByLabel('Filter transactions').fill('');
    await driver.waitForUiSettled();

    // 7. Reconciled (R) confirmation via <sbus-confirm-dialog> on Set Payee & Delete Selected + Undo
    const marUtilityRow = page
      .locator('tr.data-row', { hasText: 'Metro City Light & Gas' })
      .filter({ hasText: '2026-03-18' });
    await marUtilityRow.scrollIntoViewIfNeeded();
    await marUtilityRow.locator('input.sel-checkbox').click();
    await driver.waitForUiSettled();
    await expect(marUtilityRow.locator('button.rec-pill')).toHaveText('R');

    // Bulk Set Payee touching an R split requires confirmation
    await page.getByTestId('bulk-set-payee-btn').click();
    await driver.waitForUiSettled();
    const recPayeeInput = page.getByTestId('bulk-payee-picker');
    await recPayeeInput.click();
    await recPayeeInput.fill('ballard town');
    await driver.waitForUiSettled();
    await page.getByTestId('payee-opt-P000002').first().click();
    await driver.waitForUiSettled();
    await page.getByTestId('bulk-apply-btn').click();
    await driver.waitForUiSettled();

    const confirmDialog = page.locator('sbus-confirm-dialog');
    await expect(page.getByTestId('confirm-modal')).toBeVisible();
    await expect(confirmDialog).toContainText('reconciled (R) splits');
    await confirmDialog.getByRole('button', { name: 'Apply Changes' }).click();
    await driver.waitForUiSettled();
    await expect(marUtilityRow).toHaveCount(0);
    await expect(
      page
        .locator('tr.data-row', { hasText: 'Ballard Town Market' })
        .filter({ hasText: '2026-03-18' }),
    ).toBeVisible();

    await page.keyboard.press('ControlOrMeta+z');
    await driver.waitForUiSettled();
    await expect(marUtilityRow).toBeVisible();

    // Bulk Delete Selected touching R + unreconciled rows confirms via <sbus-confirm-dialog> & Undo restores cleanly
    await page.getByTestId('bulk-delete-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('confirm-modal')).toBeVisible();
    await expect(confirmDialog).toContainText('reconciled (R) splits');
    await confirmDialog.getByRole('button', { name: 'Delete Selected' }).click();
    await driver.waitForUiSettled();
    await expect(marUtilityRow).toHaveCount(0);
    await expect(rowAlpha).toHaveCount(0);
    await expect(rowBeta).toHaveCount(0);

    await page.keyboard.press('ControlOrMeta+z');
    await driver.waitForUiSettled();
    await expect(marUtilityRow).toBeVisible();
    await expect(rowAlpha).toBeVisible();
    await expect(rowBeta).toBeVisible();

    // 8. Frozen (F) split protection blocks bulk edits, status toggles, and deletion
    await seedLedgerTransaction(page, {
      postDate: '2026-04-15',
      memo: 'Frozen Guard Entry',
      amountNum: 75,
      categoryId: 'A000026',
      payeeId: 'P000006',
      reconcileState: 'frozen',
    });
    await driver.waitForUiSettled();

    const frozenRow = page.locator('tr.data-row', { hasText: 'Frozen Guard Entry' });
    await expect(frozenRow.locator('button.rec-pill')).toHaveText('F');
    await expect(frozenRow.locator('button.rec-pill')).toBeDisabled();

    await frozenRow.locator('input.sel-checkbox').click();
    await driver.waitForUiSettled();

    await page.getByTestId('bulk-set-category-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('bulk-notice')).toContainText('Frozen (F) splits cannot');

    await page.getByTestId('bulk-mark-cleared-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('bulk-notice')).toContainText(
      'Reconciled (R) and frozen (F) splits cannot have their status changed.',
    );

    await page.getByTestId('bulk-delete-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('bulk-notice')).toContainText(
      'Transactions with frozen (F) splits cannot be deleted.',
    );
    await expect(frozenRow).toBeVisible();
  });

  test('completes full import review, single & bulk Accept, 2-row Match onto multi-split, and persistent Unmatch across page reload', async ({
    page,
  }) => {
    const driver = new TwinEntryPageDriver(page);
    await page.goto('/?view=ledgers');
    await driver.waitForUiSettled();

    // Start from demo book in real IndexedDB session so page.reload() tests true persistence
    await page.getByTestId('welcome-load-demo-btn').click();
    await driver.waitForUiSettled();

    // 1. Hand-enter a multi-split transaction on 2026-04-04 (-$95.50: $70.00 Groceries + $25.50 Home Supplies)
    await page.getByTestId('new-transaction-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('entry-date-input').fill('2026-04-04');
    const payeeField = page.getByTestId('entry-payee-input');
    await payeeField.fill('Ballard Town Market');
    await payeeField.press('Escape');
    await page.getByTestId('entry-amount-input').fill('95.50');
    await page.getByTestId('entry-memo-input').fill('Hand multi-split run');

    await page.getByTestId('toggle-splits-btn').click();
    await driver.waitForUiSettled();
    await driver.pickAccount('split-account-0', 'A000025', 'groceries');
    await page.getByTestId('split-amount-0').fill('70.00');
    await driver.pickAccount('split-account-1', 'A000028', 'home supplies');
    await page.getByTestId('split-amount-1').fill('25.50');
    await driver.waitForUiSettled();
    await expect(page.getByTestId('split-unassigned-badge')).toContainText('$0.00');

    await page.getByTestId('entry-save-btn').click();
    await driver.waitForUiSettled();

    const handMultiRow = page.locator('tr.data-row', { hasText: 'Hand multi-split run' });
    await expect(handMultiRow).toBeVisible();
    await expect(handMultiRow.locator('td.col-cat')).toContainText('Groceries & Household');
    await expect(handMultiRow.locator('td.col-cat')).toContainText('Home Supplies');
    await expect(handMultiRow.locator('button.rec-pill')).not.toHaveText('C');
    const handTxId = await handMultiRow.getAttribute('data-tx-id');
    expect(handTxId).toBeTruthy();

    // 2. Import OFX statement with 3 rows (2026-04-14 -$95.50 is >4d from 2026-04-04 so it stays separate)
    await page.getByTestId('ledger-import-statement-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('statement-file-input').setInputFiles({
      name: 'checking-m3-review.ofx',
      mimeType: 'application/x-ofx',
      buffer: Buffer.from(M3_IMPORT_REVIEW_OFX, 'utf8'),
    });
    await driver.waitForUiSettled();

    await expect(page.getByTestId('import-new-count')).toHaveText('3 new');
    await driver.pickAccount('import-counter-account-0', 'A000025', 'groceries');
    await driver.pickAccount('import-counter-account-2', 'A000028', 'home supplies');
    await page.getByTestId('confirm-statement-import-btn').click();
    await driver.waitForUiSettled();

    // 3. Verify Imported pill & Needs review (3) filter chip
    const reviewChip = page.getByTestId('ledger-needs-review-chip');
    await expect(reviewChip).toBeVisible();
    await expect(reviewChip).toHaveText('Needs review (3)');

    const importedMatchRow = page.locator('tr.data-row', { hasText: 'CO-OP MARKET #9' });
    const importedCafeRow = page.locator('tr.data-row', { hasText: 'Fremont Roasters Cafe' });
    const importedHardwareRow = page.locator('tr.data-row', { hasText: 'CORNER HARDWARE' });
    await expect(importedMatchRow.locator('button.import-pill')).toHaveText('Imported');
    await expect(importedCafeRow.locator('button.import-pill')).toHaveText('Imported');
    await expect(importedHardwareRow.locator('button.import-pill')).toHaveText('Imported');

    // Filter chip toggles down to strictly the 3 pending review rows
    await reviewChip.click();
    await driver.waitForUiSettled();
    await expect(reviewChip).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('tr.data-row')).toHaveCount(3);
    await expect(handMultiRow).toHaveCount(0);

    await reviewChip.click();
    await driver.waitForUiSettled();
    await expect(reviewChip).toHaveAttribute('aria-pressed', 'false');
    await expect(handMultiRow).toBeVisible();

    // 4. Single-row Accept clears Imported pill and decrements Needs review count
    await importedCafeRow.locator('button.import-pill').click();
    await driver.waitForUiSettled();
    await expect(importedCafeRow.locator('button.import-pill')).toHaveCount(0);
    await expect(reviewChip).toHaveText('Needs review (2)');

    // 5. Bulk Accept via <te-ledger-bulk-bar> clears Imported pill and decrements Needs review count
    await importedHardwareRow.locator('input.sel-checkbox').click();
    await driver.waitForUiSettled();
    await page.getByTestId('bulk-accept-btn').click();
    await driver.waitForUiSettled();
    await expect(importedHardwareRow.locator('button.import-pill')).toHaveCount(0);
    await expect(reviewChip).toHaveText('Needs review (1)');
    await page.getByTestId('bulk-clear-btn').click();
    await driver.waitForUiSettled();

    // 6. 2-row Match merges imported row onto hand-entered multi-split transaction
    await handMultiRow.locator('input.sel-checkbox').click();
    await importedMatchRow.locator('input.sel-checkbox').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('bulk-selection-count')).toHaveText('2 selected');
    await expect(page.getByTestId('bulk-match-btn')).toBeEnabled();

    await page.getByTestId('bulk-match-btn').click();
    await driver.waitForUiSettled();

    // Standalone imported row is gone; hand-entered multi-split row is now C + Matched + Unmatch + Imported
    await expect(importedMatchRow).toHaveCount(0);
    const matchedHandRow = page.locator(`tr.data-row[data-tx-id="${handTxId}"]`);
    await expect(matchedHandRow).toBeVisible();
    await expect(matchedHandRow.locator('td.col-cat')).toContainText('Groceries & Household');
    await expect(matchedHandRow.locator('td.col-cat')).toContainText('Home Supplies');
    await expect(matchedHandRow.locator('button.rec-pill')).toHaveText('C');
    await expect(page.getByTestId(`ledger-matched-pill-${handTxId}`)).toHaveText('Matched');
    await expect(page.getByTestId(`ledger-unmatch-${handTxId}`)).toBeVisible();
    await expect(page.getByTestId(`ledger-accept-import-${handTxId}`)).toBeVisible();

    // Accept the matched row so te-import-review clears while te-matched-import persists
    await page.getByTestId(`ledger-accept-import-${handTxId}`).click();
    await driver.waitForUiSettled();
    await expect(reviewChip).toHaveCount(0);
    await expect(page.getByTestId(`ledger-matched-pill-${handTxId}`)).toBeVisible();

    // Wait past 250ms IndexedDB debounce and reload -> Matched state & Unmatch action persist!
    await page.waitForTimeout(350);
    await page.reload();
    await driver.waitForUiSettled();

    const reloadedMatchedRow = page.locator(`tr.data-row[data-tx-id="${handTxId}"]`);
    await expect(reloadedMatchedRow).toBeVisible();
    await expect(page.getByTestId(`ledger-matched-pill-${handTxId}`)).toBeVisible();
    await expect(page.getByTestId(`ledger-unmatch-${handTxId}`)).toBeVisible();
    await expect(reloadedMatchedRow.locator('button.rec-pill')).toHaveText('C');

    // 7. Unmatch splits back into two separate rows & persists across another reload!
    await page.getByTestId(`ledger-unmatch-${handTxId}`).click();
    await driver.waitForUiSettled();

    await expect(page.getByTestId(`ledger-matched-pill-${handTxId}`)).toHaveCount(0);
    await expect(page.getByTestId(`ledger-unmatch-${handTxId}`)).toHaveCount(0);
    await expect(reloadedMatchedRow.locator('button.rec-pill')).not.toHaveText('C');
    await expect(reloadedMatchedRow.locator('td.col-cat')).toContainText('Groceries & Household');
    await expect(reloadedMatchedRow.locator('td.col-cat')).toContainText('Home Supplies');

    const splitOutImported = page.locator('tr.data-row', { hasText: 'CO-OP MARKET #9' });
    await expect(splitOutImported).toBeVisible();
    await expect(splitOutImported.locator('td.col-date')).toHaveText('2026-04-14');
    await expect(splitOutImported.locator('button.rec-pill')).toHaveText('C');
    await expect(splitOutImported.locator('button.import-pill')).toHaveText('Imported');
    await expect(page.getByTestId('ledger-needs-review-chip')).toHaveText('Needs review (1)');

    // Persist unmatched split-out state across reload
    await page.waitForTimeout(350);
    await page.reload();
    await driver.waitForUiSettled();

    await expect(page.locator(`tr.data-row[data-tx-id="${handTxId}"]`)).toBeVisible();
    await expect(
      page.locator(`tr.data-row[data-tx-id="${handTxId}"] button.rec-pill`),
    ).not.toHaveText('C');
    await expect(page.locator('tr.data-row', { hasText: 'CO-OP MARKET #9' })).toBeVisible();
    await expect(
      page.locator('tr.data-row', { hasText: 'CO-OP MARKET #9' }).locator('button.import-pill'),
    ).toHaveText('Imported');
    await expect(page.getByTestId('ledger-needs-review-chip')).toHaveText('Needs review (1)');
  });
});
