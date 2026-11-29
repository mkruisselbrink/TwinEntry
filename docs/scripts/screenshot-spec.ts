// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Parses and validates `<!-- screenshot ... -->` YAML metadata blocks embedded
 * directly above `![alt](relPath)` images in `app/docs/` and `docs/tutorials/`.
 */

import fs from 'node:fs';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';

export interface MarkdownScreenshotSpec {
  readonly scene: string;
  readonly theme: 'light' | 'dark';
  readonly region?: string;
  readonly padding?: number;
  readonly pwaCopy?: string;
  readonly imageRelPath: string;
  readonly outputAbsPath: string;
  readonly sourceMarkdownPath: string;
}

function collectMarkdownFiles(dir: string): string[] {
  const out: string[] = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectMarkdownFiles(full));
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      out.push(full);
    }
  }
  return out.sort();
}

const ALLOWED_SPEC_KEYS = new Set(['scene', 'theme', 'region', 'padding', 'pwaCopy']);

export function parseAllMarkdownScreenshotSpecs(repoRoot: string): MarkdownScreenshotSpec[] {
  const mdFiles = [
    ...collectMarkdownFiles(path.join(repoRoot, 'app/docs')),
    ...collectMarkdownFiles(path.join(repoRoot, 'docs/tutorials')),
  ];

  const specs: MarkdownScreenshotSpec[] = [];
  const seenOutputs = new Set<string>();
  const specBlockRegex = /<!--\s*screenshot\r?\n([\s\S]*?)-->\s*\r?\n!\[[^\]]*\]\(([^)\s]+)\)/g;

  for (const mdPath of mdFiles) {
    const raw = fs.readFileSync(mdPath, 'utf8');
    const relMd = path.relative(repoRoot, mdPath);
    let match: RegExpExecArray | null;
    while ((match = specBlockRegex.exec(raw)) !== null) {
      const yamlBody = match[1];
      const imageRelPath = match[2].trim();
      const parsed = parseYaml(yamlBody) as Record<string, unknown> | null;
      if (!parsed || typeof parsed !== 'object') {
        throw new Error(`${relMd}: invalid YAML in <!-- screenshot --> block`);
      }
      for (const key of Object.keys(parsed)) {
        if (!ALLOWED_SPEC_KEYS.has(key)) {
          throw new Error(`${relMd}: unknown key "${key}" in <!-- screenshot --> block`);
        }
      }
      const scene = typeof parsed.scene === 'string' ? parsed.scene.trim() : '';
      if (!scene) {
        throw new Error(`${relMd}: <!-- screenshot --> block is missing "scene"`);
      }
      const themeRaw = parsed.theme === undefined ? 'light' : String(parsed.theme);
      if (themeRaw !== 'light' && themeRaw !== 'dark') {
        throw new Error(`${relMd} (${scene}): theme must be "light" or "dark"`);
      }
      const region =
        typeof parsed.region === 'string' && parsed.region.trim()
          ? parsed.region.trim()
          : undefined;
      const padding =
        typeof parsed.padding === 'number' && Number.isFinite(parsed.padding)
          ? parsed.padding
          : undefined;
      const pwaCopy =
        typeof parsed.pwaCopy === 'string' && parsed.pwaCopy.trim()
          ? parsed.pwaCopy.trim()
          : undefined;

      const outputAbsPath = path.resolve(path.dirname(mdPath), imageRelPath);
      if (seenOutputs.has(outputAbsPath)) {
        throw new Error(`${relMd} (${scene}): duplicate screenshot output path "${imageRelPath}"`);
      }
      seenOutputs.add(outputAbsPath);

      specs.push({
        scene,
        theme: themeRaw,
        region,
        padding,
        pwaCopy,
        imageRelPath,
        outputAbsPath,
        sourceMarkdownPath: mdPath,
      });
    }
  }

  return specs;
}
