// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Runs both Vitest unit coverage (`coverage/unit/`) and Playwright E2E coverage
 * (`coverage/e2e/`), merges them into `coverage/combined/`, and generates a
 * unified side-by-side dashboard at `coverage/index.html` showing Unit, E2E,
 * and Combined (Unit + E2E) coverage per workspace.
 */

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import istanbulCoverage from 'istanbul-lib-coverage';
import istanbulReport from 'istanbul-lib-report';
import istanbulReports from 'istanbul-reports';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const COV_DIR = resolve(REPO_ROOT, 'coverage');
const UNIT_DIR = resolve(COV_DIR, 'unit');
const E2E_DIR = resolve(COV_DIR, 'e2e');
const COMBINED_DIR = resolve(COV_DIR, 'combined');

function runNpm(args) {
  const res = spawnSync('npm', args, {
    cwd: REPO_ROOT,
    stdio: 'inherit',
  });
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

function loadNormalizedIstanbulJson(jsonPath) {
  const raw = JSON.parse(readFileSync(jsonPath, 'utf8'));
  const normalized = {};
  for (const [key, entry] of Object.entries(raw)) {
    const absPath = isAbsolute(key) ? resolve(key) : resolve(REPO_ROOT, key);
    if (!existsSync(absPath)) continue;
    normalized[absPath] = { ...entry, path: absPath };
  }
  return normalized;
}

function workspaceKeyForRel(rel) {
  const parts = rel.split('/');
  if (parts[0] === 'packages' && parts.length >= 2) {
    return `${parts[0]}/${parts[1]}`;
  }
  if (parts[0] === 'app') return 'app';
  return parts[0] || 'other';
}

function groupSummaryByWorkspace(summaryJsonPath) {
  const groups = new Map();
  let total = { cov: 0, tot: 0, pct: 0 };
  if (!existsSync(summaryJsonPath)) return { groups, total };
  const data = JSON.parse(readFileSync(summaryJsonPath, 'utf8'));
  const rootPrefix = REPO_ROOT.replaceAll('\\', '/') + '/';
  for (const [file, m] of Object.entries(data)) {
    if (file === 'total') {
      total = { cov: m.lines.covered, tot: m.lines.total, pct: m.lines.pct };
      continue;
    }
    const rel = file.replaceAll('\\', '/').replace(rootPrefix, '');
    const key = workspaceKeyForRel(rel);
    const g = groups.get(key) ?? { cov: 0, tot: 0 };
    g.cov += m.lines.covered;
    g.tot += m.lines.total;
    groups.set(key, g);
  }
  return { groups, total };
}

function fmtPct(g) {
  if (!g || g.tot === 0) return '—';
  return `${((g.cov / g.tot) * 100).toFixed(1)}%`;
}

function pctClass(g) {
  if (!g || g.tot === 0) return 'na';
  const p = (g.cov / g.tot) * 100;
  if (p >= 80) return 'hi';
  if (p >= 50) return 'mid';
  return 'lo';
}

function writeOverviewHtml(workspaces, unit, e2e, combined) {
  const rows = workspaces
    .map((ws) => {
      const u = unit.groups.get(ws);
      const e = e2e.groups.get(ws);
      const c = combined.groups.get(ws);
      return `      <tr>
        <td class="ws">${ws}</td>
        <td class="num ${pctClass(u)}">${fmtPct(u)} <span class="sub">${u ? `${u.cov}/${u.tot}` : ''}</span></td>
        <td class="num ${pctClass(e)}">${fmtPct(e)} <span class="sub">${e ? `${e.cov}/${e.tot}` : ''}</span></td>
        <td class="num ${pctClass(c)}"><strong>${fmtPct(c)}</strong> <span class="sub">${c ? `${c.cov}/${c.tot}` : ''}</span></td>
      </tr>`;
    })
    .join('\n');

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>TwinEntry — Code Coverage Overview</title>
  <style>
    :root { color-scheme: dark; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
    body { margin: 0; padding: 28px 32px; background: #060911; color: #f8fafc; }
    h1 { margin: 0 0 6px; font-size: 20px; }
    p.sub { margin: 0 0 20px; color: #94a3b8; font-size: 13px; }
    .cards { display: flex; gap: 12px; flex-wrap: wrap; margin-bottom: 22px; }
    .card { flex: 1 1 200px; background: #0b1120; border: 1px solid #1e293b; border-radius: 8px; padding: 14px 16px; text-decoration: none; color: inherit; }
    .card:hover { border-color: #38bdf8; }
    .card-lbl { font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; color: #94a3b8; }
    .card-val { font-size: 26px; font-weight: 800; margin: 4px 0 2px; font-variant-numeric: tabular-nums; }
    .card-link { font-size: 12px; color: #38bdf8; }
    table { width: 100%; border-collapse: collapse; background: #0b1120; border: 1px solid #1e293b; border-radius: 8px; overflow: hidden; font-size: 13px; }
    th, td { padding: 9px 14px; border-bottom: 1px solid #1e293b; }
    th { text-align: right; font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; color: #94a3b8; background: #0f172a; }
    th:first-child, td.ws { text-align: left; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
    td.num { text-align: right; font-variant-numeric: tabular-nums; }
    .sub { color: #64748b; font-size: 11px; margin-left: 6px; }
    .hi { color: #34d399; }
    .mid { color: #fbbf24; }
    .lo { color: #f87171; }
    .na { color: #64748b; }
    tfoot td { background: #0f172a; font-weight: 700; border-bottom: 0; }
  </style>
</head>
<body>
  <h1>TwinEntry — Code Coverage Overview</h1>
  <p class="sub">Line coverage separated into Unit (Vitest), E2E (Playwright Chromium), and Combined (Unit + E2E merged).</p>
  <div class="cards">
    <a class="card" href="./unit/index.html">
      <div class="card-lbl">Unit (Vitest)</div>
      <div class="card-val">${unit.total.pct.toFixed(1)}%</div>
      <div class="card-link">${unit.total.cov} / ${unit.total.tot} lines · Open Unit Report ↗</div>
    </a>
    <a class="card" href="./e2e/index.html">
      <div class="card-lbl">E2E (Playwright)</div>
      <div class="card-val">${e2e.total.pct.toFixed(1)}%</div>
      <div class="card-link">${e2e.total.cov} / ${e2e.total.tot} lines · Open E2E Report ↗</div>
    </a>
    <a class="card" href="./combined/index.html">
      <div class="card-lbl">Combined (Unit + E2E)</div>
      <div class="card-val">${combined.total.pct.toFixed(1)}%</div>
      <div class="card-link">${combined.total.cov} / ${combined.total.tot} lines · Open Combined Report ↗</div>
    </a>
  </div>
  <table>
    <thead>
      <tr>
        <th>Workspace</th>
        <th>Unit (Vitest)</th>
        <th>E2E (Playwright)</th>
        <th>Combined (Unit + E2E)</th>
      </tr>
    </thead>
    <tbody>
${rows}
    </tbody>
    <tfoot>
      <tr>
        <td class="ws">TOTAL</td>
        <td class="num">${unit.total.pct.toFixed(1)}% <span class="sub">${unit.total.cov}/${unit.total.tot}</span></td>
        <td class="num">${e2e.total.pct.toFixed(1)}% <span class="sub">${e2e.total.cov}/${e2e.total.tot}</span></td>
        <td class="num">${combined.total.pct.toFixed(1)}% <span class="sub">${combined.total.cov}/${combined.total.tot}</span></td>
      </tr>
    </tfoot>
  </table>
</body>
</html>
`;
  writeFileSync(resolve(COV_DIR, 'index.html'), html, 'utf8');
}

function main() {
  runNpm(['run', 'test:coverage']);
  runNpm(['run', 'test:e2e:coverage']);

  const unitJsonPath = resolve(UNIT_DIR, 'coverage-final.json');
  const e2eJsonPath = resolve(E2E_DIR, 'coverage-final.json');
  const map = istanbulCoverage.createCoverageMap({});

  if (existsSync(unitJsonPath)) {
    map.merge(loadNormalizedIstanbulJson(unitJsonPath));
  }
  if (existsSync(e2eJsonPath)) {
    map.merge(loadNormalizedIstanbulJson(e2eJsonPath));
  }

  mkdirSync(COMBINED_DIR, { recursive: true });
  const context = istanbulReport.createContext({
    dir: COMBINED_DIR,
    defaultSummarizer: 'nested',
    coverageMap: map,
  });

  for (const name of ['html', 'json-summary', 'lcovonly']) {
    istanbulReports.create(name).execute(context);
  }

  const unitSummary = groupSummaryByWorkspace(resolve(UNIT_DIR, 'coverage-summary.json'));
  const e2eSummary = groupSummaryByWorkspace(resolve(E2E_DIR, 'coverage-summary.json'));
  const combinedSummary = groupSummaryByWorkspace(
    resolve(COMBINED_DIR, 'coverage-summary.json')
  );

  const workspaces = Array.from(
    new Set([
      ...unitSummary.groups.keys(),
      ...e2eSummary.groups.keys(),
      ...combinedSummary.groups.keys(),
    ])
  ).sort();

  writeOverviewHtml(workspaces, unitSummary, e2eSummary, combinedSummary);

  console.log('\n=== TwinEntry Coverage Overview (coverage/index.html) ===');
  console.log(
    'Workspace'.padEnd(20),
    'Unit'.padStart(8),
    'E2E'.padStart(8),
    'Combined'.padStart(10)
  );
  console.log('-'.repeat(50));
  for (const ws of workspaces) {
    console.log(
      ws.padEnd(20),
      fmtPct(unitSummary.groups.get(ws)).padStart(8),
      fmtPct(e2eSummary.groups.get(ws)).padStart(8),
      fmtPct(combinedSummary.groups.get(ws)).padStart(10)
    );
  }
  console.log('-'.repeat(50));
  console.log(
    'TOTAL'.padEnd(20),
    `${unitSummary.total.pct.toFixed(1)}%`.padStart(8),
    `${e2eSummary.total.pct.toFixed(1)}%`.padStart(8),
    `${combinedSummary.total.pct.toFixed(1)}%`.padStart(10)
  );
}

main();
