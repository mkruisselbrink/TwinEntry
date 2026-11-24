// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Attribute merging, dialect tag formatting, strict rational parsing, and equivalence-preserving
 * serialization helpers for KMyMoney XML elements.
 */

import {
  eqRational,
  formatRational,
  parseRational,
  tryParseRational,
  type IsoDate,
  type KmyXmlDialect,
  type Rational,
} from '@twinentry/core';

export function tTag(upperName: string, dialect: KmyXmlDialect): string {
  return dialect === 'kmy-5.2-lower' ? upperName.toLowerCase() : upperName;
}

export function extractIsoDatePrefix(raw: string | undefined): IsoDate | undefined {
  if (!raw) return undefined;
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(raw.trim());
  return m ? m[1] : undefined;
}

export function normalizeIsoPrefix(
  raw: string | undefined,
  fallback: IsoDate = '1970-01-01'
): IsoDate {
  return extractIsoDatePrefix(raw) ?? fallback;
}

export function findRawAttrValue(
  rawAttrs: ReadonlyArray<readonly [string, string]> | undefined,
  attrName: string
): string | undefined {
  if (!rawAttrs) return undefined;
  const lower = attrName.toLowerCase();
  for (const [k, v] of rawAttrs) {
    if (k === attrName || k.toLowerCase() === lower) {
      return v;
    }
  }
  return undefined;
}

export function preserveDateAttrIfEquivalent(
  currentDate: IsoDate | undefined,
  rawAttrs: ReadonlyArray<readonly [string, string]> | undefined,
  attrName: string,
  emptyDefault: string | undefined = ''
): string | undefined {
  const orig = findRawAttrValue(rawAttrs, attrName);
  if (!currentDate) {
    if (orig === '') return '';
    return emptyDefault;
  }
  if (orig !== undefined && extractIsoDatePrefix(orig) === currentDate) {
    return orig;
  }
  return currentDate;
}

export function parseStrictRationalAttr(
  raw: string | undefined,
  contextLabel: string,
  allowEmptyZero: boolean = false
): Rational {
  if (raw === undefined || raw.trim() === '') {
    if (allowEmptyZero) {
      return { num: 0n, denom: 1n };
    }
    throw new SyntaxError(`Missing required rational attribute for ${contextLabel}`);
  }
  try {
    return parseRational(raw);
  } catch {
    throw new SyntaxError(
      `Invalid rational attribute "${raw}" in ${contextLabel}`
    );
  }
}

export function formatPreservingRational(
  current: Rational,
  rawAttrs: ReadonlyArray<readonly [string, string]> | undefined,
  attrName: string
): string {
  const orig = findRawAttrValue(rawAttrs, attrName);
  if (orig !== undefined) {
    const parsed = tryParseRational(orig);
    if (parsed && eqRational(parsed, current)) {
      return orig;
    }
  }
  return formatRational(current);
}

export function mergeRawAttrs(
  rawAttrs: ReadonlyArray<readonly [string, string]> | undefined,
  updates: ReadonlyArray<readonly [string, string | undefined]>,
  omitIfMissingInRaw: ReadonlySet<string> = new Set()
): Array<readonly [string, string]> {
  const updateMap = new Map<string, string | undefined>();
  for (const [k, v] of updates) {
    updateMap.set(k, v);
  }

  const out: Array<readonly [string, string]> = [];
  const seenLower = new Set<string>();

  if (rawAttrs) {
    for (const [origKey, origVal] of rawAttrs) {
      const lower = origKey.toLowerCase();
      seenLower.add(lower);
      let matchedKey: string | undefined;
      for (const cand of updateMap.keys()) {
        if (cand === origKey || cand.toLowerCase() === lower) {
          matchedKey = cand;
          break;
        }
      }
      if (matchedKey !== undefined) {
        const nextVal = updateMap.get(matchedKey);
        if (nextVal !== undefined) {
          out.push([origKey, nextVal]);
        } else if (origVal === '') {
          out.push([origKey, '']);
        }
      } else {
        out.push([origKey, origVal]);
      }
    }
  }

  for (const [k, v] of updates) {
    if (v === undefined) continue;
    if (seenLower.has(k.toLowerCase())) continue;
    if (rawAttrs && omitIfMissingInRaw.has(k) && v === '') continue;
    out.push([k, v]);
    seenLower.add(k.toLowerCase());
  }

  return out;
}
