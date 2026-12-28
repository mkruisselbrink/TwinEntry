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

// 129-bit character set bitmask: bits 0..127 = ASCII, bit 128 = non-ASCII.
type CharSet = bigint;
const NON_ASCII_BIT = 1n << 128n;
const ALL_ASCII_MASK = NON_ASCII_BIT - 1n;
const ALL_CHARS: CharSet = ALL_ASCII_MASK | NON_ASCII_BIT;

const asciiBit = (code: number): CharSet =>
  code >= 0 && code < 128 ? 1n << BigInt(code) : NON_ASCII_BIT;

const asciiRange = (lo: number, hi: number): CharSet => {
  const a = Math.max(0, Math.min(127, lo));
  const b = Math.max(0, Math.min(127, hi));
  return a > b ? 0n : ((1n << BigInt(b - a + 1)) - 1n) << BigInt(a);
};

const invertSet = (s: CharSet): CharSet => ~s & ALL_CHARS;

function isWildcardCharSet(set: CharSet): boolean {
  if ((set & NON_ASCII_BIT) === 0n) return false;
  let v = set & ALL_ASCII_MASK;
  let count = 0;
  while (v !== 0n) {
    v &= v - 1n;
    count++;
  }
  return count >= 125;
}

const singleAsciiCode = (s: CharSet): number | null =>
  (s & NON_ASCII_BIT) === 0n && s !== 0n && (s & (s - 1n)) === 0n ? s.toString(2).length - 1 : null;

const DIGIT_SET = asciiRange(48, 57);
const WORD_SET = DIGIT_SET | asciiRange(65, 90) | asciiRange(97, 122) | asciiBit(95);
const SPACE_SET =
  asciiBit(9) |
  asciiBit(10) |
  asciiBit(11) |
  asciiBit(12) |
  asciiBit(13) |
  asciiBit(32) |
  NON_ASCII_BIT;
const DOT_SET = ALL_CHARS & ~(asciiBit(10) | asciiBit(13));

const ESCAPE_CHAR_SETS: Readonly<Record<string, CharSet>> = {
  d: DIGIT_SET,
  D: invertSet(DIGIT_SET),
  w: WORD_SET,
  W: invertSet(WORD_SET),
  s: SPACE_SET,
  S: invertSet(SPACE_SET),
  t: asciiBit(9),
  n: asciiBit(10),
  v: asciiBit(11),
  f: asciiBit(12),
  r: asciiBit(13),
};

function parseEscapeAtom(
  pattern: string,
  pos: number,
): { readonly nextPos: number; readonly chars: CharSet; readonly isAssertion?: boolean } {
  const ch = pattern[pos];
  if (ch === undefined) return { nextPos: pos, chars: 0n };
  if (ch === 'b' || ch === 'B') return { nextPos: pos + 1, chars: 0n, isAssertion: true };
  if (ESCAPE_CHAR_SETS[ch] !== undefined) return { nextPos: pos + 1, chars: ESCAPE_CHAR_SETS[ch] };
  if (ch === 'x') {
    const hex = pattern.slice(pos + 1, pos + 3);
    if (/^[0-9a-fA-F]{2}$/.test(hex))
      return { nextPos: pos + 3, chars: asciiBit(parseInt(hex, 16)) };
  } else if (ch === 'u') {
    if (pattern[pos + 1] === '{') {
      const end = pattern.indexOf('}', pos + 2);
      const code = end > pos + 2 ? parseInt(pattern.slice(pos + 2, end), 16) : NaN;
      if (!Number.isNaN(code)) return { nextPos: end + 1, chars: asciiBit(code) };
    } else {
      const hex = pattern.slice(pos + 1, pos + 5);
      if (/^[0-9a-fA-F]{4}$/.test(hex))
        return { nextPos: pos + 5, chars: asciiBit(parseInt(hex, 16)) };
    }
  } else if (ch === 'p' || ch === 'P') {
    const end = pattern[pos + 1] === '{' ? pattern.indexOf('}', pos + 2) : -1;
    if (end > pos + 2) return { nextPos: end + 1, chars: ALL_CHARS };
  } else if (ch >= '1' && ch <= '9') {
    return { nextPos: pos + 1, chars: ALL_CHARS };
  }
  return { nextPos: pos + 1, chars: asciiBit(ch.charCodeAt(0)) };
}

function parseCharClass(
  pattern: string,
  startPos: number,
): { readonly nextPos: number; readonly chars: CharSet } | null {
  let pos = startPos + 1;
  const negated = pattern[pos] === '^';
  if (negated) pos++;

  let set: CharSet = 0n;
  let lastCode: number | null = null;
  let pendingRange = false;
  let first = true;

  while (pos < pattern.length) {
    const ch = pattern[pos];
    if (ch === ']' && !first) {
      if (pendingRange && lastCode !== null) set |= asciiBit(45);
      return { nextPos: pos + 1, chars: negated ? invertSet(set) : set };
    }
    first = false;
    if (ch === '-' && !pendingRange && lastCode !== null && pattern[pos + 1] !== ']') {
      pendingRange = true;
      pos++;
      continue;
    }

    let itemSet: CharSet;
    let itemCode: number | null;
    if (ch === '\\') {
      const esc = parseEscapeAtom(pattern, pos + 1);
      pos = esc.nextPos;
      itemSet = esc.chars;
      itemCode = singleAsciiCode(itemSet);
    } else {
      const code = ch.charCodeAt(0);
      pos++;
      itemSet = asciiBit(code);
      itemCode = code < 128 ? code : null;
    }

    if (pendingRange && lastCode !== null) {
      set |= itemCode !== null ? asciiRange(lastCode, itemCode) : NON_ASCII_BIT;
      lastCode = null;
      pendingRange = false;
    } else {
      if (pendingRange) set |= asciiBit(45);
      set |= itemSet;
      lastCode = itemCode;
      pendingRange = false;
    }
  }
  return null;
}

function parseQuantifier(
  pattern: string,
  pos: number,
): { nextPos: number; min: number; max: number } {
  const ch = pattern[pos];
  let min = 1;
  let max = 1;
  let nextPos = pos;

  if (ch === '*') {
    min = 0;
    max = Infinity;
    nextPos = pos + 1;
  } else if (ch === '+') {
    max = Infinity;
    nextPos = pos + 1;
  } else if (ch === '?') {
    min = 0;
    nextPos = pos + 1;
  } else if (ch === '{') {
    const m = /^\{(\d+)(?:,(\d*))?\}/.exec(pattern.slice(pos));
    if (m) {
      min = Number(m[1]);
      max = m[2] === undefined ? min : m[2] === '' ? Infinity : Number(m[2]);
      nextPos = pos + m[0].length;
    }
  }

  if (nextPos > pos && pattern[nextPos] === '?') nextPos++;
  return { nextPos, min, max };
}

interface PieceSummary {
  readonly unsafe: boolean;
  readonly nullable: boolean;
  readonly hasAnyQuantifier: boolean;
  readonly wildcardCount: number;
  readonly headUnboundedChars: CharSet | null;
  readonly tailUnboundedChars: CharSet | null;
  readonly simpleAtomChars: CharSet | null;
  readonly clearsTail: (incomingTail: CharSet) => boolean;
}

function parseBranch(
  pattern: string,
  startPos: number,
  stopAtCloseParen: boolean,
): { readonly nextPos: number; readonly summary: PieceSummary } | null {
  let pos = startPos;
  let unsafe = false;
  let branchNullable = true;
  let hasAnyQuantifier = false;
  let wildcardCount = 0;
  let activeTail: CharSet | null = null;
  let headUnbounded: CharSet | null = null;
  let singleAtomCount = 0;
  let singleAtomChars: CharSet | null = null;

  const pieces: Array<{
    readonly nullable: boolean;
    readonly chars: CharSet | null;
    readonly isGroupClears?: (tail: CharSet) => boolean;
  }> = [];

  while (pos < pattern.length) {
    const ch = pattern[pos];
    if (ch === '|' || (stopAtCloseParen && ch === ')')) break;

    let atomNullable = false;
    let atomChars: CharSet | null = null;
    let groupSummary: PieceSummary | null = null;

    if (ch === '^' || ch === '$') {
      pos++;
      atomNullable = true;
    } else if (ch === '.') {
      pos++;
      atomChars = DOT_SET;
    } else if (ch === '\\') {
      const esc = parseEscapeAtom(pattern, pos + 1);
      pos = esc.nextPos;
      if (esc.isAssertion) atomNullable = true;
      else atomChars = esc.chars;
    } else if (ch === '[') {
      const cls = parseCharClass(pattern, pos);
      if (!cls) return null;
      pos = cls.nextPos;
      atomChars = cls.chars;
    } else if (ch === '(') {
      const groupRes = parseGroup(pattern, pos);
      if (!groupRes) return null;
      pos = groupRes.nextPos;
      groupSummary = groupRes.summary;
      if (groupSummary.unsafe) unsafe = true;
      if (groupSummary.nullable) atomNullable = true;
      if (groupSummary.hasAnyQuantifier) hasAnyQuantifier = true;
    } else if (ch === '*' || ch === '+' || ch === '?' || ch === ')') {
      return null;
    } else {
      atomChars = asciiBit(ch.charCodeAt(0));
      pos++;
    }

    const quant = parseQuantifier(pattern, pos);
    pos = quant.nextPos;
    const isQuantified = quant.max > 1 || quant.min === 0;
    const isUnbounded = quant.max === Infinity || quant.max - quant.min > 10;
    if (isQuantified) hasAnyQuantifier = true;
    singleAtomCount++;
    singleAtomChars = singleAtomCount === 1 && !isQuantified ? atomChars : null;

    if (groupSummary) {
      if (
        quant.max > 1 &&
        (groupSummary.hasAnyQuantifier || groupSummary.wildcardCount > 0 || groupSummary.nullable)
      ) {
        unsafe = true;
      }
      wildcardCount += groupSummary.wildcardCount;
      const quantChars =
        isUnbounded && !groupSummary.headUnboundedChars && !groupSummary.tailUnboundedChars
          ? (groupSummary.simpleAtomChars ?? ALL_CHARS)
          : null;
      if (quantChars && isWildcardCharSet(quantChars)) wildcardCount++;
      if (wildcardCount >= 2) unsafe = true;

      const effHead = groupSummary.headUnboundedChars ?? quantChars;
      const effTail = groupSummary.tailUnboundedChars ?? quantChars;
      const pieceNullable = quant.min === 0 || groupSummary.nullable;
      const wasPrefixNullable = branchNullable;
      if (!pieceNullable) branchNullable = false;

      if (activeTail !== null) {
        if (effHead && (activeTail & effHead) !== 0n) unsafe = true;
        if (!pieceNullable && groupSummary.clearsTail(activeTail)) activeTail = null;
      }
      if (effTail) activeTail = activeTail !== null ? activeTail | effTail : effTail;
      if (headUnbounded === null && wasPrefixNullable && effHead) headUnbounded = effHead;
      pieces.push({ nullable: pieceNullable, chars: null, isGroupClears: groupSummary.clearsTail });
      continue;
    }

    const pieceNullable = atomNullable || quant.min === 0;
    const wasPrefixNullable = branchNullable;
    if (!pieceNullable) branchNullable = false;

    if (isUnbounded && atomChars !== null) {
      if (isWildcardCharSet(atomChars)) {
        wildcardCount++;
        if (wildcardCount >= 2) unsafe = true;
      }
      if (activeTail !== null && (activeTail & atomChars) !== 0n) unsafe = true;
      if (headUnbounded === null && wasPrefixNullable) headUnbounded = atomChars;
      activeTail = activeTail !== null ? activeTail | atomChars : atomChars;
    } else if (
      activeTail !== null &&
      !pieceNullable &&
      atomChars !== null &&
      (activeTail & atomChars) === 0n
    ) {
      activeTail = null;
    }
    pieces.push({ nullable: pieceNullable, chars: atomChars });
  }

  return {
    nextPos: pos,
    summary: {
      unsafe,
      nullable: branchNullable,
      hasAnyQuantifier,
      wildcardCount,
      headUnboundedChars: headUnbounded,
      tailUnboundedChars: activeTail,
      simpleAtomChars: singleAtomCount === 1 ? singleAtomChars : null,
      clearsTail: (incomingTail: CharSet): boolean =>
        !branchNullable &&
        pieces.some(
          (p) =>
            !p.nullable &&
            (p.isGroupClears
              ? p.isGroupClears(incomingTail)
              : p.chars !== null && (incomingTail & p.chars) === 0n),
        ),
    },
  };
}

function parseGroup(
  pattern: string,
  startPos: number,
): { readonly nextPos: number; readonly summary: PieceSummary } | null {
  let pos = startPos + 1;
  let isLookaround = false;
  if (pattern[pos] === '?') {
    if (pattern[pos + 1] === ':' || pattern[pos + 1] === '=' || pattern[pos + 1] === '!') {
      isLookaround = pattern[pos + 1] !== ':';
      pos += 2;
    } else if (pattern[pos + 1] === '<' && (pattern[pos + 2] === '=' || pattern[pos + 2] === '!')) {
      isLookaround = true;
      pos += 3;
    } else if (pattern[pos + 1] === '<') {
      const nameEnd = pattern.indexOf('>', pos + 2);
      if (nameEnd === -1) return null;
      pos = nameEnd + 1;
    }
  }

  const branchSummaries: PieceSummary[] = [];
  while (true) {
    const branch = parseBranch(pattern, pos, true);
    if (!branch) return null;
    branchSummaries.push(branch.summary);
    pos = branch.nextPos;
    if (pattern[pos] === '|') {
      pos++;
      continue;
    }
    if (pattern[pos] !== ')') return null;
    pos++;
    break;
  }

  let unsafe = false;
  let nullable = false;
  let hasAnyQuantifier = branchSummaries.length > 1;
  let maxWildcards = 0;
  let headUnbounded: CharSet | null = null;
  let tailUnbounded: CharSet | null = null;

  for (const b of branchSummaries) {
    if (b.unsafe) unsafe = true;
    if (b.nullable) nullable = true;
    if (b.hasAnyQuantifier) hasAnyQuantifier = true;
    if (b.wildcardCount > maxWildcards) maxWildcards = b.wildcardCount;
    if (b.headUnboundedChars)
      headUnbounded =
        headUnbounded !== null ? headUnbounded | b.headUnboundedChars : b.headUnboundedChars;
    if (b.tailUnboundedChars)
      tailUnbounded =
        tailUnbounded !== null ? tailUnbounded | b.tailUnboundedChars : b.tailUnboundedChars;
  }

  return {
    nextPos: pos,
    summary: isLookaround
      ? {
          unsafe,
          nullable: true,
          hasAnyQuantifier,
          wildcardCount: maxWildcards,
          headUnboundedChars: null,
          tailUnboundedChars: null,
          simpleAtomChars: null,
          clearsTail: () => false,
        }
      : {
          unsafe,
          nullable,
          hasAnyQuantifier,
          wildcardCount: maxWildcards,
          headUnboundedChars: headUnbounded,
          tailUnboundedChars: tailUnbounded,
          simpleAtomChars: branchSummaries.length === 1 ? branchSummaries[0].simpleAtomChars : null,
          clearsTail: (incomingTail: CharSet): boolean =>
            !nullable && branchSummaries.every((b) => b.clearsTail(incomingTail)),
        },
  };
}

function isUnsafeReDoSPattern(pattern: string): boolean {
  let pos = 0;
  while (pos < pattern.length) {
    const branch = parseBranch(pattern, pos, false);
    if (!branch || branch.summary.unsafe) return true;
    pos = branch.nextPos;
    if (pattern[pos] === '|') pos++;
    else break;
  }
  return pos !== pattern.length;
}

/**
 * Compiles a payee memo-link regex while rejecting invalid syntax, overly long patterns,
 * empty-string matches, and nested/alternating/polynomial ReDoS quantifier patterns.
 */
export function compileSafePayeeRegex(pattern: string): RegExp | null {
  if (typeof pattern !== 'string' || pattern.length === 0) return null;
  if (pattern.length > MAX_PAYEE_LINK_REGEX_LENGTH) return null;

  let rx: RegExp;
  try {
    rx = new RegExp(pattern);
  } catch {
    return null;
  }

  if (rx.test('') || isUnsafeReDoSPattern(pattern)) return null;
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
  if (!rule || !rule.pattern || !rule.urlTemplate.trim()) return [{ kind: 'text', text: memo }];

  const compiled = compileSafePayeeRegex(rule.pattern);
  if (!compiled) return [{ kind: 'text', text: memo }];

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

    if (match.index > cursor) appendTextSegment(segments, memo.slice(cursor, match.index));

    const expanded = rule.urlTemplate.replace(/\{([0-9])\}/g, (_tok, idxStr: string) =>
      encodeURIComponent(match[Number(idxStr)] ?? ''),
    );
    const safeHref = sanitizeHttpsUrl(expanded);
    if (safeHref) segments.push({ kind: 'link', text: match[0], href: safeHref });
    else appendTextSegment(segments, match[0]);

    cursor = match.index + match[0].length;
  }

  if (cursor < memo.length) appendTextSegment(segments, memo.slice(cursor));
  return segments.length > 0 ? segments : [{ kind: 'text', text: memo }];
}
