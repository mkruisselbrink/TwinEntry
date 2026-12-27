// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { TwinEntryPageDriver } from './te-page-driver.ts';
import { expect, test } from './test-fixture.ts';

test.describe('M3 Large Register (5,000+ Rows) O(1) Virtualization & Bulk Edit Responsiveness', () => {
  test('renders 5,040+ rows with O(1) DOM windowing and executes Shift+Click, Select-All-Filtered, Bulk Edit, and Undo cleanly', async ({
    page,
  }) => {
    const driver = new TwinEntryPageDriver(page);
    await driver.gotoDemo('', 'ledgers', '2026-04-15');

    // Seed 5,000 historical rows + 40 recent target rows in a single atomic batch command
    const seedMs = await page.evaluate(() => {
      const t0 = performance.now();
      const pane = document
        .querySelector('te-app')
        ?.shadowRoot?.querySelector('te-workspace-outlet')
        ?.shadowRoot?.querySelector('te-ledger-pane');

      const commands: Array<{
        readonly type: 'upsert-transaction';
        readonly transaction: Record<string, unknown>;
      }> = [];

      for (let i = 1; i <= 5000; i++) {
        const yr = 2020 + Math.floor((i - 1) / 1000);
        const mo = String((Math.floor((i - 1) / 28) % 12) + 1).padStart(2, '0');
        const dy = String(((i - 1) % 28) + 1).padStart(2, '0');
        commands.push({
          type: 'upsert-transaction',
          transaction: {
            postDate: `${yr}-${mo}-${dy}`,
            commodity: 'USD',
            memo: `LargeHistory Row #${i}`,
            splits: [
              {
                accountId: 'A000001',
                payeeId: 'P000002',
                tagIds: [],
                reconcileState: 'reconciled',
                reconcileDate: '2026-03-31',
                value: { num: -10n, denom: 1n },
                shares: { num: -10n, denom: 1n },
              },
              {
                accountId: 'A000025',
                payeeId: 'P000002',
                tagIds: [],
                reconcileState: 'not-reconciled',
                value: { num: 10n, denom: 1n },
                shares: { num: 10n, denom: 1n },
              },
            ],
          },
        });
      }

      for (let j = 1; j <= 40; j++) {
        const pad = String(j).padStart(2, '0');
        commands.push({
          type: 'upsert-transaction',
          transaction: {
            postDate: '2026-04-14',
            commodity: 'USD',
            memo: `LargeBatchTarget #${pad}`,
            splits: [
              {
                accountId: 'A000001',
                payeeId: 'P000006',
                tagIds: [],
                reconcileState: 'not-reconciled',
                value: { num: -15n, denom: 1n },
                shares: { num: -15n, denom: 1n },
                memo: `LargeBatchTarget #${pad}`,
              },
              {
                accountId: 'A000026',
                payeeId: 'P000006',
                tagIds: [],
                reconcileState: 'not-reconciled',
                value: { num: 15n, denom: 1n },
                shares: { num: 15n, denom: 1n },
              },
            ],
          },
        });
      }

      pane?.dispatchEvent(
        new CustomEvent('ledger-command', {
          bubbles: true,
          composed: true,
          detail: {
            __teCommandEnvelope: true,
            command: {
              type: 'batch',
              label: 'Seed 5,040 large-register rows',
              commands,
            },
          },
        }),
      );
      return performance.now() - t0;
    });
    await driver.waitForUiSettled();
    expect(seedMs).toBeLessThan(15000);

    // 1. Verify 5,040+ total rows in <te-virtual-ledger> with O(1) DOM windowing (< 120 TRs rendered)
    const virtualCounts = await page.evaluate(() => {
      const vl = document
        .querySelector('te-app')
        ?.shadowRoot?.querySelector('te-workspace-outlet')
        ?.shadowRoot?.querySelector('te-ledger-pane')
        ?.shadowRoot?.querySelector('te-virtual-ledger') as
        (HTMLElement & { rows?: readonly unknown[]; shadowRoot: ShadowRoot | null }) | null;
      return {
        totalItems: vl?.rows?.length ?? 0,
        renderedDataRows: vl?.shadowRoot?.querySelectorAll('tr.data-row').length ?? 0,
      };
    });
    expect(virtualCounts.totalItems).toBeGreaterThanOrEqual(5040);
    expect(virtualCounts.renderedDataRows).toBeGreaterThan(10);
    expect(virtualCounts.renderedDataRows).toBeLessThan(120);

    // Scroll to the bottom of the 5,040+ row register to inspect the newest rows & test Shift+Click
    await page.evaluate(() => {
      const vl = document
        .querySelector('te-app')
        ?.shadowRoot?.querySelector('te-workspace-outlet')
        ?.shadowRoot?.querySelector('te-ledger-pane')
        ?.shadowRoot?.querySelector('te-virtual-ledger') as
        (HTMLElement & { scrollToBottom?: () => void; shadowRoot: ShadowRoot | null }) | null;
      const vp = vl?.shadowRoot?.querySelector<HTMLElement>('.viewport');
      if (vp) {
        vp.scrollTop = vp.scrollHeight;
        vp.dispatchEvent(new Event('scroll'));
      }
      vl?.scrollToBottom?.();
    });
    await driver.waitForUiSettled();

    // 2. Shift+Click range selection on visible rows near bottom of 5,040+ row register
    const row36 = page.locator('tr.data-row', { hasText: 'LargeBatchTarget #36' });
    const row40 = page.locator('tr.data-row', { hasText: 'LargeBatchTarget #40' });
    await expect(row40).toBeVisible();
    await row36.locator('input.sel-checkbox').click();
    await driver.waitForUiSettled();
    await row40.locator('td.col-date').click({ modifiers: ['Shift'] });
    await driver.waitForUiSettled();
    await expect(page.getByTestId('bulk-selection-count')).toHaveText('5 selected');
    await page.getByTestId('bulk-clear-btn').click();
    await driver.waitForUiSettled();

    // 3. Filter + Select-All-Filtered + Bulk Set Category + Bulk Status C + Undo responsiveness
    await page.getByLabel('Filter transactions').fill('LargeBatchTarget');
    await driver.waitForUiSettled();
    await expect(page.locator('tr.data-row')).toHaveCount(40);

    const selectAll = page.getByTestId('ledger-select-all-checkbox');
    await selectAll.click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('bulk-selection-count')).toHaveText('40 selected');

    await page.getByTestId('bulk-set-category-btn').click();
    await driver.waitForUiSettled();
    await driver.pickAccount('bulk-category-picker', 'A000028', 'home supplies');
    await page.getByTestId('bulk-apply-btn').click();
    await driver.waitForUiSettled();

    await expect(page.getByTestId('bulk-notice')).toContainText(
      'Updated category on 40 transaction(s)',
    );
    await expect(row40.locator('td.col-cat')).toContainText('Home Supplies');

    await page.getByTestId('bulk-mark-cleared-btn').click();
    await driver.waitForUiSettled();
    await expect(row40.locator('button.rec-pill')).toHaveText('C');

    // Undo Status: C, then Undo Set Category
    await page.keyboard.press('ControlOrMeta+z');
    await driver.waitForUiSettled();
    await expect(row40.locator('button.rec-pill')).not.toHaveText('C');

    await page.keyboard.press('ControlOrMeta+z');
    await driver.waitForUiSettled();
    await expect(row40.locator('td.col-cat')).toContainText('Dining & Coffee');
  });
});
