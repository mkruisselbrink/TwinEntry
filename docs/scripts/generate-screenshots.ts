// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Deterministic Retina (`2x DPR`, `1440×900` + semantic `[data-doc-region]` crops and
 * Top-Layer callouts) documentation & PWA manifest screenshot generator:
 *   npm run docs:screenshots
 *   npm run docs:screenshots -- --only t02-inline-split-editor
 */

import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Browser } from '@playwright/test';
import { TwinEntryPageDriver } from '../../app/tests/e2e/te-page-driver.ts';
import { executeScreenshotSpec, REGISTERED_SETUP_IDS } from './screenshot-runner.ts';
import { parseAllMarkdownScreenshotSpecs, type MarkdownScreenshotSpec } from './screenshot-spec.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../..');
const PREVIEW_PORT = Number(process.env.TE_SCREENSHOT_PORT || 5375);

function parseOnlyFilter(argv: readonly string[]): string[] | null {
  const idx = argv.indexOf('--only');
  if (idx === -1) return null;
  const raw = argv[idx + 1];
  if (!raw || raw.startsWith('--')) {
    throw new Error('Expected comma-separated screenshot ID(s) or prefix after --only');
  }
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function selectActiveSpecs(
  allSpecs: readonly MarkdownScreenshotSpec[],
  filters: readonly string[] | null,
): readonly MarkdownScreenshotSpec[] {
  if (!filters || filters.length === 0) return allSpecs;
  const matched = allSpecs.filter((spec) =>
    filters.some((f) => spec.id === f || spec.id.includes(f)),
  );
  if (matched.length === 0) {
    throw new Error(`No Markdown <!-- screenshot --> specs matched --only "${filters.join(',')}"`);
  }
  return matched;
}

function startPreviewServer(port: number): Promise<ChildProcess> {
  const viteBin = path.join(REPO_ROOT, 'node_modules/.bin/vite');
  const proc = spawn(
    process.execPath,
    [viteBin, 'preview', '--port', String(port), '--strictPort'],
    {
      cwd: path.join(REPO_ROOT, 'app'),
      stdio: ['ignore', 'pipe', 'pipe'],
    },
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
  const onlyFilters = parseOnlyFilter(process.argv.slice(2));
  const allSpecs = parseAllMarkdownScreenshotSpecs(REPO_ROOT);
  for (const spec of allSpecs) {
    if (spec.setup && !REGISTERED_SETUP_IDS.has(spec.setup)) {
      throw new Error(`Screenshot "${spec.id}" references unknown setup "${spec.setup}"`);
    }
  }

  const activeSpecs = selectActiveSpecs(allSpecs, onlyFilters);
  const guideImgDir = path.join(REPO_ROOT, 'app/docs/images');
  const tutImgDir = path.join(REPO_ROOT, 'docs/tutorials/images');
  const pwaShotDir = path.join(REPO_ROOT, 'app/public/screenshots');

  if (!onlyFilters) {
    resetDirPngs(guideImgDir);
    resetDirPngs(tutImgDir);
    resetDirPngs(pwaShotDir);
  } else {
    fs.mkdirSync(pwaShotDir, { recursive: true });
  }

  console.log(
    `Starting Vite preview server on port ${PREVIEW_PORT} (${activeSpecs.length}/${allSpecs.length} screenshots)...`,
  );
  const server = await startPreviewServer(PREVIEW_PORT);
  const baseUrl = `http://localhost:${PREVIEW_PORT}`;

  let browser: Browser | undefined;
  try {
    browser = await chromium.launch({ headless: true });
    for (const spec of activeSpecs) {
      const context = await browser.newContext({
        viewport: { width: spec.viewport.width, height: spec.viewport.height },
        deviceScaleFactor: 2,
        hasTouch: spec.viewport.touch,
        isMobile: spec.viewport.touch && spec.viewport.width < 680,
        colorScheme: spec.theme,
      });
      await context.addInitScript((theme: string) => {
        try {
          window.localStorage.setItem('te:color-scheme', theme);
        } catch {
          // Ignore storage restrictions
        }
      }, spec.theme);
      const page = await context.newPage();
      const driver = new TwinEntryPageDriver(page);

      console.log(`  Capturing ${spec.id} -> ${path.relative(REPO_ROOT, spec.outputAbsPath)}`);
      const pwaOut = spec.pwaCopy ? path.join(pwaShotDir, spec.pwaCopy) : undefined;
      await executeScreenshotSpec(page, driver, baseUrl, spec, pwaOut);
      await context.close();
    }
    console.log(`Generated ${activeSpecs.length} Retina documentation screenshot(s).`);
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
