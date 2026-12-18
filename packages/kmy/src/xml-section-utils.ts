// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Shared section-element and lossless entity metadata (`kmyMeta`) helpers for
 * `@twinentry/kmy` XML codecs.
 */

import type {
  KmyPassthroughMeta,
  KmyXmlDialect,
  RawXmlChild,
  RawXmlElement,
} from '@twinentry/core';
import { tTag } from './attrs.js';
import { buildKvpElement, parseKvpElement } from './kvp.js';
import { childElements, firstChildElement } from './xml-ast.js';

export function buildSectionElement(
  tagUpper: string,
  dialect: KmyXmlDialect,
  children: readonly RawXmlElement[],
  options?: { readonly includeCount?: boolean; readonly selfClosingWhenEmpty?: boolean },
): RawXmlElement {
  const includeCount = options?.includeCount ?? true;
  return {
    kind: 'element',
    tag: tTag(tagUpper, dialect),
    attrs: includeCount ? [['count', String(children.length)]] : [],
    ...(options?.selfClosingWhenEmpty ? { selfClosing: children.length === 0 } : {}),
    children: [...children],
  };
}

export function parseEntityMeta(
  el: RawXmlElement,
  knownChildTagsUpper: ReadonlySet<string> = new Set(['KEYVALUEPAIRS']),
): {
  readonly kvp: Record<string, string>;
  readonly extraChildren: readonly RawXmlElement[];
  readonly kmyMeta: KmyPassthroughMeta;
} {
  const kvp = parseKvpElement(firstChildElement(el, 'KEYVALUEPAIRS'));
  const extraChildren = childElements(el).filter(
    (c) => !knownChildTagsUpper.has(c.tag.toUpperCase()),
  );
  const kmyMeta: KmyPassthroughMeta = {
    rawAttrs: el.attrs,
    kvp: Object.keys(kvp).length > 0 ? kvp : undefined,
    extraChildren: extraChildren.length > 0 ? extraChildren : undefined,
  };
  return { kvp, extraChildren, kmyMeta };
}

export function appendEntityMetaChildren(
  children: RawXmlChild[],
  kvp: Readonly<Record<string, string>> | undefined,
  extraChildren: readonly RawXmlElement[] | undefined,
  dialect: KmyXmlDialect,
  order: 'kvp-first' | 'extras-first' = 'kvp-first',
  excludeExtraTagUpper?: string,
): void {
  const pushExtras = (): void => {
    for (const extra of extraChildren ?? []) {
      if (excludeExtraTagUpper && extra.tag.toUpperCase() === excludeExtraTagUpper) continue;
      children.push(extra);
    }
  };
  const pushKvp = (): void => {
    if (!kvp) return;
    const kvpNode = buildKvpElement(kvp, dialect);
    if (kvpNode) children.push(kvpNode);
  };

  if (order === 'extras-first') {
    pushExtras();
    pushKvp();
  } else {
    pushKvp();
    pushExtras();
  }
}
