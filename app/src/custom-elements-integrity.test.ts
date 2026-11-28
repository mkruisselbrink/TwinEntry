// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function walkTsFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const abs = path.join(dir, entry);
    const st = statSync(abs);
    if (st.isDirectory()) {
      walkTsFiles(abs, out);
    } else if (entry.endsWith('.ts') && !entry.endsWith('.test.ts') && !entry.endsWith('.d.ts')) {
      out.push(abs);
    }
  }
  return out;
}

describe('custom element template tag integrity', () => {
  it('verifies every <te-*> tag used in Lit templates is registered with @customElement', () => {
    const sourceDirs = [
      path.join(REPO_ROOT, 'packages/ui/src'),
      path.join(REPO_ROOT, 'packages/charts/src'),
      path.join(REPO_ROOT, 'app/src'),
    ];
    const files = sourceDirs.flatMap((dir) => walkTsFiles(dir));

    const definedTags = new Set<string>();
    const defRegex = /(?:@customElement|customElements\.define)\(\s*['"](te-[a-z0-9-]+)['"]/g;
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      for (const m of text.matchAll(defRegex)) {
        definedTags.add(m[1]);
      }
    }

    const unregistered: string[] = [];
    // Match `<te-foo` inside template strings (not comments/JSDoc) by scanning html`...` blocks
    const tagRegex = /<(te-[a-z0-9-]+)(?=[\s>/])/g;
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      // Strip block comments and line comments so JSDoc mentions don't cause false positives
      const stripped = text
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '');
      const rel = path.relative(REPO_ROOT, file);
      for (const m of stripped.matchAll(tagRegex)) {
        const tag = m[1];
        if (!definedTags.has(tag)) {
          unregistered.push(`${rel}: <${tag}>`);
        }
      }
    }

    expect(definedTags.size).toBeGreaterThan(10);
    expect(unregistered).toEqual([]);
  });
});
