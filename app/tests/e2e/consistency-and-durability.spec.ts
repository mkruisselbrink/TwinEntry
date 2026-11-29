// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { STANDARD_ACCOUNT_IDS, rational, type LedgerState } from '@twinentry/core';
import { encodeKmyBytes } from '@twinentry/kmy';
import { createHouseholdDemoLedger } from '@twinentry/kmy/fixtures';
import { TwinEntryPageDriver } from './te-page-driver.ts';
import { expect, test } from './test-fixture.ts';

test.describe('Check Book Consistency & Storage Durability Badges', () => {
  test('requests navigator.storage.persist() and transitions durability badge across Welcome, Local only, Unsaved, and Saved to disk', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      let persistCalls = 0;
      (window as unknown as { __persistCalls: () => number }).__persistCalls = () => persistCalls;
      Object.defineProperty(navigator, 'storage', {
        configurable: true,
        value: {
          persisted: async () => false,
          persist: async () => {
            persistCalls += 1;
            return true;
          },
        },
      });
    });

    const driver = new TwinEntryPageDriver(page);
    await page.goto('/');
    await driver.waitForUiSettled();

    // Welcome screen: no active book pill shown yet, and persistent storage was requested
    await expect(page.getByTestId('welcome-screen')).toBeVisible();
    await expect(page.getByTestId('book-pill')).toHaveCount(0);
    const persistCalls = await page.evaluate(() =>
      (window as unknown as { __persistCalls: () => number }).__persistCalls(),
    );
    expect(persistCalls).toBe(1);

    // Creating a blank book lives only in IndexedDB -> 'Local only' warning badge
    await page.getByTestId('welcome-new-book-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('durability-badge')).toHaveText('Local only');

    // Make an edit before saving to disk so we can verify Undo survives showSaveFilePicker upgrade
    await page.getByTestId('nav-payees').click();
    await driver.waitForUiSettled();
    await page.getByLabel('New payee name').fill('Pre-Save Payee');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('unsaved-badge')).toHaveText('Unexported');

    // Upgrade to a direct-save FileSystemFileHandle -> 'Saved to disk' ok badge while keeping Undo!
    await page.evaluate(() => {
      let savedContent = '';
      let mtime = 1700000000000;
      const handle = {
        name: 'HouseholdSave.xml',
        async queryPermission() {
          return 'granted';
        },
        async requestPermission() {
          return 'granted';
        },
        async getFile() {
          const encoded = new TextEncoder().encode(savedContent);
          return {
            name: 'HouseholdSave.xml',
            lastModified: mtime,
            size: encoded.byteLength,
            async arrayBuffer() {
              return encoded.buffer.slice(
                encoded.byteOffset,
                encoded.byteOffset + encoded.byteLength,
              );
            },
          };
        },
        async createWritable() {
          let buf = new Uint8Array();
          return {
            async write(data: Uint8Array) {
              buf = new Uint8Array(data);
            },
            async close() {
              savedContent = new TextDecoder().decode(buf);
              mtime += 1000;
            },
          };
        },
      };
      (window as unknown as { showSaveFilePicker: () => Promise<unknown> }).showSaveFilePicker =
        async () => handle;
    });

    await page.getByTestId('save-kmy-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('durability-badge')).toHaveText('Saved to disk');
    await expect(page.getByRole('button', { name: 'Undo' })).toBeEnabled();
  });

  test('verifies healthy Demo Book, repairs dangling/missing-price warnings with Undo, and jumps to unbalanced transactions', async ({
    page,
  }) => {
    const driver = new TwinEntryPageDriver(page);
    await driver.gotoDemo('', 'home', '2026-04-15');
    await expect(page.getByTestId('durability-badge')).toHaveText('Demo');

    // Open via Quick Switcher (Jump Cmd/Ctrl+K)
    await page.getByTestId('quick-switch-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('quick-check-consistency-btn').click();
    await driver.waitForUiSettled();

    await expect(page.getByTestId('consistency-check-modal')).toBeVisible();
    await expect(page.getByTestId('consistency-status-ok')).toHaveText('0 issues found');
    await expect(page.getByTestId('consistency-clean-state')).toBeVisible();
    await page.keyboard.press('Escape');
    await driver.waitForUiSettled();

    // Build an imported .xml book containing 1 unbalanced error + 2 repairable warnings
    const demo = createHouseholdDemoLedger();
    const brokenBook: LedgerState = {
      ...demo,
      payees: {
        ...demo.payees,
        P000001: { ...demo.payees['P000001'], defaultAccountId: 'A999999' },
      },
      prices: demo.prices.filter((p) => !(p.fromId === 'EUR' && p.toId === 'USD')),
      transactions: {
        ...demo.transactions,
        T000000000000009999: {
          id: 'T000000000000009999',
          uuid: 'uuid-broken-tx',
          postDate: '2026-04-12',
          commodity: 'USD',
          memo: 'Unbalanced Audit Check Entry',
          splits: [
            {
              id: 'S0001',
              accountId: 'A000001',
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: rational(-75n, 1n),
              shares: rational(-75n, 1n),
              memo: 'Unbalanced Audit Check Entry',
            },
            {
              id: 'S0002',
              accountId: STANDARD_ACCOUNT_IDS.expense,
              tagIds: [],
              reconcileState: 'not-reconciled',
              value: rational(60n, 1n),
              shares: rational(60n, 1n),
            },
          ],
        },
      },
    };
    const brokenBytes = await encodeKmyBytes(brokenBook, { compress: false });

    // Disable showOpenFilePicker so hidden file input fallback runs cleanly
    await page.evaluate(() => {
      delete (window as unknown as Record<string, unknown>).showOpenFilePicker;
    });
    const fileInput = page.locator('#hidden-kmy-input');
    await fileInput.setInputFiles({
      name: 'AuditFixture.xml',
      mimeType: 'application/xml',
      buffer: Buffer.from(brokenBytes),
    });
    await driver.waitForUiSettled();
    await expect(page.getByTestId('durability-badge')).toHaveText('Exported');

    // Open Check Book Consistency from topbar
    await page.getByTestId('check-consistency-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('consistency-error-count')).toContainText('1 error');
    await expect(page.getByTestId('consistency-warning-count')).toContainText('warning');

    // Repair All resolves all repairable warnings in a single undoable batch while keeping the unbalanced error visible
    await page.getByTestId('consistency-repair-all-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('consistency-repair-all-btn')).toHaveCount(0);
    await expect(page.getByTestId('consistency-warning-count')).toHaveCount(0);
    await expect(page.getByTestId('consistency-error-count')).toContainText('1 error');

    // Undo restores the warnings; Redo re-applies the batch repair
    await page.keyboard.press('Escape');
    await driver.waitForUiSettled();
    await page.keyboard.press('ControlOrMeta+z');
    await driver.waitForUiSettled();
    await page.getByTestId('check-consistency-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('consistency-repair-all-btn')).toBeVisible();

    // Click Open on the unbalanced transaction finding to jump straight to its account register
    await page.getByTestId('consistency-open-tx-unbalanced:T000000000000009999').click();
    await driver.waitForUiSettled();
    await expect(page.getByText('Unbalanced Audit Check Entry').first()).toBeVisible();
  });
});
