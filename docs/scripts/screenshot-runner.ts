// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Executes a declarative `MarkdownScreenshotSpec` against a live TwinEntry page:
 * opens the requested book/view/account state, runs `steps`, verifies zero horizontal
 * layout overflow, renders optional Top-Layer callouts, and saves the Retina PNG.
 */

import type { Page } from '@playwright/test';
import { assertNoHorizontalOverflow, captureDocScreenshot } from 'stagebus/doc-tools';
import type { TwinEntryPageDriver } from '../../app/tests/e2e/te-page-driver.ts';
import type { MarkdownScreenshotSpec, ScreenshotStepSpec } from './screenshot-spec.ts';

export type CustomScreenshotSetup = (
  page: Page,
  driver: TwinEntryPageDriver,
  baseUrl: string,
  spec: MarkdownScreenshotSpec,
) => Promise<void>;

async function setupStartPickerRecents(
  page: Page,
  driver: TwinEntryPageDriver,
  baseUrl: string,
): Promise<void> {
  // Create two distinct ledgers in IndexedDB so the Start Picker displays Recent Ledgers
  await page.getByTestId('welcome-new-book-btn').click();
  await driver.waitForUiSettled();
  await driver.navigate('payees');
  await page.getByLabel('New payee name').fill('Local Market');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await driver.waitForUiSettled();
  await page.waitForTimeout(450);

  await page.getByTestId('book-pill').click();
  await driver.waitForUiSettled();
  await page.getByTestId('welcome-load-demo-btn').click();
  await driver.waitForUiSettled();
  await page.waitForTimeout(450);

  // Keep the demo ledger open in a background tab so live `Open in another tab` presence renders
  const bgPage = await page.context().newPage();
  const bgDocUrl = page.url();
  await page.getByTestId('book-pill').click();
  await driver.waitForUiSettled();
  await bgPage.goto(bgDocUrl);
  await new Promise<void>((r) => setTimeout(r, 350));
  await page.goto(`${baseUrl}/`);
  await driver.waitForUiSettled();
  await bgPage.waitForTimeout(250);
  await driver.waitForUiSettled();
  // Clean up background tab when the main page closes
  page.once('close', () => void bgPage.close().catch(() => {}));
}

const MINIMAL_KMY_BASE_XML = `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE KMYMONEY-FILE>
<KMYMONEY-FILE>
  <FILEINFO>
    <CREATION_DATE date="2026-01-01"/>
    <LAST_MODIFIED_DATE date="2026-04-14"/>
    <VERSION id="1"/>
    <FIXVERSION id="5"/>
    <APPVERSION id="5.2.0"/>
  </FILEINFO>
  <USER name="Maple Household" email=""/>
  <INSTITUTIONS count="0"/>
  <PAYEES count="1">
    <PAYEE id="P000001" name="Ballard Town Market" reference="" email="" matchingenabled="0" usingmatchkey="0" matchignorecase="0"/>
  </PAYEES>
  <COSTCENTERS count="0"/>
  <TAGS count="0"/>
  <ACCOUNTS count="7">
    <ACCOUNT id="AStd::Asset" parentaccount="" lastreconciled="" lastmodified="" institution="" opened="" number="" type="9" name="Asset" description="" currency="USD"/>
    <ACCOUNT id="AStd::Liability" parentaccount="" lastreconciled="" lastmodified="" institution="" opened="" number="" type="10" name="Liability" description="" currency="USD"/>
    <ACCOUNT id="AStd::Expense" parentaccount="" lastreconciled="" lastmodified="" institution="" opened="" number="" type="13" name="Expense" description="" currency="USD"/>
    <ACCOUNT id="AStd::Income" parentaccount="" lastreconciled="" lastmodified="" institution="" opened="" number="" type="12" name="Income" description="" currency="USD"/>
    <ACCOUNT id="AStd::Equity" parentaccount="" lastreconciled="" lastmodified="" institution="" opened="" number="" type="16" name="Equity" description="" currency="USD"/>
    <ACCOUNT id="A000001" parentaccount="AStd::Asset" lastreconciled="" lastmodified="2026-04-14" institution="" opened="2026-01-01" number="" type="1" name="Household Checking" description="" currency="USD"/>
    <ACCOUNT id="A000025" parentaccount="AStd::Expense" lastreconciled="" lastmodified="2026-04-14" institution="" opened="2026-01-01" number="" type="13" name="Groceries" description="" currency="USD"/>
  </ACCOUNTS>
  <TRANSACTIONS count="1">
    <TRANSACTION id="T000000000000000001" postdate="2026-04-10" memo="Weekly groceries" entrydate="2026-04-10" commodity="USD">
      <SPLITS>
        <SPLIT id="S0001" payee="P000001" reconciledate="" action="" reconcileflag="1" value="-84/1" shares="-84/1" price="1/1" memo="Weekly groceries" account="A000001" number="" bankid=""/>
        <SPLIT id="S0002" payee="P000001" reconciledate="" action="" reconcileflag="0" value="84/1" shares="84/1" price="1/1" memo="Weekly groceries" account="A000025" number="" bankid=""/>
      </SPLITS>
    </TRANSACTION>
  </TRANSACTIONS>
  <KEYVALUEPAIRS>
    <PAIR key="kmm-baseCurrency" value="USD"/>
  </KEYVALUEPAIRS>
  <SCHEDULES count="0"/>
  <SECURITIES count="0"/>
  <CURRENCIES count="1">
    <CURRENCY id="USD" name="US Dollar" symbol="$" type="3" rounding-method="7" saf="100" pp="4" scf="100"/>
  </CURRENCIES>
  <PRICES count="0"/>
  <REPORTS count="0"/>
  <BUDGETS count="0"/>
  <ONLINEJOBS count="0"/>
</KMYMONEY-FILE>`;

async function setupExternalDiskConflict(page: Page, driver: TwinEntryPageDriver): Promise<void> {
  const baseXml = MINIMAL_KMY_BASE_XML;
  const remoteXml = MINIMAL_KMY_BASE_XML.replace(
    '<TRANSACTIONS count="1">',
    '<TRANSACTIONS count="2">',
  ).replace(
    '  </TRANSACTIONS>',
    `    <TRANSACTION id="T000000000000000002" postdate="2026-04-14" memo="Desktop KMyMoney External Entry" entrydate="2026-04-14" commodity="USD">
      <SPLITS>
        <SPLIT id="S0001" payee="P000001" reconciledate="" action="" reconcileflag="0" value="-42/1" shares="-42/1" price="1/1" memo="Desktop KMyMoney External Entry" account="A000001" number="" bankid=""/>
        <SPLIT id="S0002" payee="P000001" reconciledate="" action="" reconcileflag="0" value="42/1" shares="42/1" price="1/1" memo="Desktop KMyMoney External Entry" account="A000025" number="" bankid=""/>
      </SPLITS>
    </TRANSACTION>
  </TRANSACTIONS>`,
  );

  await page.evaluate((initialContent) => {
    const disk = {
      name: 'Maple Household.xml',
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
              encoded.byteOffset + encoded.byteLength,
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

  // Record a local edit, simulate external desktop KMyMoney edit, then click Save to trigger conflict modal
  await page.getByTestId('new-transaction-btn').click();
  await driver.waitForUiSettled();
  await page.getByTestId('entry-payee-input').fill('Ballard Town Market');
  await page.getByTestId('entry-amount-input').fill('25.00');
  await page.getByTestId('entry-memo-input').fill('Local Web Edit');
  await page.getByTestId('entry-save-btn').click();
  await driver.waitForUiSettled();

  await page.evaluate((updatedXml) => {
    const disk = (window as unknown as { __mockDisk: { content: string; lastModified: number } })
      .__mockDisk;
    disk.content = updatedXml;
    disk.lastModified += 50000;
  }, remoteXml);

  await page.getByTestId('save-kmy-btn').click();
  await driver.waitForUiSettled();
}

/**
 * Optional escape hatch for screenshots that require browser-API mocks
 * (e.g., seeded multi-tab IndexedDB presence or simulated `FileSystemFileHandle` conflict).
 */
export const CUSTOM_SCREENSHOT_SETUPS: Readonly<Record<string, CustomScreenshotSetup>> = {
  'start-picker-recents': setupStartPickerRecents,
  'external-disk-conflict': setupExternalDiskConflict,
};

export const REGISTERED_SETUP_IDS: ReadonlySet<string> = new Set(
  Object.keys(CUSTOM_SCREENSHOT_SETUPS),
);

async function openInitialBookState(
  page: Page,
  driver: TwinEntryPageDriver,
  baseUrl: string,
  spec: MarkdownScreenshotSpec,
): Promise<void> {
  if (spec.book === 'welcome') {
    await page.goto(`${baseUrl}/`);
    await driver.waitForUiSettled();
    return;
  }

  if (spec.book === 'blank') {
    await page.goto(`${baseUrl}/`);
    await driver.waitForUiSettled();
    await page.getByTestId('welcome-new-book-btn').click();
    await driver.waitForUiSettled();
    if (spec.view !== 'home') {
      await driver.navigate(spec.view);
    }
    return;
  }

  const params = new URLSearchParams();
  if (spec.view !== 'home') {
    params.set('view', spec.view);
  }
  if (spec.account) {
    params.set('acct', spec.account);
  }
  params.set('demoDate', spec.demoDate);
  await page.goto(`${baseUrl}/?${params.toString()}`);
  await driver.waitForUiSettled();
}

async function runStep(
  page: Page,
  driver: TwinEntryPageDriver,
  step: ScreenshotStepSpec,
): Promise<void> {
  switch (step.kind) {
    case 'click': {
      const loc = page.getByTestId(step.testid);
      await (step.nth !== undefined ? loc.nth(step.nth) : loc).click();
      break;
    }
    case 'fill': {
      const loc = page.getByTestId(step.testid);
      await (step.nth !== undefined ? loc.nth(step.nth) : loc).fill(step.value);
      break;
    }
    case 'select': {
      await page.getByTestId(step.testid).selectOption(step.value);
      break;
    }
    case 'pickAccount': {
      await driver.pickAccount(step.testid, step.account, step.filter);
      return;
    }
    case 'press': {
      await page.keyboard.press(step.key);
      break;
    }
  }
  await driver.waitForUiSettled();
}

export async function executeScreenshotSpec(
  page: Page,
  driver: TwinEntryPageDriver,
  baseUrl: string,
  spec: MarkdownScreenshotSpec,
  cleanPwaCopyAbsPath?: string,
): Promise<void> {
  await openInitialBookState(page, driver, baseUrl, spec);
  await driver.setColorScheme(spec.theme);

  if (spec.setup) {
    const setupFn = CUSTOM_SCREENSHOT_SETUPS[spec.setup];
    if (!setupFn) {
      throw new Error(`Screenshot "${spec.id}" references unknown setup "${spec.setup}"`);
    }
    await setupFn(page, driver, baseUrl, spec);
    await driver.waitForUiSettled();
  }

  for (const step of spec.steps) {
    await runStep(page, driver, step);
  }

  await assertNoHorizontalOverflow(page, spec.id);
  await captureDocScreenshot(
    page,
    { ...spec, steps: [] },
    {
      waitForUiSettled: () => driver.waitForUiSettled(),
      cleanPwaCopyAbsPath,
      colorScheme: spec.theme,
      defaultPadding: 12,
    },
  );
}
