// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure Payee Link Matching helpers: strict `https://` URL sanitization,
 * ReDoS-guarded regex compilation, and safe memo link-segment expansion.
 */

import type { Payee } from './entities.js';

const MAX_PAYEE_LINK_REGEX_LENGTH = 256;
const MAX_MEMO_LINK_MATCHES = 50;

/** A plain-text or validated `https://` link segment extracted from a transaction memo. */
export type MemoLinkSegment =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'link'; readonly text: string; readonly href: string };

function hasControlCharacters(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

/**
 * Parses `candidate` with `new URL` and accepts it strictly when `protocol === 'https:'`
 * and no embedded credentials (`username`/`password`) are present, returning the normalized
 * `url.href` or `null`.
 */
export function sanitizeHttpsUrl(candidate: string): string | null {
  if (typeof candidate !== 'string') return null;
  const trimmed = candidate.trim();
  if (!trimmed || hasControlCharacters(trimmed)) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:') return null;
  if (parsed.username !== '' || parsed.password !== '') return null;
  if (!parsed.hostname) return null;
  return parsed.href;
}

function hasUnsafeQuantifiedGroup(pattern: string): boolean {
  const stack: Array<{ hasQuantifier: boolean; hasAlternation: boolean }> = [];
  let inCharClass = false;

  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === '\\') {
      i++;
      continue;
    }
    if (inCharClass) {
      if (ch === ']') inCharClass = false;
      continue;
    }
    if (ch === '[') {
      inCharClass = true;
      continue;
    }
    if (ch === '(') {
      stack.push({ hasQuantifier: false, hasAlternation: false });
      continue;
    }
    if (ch === '|') {
      const top = stack[stack.length - 1];
      if (top) top.hasAlternation = true;
      continue;
    }
    if (ch === ')') {
      const closed = stack.pop();
      const next = pattern[i + 1];
      const isQuantified = next === '+' || next === '*' || next === '{';
      if (closed && isQuantified && (closed.hasQuantifier || closed.hasAlternation)) {
        return true;
      }
      if (isQuantified) {
        const parent = stack[stack.length - 1];
        if (parent) parent.hasQuantifier = true;
      }
      continue;
    }
    if (ch === '+' || ch === '*' || ch === '{') {
      const top = stack[stack.length - 1];
      if (top) top.hasQuantifier = true;
    }
  }

  return false;
}

/**
 * Compiles a payee memo-link regex while rejecting invalid syntax, overly long patterns,
 * empty-string matches, and nested/alternating quantified groups prone to ReDoS.
 */
export function compileSafePayeeRegex(pattern: string): RegExp | null {
  if (typeof pattern !== 'string' || pattern.length === 0) return null;
  if (pattern.length > MAX_PAYEE_LINK_REGEX_LENGTH) return null;
  if (hasUnsafeQuantifiedGroup(pattern)) return null;

  let rx: RegExp;
  try {
    rx = new RegExp(pattern);
  } catch {
    return null;
  }

  if (rx.test('')) return null;
  return rx;
}

function appendTextSegment(segments: MemoLinkSegment[], text: string): void {
  if (!text) return;
  const last = segments[segments.length - 1];
  if (last && last.kind === 'text') {
    segments[segments.length - 1] = { kind: 'text', text: last.text + text };
    return;
  }
  segments.push({ kind: 'text', text });
}

/**
 * Matches `payee.linkRule.pattern` against `memo`, expands `{0}`..`{9}` placeholders in
 * `urlTemplate` using `encodeURIComponent`, validates via `sanitizeHttpsUrl`, and returns
 * ordered `MemoLinkSegment`s (falling back safely to plain text if validation fails).
 */
export function extractMemoLinkSegments(
  memo: string,
  payee: Payee | undefined,
): readonly MemoLinkSegment[] {
  if (!memo) return [];
  const rule = payee?.linkRule;
  if (!rule || !rule.pattern || !rule.urlTemplate.trim()) {
    return [{ kind: 'text', text: memo }];
  }

  const compiled = compileSafePayeeRegex(rule.pattern);
  if (!compiled) {
    return [{ kind: 'text', text: memo }];
  }

  const rx = new RegExp(
    compiled.source,
    compiled.flags.includes('g') ? compiled.flags : `${compiled.flags}g`,
  );
  const segments: MemoLinkSegment[] = [];
  let cursor = 0;
  let matchCount = 0;

  while (matchCount < MAX_MEMO_LINK_MATCHES) {
    const match = rx.exec(memo);
    if (!match || match[0].length === 0) break;
    matchCount++;

    if (match.index > cursor) {
      appendTextSegment(segments, memo.slice(cursor, match.index));
    }

    const expanded = rule.urlTemplate.replace(/\{([0-9])\}/g, (_tok, idxStr: string) =>
      encodeURIComponent(match[Number(idxStr)] ?? ''),
    );
    const safeHref = sanitizeHttpsUrl(expanded);
    if (safeHref) {
      segments.push({ kind: 'link', text: match[0], href: safeHref });
    } else {
      appendTextSegment(segments, match[0]);
    }

    cursor = match.index + match[0].length;
  }

  if (cursor < memo.length) {
    appendTextSegment(segments, memo.slice(cursor));
  }

  return segments.length > 0 ? segments : [{ kind: 'text', text: memo }];
}
