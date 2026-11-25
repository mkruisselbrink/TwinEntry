// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Deterministic Retina (`2x DPR`, `1440×900` + semantic `[data-doc-region]` bounding-box crops)
 * documentation and PWA manifest screenshot generator (`npm run docs:screenshots`).
 *
 * Uses `?demoDate=2026-04-15` and `TwinEntryPageDriver` Lit/font readiness gates — zero
 * hardcoded pixel clips and zero `sleep()` timers.
 */

import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Browser } from '@playwright/test';
import { TwinEntryPageDriver } from '../../apps/web/tests/e2e/te-page-driver.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../..');
const PREVIEW_PORT = Number(process.env.TE_SCREENSHOT_PORT || 5375);

function startPreviewServer(port: number): Promise<ChildProcess> {
  const viteBin = path.join(REPO_ROOT, 'node_modules/.bin/vite');
  const proc = spawn(
    process.execPath,
    [viteBin, 'preview', '--port', String(port), '--strictPort'],
    {
      cwd: path.join(REPO_ROOT, 'apps/web'),
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );

  return new Promise((resolve, reject) => {
    let stderrBuf = '';
    const timer = setTimeout(() => {
      proc.kill('SIGTERM');
      reject(new Error(`Timed out starting TwinEntry preview on port ${port}: ${stderrBuf}`));
    }, 15000);

    proc.stdout?.on('data', (chunk: Buffer) => {
      if (chunk.toString().includes(String(port))) {
        clearTimeout(timer);
        resolve(proc);
      }
    });
    proc.stderr?.on('data', (chunk: Buffer) => {
      stderrBuf += chunk.toString();
    });
    proc.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

function resetDirPngs(dir: string): void {
  fs.mkdirSync(dir, { recursive: true });
  for (const file of fs.readdirSync(dir)) {
    if (file.endsWith('.png')) {
      fs.unlinkSync(path.join(dir, file));
    }
  }
}

async function main(): Promise<void> {
  const guideImgDir = path.join(REPO_ROOT, 'apps/web/docs/images');
  const tutImgDir = path.join(REPO_ROOT, 'docs/tutorials/images');
  const pwaShotDir = path.join(REPO_ROOT, 'apps/web/public/screenshots');

  resetDirPngs(guideImgDir);
  resetDirPngs(tutImgDir);
  resetDirPngs(pwaShotDir);

  console.log(`Starting Vite preview server on port ${PREVIEW_PORT}...`);
  const server = await startPreviewServer(PREVIEW_PORT);
  const baseUrl = `http://localhost:${PREVIEW_PORT}`;

  let browser: Browser | undefined;
  try {
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 2,
    });
    const page = await context.newPage();
    const driver = new TwinEntryPageDriver(page);

    // 1. Light & Dark Home Dashboard + PWA screenshot 01
    await driver.gotoDemo(baseUrl, 'home', '2026-04-15');
    await driver.setColorScheme('light');
    const homeLightPath = path.join(guideImgDir, '01-home-dashboard-light.png');
    await driver.captureScreenshot({ path: homeLightPath });
    fs.copyFileSync(homeLightPath, path.join(pwaShotDir, '01-home-dashboard.png'));

    await driver.setColorScheme('dark');
    await driver.captureScreenshot({
      path: path.join(guideImgDir, '02-home-dashboard-dark.png'),
    });

    // 2. Ledgers: 2-Pane Split View, Inline Split Editor, FX Converter & Reconcile Banner
    await driver.setColorScheme('light');
    await driver.navigate('ledgers');

    // t02: Transaction Modal with Multi-Split Editor crop
    await page.getByTestId('new-transaction-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('entry-payee-input').fill('Northwest Co-op Wholesale');
    await page.getByTestId('entry-decrease-input').fill('248.60');
    await page.getByTestId('toggle-splits-btn').click();
    await page.getByTestId('split-account-0').selectOption('A000025');
    await page.getByTestId('split-expense-0').fill('184.20');
    await page.getByTestId('split-account-1').selectOption('A000028');
    await driver.captureScreenshot({
      path: path.join(tutImgDir, 't02-inline-split-editor.png'),
      region: 'ledger-entry-bar',
      padding: 10,
    });

    // Reset modal and show Multi-Currency FX bar (USD -> EUR)
    await page.getByTestId('entry-cancel-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('new-transaction-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('entry-decrease-input').fill('550.00');
    await page.getByTestId('entry-category-select').selectOption('A000003');
    await driver.captureScreenshot({
      path: path.join(tutImgDir, 't05-fx-converter.png'),
      region: 'ledger-entry-bar',
      padding: 10,
    });

    // Close modal, complete Reconciliation Setup modal, and capture t03: Statement Reconciliation Banner
    await page.getByTestId('entry-cancel-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('start-reconcile-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('reconcile-setup-continue-btn').click();
    await driver.waitForUiSettled();
    await driver.captureScreenshot({
      path: path.join(tutImgDir, 't03-reconcile-banner.png'),
      region: 'reconcile-banner',
      padding: 10,
    });
    await page.getByTestId('cancel-reconcile-btn').click();

    // 03: 2-Pane Side-by-Side Split Ledger (Dark Theme)
    await driver.setColorScheme('dark');
    await page.getByTestId('split-pane-btn').click();
    await driver.captureScreenshot({
      path: path.join(guideImgDir, '03-ledger-split-pane.png'),
    });
    await page.getByTestId('split-pane-btn').click();

    // 3. Scheduled Transactions & Amortized Loans
    await driver.setColorScheme('light');
    await driver.navigate('scheduled');
    await driver.captureScreenshot({
      path: path.join(tutImgDir, 't04-schedules-and-loans.png'),
    });

    // 4. Investments Portfolio
    await driver.navigate('investments');
    await driver.captureScreenshot({
      path: path.join(tutImgDir, 't05-investments-portfolio.png'),
    });

    // 5. Reports & Charts + PWA screenshot 02
    await driver.setColorScheme('dark');
    await driver.navigate('reports');
    const reportsShotPath = path.join(tutImgDir, 't06-reports-drilldown.png');
    await driver.captureScreenshot({ path: reportsShotPath });
    fs.copyFileSync(
      reportsShotPath,
      path.join(pwaShotDir, '02-investments-and-reports.png')
    );

    await context.close();
    console.log('Generated all Retina documentation and PWA manifest screenshots.');
  } finally {
    if (browser) {
      await browser.close();
    }
    server.kill('SIGTERM');
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
