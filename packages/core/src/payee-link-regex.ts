// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Static ReDoS safety analyzer for payee memo-link regular expressions.
 *
 * Uses a 129-bit character-set mask (`0..127` ASCII + non-ASCII bit) to detect
 * nested/alternating quantified groups, overlapping unbounded/variable quantifiers,
 * excessive variable-quantifier branching factors, multiple wildcards, and backreferences.
 */

const MAX_BRANCH_PRODUCT = 1000;

type CharSet = bigint;
const NON_ASCII = 1n << 128n;
const ALL_ASCII = NON_ASCII - 1n;
const ALL_CHARS: CharSet = ALL_ASCII | NON_ASCII;

const bit = (c: number): CharSet => (c >= 0 && c < 128 ? 1n << BigInt(c) : NON_ASCII);
const range = (lo: number, hi: number): CharSet => {
  const a = Math.max(0, Math.min(127, lo));
  const b = Math.max(0, Math.min(127, hi));
  return a > b ? 0n : ((1n << BigInt(b - a + 1)) - 1n) << BigInt(a);
};
const invert = (s: CharSet): CharSet => ~s & ALL_CHARS;
const singleAscii = (s: CharSet): number | null =>
  (s & NON_ASCII) === 0n && s !== 0n && (s & (s - 1n)) === 0n ? s.toString(2).length - 1 : null;

function isWildcard(set: CharSet): boolean {
  if ((set & NON_ASCII) === 0n) return false;
  let v = set & ALL_ASCII;
  let count = 0;
  while (v !== 0n) {
    v &= v - 1n;
    count++;
  }
  return count >= 125;
}

const DIGITS = range(48, 57);
const WORDS = DIGITS | range(65, 90) | range(97, 122) | bit(95);
const SPACES = bit(9) | bit(10) | bit(11) | bit(12) | bit(13) | bit(32) | NON_ASCII;
const DOT_SET = ALL_CHARS & ~(bit(10) | bit(13));
const ESCAPES: Readonly<Record<string, CharSet>> = {
  d: DIGITS,
  D: invert(DIGITS),
  w: WORDS,
  W: invert(WORDS),
  s: SPACES,
  S: invert(SPACES),
  t: bit(9),
  n: bit(10),
  v: bit(11),
  f: bit(12),
  r: bit(13),
};

function countCaptures(pattern: string): number {
  let count = 0;
  let inClass = false;
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === '\\') i++;
    else if (inClass) inClass = ch !== ']';
    else if (ch === '[') inClass = true;
    else if (ch === '(') {
      if (pattern[i + 1] !== '?') count++;
      else if (pattern[i + 2] === '<' && pattern[i + 3] !== '=' && pattern[i + 3] !== '!') count++;
    }
  }
  return count;
}

function parseOctal(pattern: string, pos: number): { nextPos: number; chars: CharSet } {
  let end = pos;
  let val = 0;
  while (end < pattern.length && end - pos < 3 && pattern[end] >= '0' && pattern[end] <= '7') {
    const next = val * 8 + Number(pattern[end]);
    if (next > 255) break;
    val = next;
    end++;
  }
  return { nextPos: end, chars: bit(val) };
}

function parseEscape(
  pattern: string,
  pos: number,
  captures: number,
  inCharClass: boolean,
): { nextPos: number; chars: CharSet; assertion?: boolean; backref?: boolean } {
  const ch = pattern[pos];
  if (ch === undefined) return { nextPos: pos, chars: 0n };
  if (ch === 'b') {
    return inCharClass
      ? { nextPos: pos + 1, chars: bit(8) }
      : { nextPos: pos + 1, chars: 0n, assertion: true };
  }
  if (ch === 'B' && !inCharClass) return { nextPos: pos + 1, chars: 0n, assertion: true };
  if (ESCAPES[ch] !== undefined) return { nextPos: pos + 1, chars: ESCAPES[ch] };
  if (!inCharClass && ch === 'k' && pattern[pos + 1] === '<') {
    return { nextPos: pos + 2, chars: ALL_CHARS, backref: true };
  }
  if (ch === 'c' && pattern[pos + 1] && /^[A-Za-z]$/.test(pattern[pos + 1])) {
    return { nextPos: pos + 2, chars: bit(pattern[pos + 1].charCodeAt(0) & 0x1f) };
  }
  if (ch === 'x' && /^[0-9a-fA-F]{2}$/.test(pattern.slice(pos + 1, pos + 3))) {
    return { nextPos: pos + 3, chars: bit(parseInt(pattern.slice(pos + 1, pos + 3), 16)) };
  }
  if (ch === 'u' && /^[0-9a-fA-F]{4}$/.test(pattern.slice(pos + 1, pos + 5))) {
    return { nextPos: pos + 5, chars: bit(parseInt(pattern.slice(pos + 1, pos + 5), 16)) };
  }
  if (ch >= '1' && ch <= '9') {
    if (!inCharClass) {
      const digits = /^[1-9]\d*/.exec(pattern.slice(pos))![0];
      if (Number(digits) <= captures) {
        return { nextPos: pos + digits.length, chars: ALL_CHARS, backref: true };
      }
    }
    return ch <= '7'
      ? parseOctal(pattern, pos)
      : { nextPos: pos + 1, chars: bit(ch.charCodeAt(0)) };
  }
  if (ch === '0') return parseOctal(pattern, pos);
  return { nextPos: pos + 1, chars: bit(ch.charCodeAt(0)) };
}

function parseCharClass(
  pattern: string,
  startPos: number,
  captures: number,
): { nextPos: number; chars: CharSet } | null {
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
      if (pendingRange && lastCode !== null) set |= bit(45);
      return { nextPos: pos + 1, chars: negated ? invert(set) : set };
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
      const esc = parseEscape(pattern, pos + 1, captures, true);
      pos = esc.nextPos;
      itemSet = esc.chars;
      itemCode = singleAscii(itemSet);
    } else {
      const code = ch.charCodeAt(0);
      pos++;
      itemSet = bit(code);
      itemCode = code < 128 ? code : null;
    }
    if (pendingRange && lastCode !== null) {
      set |= itemCode !== null ? range(lastCode, itemCode) : NON_ASCII;
      lastCode = null;
      pendingRange = false;
    } else {
      if (pendingRange) set |= bit(45);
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

interface Summary {
  unsafe: boolean;
  nullable: boolean;
  hasQuant: boolean;
  hasAmbiguousChoice: boolean;
  factor: number;
  wildcards: number;
  headVar: CharSet | null;
  headUnbounded: boolean;
  tailVar: CharSet | null;
  tailUnbounded: boolean;
  allChars: CharSet;
  clears: (tail: CharSet) => boolean;
}

const capFactor = (n: number): number => (n > MAX_BRANCH_PRODUCT ? MAX_BRANCH_PRODUCT + 1 : n);

function powerFactor(base: number, exp: number): number {
  if (base <= 1) return 1;
  if (!Number.isFinite(exp)) return MAX_BRANCH_PRODUCT + 1;
  let out = 1;
  for (let i = 0; i < exp; i++) {
    out = capFactor(out * base);
    if (out > MAX_BRANCH_PRODUCT) return out;
  }
  return out;
}

function sumPowerFactor(base: number, min: number, max: number): number {
  if (!Number.isFinite(max)) return MAX_BRANCH_PRODUCT + 1;
  if (base <= 1) return capFactor(max - min + 1);
  let sum = 0;
  for (let k = min; k <= max; k++) {
    sum = capFactor(sum + powerFactor(base, k));
    if (sum > MAX_BRANCH_PRODUCT) return sum;
  }
  return sum;
}

function parseBranch(
  pattern: string,
  startPos: number,
  stopAtClose: boolean,
  captures: number,
): { nextPos: number; summary: Summary } | null {
  let pos = startPos;
  let unsafe = false;
  let branchNullable = true;
  let hasQuant = false;
  let hasAmbiguousChoice = false;
  let wildcards = 0;
  let tailVar: CharSet | null = null;
  let tailUnbounded = false;
  let tailProduct = 1;
  let maxFactor = 1;
  let headVar: CharSet | null = null;
  let headUnbounded = false;
  let branchAllChars: CharSet = 0n;
  const pieces: Array<{
    nullable: boolean;
    chars: CharSet | null;
    groupClears?: (t: CharSet) => boolean;
  }> = [];

  while (pos < pattern.length) {
    const ch = pattern[pos];
    if (ch === '|' || (stopAtClose && ch === ')')) break;

    let atomNullable = false;
    let atomChars: CharSet | null = null;
    let group: Summary | null = null;

    if (ch === '^' || ch === '$') {
      pos++;
      atomNullable = true;
    } else if (ch === '.') {
      pos++;
      atomChars = DOT_SET;
    } else if (ch === '\\') {
      const esc = parseEscape(pattern, pos + 1, captures, false);
      pos = esc.nextPos;
      if (esc.backref) unsafe = true;
      if (esc.assertion) atomNullable = true;
      else atomChars = esc.chars;
    } else if (ch === '[') {
      const cls = parseCharClass(pattern, pos, captures);
      if (!cls) return null;
      pos = cls.nextPos;
      atomChars = cls.chars;
    } else if (ch === '(') {
      const res = parseGroup(pattern, pos, captures);
      if (!res) return null;
      pos = res.nextPos;
      group = res.summary;
      if (group.unsafe) unsafe = true;
      if (group.nullable) atomNullable = true;
      if (group.hasQuant) hasQuant = true;
      if (group.hasAmbiguousChoice) hasAmbiguousChoice = true;
    } else if (ch === '*' || ch === '+' || ch === '?' || ch === ')') {
      return null;
    } else {
      atomChars = bit(ch.charCodeAt(0));
      pos++;
    }

    const q = parseQuantifier(pattern, pos);
    pos = q.nextPos;
    const isQuant = q.max > 1 || q.min === 0;
    const isVariable = q.max > q.min;
    const isUnbounded = q.max === Infinity || q.max - q.min > 16;
    if (isQuant) hasQuant = true;

    const effChars = group ? group.allChars : (atomChars ?? 0n);
    branchAllChars |= effChars;

    if (group && q.max > 1 && (group.hasQuant || group.wildcards > 0 || group.nullable)) {
      unsafe = true;
    }
    const pieceFactor = group
      ? q.max > 1 || isVariable
        ? sumPowerFactor(group.factor, q.min, q.max)
        : group.hasAmbiguousChoice || group.hasQuant
          ? group.factor
          : 1
      : isUnbounded
        ? 1
        : q.max - q.min + 1;
    if (!isUnbounded && pieceFactor > MAX_BRANCH_PRODUCT) unsafe = true;

    if (group) wildcards += group.wildcards;
    const pieceHeadUnb = group ? group.headUnbounded || isUnbounded : isUnbounded;
    const pieceTailUnb = group ? group.tailUnbounded || isUnbounded : isUnbounded;
    const hasGroupTailVar = Boolean(
      group && group.allChars !== 0n && (isVariable || group.hasAmbiguousChoice || group.nullable),
    );
    const pieceHeadVar = group
      ? (group.headVar ?? (hasGroupTailVar ? group.allChars : null))
      : isVariable
        ? atomChars
        : null;
    const pieceTailVar = group
      ? (group.tailVar ?? (hasGroupTailVar ? group.allChars : null))
      : isVariable
        ? atomChars
        : null;

    if (
      isUnbounded &&
      effChars !== 0n &&
      isWildcard(effChars) &&
      (!group || (!group.headVar && !group.tailVar))
    ) {
      wildcards++;
    }
    if (wildcards >= 2) unsafe = true;

    const pieceNullable = atomNullable || q.min === 0;
    const wasPrefixNullable = branchNullable;
    if (!pieceNullable) branchNullable = false;

    if (tailVar !== null) {
      if (pieceHeadVar !== null && (tailVar & pieceHeadVar) !== 0n) {
        if (tailUnbounded || pieceHeadUnb) unsafe = true;
        tailProduct = capFactor(tailProduct * pieceFactor);
        if (tailProduct > MAX_BRANCH_PRODUCT) unsafe = true;
      } else if (
        !pieceNullable &&
        (group ? group.clears(tailVar) : atomChars !== null && (tailVar & atomChars) === 0n)
      ) {
        tailVar = null;
        tailUnbounded = false;
        tailProduct = 1;
      } else if (pieceNullable && pieceFactor > tailProduct) {
        tailProduct = pieceFactor;
      }
    }
    if (tailVar === null && pieceFactor > 1) {
      tailProduct = pieceFactor;
    }

    if (pieceTailVar !== null) {
      tailVar = tailVar !== null ? tailVar | pieceTailVar : pieceTailVar;
      tailUnbounded = tailUnbounded || pieceTailUnb;
    }
    maxFactor = Math.max(maxFactor, tailProduct);

    if (wasPrefixNullable && pieceHeadVar !== null) {
      headVar = headVar !== null ? headVar | pieceHeadVar : pieceHeadVar;
      headUnbounded = headUnbounded || pieceHeadUnb;
    }
    pieces.push({ nullable: pieceNullable, chars: atomChars, groupClears: group?.clears });
  }

  return {
    nextPos: pos,
    summary: {
      unsafe,
      nullable: branchNullable,
      hasQuant,
      hasAmbiguousChoice,
      factor: maxFactor,
      wildcards,
      headVar,
      headUnbounded,
      tailVar,
      tailUnbounded,
      allChars: branchAllChars,
      clears: (tail: CharSet): boolean =>
        !branchNullable &&
        pieces.some(
          (p) =>
            !p.nullable &&
            (p.groupClears ? p.groupClears(tail) : p.chars !== null && (tail & p.chars) === 0n),
        ),
    },
  };
}

function parseGroup(
  pattern: string,
  startPos: number,
  captures: number,
): { nextPos: number; summary: Summary } | null {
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

  const branches: Summary[] = [];
  while (true) {
    const b = parseBranch(pattern, pos, true, captures);
    if (!b) return null;
    branches.push(b.summary);
    pos = b.nextPos;
    if (pattern[pos] === '|') pos++;
    else if (pattern[pos] === ')') {
      pos++;
      break;
    } else return null;
  }

  let seenChars: CharSet = 0n;
  let hasBranchOverlap = false;
  for (const b of branches) {
    if ((seenChars & b.allChars) !== 0n) hasBranchOverlap = true;
    seenChars |= b.allChars;
  }

  const nullable = isLookaround || branches.some((b) => b.nullable);
  const multiNullable = !isLookaround && branches.filter((b) => b.nullable).length > 1;
  const reducedHead = isLookaround
    ? null
    : branches.reduce<CharSet | null>(
        (acc, b) => (b.headVar !== null ? (acc !== null ? acc | b.headVar : b.headVar) : acc),
        null,
      );
  const reducedTail = isLookaround
    ? null
    : branches.reduce<CharSet | null>(
        (acc, b) => (b.tailVar !== null ? (acc !== null ? acc | b.tailVar : b.tailVar) : acc),
        null,
      );
  const headVar =
    !isLookaround && nullable && seenChars !== 0n
      ? reducedHead !== null
        ? reducedHead | seenChars
        : seenChars
      : reducedHead;
  const tailVar =
    !isLookaround && nullable && seenChars !== 0n
      ? reducedTail !== null
        ? reducedTail | seenChars
        : seenChars
      : reducedTail;
  const hasAmbiguousChoice =
    !isLookaround && (hasBranchOverlap || branches.some((b) => b.hasAmbiguousChoice));

  return {
    nextPos: pos,
    summary: {
      unsafe: multiNullable || branches.some((b) => b.unsafe),
      nullable,
      hasQuant: branches.length > 1 || branches.some((b) => b.hasQuant),
      hasAmbiguousChoice,
      factor: isLookaround
        ? 1
        : Math.max(branches.length > 1 ? branches.length : 1, ...branches.map((b) => b.factor)),
      wildcards: Math.max(0, ...branches.map((b) => b.wildcards)),
      headVar,
      headUnbounded: !isLookaround && branches.some((b) => b.headUnbounded),
      tailVar,
      tailUnbounded: !isLookaround && branches.some((b) => b.tailUnbounded),
      allChars: isLookaround ? 0n : seenChars,
      clears: (tail: CharSet): boolean => !nullable && branches.every((b) => b.clears(tail)),
    },
  };
}

/**
 * Returns `true` when `pattern` contains structural ReDoS hazards such as nested/alternating
 * quantified groups, overlapping unbounded/variable quantifiers, multiple wildcards per
 * alternation branch, or backreferences.
 */
export function isUnsafePayeeLinkRegex(pattern: string): boolean {
  const captures = countCaptures(pattern);
  let pos = 0;
  while (pos < pattern.length) {
    const branch = parseBranch(pattern, pos, false, captures);
    if (!branch || branch.summary.unsafe) return true;
    pos = branch.nextPos;
    if (pattern[pos] === '|') pos++;
    else break;
  }
  return pos !== pattern.length;
}
