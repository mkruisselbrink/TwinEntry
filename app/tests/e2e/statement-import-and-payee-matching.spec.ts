// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { TwinEntryPageDriver } from './te-page-driver.ts';
import { expect, test } from './test-fixture.ts';

const SAMPLE_APRIL_OFX = `OFXHEADER:100
DATA:OFXSGML
VERSION:102
<OFX>
<BANKMSGSRSV1>
<STMTTRNRS>
<STMTRS>
<CURDEF>USD
<BANKACCTFROM>
<BANKID>125000024
<ACCTID>00004821
<ACCTTYPE>CHECKING
</BANKACCTFROM>
<BANKTRANLIST>
<STMTTRN>
<TRNTYPE>CHECK
<DTPOSTED>20260413120000[-7:PDT]
<TRNAMT>-248.60
<FITID>FIT-CHK-1042
<CHECKNUM>1042
<NAME>CHECK 1042
</STMTTRN>
<STMTTRN>
<TRNTYPE>POS
<DTPOSTED>20260414120000[-7:PDT]
<TRNAMT>-64.15
<FITID>FIT-MKT-0414
<NAME>POS BALLARD MKT #04
<MEMO>SEATTLE WA CARD 4821
</STMTTRN>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20260414120000[-7:PDT]
<TRNAMT>-79.99
<FITID>FIT-FIB-0414
<NAME>PAC FIBER AUTOPAY #88
</STMTTRN>
<STMTTRN>
<TRNTYPE>POS
<DTPOSTED>20260415120000[-7:PDT]
<TRNAMT>-31.20
<FITID>FIT-HDW-0415
<NAME>GREENWOOD HARDWARE CO
</STMTTRN>
</BANKTRANLIST>
<LEDGERBAL>
<BALAMT>25222.06
<DTASOF>20260415
</LEDGERBAL>
</STMTRS>
</STMTTRNRS>
</BANKMSGSRSV1>
</OFX>
`;

test.describe('Payee <MATCH> Rules, OFX/QFX + CSV Statement Import & Register CSV Export', () => {
  test('edits Payee <MATCH> patterns with live preview, imports OFX with check matching & FITID deduplication, and supports atomic Undo/Redo', async ({
    page,
  }) => {
    const driver = new TwinEntryPageDriver(page);
    await driver.gotoDemo('', 'payees', '2026-04-15');

    // 1. Configure a new KMyMoney <PAYEE> match pattern on Pacific Fiber Networks
    await page.locator('tr.selectable-row', { hasText: 'Pacific Fiber Networks' }).click();
    await driver.waitForUiSettled();

    await page.getByTestId('payee-match-mode-keys').check();
    await driver.waitForUiSettled();

    const keysTextarea = page.getByTestId('payee-match-keys-textarea');
    await keysTextarea.fill('PACIFIC FIBER\nPAC FIBER AUTOPAY');
    await driver.waitForUiSettled();

    // Live bank-description test bar previews unsaved pattern matches immediately
    await page.getByTestId('payee-match-test-input').fill('ACH PAC FIBER AUTOPAY #88');
    await driver.waitForUiSettled();
    await expect(page.getByTestId('payee-match-test-status')).toContainText(
      'Matches "Pacific Fiber Networks" (match-rule)',
    );

    await page.getByTestId('save-payee-match-keys-btn').click();
    await driver.waitForUiSettled();
    await expect(
      page.locator('tr.selectable-row', { hasText: 'Pacific Fiber Networks' }),
    ).toContainText('Keys (2)');

    // 2. Verify Check #1042 starts Not Reconciled ('·') in Pacific Checking
    await driver.navigate('ledgers');
    const coopCheckRow = page.locator('tr.data-row', {
      hasText: 'Northwest Co-op Wholesale',
    });
    await expect(coopCheckRow.locator('button.rec-pill')).not.toHaveText('C');

    // 3. Open Statement Import via Quick Switcher (Cmd/Ctrl+K)
    await page.keyboard.press('ControlOrMeta+k');
    await driver.waitForUiSettled();
    await page.getByTestId('quick-import-statement-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('statement-import-modal')).toBeVisible();

    await page.getByTestId('statement-file-input').setInputFiles({
      name: 'checking-april-2026.ofx',
      mimeType: 'application/x-ofx',
      buffer: Buffer.from(SAMPLE_APRIL_OFX, 'utf8'),
    });
    await driver.waitForUiSettled();

    // Verify preview summary: 3 new + 1 matched uncleared check (#1042 · -> C)
    await expect(page.getByTestId('import-new-count')).toHaveText('3 new');
    await expect(page.getByTestId('import-matched-count')).toHaveText('1 matched (· → C)');
    await expect(page.getByTestId('import-row-1')).toContainText('Rule → Ballard Town Market');
    await expect(page.getByTestId('import-row-2')).toContainText('Rule → Pacific Fiber Networks');
    await expect(page.getByTestId('import-row-3')).toContainText('+ New: GREENWOOD HARDWARE CO');

    // Assign Home Supplies (A000028) to the new merchant row; also verify <select> live() sync when rowOverrides reset
    await page.getByTestId('import-disposition-3').selectOption('skip');
    await expect(page.getByTestId('import-disposition-3')).toHaveValue('skip');
    await page.getByTestId('import-match-window-input').fill('5');
    await page.getByTestId('import-match-window-input').dispatchEvent('change');
    await driver.waitForUiSettled();
    await expect(page.getByTestId('import-disposition-3')).toHaveValue('new');
    await driver.pickAccount('import-counter-account-3', 'A000028', 'home supplies');

    await page.getByTestId('confirm-statement-import-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('statement-import-modal')).not.toBeVisible();

    // Verify Check #1042 transitioned to 'C' and new rows appeared in Pacific Checking
    await expect(coopCheckRow.locator('button.rec-pill')).toHaveText('C');
    await expect(page.getByText('GREENWOOD HARDWARE CO').first()).toBeVisible();

    // 4. Re-uploading the exact same OFX skips all 4 rows via Split.bankId deduplication
    await page.getByTestId('ledger-import-statement-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('statement-file-input').setInputFiles({
      name: 'checking-april-2026.ofx',
      mimeType: 'application/x-ofx',
      buffer: Buffer.from(SAMPLE_APRIL_OFX, 'utf8'),
    });
    await driver.waitForUiSettled();
    await expect(page.getByTestId('import-duplicate-count')).toHaveText('4 duplicates skipped');
    await expect(page.getByTestId('import-new-count')).toHaveText('0 new');
    await expect(page.getByTestId('confirm-statement-import-btn')).toBeDisabled();
    await page.keyboard.press('Escape');
    await driver.waitForUiSettled();

    // 5. Single Undo reverts the entire batch (new rows, new payee, and Check #1042 C -> ·); Redo restores it
    await page.keyboard.press('ControlOrMeta+z');
    await driver.waitForUiSettled();
    await expect(page.getByText('GREENWOOD HARDWARE CO')).toHaveCount(0);
    await expect(coopCheckRow.locator('button.rec-pill')).not.toHaveText('C');

    await page.getByRole('button', { name: 'Redo' }).click();
    await driver.waitForUiSettled();
    await expect(page.getByText('GREENWOOD HARDWARE CO').first()).toBeVisible();
    await expect(coopCheckRow.locator('button.rec-pill')).toHaveText('C');
  });

  test('maps semicolon CSV columns, persists per-account CSV profile, links opposite-sign transfers, and exports filtered register CSV', async ({
    page,
  }) => {
    const driver = new TwinEntryPageDriver(page);
    await driver.gotoDemo('', 'ledgers', '2026-04-15');

    // Switch to High-Yield Savings (A000002) and import a custom semicolon CSV with separate Outflow/Inflow columns
    await driver.pickAccount('ledger-account-select', 'A000002', 'savings');
    await page.getByTestId('ledger-import-statement-btn').click();
    await driver.waitForUiSettled();

    const savingsCsv = [
      'BookingDate;MerchantText;PaidOut;PaidIn;RefCode',
      '15.04.2026;ONLINE XFER FROM CHECKING;;500.00;SAV-XFER-0415',
      '15.04.2026;MONTHLY SAVINGS YIELD;;18.40;SAV-INT-0415',
    ].join('\n');

    await page.getByTestId('statement-file-input').setInputFiles({
      name: 'savings-april.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(savingsCsv, 'utf8'),
    });
    await driver.waitForUiSettled();

    await expect(page.getByTestId('csv-column-mapper')).toBeVisible();
    await page.getByTestId('csv-date-format-select').selectOption('DD.MM.YYYY');
    await page.getByTestId('csv-amount-mode-select').selectOption('inflow-outflow');
    await driver.waitForUiSettled();
    await page.getByTestId('csv-col-outflow').selectOption('2');
    await page.getByTestId('csv-col-inflow').selectOption('3');
    await page.getByTestId('csv-col-payee').selectOption('1');
    await page.getByTestId('csv-col-bankid').selectOption('4');
    await driver.waitForUiSettled();

    // Leave row 0 (+$500.00 transfer) on its default fallback category, and assign Savings Interest (A000022) on row 1
    await driver.pickAccount('import-counter-account-1', 'A000022', 'savings interest');

    await page.getByTestId('confirm-statement-import-btn').click();
    await driver.waitForUiSettled();

    // Re-open Import on High-Yield Savings and verify saved per-account CSV profile is restored from localStorage
    await page.getByTestId('ledger-import-statement-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('statement-file-input').setInputFiles({
      name: 'savings-next.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(savingsCsv, 'utf8'),
    });
    await driver.waitForUiSettled();
    await expect(page.getByTestId('saved-csv-profile-badge')).toBeVisible();
    await expect(page.getByTestId('import-duplicate-count')).toHaveText('2 duplicates skipped');
    // Verify changing a <select> and clicking Auto-Detect Columns visually resets <select>.value via live()
    await page.getByTestId('csv-date-format-select').selectOption('MM/DD/YYYY');
    await expect(page.getByTestId('csv-date-format-select')).toHaveValue('MM/DD/YYYY');
    await page.getByTestId('reset-csv-profile-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('csv-date-format-select')).toHaveValue('DD.MM.YYYY');
    await page.keyboard.press('Escape');
    await driver.waitForUiSettled();

    // Switch to Pacific Checking (A000001) and import the checking-side CSV containing the -$500.00 transfer
    await driver.pickAccount('ledger-account-select', 'A000001', 'pacific checking');
    await page.getByTestId('ledger-import-statement-btn').click();
    await driver.waitForUiSettled();

    const checkingCsv = [
      'Date,Description,Amount,Reference',
      '2026-04-15,TRANSFER TO HIGH YIELD SAVINGS,-500.00,CHK-XFER-0415',
    ].join('\n');

    await page.getByTestId('statement-file-input').setInputFiles({
      name: 'checking-transfer.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(checkingCsv, 'utf8'),
    });
    await driver.waitForUiSettled();

    // Opposite-sign transfer detector links to existing High-Yield Savings transfer instead of duplicating!
    await expect(page.getByTestId('import-transfer-count')).toHaveText('1 linked transfer');
    await expect(page.getByTestId('import-disposition-0')).toHaveValue('link-transfer');
    await page.getByTestId('confirm-statement-import-btn').click();
    await driver.waitForUiSettled();

    // Filter Pacific Checking register to "Metro City" and export filtered register CSV
    await page.getByLabel('Filter transactions').fill('Metro City');
    await driver.waitForUiSettled();

    const downloadPromise = page.waitForEvent('download');
    await page.getByTestId('ledger-export-csv-btn').click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('pacific-checking-register.csv');

    const stream = await download.createReadStream();
    const chunks: Buffer[] = [];
    for await (const chunk of stream) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const exportedCsv = Buffer.concat(chunks).toString('utf8');
    expect(exportedCsv).toContain(
      'Date,Number,Payee,Category,Tags,Memo,Status,Amount,Balance,Currency',
    );
    expect(exportedCsv).toContain('Metro City Light & Gas');
    expect(exportedCsv).not.toContain('Northwind Engineering');
  });
});
