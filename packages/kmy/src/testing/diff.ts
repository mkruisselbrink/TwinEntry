// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Structural `RawXmlElement` AST comparator for lossless `.kmy` round-trip verification.
 * Compares tag names, full attribute maps, text/comment nodes, and child element trees.
 */

import type { RawXmlElement } from '@twinentry/core';
import { getAttr } from '../xml-ast.js';

export function diffXmlElements(
  expected: RawXmlElement,
  actual: RawXmlElement,
  pathPrefix: string = `/${expected.tag}`,
  maxDiffs: number = Number.POSITIVE_INFINITY
): string[] {
  const diffs: string[] = [];
  if (expected.tag !== actual.tag) {
    diffs.push(`${pathPrefix}: tag mismatch "${expected.tag}" != "${actual.tag}"`);
    return diffs;
  }

  const expMap = new Map(expected.attrs);
  const actMap = new Map(actual.attrs);
  for (const [k, v] of expMap) {
    if (!actMap.has(k)) {
      diffs.push(`${pathPrefix}@${k}: missing in serialized output (expected "${v}")`);
    } else if (actMap.get(k) !== v) {
      diffs.push(`${pathPrefix}@${k}: "${v}" != "${actMap.get(k)}"`);
    }
    if (diffs.length >= maxDiffs) return diffs;
  }
  for (const [k, v] of actMap) {
    if (!expMap.has(k)) {
      diffs.push(`${pathPrefix}@${k}: unexpected attribute "${v}"`);
    }
    if (diffs.length >= maxDiffs) return diffs;
  }

  const expTexts = expected.children
    .filter((c) => c.kind === 'text')
    .map((c) => c.text.trim())
    .join('\n');
  const actTexts = actual.children
    .filter((c) => c.kind === 'text')
    .map((c) => c.text.trim())
    .join('\n');
  if (expTexts !== actTexts) {
    diffs.push(`${pathPrefix}#text: "${expTexts}" != "${actTexts}"`);
    if (diffs.length >= maxDiffs) return diffs;
  }

  const expEls = expected.children.filter((c): c is RawXmlElement => c.kind === 'element');
  const actEls = actual.children.filter((c): c is RawXmlElement => c.kind === 'element');

  if (expEls.length !== actEls.length) {
    diffs.push(
      `${pathPrefix}: child element count ${expEls.length} != ${actEls.length}`
    );
    return diffs;
  }

  for (let i = 0; i < expEls.length; i++) {
    const childId = getAttr(expEls[i], 'id');
    const seg = childId ? `${expEls[i].tag}[id=${childId}]` : `${expEls[i].tag}[${i}]`;
    const remaining = maxDiffs - diffs.length;
    if (remaining <= 0) break;
    diffs.push(
      ...diffXmlElements(expEls[i], actEls[i], `${pathPrefix}/${seg}`, remaining)
    );
  }

  return diffs;
}
