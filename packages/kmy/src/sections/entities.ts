// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Lossless KMyMoney XML codec for `<INSTITUTIONS>`, `<PAYEES>`, and `<TAGS>`.
 */

import {
  parseNumericIdSuffix,
  type Institution,
  type KmyXmlDialect,
  type Payee,
  type RawXmlChild,
  type RawXmlElement,
  type Tag,
} from '@twinentry/core';
import { findRawAttrValue, mergeRawAttrs, tTag } from './../attrs.js';
import { deriveUuid, syncUuidIntoKvp } from './../kvp.js';
import {
  appendEntityMetaChildren,
  buildSectionElement,
  parseEntityMeta,
} from './../section-helpers.js';
import { childElements, firstChildElement, getAttr } from './../xml-ast.js';

export function parseInstitutionsSection(institutionsEl: RawXmlElement | undefined): {
  readonly institutions: Record<string, Institution>;
  readonly maxInstitution: number;
} {
  const institutions: Record<string, Institution> = {};
  let maxInstitution = 0;
  if (!institutionsEl) return { institutions, maxInstitution };

  for (const iEl of childElements(institutionsEl, 'INSTITUTION')) {
    const id = getAttr(iEl, 'id');
    if (!id) continue;
    maxInstitution = Math.max(maxInstitution, parseNumericIdSuffix(id));
    const addrEl = firstChildElement(iEl, 'ADDRESS');
    const { kvp: iKvp, extraChildren } = parseEntityMeta(
      iEl,
      new Set(['ADDRESS', 'ACCOUNTIDS', 'KEYVALUEPAIRS']),
    );
    institutions[id] = {
      id,
      uuid: deriveUuid(id, iKvp),
      name: getAttr(iEl, 'name') ?? id,
      manager: getAttr(iEl, 'manager'),
      routingCode: getAttr(iEl, 'sortcode'),
      street: addrEl ? getAttr(addrEl, 'street') : undefined,
      city: addrEl ? getAttr(addrEl, 'city') : undefined,
      postcode: addrEl ? (getAttr(addrEl, 'zip') ?? getAttr(addrEl, 'postcode')) : undefined,
      telephone: addrEl ? getAttr(addrEl, 'telephone') : undefined,
      kmyMeta: {
        rawAttrs: iEl.attrs,
        kvp: Object.keys(iKvp).length > 0 ? iKvp : undefined,
        extraChildren: addrEl ? [addrEl, ...extraChildren] : extraChildren,
      },
    };
  }
  return { institutions, maxInstitution };
}

export function serializeInstitutionsSection(
  institutions: Readonly<Record<string, Institution>>,
  instAccountsMap: ReadonlyMap<string, readonly string[]>,
  dialect: KmyXmlDialect,
): RawXmlElement {
  const instIds = Object.keys(institutions);
  return buildSectionElement(
    'INSTITUTIONS',
    dialect,
    instIds.map((id) => {
      const inst = institutions[id];
      const origAddr = inst.kmyMeta?.extraChildren?.find((c) => c.tag.toUpperCase() === 'ADDRESS');
      const postcodeKey =
        origAddr && findRawAttrValue(origAddr.attrs, 'postcode') !== undefined ? 'postcode' : 'zip';
      const addrNode: RawXmlElement = origAddr
        ? {
            ...origAddr,
            attrs: mergeRawAttrs(origAddr.attrs, [
              ['street', inst.street ?? ''],
              ['city', inst.city ?? ''],
              [postcodeKey, inst.postcode ?? ''],
              ['telephone', inst.telephone ?? ''],
            ]),
          }
        : {
            kind: 'element',
            tag: tTag('ADDRESS', dialect),
            attrs: [
              ['street', inst.street ?? ''],
              ['city', inst.city ?? ''],
              ['zip', inst.postcode ?? ''],
              ['telephone', inst.telephone ?? ''],
            ],
            children: [],
            selfClosing: true,
          };

      const acctRefs = instAccountsMap.get(id) ?? [];
      const children: RawXmlChild[] = [
        addrNode,
        {
          kind: 'element',
          tag: tTag('ACCOUNTIDS', dialect),
          attrs: [],
          children: acctRefs.map((aId) => ({
            kind: 'element',
            tag: tTag('ACCOUNTID', dialect),
            attrs: [['id', aId]],
            children: [],
            selfClosing: true,
          })),
          selfClosing: acctRefs.length === 0,
        },
      ];
      const instKvp = syncUuidIntoKvp(inst.id, inst.uuid, inst.kmyMeta?.kvp);
      appendEntityMetaChildren(
        children,
        instKvp,
        inst.kmyMeta?.extraChildren,
        dialect,
        'kvp-first',
        'ADDRESS',
      );

      return {
        kind: 'element',
        tag: tTag('INSTITUTION', dialect),
        attrs: mergeRawAttrs(inst.kmyMeta?.rawAttrs, [
          ['id', inst.id],
          ['name', inst.name],
          ['manager', inst.manager ?? ''],
          ['sortcode', inst.routingCode ?? ''],
        ]),
        children,
      };
    }),
  );
}

export function parsePayeesSection(payeesEl: RawXmlElement | undefined): {
  readonly payees: Record<string, Payee>;
  readonly maxPayee: number;
} {
  const payees: Record<string, Payee> = {};
  let maxPayee = 0;
  if (!payeesEl) return { payees, maxPayee };

  for (const pEl of childElements(payeesEl, 'PAYEE')) {
    const id = getAttr(pEl, 'id');
    if (!id) continue;
    maxPayee = Math.max(maxPayee, parseNumericIdSuffix(id));
    const { kvp: pKvp, kmyMeta } = parseEntityMeta(pEl);
    const matchKeyAttr = getAttr(pEl, 'matchkey');
    payees[id] = {
      id,
      uuid: deriveUuid(id, pKvp),
      name: getAttr(pEl, 'name') ?? id,
      email: getAttr(pEl, 'email') || undefined,
      reference: getAttr(pEl, 'reference') || undefined,
      notes: getAttr(pEl, 'notes') || undefined,
      defaultAccountId: getAttr(pEl, 'defaultaccountid') || undefined,
      matchingEnabled: getAttr(pEl, 'matchingenabled') === '1',
      matchKeys: matchKeyAttr
        ? matchKeyAttr
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined,
      kmyMeta,
    };
  }
  return { payees, maxPayee };
}

export function serializePayeesSection(
  payees: Readonly<Record<string, Payee>>,
  dialect: KmyXmlDialect,
): RawXmlElement {
  const payeeIds = Object.keys(payees);
  return buildSectionElement(
    'PAYEES',
    dialect,
    payeeIds.map((id) => {
      const p = payees[id];
      const pKvp = syncUuidIntoKvp(p.id, p.uuid, p.kmyMeta?.kvp);
      const children: RawXmlChild[] = [...(p.kmyMeta?.extraChildren ?? [])];
      if (!children.some((c) => c.kind === 'element' && c.tag.toUpperCase() === 'ADDRESS')) {
        children.unshift({
          kind: 'element',
          tag: tTag('ADDRESS', dialect),
          attrs: [
            ['street', ''],
            ['city', ''],
            ['state', ''],
            ['zip', ''],
            ['telephone', ''],
          ],
          children: [],
          selfClosing: true,
        });
      }
      appendEntityMetaChildren(children, pKvp, undefined, dialect);

      const rawAttrs = p.kmyMeta?.rawAttrs;
      const origMatchKey = findRawAttrValue(rawAttrs, 'matchkey');
      const serializedMatchKey =
        p.matchKeys && p.matchKeys.length > 0
          ? origMatchKey !== undefined &&
            origMatchKey
              .split('\n')
              .map((s) => s.trim())
              .filter(Boolean)
              .join('\n') === p.matchKeys.join('\n')
            ? origMatchKey
            : p.matchKeys.join('\n')
          : undefined;

      return {
        kind: 'element',
        tag: tTag('PAYEE', dialect),
        attrs: mergeRawAttrs(
          rawAttrs,
          [
            ['id', p.id],
            ['name', p.name],
            ['reference', p.reference ?? ''],
            ['email', p.email ?? ''],
            ['matchingenabled', p.matchingEnabled ? '1' : '0'],
            ['defaultaccountid', p.defaultAccountId],
            ['matchkey', serializedMatchKey],
            ['notes', p.notes],
          ],
          new Set(['defaultaccountid', 'matchkey', 'notes']),
        ),
        children,
      };
    }),
  );
}

export function parseTagsSection(tagsEl: RawXmlElement | undefined): {
  readonly tags: Record<string, Tag>;
  readonly maxTag: number;
} {
  const tags: Record<string, Tag> = {};
  let maxTag = 0;
  if (!tagsEl) return { tags, maxTag };

  for (const gEl of childElements(tagsEl, 'TAG')) {
    const id = getAttr(gEl, 'id');
    if (!id) continue;
    maxTag = Math.max(maxTag, parseNumericIdSuffix(id));
    const { kvp: gKvp, kmyMeta } = parseEntityMeta(gEl);
    tags[id] = {
      id,
      uuid: deriveUuid(id, gKvp),
      name: getAttr(gEl, 'name') ?? id,
      color: getAttr(gEl, 'tagcolor') || undefined,
      closed: getAttr(gEl, 'closed') === '1',
      notes: getAttr(gEl, 'notes') || undefined,
      kmyMeta,
    };
  }
  return { tags, maxTag };
}

export function serializeTagsSection(
  tags: Readonly<Record<string, Tag>>,
  dialect: KmyXmlDialect,
): RawXmlElement {
  const tagIds = Object.keys(tags);
  return buildSectionElement(
    'TAGS',
    dialect,
    tagIds.map((id) => {
      const g = tags[id];
      const gKvp = syncUuidIntoKvp(g.id, g.uuid, g.kmyMeta?.kvp);
      const children: RawXmlChild[] = [];
      appendEntityMetaChildren(children, gKvp, g.kmyMeta?.extraChildren, dialect);
      return {
        kind: 'element',
        tag: tTag('TAG', dialect),
        attrs: mergeRawAttrs(
          g.kmyMeta?.rawAttrs,
          [
            ['id', g.id],
            ['name', g.name],
            ['closed', g.closed ? '1' : '0'],
            ['tagcolor', g.color ?? '#000000'],
            ['notes', g.notes],
          ],
          new Set(['notes']),
        ),
        children,
        selfClosing: children.length === 0,
      };
    }),
  );
}
