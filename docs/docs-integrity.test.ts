// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Automated documentation & Markdown integrity suite (`npm test`).
 *
 * Verifies:
 * 1. Every relative link and image path across all repository Markdown files resolves on disk.
 * 2. Every `#heading` anchor fragment matches an actual GitHub-slugified heading in its target `.md` file.
 * 3. Every documentation `.png` file has a valid PNG `IHDR` header and is referenced (zero orphaned images).
 * 4. GitHub-safe GFM table pipes, Mermaid blocks, balanced backticks/math, and alert headers.
 */

import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ALL_REGISTERED_SCENE_IDS } from './scripts/scene-handlers.ts';
import { parseAllMarkdownScreenshotSpecs } from './scripts/screenshot-spec.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');

function collectFiles(dir: string, ext: string, ignoreDirs: ReadonlySet<string>): string[] {
  const results: string[] = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ignoreDirs.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFiles(full, ext, ignoreDirs));
    } else if (entry.isFile() && entry.name.endsWith(ext)) {
      results.push(full);
    }
  }
  return results.sort();
}

function stripCodeBlocksAndSpans(markdown: string): string {
  const withoutFenced = markdown.replace(
    /^(?:`{3,}|~{3,})[^\n]*\n[\s\S]*?^(?:`{3,}|~{3,})\s*$/gm,
    '',
  );
  return withoutFenced.replace(/`[^`\n]+`/g, '');
}

function githubSlugifyHeading(rawHeading: string): string {
  const plain = rawHeading
    .trim()
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[`*_~]/g, '')
    .toLowerCase();
  return plain
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replace(/ /g, '-');
}

function extractHeadingSlugs(mdPath: string, cache: Map<string, Set<string>>): Set<string> {
  const existing = cache.get(mdPath);
  if (existing) return existing;

  const slugs = new Set<string>();
  const counts = new Map<string, number>();
  const text = fs.readFileSync(mdPath, 'utf8');
  const withoutFences = text.replace(/^(?:`{3,}|~{3,})[^\n]*\n[\s\S]*?^(?:`{3,}|~{3,})\s*$/gm, '');

  for (const line of withoutFences.split('\n')) {
    const match = /^(#{1,6})\s+(.+?)\s*#*$/.exec(line);
    if (!match) continue;
    const base = githubSlugifyHeading(match[2]);
    if (!base) continue;
    const seen = counts.get(base) ?? 0;
    counts.set(base, seen + 1);
    slugs.add(seen === 0 ? base : `${base}-${seen}`);
  }

  cache.set(mdPath, slugs);
  return slugs;
}

interface ParsedMarkdownLink {
  readonly sourceFile: string;
  readonly rawTarget: string;
  readonly isImage: boolean;
}

function extractMarkdownLinks(mdFile: string): ParsedMarkdownLink[] {
  const raw = fs.readFileSync(mdFile, 'utf8');
  const cleaned = stripCodeBlocksAndSpans(raw);
  const links: ParsedMarkdownLink[] = [];
  const linkRegex = /(!?)\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  let m: RegExpExecArray | null;
  while ((m = linkRegex.exec(cleaned)) !== null) {
    links.push({
      sourceFile: mdFile,
      rawTarget: m[2].trim(),
      isImage: m[1] === '!',
    });
  }
  return links;
}

const IGNORE_DIRS = new Set([
  'node_modules',
  'dist',
  '.git',
  'test-results',
  'playwright-report',
  '.vite',
]);

describe('Documentation, Relative Links, Heading Anchors & Screenshot Integrity', () => {
  const allMarkdownFiles = collectFiles(REPO_ROOT, '.md', IGNORE_DIRS);
  const docRoots = [path.join(REPO_ROOT, 'docs'), path.join(REPO_ROOT, 'app/docs')];
  const IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg'] as const;

  it('resolves every relative Markdown link, image embed, and #heading anchor across the monorepo', () => {
    expect(allMarkdownFiles.length).toBeGreaterThanOrEqual(8);
    const headingCache = new Map<string, Set<string>>();
    const broken: string[] = [];

    for (const mdFile of allMarkdownFiles) {
      const relSource = path.relative(REPO_ROOT, mdFile);
      for (const link of extractMarkdownLinks(mdFile)) {
        const { rawTarget } = link;
        if (
          rawTarget.startsWith('http://') ||
          rawTarget.startsWith('https://') ||
          rawTarget.startsWith('mailto:') ||
          rawTarget.startsWith('file://') ||
          rawTarget.startsWith('conversation://')
        ) {
          continue;
        }

        const hashIdx = rawTarget.indexOf('#');
        const pathPart = hashIdx >= 0 ? rawTarget.slice(0, hashIdx) : rawTarget;
        const fragment = hashIdx >= 0 ? decodeURIComponent(rawTarget.slice(hashIdx + 1)) : '';

        const resolvedFile =
          pathPart.length === 0 ? mdFile : path.resolve(path.dirname(mdFile), pathPart);

        if (!fs.existsSync(resolvedFile)) {
          broken.push(`${relSource} -> missing target "${rawTarget}"`);
          continue;
        }
        const stat = fs.statSync(resolvedFile);
        if (link.isImage && !stat.isFile()) {
          broken.push(`${relSource} -> image target is not a file "${rawTarget}"`);
          continue;
        }

        if (fragment.length > 0 && stat.isFile() && resolvedFile.endsWith('.md')) {
          const slugs = extractHeadingSlugs(resolvedFile, headingCache);
          if (!slugs.has(fragment.toLowerCase())) {
            broken.push(
              `${relSource} -> missing #${fragment} in ${path.relative(REPO_ROOT, resolvedFile)}`,
            );
          }
        }
      }
    }

    expect(broken).toEqual([]);
  });

  it('validates PNG headers/dimensions and ensures zero orphaned documentation images', () => {
    const isImagePath = (p: string) =>
      IMAGE_EXTENSIONS.some((ext) => p.toLowerCase().endsWith(ext));

    const referencedImages = new Set<string>();
    for (const mdFile of allMarkdownFiles) {
      for (const link of extractMarkdownLinks(mdFile)) {
        const cleanTarget = link.rawTarget.split('#')[0];
        if (!isImagePath(cleanTarget)) continue;
        if (/^[a-z]+:\/\//i.test(cleanTarget)) continue;
        referencedImages.add(path.resolve(path.dirname(mdFile), cleanTarget));
      }
    }

    const docImages = docRoots.flatMap((root) =>
      IMAGE_EXTENSIONS.flatMap((ext) => collectFiles(root, ext, IGNORE_DIRS)),
    );

    const issues: string[] = [];
    const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

    for (const imgPath of docImages) {
      const relImg = path.relative(REPO_ROOT, imgPath);
      if (imgPath.toLowerCase().endsWith('.png')) {
        const buf = fs.readFileSync(imgPath);
        if (buf.length < 24 || !buf.subarray(0, 8).equals(PNG_SIGNATURE)) {
          issues.push(`${relImg}: invalid PNG signature`);
          continue;
        }
        const width = buf.readUInt32BE(16);
        const height = buf.readUInt32BE(20);
        if (width < 200 || height < 120) {
          issues.push(`${relImg}: implausibly small PNG (${width}x${height})`);
        }
      }
      if (!referencedImages.has(imgPath)) {
        issues.push(`${relImg}: orphaned image (not referenced in any .md file)`);
      }
    }

    expect(issues).toEqual([]);
  });

  it('keeps runtime third-party dependencies strictly limited to lit', () => {
    const pkgFiles = [
      path.join(REPO_ROOT, 'package.json'),
      ...collectFiles(path.join(REPO_ROOT, 'packages'), 'package.json', IGNORE_DIRS),
      path.join(REPO_ROOT, 'app/package.json'),
    ];

    const disallowed: string[] = [];
    for (const pf of pkgFiles) {
      const parsed = JSON.parse(fs.readFileSync(pf, 'utf8')) as {
        dependencies?: Record<string, string>;
      };
      for (const dep of Object.keys(parsed.dependencies ?? {})) {
        if (dep !== 'lit' && !dep.startsWith('@twinentry/')) {
          disallowed.push(`${path.relative(REPO_ROOT, pf)} -> unexpected dependency "${dep}"`);
        }
      }
    }
    expect(disallowed).toEqual([]);
  });

  it('enforces GitHub-safe GFM table pipes, Mermaid blocks, balanced backticks/math, and alert headers', () => {
    const syntaxIssues: string[] = [];

    for (const mdFile of allMarkdownFiles) {
      const relSource = path.relative(REPO_ROOT, mdFile);
      const lines = fs.readFileSync(mdFile, 'utf8').split('\n');
      let inFence = false;
      let fenceLang = '';
      let expectedTableCols = -1;

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const lineNo = i + 1;
        const fenceMatch = /^(?:`{3,}|~{3,})(.*)$/.exec(line.trim());

        if (fenceMatch) {
          if (!inFence) {
            inFence = true;
            fenceLang = fenceMatch[1].trim();
          } else {
            inFence = false;
            fenceLang = '';
          }
          expectedTableCols = -1;
          continue;
        }

        if (inFence) {
          if (fenceLang === 'mermaid') {
            if (line.includes('\\"')) {
              syntaxIssues.push(
                `${relSource}:${lineNo}: Mermaid block contains backslash-escaped quote`,
              );
            }
            if (line.includes('\\n')) {
              syntaxIssues.push(
                `${relSource}:${lineNo}: Mermaid block contains literal \\n in label`,
              );
            }
            if (/<\s*br\s*\/?\s*>/i.test(line)) {
              syntaxIssues.push(
                `${relSource}:${lineNo}: Mermaid block contains HTML <br> tag in label`,
              );
            }
          }
          continue;
        }

        const alertMatch = /^>\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](.*)$/.exec(line);
        if (alertMatch && alertMatch[2].trim().length > 0) {
          syntaxIssues.push(
            `${relSource}:${lineNo}: GitHub alert [!] must be followed by a newline`,
          );
        }

        const trimmed = line.trim();
        if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
          const cols = trimmed.replace(/\\\|/g, '').split('|').length - 2;
          if (expectedTableCols === -1) {
            expectedTableCols = cols;
          } else if (cols !== expectedTableCols) {
            syntaxIssues.push(
              `${relSource}:${lineNo}: GFM table column mismatch (expected ${expectedTableCols}, got ${cols})`,
            );
          }
        } else {
          expectedTableCols = -1;
        }

        const backtickCount = (line.match(/`/g) ?? []).length;
        if (backtickCount % 2 !== 0) {
          syntaxIssues.push(`${relSource}:${lineNo}: unbalanced inline backticks`);
        }

        const withoutCode = line.replace(/`[^`]*`/g, '').replace(/\\\$/g, '');
        const dollarCount = (withoutCode.match(/\$/g) ?? []).length;
        if (dollarCount % 2 !== 0) {
          syntaxIssues.push(`${relSource}:${lineNo}: unbalanced '$' inline math delimiters`);
        }
      }

      if (inFence) {
        syntaxIssues.push(`${relSource}: unclosed fenced code block at EOF`);
      }
    }

    expect(syntaxIssues).toEqual([]);
  });

  it('validates 1-to-1 bijection between Markdown <!-- screenshot --> specs and registered scenes', () => {
    const specs = parseAllMarkdownScreenshotSpecs(REPO_ROOT);
    expect(specs.length).toBeGreaterThanOrEqual(10);
    const specScenes = new Set(specs.map((s) => s.scene));
    expect(Array.from(specScenes).sort()).toEqual(Array.from(ALL_REGISTERED_SCENE_IDS).sort());
  });

  it('validates PWA manifest screenshots[] paths and PNG dimensions', () => {
    const manifestPath = path.join(REPO_ROOT, 'app/public/manifest.webmanifest');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
      screenshots?: ReadonlyArray<{ src: string; sizes?: string; type?: string }>;
    };
    const shots = manifest.screenshots ?? [];
    expect(shots.length).toBeGreaterThan(0);
    for (const shot of shots) {
      const rel = shot.src.replace(/^\/+/, '');
      const abs = path.join(REPO_ROOT, 'app/public', rel);
      expect(fs.existsSync(abs), `Missing manifest screenshot ${abs}`).toBe(true);
      const buf = fs.readFileSync(abs);
      const width = buf.readUInt32BE(16);
      const height = buf.readUInt32BE(20);
      expect(width).toBeGreaterThanOrEqual(800);
      expect(height).toBeGreaterThanOrEqual(600);
    }
  });
});
