// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Shared Playwright test fixture collecting Chromium V8 JS coverage into
 * `coverage/e2e/.raw/` whenever `TE_E2E_COVERAGE=1` is set.
 */

import path from 'node:path';
import { createE2eCoverageFixture, expect } from 'stagebus/doc-tools/e2e-coverage-fixture';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const RAW_DIR = path.join(REPO_ROOT, 'coverage', 'e2e', '.raw');

export const test = createE2eCoverageFixture({
  envVar: 'TE_E2E_COVERAGE',
  rawDir: RAW_DIR,
  appName: 'twin-entry',
});

export { expect };
