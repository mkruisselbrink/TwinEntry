// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Runs Playwright E2E suites with Chromium V8 coverage enabled (`TE_E2E_COVERAGE=1`)
 * and generates a standalone E2E coverage report under `coverage/e2e/`.
 */

import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import MCR from 'monocart-coverage-reports';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const E2E_COV_DIR = resolve(REPO_ROOT, 'coverage', 'e2e');
const RAW_DIR = resolve(E2E_COV_DIR, '.raw');

function normalizeViteEntryUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  const pathname = decodeURIComponent(parsed.pathname);
  if (pathname.startsWith('/@fs/')) {
    const absPath = pathname.slice('/@fs'.length);
    const rel = relative(REPO_ROOT, absPath).replaceAll('\\', '/');
    if (rel.startsWith('..') || rel.includes('node_modules')) return null;
    return `file://${absPath}`;
  }
  if (pathname.startsWith('/src/')) {
    const absPath = resolve(REPO_ROOT, 'app', pathname.slice(1));
    return `file://${absPath}`;
  }
  return null;
}

function workspaceKeyForRel(rel) {
  const parts = rel.split('/');
  if (parts[0] === 'packages' && parts.length >= 2) {
    return `${parts[0]}/${parts[1]}`;
  }
  if (parts[0] === 'app') return 'app';
  return parts[0] || 'other';
}

async function main() {
  if (existsSync(RAW_DIR)) {
    rmSync(RAW_DIR, { recursive: true, force: true });
  }

  const run = spawnSync('npm', ['run', 'test:e2e'], {
    cwd: REPO_ROOT,
    stdio: 'inherit',
    env: {
      ...process.env,
      TE_E2E_COVERAGE: '1',
      TE_E2E_PORT: process.env.TE_E2E_PORT || '5179',
    },
  });

  if (run.status !== 0) {
    process.exit(run.status ?? 1);
  }

  if (!existsSync(RAW_DIR)) {
    console.error('No raw E2E coverage files were written to coverage/e2e/.raw');
    process.exit(1);
  }

  const mcr = MCR({
    name: 'TwinEntry E2E Coverage',
    outputDir: E2E_COV_DIR,
    reports: ['v8', 'json', 'json-summary', 'lcovonly'],
    cleanCache: true,
    sourceFilter: (sourcePath) => {
      const norm = sourcePath.replaceAll('\\', '/');
      if (norm.includes('node_modules')) return false;
      if (norm.endsWith('.test.ts') || norm.endsWith('.d.ts')) return false;
      return true;
    },
    sourcePath: (filePath, info) => {
      const norm = filePath.replaceAll('\\', '/');
      const rootNorm = REPO_ROOT.replaceAll('\\', '/') + '/';
      if (norm.startsWith(rootNorm)) return norm.slice(rootNorm.length);
      const idxApp = norm.indexOf('app/');
      if (idxApp >= 0) return norm.slice(idxApp);
      const idxPkgs = norm.indexOf('packages/');
      if (idxPkgs >= 0) return norm.slice(idxPkgs);
      if (info?.distFile) {
        const distNorm = info.distFile.replaceAll('\\', '/');
        const distApp = distNorm.indexOf('app/');
        if (distApp >= 0) return distNorm.slice(distApp);
        const distPkgs = distNorm.indexOf('packages/');
        if (distPkgs >= 0) return distNorm.slice(distPkgs);
      }
      return norm;
    },
  });

  const rawFiles = readdirSync(RAW_DIR).filter((f) => f.endsWith('.json'));
  for (const file of rawFiles) {
    const dump = JSON.parse(readFileSync(resolve(RAW_DIR, file), 'utf8'));
    const normalizedEntries = [];
    for (const entry of dump.entries) {
      const normUrl = normalizeViteEntryUrl(entry.url);
      if (!normUrl) continue;
      normalizedEntries.push({ ...entry, url: normUrl });
    }
    if (normalizedEntries.length > 0) {
      await mcr.add(normalizedEntries);
    }
  }

  await mcr.generate();
  rmSync(RAW_DIR, { recursive: true, force: true });

  const summaryPath = resolve(E2E_COV_DIR, 'coverage-summary.json');
  if (existsSync(summaryPath)) {
    const data = JSON.parse(readFileSync(summaryPath, 'utf8'));
    const groups = {};
    for (const [file, m] of Object.entries(data)) {
      if (file === 'total') continue;
      const rel = file
        .replaceAll('\\', '/')
        .replace(REPO_ROOT.replaceAll('\\', '/') + '/', '');
      const key = workspaceKeyForRel(rel);
      const g =
        groups[key] ??
        (groups[key] = { stmts: [0, 0], branches: [0, 0], funcs: [0, 0], lines: [0, 0] });
      g.stmts[0] += m.statements.covered;
      g.stmts[1] += m.statements.total;
      g.branches[0] += m.branches.covered;
      g.branches[1] += m.branches.total;
      g.funcs[0] += m.functions.covered;
      g.funcs[1] += m.functions.total;
      g.lines[0] += m.lines.covered;
      g.lines[1] += m.lines.total;
    }
    const pct = ([c, t]) => (t === 0 ? '100.0%' : `${((c / t) * 100).toFixed(1)}%`);
    console.log('\n=== Playwright E2E Coverage Summary (coverage/e2e/index.html) ===');
    for (const [k, g] of Object.entries(groups).sort()) {
      console.log(
        k.padEnd(20),
        'Stmts:',
        pct(g.stmts).padStart(6),
        'Branch:',
        pct(g.branches).padStart(6),
        'Funcs:',
        pct(g.funcs).padStart(6),
        'Lines:',
        pct(g.lines).padStart(6),
        `(${g.lines[0]}/${g.lines[1]})`
      );
    }
    const t = data.total;
    console.log(
      'TOTAL'.padEnd(20),
      'Stmts:',
      `${t.statements.pct}%`.padStart(6),
      'Branch:',
      `${t.branches.pct}%`.padStart(6),
      'Funcs:',
      `${t.functions.pct}%`.padStart(6),
      'Lines:',
      `${t.lines.pct}%`.padStart(6),
      `(${t.lines.covered}/${t.lines.total})`
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
