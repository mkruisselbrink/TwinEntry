// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Shared Playwright test fixture collecting Chromium V8 JS coverage into
 * `coverage/e2e/.raw/` whenever `TE_E2E_COVERAGE=1` is set.
 */

import fs from 'node:fs';
import path from 'node:path';
import { test as base, expect } from '@playwright/test';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const RAW_DIR = path.join(REPO_ROOT, 'coverage', 'e2e', '.raw');

export const test = base.extend({
  page: async ({ page }, use, testInfo) => {
    const collect = process.env.TE_E2E_COVERAGE === '1';
    if (collect) {
      await page.coverage.startJSCoverage({
        resetOnNavigation: false,
      });
    }
    await use(page);
    if (collect) {
      const entries = await page.coverage.stopJSCoverage();
      fs.mkdirSync(RAW_DIR, { recursive: true });
      const safeName = `${testInfo.workerIndex}-${Date.now()}-${testInfo.title
        .replace(/[^a-z0-9]+/gi, '-')
        .slice(0, 60)}.json`;
      fs.writeFileSync(
        path.join(RAW_DIR, safeName),
        JSON.stringify({ entries }),
        'utf8'
      );
    }
  },
});

export { expect };
