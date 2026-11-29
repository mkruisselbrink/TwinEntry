// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Deterministic Retina (`2x DPR`, `1440×900` + semantic `[data-doc-region]` bounding-box crops)
 * documentation and PWA manifest screenshot generator (`npm run docs:screenshots`).
 *
 * Driven directly by `<!-- screenshot ... -->` YAML metadata blocks embedded in Markdown
 * files across `app/docs/` and `docs/tutorials/`, enforcing a strict 1-to-1 bijection
 * between Markdown specs and registered Playwright scene handlers.
 */

import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Browser } from '@playwright/test';
import { TwinEntryPageDriver } from '../../app/tests/e2e/te-page-driver.ts';
import { ALL_REGISTERED_SCENE_IDS, SCENE_HANDLERS } from './scene-handlers.ts';
import { parseAllMarkdownScreenshotSpecs } from './screenshot-spec.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../..');
const PREVIEW_PORT = Number(process.env.TE_SCREENSHOT_PORT || 5375);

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
  const specs = parseAllMarkdownScreenshotSpecs(REPO_ROOT);
  const specScenes = new Set(specs.map((s) => s.scene));

  for (const s of specScenes) {
    if (!ALL_REGISTERED_SCENE_IDS.has(s)) {
      throw new Error(`Unknown scene "${s}" in Markdown <!-- screenshot --> spec`);
    }
  }
  for (const reg of ALL_REGISTERED_SCENE_IDS) {
    if (!specScenes.has(reg)) {
      throw new Error(`Registered scene "${reg}" has no Markdown <!-- screenshot --> spec`);
    }
  }

  const guideImgDir = path.join(REPO_ROOT, 'app/docs/images');
  const tutImgDir = path.join(REPO_ROOT, 'docs/tutorials/images');
  const pwaShotDir = path.join(REPO_ROOT, 'app/public/screenshots');

  resetDirPngs(guideImgDir);
  resetDirPngs(tutImgDir);
  resetDirPngs(pwaShotDir);

  console.log(`Starting Vite preview server on port ${PREVIEW_PORT} (${specs.length} scenes)...`);
  const server = await startPreviewServer(PREVIEW_PORT);
  const baseUrl = `http://localhost:${PREVIEW_PORT}`;

  let browser: Browser | undefined;
  try {
    browser = await chromium.launch({ headless: true });
    for (const spec of specs) {
      const context = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: 2,
        colorScheme: spec.theme,
      });
      await context.addInitScript((theme: string) => {
        try {
          window.localStorage.setItem('twin-entry:color-scheme', theme);
        } catch {
          // Ignore storage restrictions
        }
      }, spec.theme);
      const page = await context.newPage();
      const driver = new TwinEntryPageDriver(page);
      fs.mkdirSync(path.dirname(spec.outputAbsPath), { recursive: true });

      const handler = SCENE_HANDLERS[spec.scene];
      console.log(`  Capturing ${spec.scene} -> ${path.relative(REPO_ROOT, spec.outputAbsPath)}`);
      await handler(page, driver, baseUrl, spec);

      if (spec.pwaCopy) {
        fs.copyFileSync(spec.outputAbsPath, path.join(pwaShotDir, spec.pwaCopy));
      }
      await context.close();
    }
    console.log(`Generated ${specs.length} Retina documentation and PWA screenshots.`);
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
