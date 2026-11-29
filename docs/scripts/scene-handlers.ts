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
  spec: MarkdownScreenshotSpec,
) => Promise<void>;

async function assertNoHorizontalOverflow(page: Page, scene: string): Promise<void> {
  const overflows = await page.evaluate(() => {
    const found: string[] = [];
    const scan = (root: ParentNode): void => {
      for (const el of Array.from(root.querySelectorAll('*'))) {
        if (el.tagName === 'DIALOG' && el.hasAttribute('open')) {
          const dlg = el as HTMLElement;
          if (dlg.clientWidth > 0 && dlg.scrollWidth > dlg.clientWidth + 2) {
            found.push(
              `dialog[${dlg.getAttribute('data-testid') ?? ''}]: scrollWidth=${dlg.scrollWidth} > clientWidth=${dlg.clientWidth}`,
            );
          }
        }
        if (el.classList.contains('toolbar')) {
          const tb = el as HTMLElement;
          if (tb.clientWidth > 0 && tb.scrollWidth > tb.clientWidth + 2) {
            found.push(`toolbar: scrollWidth=${tb.scrollWidth} > clientWidth=${tb.clientWidth}`);
          }
        }
        if (el.shadowRoot) scan(el.shadowRoot);
      }
    };
    scan(document);
    return found;
  });
  if (overflows.length > 0) {
    throw new Error(`Horizontal overflow detected in scene "${scene}": ${overflows.join('; ')}`);
  }
}

async function captureSpec(
  page: Page,
  driver: TwinEntryPageDriver,
  spec: MarkdownScreenshotSpec,
  defaultRegion?: string,
  defaultPadding?: number,
): Promise<void> {
  await driver.waitForUiSettled();
  await assertNoHorizontalOverflow(page, spec.scene);
  await driver.captureScreenshot({
    path: spec.outputAbsPath,
    region: spec.region ?? defaultRegion,
    padding: spec.padding ?? defaultPadding,
  });
}

export const SCENE_HANDLERS: Readonly<Record<string, SceneHandler>> = {
  'welcome-screen': async (page, driver, baseUrl, spec) => {
    await page.goto(`${baseUrl}/`);
    await driver.setColorScheme(spec.theme);
    await captureSpec(page, driver, spec);
  },

  'home-dashboard-light': async (page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'home', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await captureSpec(page, driver, spec);
  },

  'home-dashboard-dark': async (page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'home', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await captureSpec(page, driver, spec);
  },

  'ledger-split-pane': async (page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'ledgers', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await page.getByTestId('split-pane-btn').click();
    await captureSpec(page, driver, spec);
  },

  'accounts-hierarchy': async (page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'accounts', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await captureSpec(page, driver, spec);
  },

  'payees-workspace': async (page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'payees', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await captureSpec(page, driver, spec);
  },

  'prices-fx': async (page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'prices', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await captureSpec(page, driver, spec);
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
    await captureSpec(page, driver, spec, 'ledger-entry-bar', 10);
  },

  't03-reconcile-setup': async (page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'ledgers', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await page.getByTestId('start-reconcile-btn').click();
    await captureSpec(page, driver, spec);
  },

  't03-reconcile-banner': async (page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'ledgers', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await page.getByTestId('start-reconcile-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('reconcile-setup-continue-btn').click();
    await captureSpec(page, driver, spec, 'reconcile-banner', 10);
  },

  't03-reconciliation-report': async (page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'reports', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await page.getByTestId('report-tab-reconciliation').click();
    await driver.waitForUiSettled();
    await driver.pickAccount('rec-report-account-select', 'A000001', 'pacific');
    await captureSpec(page, driver, spec);
  },

  't04-schedules-and-loans': async (page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'scheduled', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await captureSpec(page, driver, spec);
  },

  't04-schedule-calendar': async (page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'scheduled', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await page.getByTestId('sched-view-calendar-btn').click();
    await captureSpec(page, driver, spec);
  },

  't04-ledger-inline-schedule': async (page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'ledgers', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await captureSpec(page, driver, spec);
  },

  't04-schedule-editor': async (page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'scheduled', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await page.getByTestId('edit-schedule-btn-SCH000001').click();
    await captureSpec(page, driver, spec);
  },

  't04-enter-schedule': async (page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'scheduled', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await page.getByTestId('sched-enter-SCH000002').first().click();
    await driver.waitForUiSettled();
    await page.getByTestId('es-post-date-input').fill('2026-04-20');
    await page.getByTestId('es-split-amount-0').fill('168.50');
    await captureSpec(page, driver, spec);
  },

  't04-loan-details': async (page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'scheduled', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await page.getByTestId('open-loan-wizard-btn').click();
    await captureSpec(page, driver, spec);
  },

  't04-loan-amortization': async (page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'scheduled', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await page.getByTestId('open-loan-wizard-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('loan-tab-amortization').click();
    await driver.waitForUiSettled();
    await page.getByTestId('loan-whatif-extra-input').fill('250');
    await captureSpec(page, driver, spec);
  },

  't05-fx-converter': async (page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'ledgers', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await page.getByTestId('new-transaction-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('entry-amount-input').fill('550.00');
    await driver.pickAccount('entry-category-select', 'A000003', 'euro');
    await captureSpec(page, driver, spec, 'ledger-entry-bar', 10);
  },

  't05-investments-portfolio': async (page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'investments', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await captureSpec(page, driver, spec);
  },

  't05-open-tax-lots': async (page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'investments', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await page.getByTestId('inv-tab-lots').click();
    await captureSpec(page, driver, spec);
  },

  't05-investment-trade': async (page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'investments', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await page.getByRole('button', { name: 'Trade…' }).first().click();
    await captureSpec(page, driver, spec);
  },

  't06-reports-drilldown': async (page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'reports', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await captureSpec(page, driver, spec);
  },

  't06-category-pie-chart': async (page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'reports', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await page.getByTestId('report-tab-category-breakdown').click();
    await driver.waitForUiSettled();
    await page.getByTestId('report-configure-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('report-cfg-tab-layout').click();
    await driver.waitForUiSettled();
    await page.locator('#te-rcfg-chart').selectOption('pie');
    await page.getByTestId('report-cfg-apply-btn').click();
    await captureSpec(page, driver, spec);
  },

  't06-capital-gains-report': async (page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'reports', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await page.getByTestId('report-tab-capital-gains').click();
    await captureSpec(page, driver, spec);
  },

  'budgets-workspace': async (page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'budgets', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await page.getByTestId('budget-cat-A000027').click();
    await captureSpec(page, driver, spec);
  },

  't07-new-budget-dialog': async (page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'budgets', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await page.getByTestId('new-budget-btn').click();
    await captureSpec(page, driver, spec);
  },

  't06-budget-vs-actual': async (page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'reports', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await page.getByTestId('report-tab-budget-vs-actual').click();
    await captureSpec(page, driver, spec);
  },

  't06-itemized-transactions': async (page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'reports', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await page.getByTestId('report-tab-transactions').click();
    await captureSpec(page, driver, spec);
  },

  't06-report-configure': async (page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'reports', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await page.getByTestId('report-tab-transactions').click();
    await driver.waitForUiSettled();
    await page.getByTestId('report-configure-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('filter-text-input').fill('Ballard');
    await captureSpec(page, driver, spec);
  },

  't06-find-transactions': async (page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'home', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await page.getByTestId('find-transactions-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('filter-text-input').fill('Ballard');
    await captureSpec(page, driver, spec);
  },

  't01-consistency-check': async (page, driver, baseUrl, spec) => {
    await driver.gotoDemo(baseUrl, 'home', '2026-04-15');
    await driver.setColorScheme(spec.theme);
    await page.getByTestId('check-consistency-btn').click();
    await captureSpec(page, driver, spec);
  },
};

export const ALL_REGISTERED_SCENE_IDS: ReadonlySet<string> = new Set(Object.keys(SCENE_HANDLERS));
