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

/**
 * Optional escape hatch for future screenshots that require browser-API mocks
 * (e.g., simulated `FileSystemFileHandle` external conflict). Empty by default
 * because standard workspace, modal, filter, and tutorial flows live in YAML.
 */
export const CUSTOM_SCREENSHOT_SETUPS: Readonly<Record<string, CustomScreenshotSetup>> = {};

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
