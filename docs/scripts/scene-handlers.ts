// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Declarative Playwright scene handlers for all TwinEntry documentation and tutorial
 * screenshots. Every registered scene ID must match a `<!-- screenshot -->` YAML block
 * embedded in `app/docs/` or `docs/tutorials/`.
 */

import type { Page } from '@playwright/test';
import type { TwinEntryPageDriver } from '../../app/tests/e2e/te-page-driver.ts';
import type { MarkdownScreenshotSpec } from './screenshot-spec.ts';

export type SceneHandler = (
  page: Page,
  driver: TwinEntryPageDriver,
  baseUrl: string,
  spec: MarkdownScreenshotSpec
) => Promise<void>;

export const SCENE_HANDLERS: Readonly<Record<string, SceneHandler>> = {
  'home-dashboard-light': async (_page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'home', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await driver.captureScreenshot({ path: spec.outputAbsPath });
  },

  'home-dashboard-dark': async (_page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'home', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await driver.captureScreenshot({ path: spec.outputAbsPath });
  },

  'ledger-split-pane': async (page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'ledgers', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await page.getByTestId('split-pane-btn').click();
    await driver.captureScreenshot({ path: spec.outputAbsPath });
  },

  'accounts-hierarchy': async (_page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'accounts', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await driver.captureScreenshot({ path: spec.outputAbsPath });
  },

  'prices-fx': async (_page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'prices', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await driver.captureScreenshot({ path: spec.outputAbsPath });
  },

  't02-inline-split-editor': async (page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'ledgers', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await page.getByTestId('new-transaction-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('entry-payee-input').fill('Northwest Co-op Wholesale');
    await page.getByTestId('entry-amount-input').fill('248.60');
    await page.getByTestId('toggle-splits-btn').click();
    await driver.pickAccount('split-account-0', 'A000025', 'grocer');
    await page.getByTestId('split-amount-0').fill('184.20');
    await driver.pickAccount('split-account-1', 'A000028', 'home');
    await driver.captureScreenshot({
      path: spec.outputAbsPath,
      region: spec.region ?? 'ledger-entry-bar',
      padding: spec.padding ?? 10,
    });
  },

  't03-reconcile-setup': async (page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'ledgers', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await page.getByTestId('start-reconcile-btn').click();
    await driver.waitForUiSettled();
    await driver.captureScreenshot({ path: spec.outputAbsPath });
  },

  't03-reconcile-banner': async (page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'ledgers', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await page.getByTestId('start-reconcile-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('reconcile-setup-continue-btn').click();
    await driver.waitForUiSettled();
    await driver.captureScreenshot({
      path: spec.outputAbsPath,
      region: spec.region ?? 'reconcile-banner',
      padding: spec.padding ?? 10,
    });
  },

  't03-reconciliation-report': async (page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'reports', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await page.getByTestId('report-tab-reconciliation').click();
    await driver.waitForUiSettled();
    await driver.captureScreenshot({ path: spec.outputAbsPath });
  },

  't04-schedules-and-loans': async (_page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'scheduled', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await driver.captureScreenshot({ path: spec.outputAbsPath });
  },

  't04-schedule-calendar': async (page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'scheduled', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await page.getByTestId('sched-view-calendar-btn').click();
    await driver.waitForUiSettled();
    await driver.captureScreenshot({ path: spec.outputAbsPath });
  },

  't04-ledger-inline-schedule': async (_page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'ledgers', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await driver.captureScreenshot({ path: spec.outputAbsPath });
  },

  't04-schedule-editor': async (page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'scheduled', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await page.getByTestId('edit-schedule-btn-SCH000001').click();
    await driver.waitForUiSettled();
    await driver.captureScreenshot({ path: spec.outputAbsPath });
  },

  't04-enter-schedule': async (page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'scheduled', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await page.getByTestId('sched-enter-SCH000002').first().click();
    await driver.waitForUiSettled();
    await page.getByTestId('es-post-date-input').fill('2026-04-20');
    await page.getByTestId('es-split-amount-0').fill('168.50');
    await driver.waitForUiSettled();
    await driver.captureScreenshot({ path: spec.outputAbsPath });
  },

  't04-loan-amortization': async (page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'scheduled', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await page.getByTestId('open-loan-wizard-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('loan-tab-amortization').click();
    await driver.waitForUiSettled();
    await page.getByTestId('loan-whatif-extra-input').fill('250');
    await driver.waitForUiSettled();
    await driver.captureScreenshot({ path: spec.outputAbsPath });
  },

  't05-fx-converter': async (page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'ledgers', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await page.getByTestId('new-transaction-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('entry-amount-input').fill('550.00');
    await driver.pickAccount('entry-category-select', 'A000003', 'euro');
    await driver.captureScreenshot({
      path: spec.outputAbsPath,
      region: spec.region ?? 'ledger-entry-bar',
      padding: spec.padding ?? 10,
    });
  },

  't05-investments-portfolio': async (_page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'investments', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await driver.captureScreenshot({ path: spec.outputAbsPath });
  },

  't05-open-tax-lots': async (page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'investments', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await page.getByTestId('inv-tab-lots').click();
    await driver.waitForUiSettled();
    await driver.captureScreenshot({ path: spec.outputAbsPath });
  },

  't05-investment-trade': async (page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'investments', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await page.getByRole('button', { name: 'Trade…' }).first().click();
    await driver.waitForUiSettled();
    await driver.captureScreenshot({ path: spec.outputAbsPath });
  },

  't06-reports-drilldown': async (_page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'reports', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await driver.captureScreenshot({ path: spec.outputAbsPath });
  },

  't06-capital-gains-report': async (page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'reports', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await page.getByTestId('report-tab-capital-gains').click();
    await driver.waitForUiSettled();
    await driver.captureScreenshot({ path: spec.outputAbsPath });
  },

  'budgets-workspace': async (page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'budgets', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await page.getByTestId('budget-cat-A000027').click();
    await driver.waitForUiSettled();
    await driver.captureScreenshot({ path: spec.outputAbsPath });
  },

  't06-budget-vs-actual': async (page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'reports', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await page.getByTestId('report-tab-budget-vs-actual').click();
    await driver.waitForUiSettled();
    await driver.captureScreenshot({ path: spec.outputAbsPath });
  },

  't06-itemized-transactions': async (page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'reports', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await page.getByTestId('report-tab-transactions').click();
    await driver.waitForUiSettled();
    await driver.captureScreenshot({ path: spec.outputAbsPath });
  },

  't06-report-configure': async (page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'reports', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await page.getByTestId('report-tab-transactions').click();
    await driver.waitForUiSettled();
    await page.getByTestId('report-configure-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('filter-text-input').fill('Ballard');
    await driver.waitForUiSettled();
    await driver.captureScreenshot({ path: spec.outputAbsPath });
  },

  't06-find-transactions': async (page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'home', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await page.getByTestId('find-transactions-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('filter-text-input').fill('Ballard');
    await driver.waitForUiSettled();
    await driver.captureScreenshot({ path: spec.outputAbsPath });
  },
};

export const ALL_REGISTERED_SCENE_IDS: ReadonlySet<string> = new Set(
  Object.keys(SCENE_HANDLERS)
);
