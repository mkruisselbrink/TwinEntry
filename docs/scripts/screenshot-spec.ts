// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Parses and validates declarative `<!-- screenshot ... -->` YAML metadata blocks
 * embedded above `![alt](relPath)` images in `app/docs/` and `docs/tutorials/`.
 */

import fs from 'node:fs';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';

export type ScreenshotBookMode = 'demo' | 'welcome' | 'blank';

export type ScreenshotViewId =
  | 'home'
  | 'ledgers'
  | 'accounts'
  | 'institutions'
  | 'scheduled'
  | 'categories'
  | 'payees'
  | 'tags'
  | 'investments'
  | 'prices'
  | 'budgets'
  | 'reports';

export type AnnotationTone = 'accent' | 'ok' | 'warn' | 'danger';
export type AnnotationPlacement = 'top' | 'bottom' | 'left' | 'right';

export type ScreenshotPadding =
  | number
  | {
      readonly top?: number;
      readonly right?: number;
      readonly bottom?: number;
      readonly left?: number;
    };

export interface ScreenshotViewportSpec {
  readonly width: number;
  readonly height: number;
  readonly touch: boolean;
}

export type ScreenshotStepSpec =
  | { readonly kind: 'click'; readonly testid: string; readonly nth?: number }
  | {
      readonly kind: 'fill';
      readonly testid: string;
      readonly value: string;
      readonly nth?: number;
    }
  | { readonly kind: 'select'; readonly testid: string; readonly value: string }
  | {
      readonly kind: 'pickAccount';
      readonly testid: string;
      readonly account: string;
      readonly filter?: string;
    }
  | { readonly kind: 'press'; readonly key: string };

export interface ScreenshotAnnotationSpec {
  readonly badge?: number | string;
  readonly testid?: string;
  readonly target?: string;
  readonly nth?: number;
  /** Optional normalized `[x, y, width, height]` (`0..1`) sub-box inside the target element. */
  readonly subbox?: readonly [number, number, number, number];
  /** Optional `[dx, dy]` pixel nudge applied to the callout pill (leader line connects automatically). */
  readonly offset?: readonly [number, number];
  readonly label?: string;
  readonly placement?: AnnotationPlacement;
  readonly tone?: AnnotationTone;
  readonly highlightPadding?: number;
}

export interface MarkdownScreenshotSpec {
  readonly id: string;
  readonly book: ScreenshotBookMode;
  readonly demoDate: string;
  readonly view: ScreenshotViewId;
  readonly account?: string;
  readonly theme: 'light' | 'dark';
  readonly viewport: ScreenshotViewportSpec;
  readonly regions?: readonly string[];
  readonly padding?: ScreenshotPadding;
  readonly pwaCopy?: string;
  readonly setup?: string;
  readonly steps: readonly ScreenshotStepSpec[];
  readonly annotations: readonly ScreenshotAnnotationSpec[];
  readonly imageRelPath: string;
  readonly outputAbsPath: string;
  readonly sourceMarkdownPath: string;
}

export const MAX_SCREENSHOT_STEPS = 12;

const VALID_BOOKS = new Set<string>(['demo', 'welcome', 'blank']);
const VALID_VIEWS = new Set<string>([
  'home',
  'ledgers',
  'accounts',
  'institutions',
  'scheduled',
  'categories',
  'payees',
  'tags',
  'investments',
  'prices',
  'budgets',
  'reports',
]);
const VALID_TONES = new Set<string>(['accent', 'ok', 'warn', 'danger']);
const VALID_PLACEMENTS = new Set<string>(['top', 'bottom', 'left', 'right']);
const ALLOWED_SPEC_KEYS = new Set<string>([
  'id',
  'book',
  'demoDate',
  'view',
  'account',
  'theme',
  'viewport',
  'region',
  'regions',
  'padding',
  'pwaCopy',
  'setup',
  'steps',
  'annotations',
  'image',
]);
const ALLOWED_ANNOTATION_KEYS = new Set<string>([
  'badge',
  'testid',
  'target',
  'nth',
  'subbox',
  'offset',
  'label',
  'placement',
  'tone',
  'highlightPadding',
]);

const DEFAULT_VIEWPORT: ScreenshotViewportSpec = {
  width: 1440,
  height: 900,
  touch: false,
};

function maskFencedCodeBlocks(markdown: string): string {
  const withoutFenced = markdown.replace(
    /^(?:`{3,}|~{3,})[^\n]*\n[\s\S]*?^(?:`{3,}|~{3,})\s*$/gm,
    (block) => block.replace(/[^\n]/g, ' '),
  );
  return withoutFenced.replace(/`[^`\n]+`/g, (span) => ' '.repeat(span.length));
}

function assertKnownKeys(
  obj: Record<string, unknown>,
  allowed: ReadonlySet<string>,
  ctx: string,
): void {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) {
      throw new Error(`${ctx}: unknown key "${key}"`);
    }
  }
}

function parseNonEmptyString(val: unknown, field: string, ctx: string): string {
  if (typeof val !== 'string' || val.trim().length === 0) {
    throw new Error(`${ctx}: "${field}" must be a non-empty string`);
  }
  return val.trim();
}

function parseOptionalNth(val: unknown, ctx: string): number | undefined {
  if (val === undefined) return undefined;
  if (typeof val !== 'number' || !Number.isInteger(val) || val < 0) {
    throw new Error(`${ctx}: "nth" must be a non-negative integer`);
  }
  return val;
}

function validatePadding(raw: unknown, ctx: string): ScreenshotPadding | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) {
    return raw;
  }
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const obj = raw as Record<string, unknown>;
    assertKnownKeys(obj, new Set(['top', 'right', 'bottom', 'left']), `${ctx} padding`);
    for (const [k, v] of Object.entries(obj)) {
      if (v !== undefined && (typeof v !== 'number' || !Number.isFinite(v) || v < 0)) {
        throw new Error(`${ctx}: padding.${k} must be a non-negative number`);
      }
    }
    return obj as ScreenshotPadding;
  }
  throw new Error(`${ctx}: padding must be a non-negative number or {top,right,bottom,left}`);
}

function validateSteps(raw: unknown, ctx: string): readonly ScreenshotStepSpec[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    throw new Error(`${ctx}: "steps" must be an array`);
  }
  if (raw.length > MAX_SCREENSHOT_STEPS) {
    throw new Error(`${ctx}: "steps" exceeds limit of ${MAX_SCREENSHOT_STEPS} (${raw.length})`);
  }

  return raw.map((entry, idx): ScreenshotStepSpec => {
    const stepCtx = `${ctx} steps[${idx}]`;
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error(`${stepCtx}: expected a YAML mapping`);
    }
    const obj = entry as Record<string, unknown>;

    if ('click' in obj) {
      assertKnownKeys(obj, new Set(['click', 'nth']), stepCtx);
      return {
        kind: 'click',
        testid: parseNonEmptyString(obj.click, 'click', stepCtx),
        nth: parseOptionalNth(obj.nth, stepCtx),
      };
    }
    if ('fill' in obj) {
      assertKnownKeys(obj, new Set(['fill', 'value', 'nth']), stepCtx);
      if (typeof obj.value !== 'string' && typeof obj.value !== 'number') {
        throw new Error(`${stepCtx}: "fill" requires string or number "value"`);
      }
      return {
        kind: 'fill',
        testid: parseNonEmptyString(obj.fill, 'fill', stepCtx),
        value: String(obj.value),
        nth: parseOptionalNth(obj.nth, stepCtx),
      };
    }
    if ('select' in obj) {
      assertKnownKeys(obj, new Set(['select', 'value']), stepCtx);
      return {
        kind: 'select',
        testid: parseNonEmptyString(obj.select, 'select', stepCtx),
        value: parseNonEmptyString(String(obj.value ?? ''), 'value', stepCtx),
      };
    }
    if ('pickAccount' in obj) {
      assertKnownKeys(obj, new Set(['pickAccount', 'account', 'filter']), stepCtx);
      const account = parseNonEmptyString(obj.account, 'account', stepCtx);
      if (!/^[A-Z0-9_-]+$/.test(account)) {
        throw new Error(`${stepCtx}: "account" must be an opaque account ID (got "${account}")`);
      }
      const filter =
        obj.filter !== undefined ? parseNonEmptyString(obj.filter, 'filter', stepCtx) : undefined;
      return {
        kind: 'pickAccount',
        testid: parseNonEmptyString(obj.pickAccount, 'pickAccount', stepCtx),
        account,
        filter,
      };
    }
    if ('press' in obj) {
      assertKnownKeys(obj, new Set(['press']), stepCtx);
      return {
        kind: 'press',
        key: parseNonEmptyString(obj.press, 'press', stepCtx),
      };
    }

    throw new Error(
      `${stepCtx}: step must specify one of "click", "fill", "select", "pickAccount", or "press"`,
    );
  });
}

function validateAnnotations(raw: unknown, ctx: string): readonly ScreenshotAnnotationSpec[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    throw new Error(`${ctx}: "annotations" must be an array`);
  }
  return raw.map((entry, idx): ScreenshotAnnotationSpec => {
    const itemCtx = `${ctx} annotations[${idx}]`;
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error(`${itemCtx}: expected a YAML mapping`);
    }
    const obj = entry as Record<string, unknown>;
    assertKnownKeys(obj, ALLOWED_ANNOTATION_KEYS, itemCtx);

    const hasTestid = obj.testid !== undefined;
    const hasTarget = obj.target !== undefined;
    if (hasTestid === hasTarget) {
      throw new Error(`${itemCtx}: specify exactly one of "testid" or "target"`);
    }
    const testid = hasTestid ? parseNonEmptyString(obj.testid, 'testid', itemCtx) : undefined;
    const target = hasTarget ? parseNonEmptyString(obj.target, 'target', itemCtx) : undefined;

    if (obj.badge !== undefined && typeof obj.badge !== 'number' && typeof obj.badge !== 'string') {
      throw new Error(`${itemCtx}: "badge" must be a number or string`);
    }
    let subbox: readonly [number, number, number, number] | undefined;
    if (obj.subbox !== undefined) {
      if (
        !Array.isArray(obj.subbox) ||
        obj.subbox.length !== 4 ||
        !obj.subbox.every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1)
      ) {
        throw new Error(`${itemCtx}: "subbox" must be [x, y, width, height] in 0..1`);
      }
      subbox = [obj.subbox[0], obj.subbox[1], obj.subbox[2], obj.subbox[3]];
    }
    let offset: readonly [number, number] | undefined;
    if (obj.offset !== undefined) {
      if (
        !Array.isArray(obj.offset) ||
        obj.offset.length !== 2 ||
        !obj.offset.every((n) => typeof n === 'number' && Number.isFinite(n))
      ) {
        throw new Error(`${itemCtx}: "offset" must be [dx, dy] finite numbers`);
      }
      offset = [obj.offset[0], obj.offset[1]];
    }
    const label =
      obj.label !== undefined ? parseNonEmptyString(obj.label, 'label', itemCtx) : undefined;
    if (obj.placement !== undefined && !VALID_PLACEMENTS.has(String(obj.placement))) {
      throw new Error(`${itemCtx}: invalid placement "${String(obj.placement)}"`);
    }
    if (obj.tone !== undefined && !VALID_TONES.has(String(obj.tone))) {
      throw new Error(`${itemCtx}: invalid tone "${String(obj.tone)}"`);
    }
    if (
      obj.highlightPadding !== undefined &&
      (typeof obj.highlightPadding !== 'number' || !Number.isFinite(obj.highlightPadding))
    ) {
      throw new Error(`${itemCtx}: "highlightPadding" must be a finite number`);
    }

    return {
      badge: obj.badge as number | string | undefined,
      testid,
      target,
      nth: parseOptionalNth(obj.nth, itemCtx),
      subbox,
      offset,
      label,
      placement: obj.placement as AnnotationPlacement | undefined,
      tone: obj.tone as AnnotationTone | undefined,
      highlightPadding: obj.highlightPadding as number | undefined,
    };
  });
}

export function parseMarkdownScreenshotSpecsFromString(
  rawMarkdown: string,
  mdPath: string,
  repoRoot: string,
): MarkdownScreenshotSpec[] {
  const absMdPath = path.resolve(mdPath);
  const relMd = path.relative(repoRoot, absMdPath);
  const masked = maskFencedCodeBlocks(rawMarkdown);

  const commentRe = /(<!--\s*screenshot\b)([\s\S]*?)-->/g;
  const matches: { readonly body: string; readonly start: number; readonly end: number }[] = [];
  let cm: RegExpExecArray | null;
  while ((cm = commentRe.exec(masked)) !== null) {
    matches.push({
      body: rawMarkdown.slice(cm.index + cm[1].length, cm.index + cm[0].length - 3),
      start: cm.index,
      end: cm.index + cm[0].length,
    });
  }

  const specs: MarkdownScreenshotSpec[] = [];
  const imageRe = /!\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;

  for (let i = 0; i < matches.length; i++) {
    const current = matches[i];
    const lineNo = rawMarkdown.slice(0, current.start).split('\n').length;
    const baseCtx = `${relMd}:${lineNo}`;

    let parsed: unknown;
    try {
      parsed = parseYaml(current.body);
    } catch (err) {
      throw new Error(
        `${baseCtx}: invalid YAML in <!-- screenshot --> block: ${
          err instanceof Error ? err.message : String(err)
        }`,
        { cause: err },
      );
    }

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error(`${baseCtx}: <!-- screenshot --> block must parse to a YAML mapping`);
    }
    const obj = parsed as Record<string, unknown>;
    assertKnownKeys(obj, ALLOWED_SPEC_KEYS, baseCtx);

    const id = parseNonEmptyString(obj.id, 'id', baseCtx);
    if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) {
      throw new Error(`${baseCtx}: "id" must be lowercase kebab-case (got "${id}")`);
    }
    const ctx = `${baseCtx} (${id})`;

    const bookRaw = obj.book === undefined ? 'demo' : String(obj.book);
    if (!VALID_BOOKS.has(bookRaw)) {
      throw new Error(`${ctx}: "book" must be "demo", "welcome", or "blank"`);
    }
    const book = bookRaw as ScreenshotBookMode;

    const demoDate = obj.demoDate === undefined ? '2026-04-15' : String(obj.demoDate).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(demoDate)) {
      throw new Error(`${ctx}: "demoDate" must be YYYY-MM-DD (got "${demoDate}")`);
    }

    const viewRaw = obj.view === undefined ? 'home' : String(obj.view);
    if (!VALID_VIEWS.has(viewRaw)) {
      throw new Error(`${ctx}: invalid "view" "${viewRaw}"`);
    }
    if (book === 'welcome' && obj.view !== undefined) {
      throw new Error(`${ctx}: "view" cannot be set when book is "welcome"`);
    }

    let account: string | undefined;
    if (obj.account !== undefined) {
      account = parseNonEmptyString(obj.account, 'account', ctx);
      if (!/^[A-Z0-9_-]+$/.test(account)) {
        throw new Error(`${ctx}: "account" must be an opaque account ID (got "${account}")`);
      }
    }

    const themeRaw = obj.theme === undefined ? 'light' : String(obj.theme);
    if (themeRaw !== 'light' && themeRaw !== 'dark') {
      throw new Error(`${ctx}: "theme" must be "light" or "dark"`);
    }

    let viewport = DEFAULT_VIEWPORT;
    if (obj.viewport !== undefined) {
      if (!obj.viewport || typeof obj.viewport !== 'object' || Array.isArray(obj.viewport)) {
        throw new Error(`${ctx}: "viewport" must be { width, height, touch? }`);
      }
      const vp = obj.viewport as Record<string, unknown>;
      assertKnownKeys(vp, new Set(['width', 'height', 'touch']), `${ctx} viewport`);
      if (
        typeof vp.width !== 'number' ||
        vp.width < 240 ||
        typeof vp.height !== 'number' ||
        vp.height < 240
      ) {
        throw new Error(`${ctx}: viewport width/height must be numbers >= 240`);
      }
      viewport = { width: vp.width, height: vp.height, touch: Boolean(vp.touch) };
    }

    if (obj.region !== undefined && obj.regions !== undefined) {
      throw new Error(`${ctx}: specify either "region" or "regions", not both`);
    }
    let regions: readonly string[] | undefined;
    if (obj.region !== undefined) {
      regions = [parseNonEmptyString(obj.region, 'region', ctx)];
    } else if (obj.regions !== undefined) {
      if (
        !Array.isArray(obj.regions) ||
        obj.regions.length === 0 ||
        !obj.regions.every((r) => typeof r === 'string' && r.trim().length > 0)
      ) {
        throw new Error(`${ctx}: "regions" must be a non-empty string[]`);
      }
      regions = obj.regions.map((r) => String(r).trim());
    }

    let imageRelPath: string;
    if (obj.image !== undefined) {
      imageRelPath = parseNonEmptyString(obj.image, 'image', ctx);
      const tail = masked.slice(current.end);
      if (!tail.includes(`(${imageRelPath})`) && !tail.includes(`(${imageRelPath} `)) {
        throw new Error(`${ctx}: declared image "${imageRelPath}" not found below block`);
      }
    } else {
      const nextStart = i + 1 < matches.length ? matches[i + 1].start : masked.length;
      const between = masked.slice(current.end, nextStart);
      imageRe.lastIndex = 0;
      const imgMatch = imageRe.exec(between);
      if (!imgMatch) {
        throw new Error(`${ctx}: no ![alt](path) image found after <!-- screenshot --> block`);
      }
      imageRelPath = imgMatch[1].trim();
    }

    const cleanImageRel = imageRelPath.split('#')[0];
    const outputAbsPath = path.resolve(path.dirname(absMdPath), cleanImageRel);

    specs.push({
      id,
      book,
      demoDate,
      view: viewRaw as ScreenshotViewId,
      account,
      theme: themeRaw,
      viewport,
      regions,
      padding: validatePadding(obj.padding, ctx),
      pwaCopy:
        obj.pwaCopy !== undefined ? parseNonEmptyString(obj.pwaCopy, 'pwaCopy', ctx) : undefined,
      setup: obj.setup !== undefined ? parseNonEmptyString(obj.setup, 'setup', ctx) : undefined,
      steps: validateSteps(obj.steps, ctx),
      annotations: validateAnnotations(obj.annotations, ctx),
      imageRelPath: cleanImageRel,
      outputAbsPath,
      sourceMarkdownPath: absMdPath,
    });
  }

  return specs;
}

export function parseMarkdownScreenshotSpecsInFile(
  mdPath: string,
  repoRoot: string,
): MarkdownScreenshotSpec[] {
  const absMdPath = path.resolve(mdPath);
  return parseMarkdownScreenshotSpecsFromString(
    fs.readFileSync(absMdPath, 'utf8'),
    absMdPath,
    repoRoot,
  );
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

export function parseAllMarkdownScreenshotSpecs(repoRoot: string): MarkdownScreenshotSpec[] {
  const mdFiles = [
    ...collectMarkdownFiles(path.join(repoRoot, 'app/docs')),
    ...collectMarkdownFiles(path.join(repoRoot, 'docs/tutorials')),
  ];

  const specs: MarkdownScreenshotSpec[] = [];
  const seenIds = new Map<string, string>();
  const seenOutputs = new Map<string, string>();

  for (const mdPath of mdFiles) {
    for (const spec of parseMarkdownScreenshotSpecsInFile(mdPath, repoRoot)) {
      const prevIdMd = seenIds.get(spec.id);
      if (prevIdMd) {
        throw new Error(
          `Duplicate screenshot id "${spec.id}" in ${path.relative(repoRoot, prevIdMd)} and ${path.relative(repoRoot, mdPath)}`,
        );
      }
      seenIds.set(spec.id, mdPath);

      const prevOutMd = seenOutputs.get(spec.outputAbsPath);
      if (prevOutMd) {
        throw new Error(
          `Duplicate screenshot output "${path.relative(repoRoot, spec.outputAbsPath)}" in ${path.relative(repoRoot, prevOutMd)} and ${path.relative(repoRoot, mdPath)}`,
        );
      }
      seenOutputs.set(spec.outputAbsPath, mdPath);
      specs.push(spec);
    }
  }

  return specs;
}
