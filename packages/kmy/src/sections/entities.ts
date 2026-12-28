// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Lossless KMyMoney XML codec for `<INSTITUTIONS>`, `<PAYEES>`, and `<TAGS>`.
 */

import {
  parseNumericIdSuffix,
  resolvePayeeMatchConfig,
  sanitizePayeeMatchKeys,
  type Institution,
  type KmyXmlDialect,
  type Payee,
  type PayeeLinkRule,
  type PayeeMatchType,
  type RawXmlChild,
  type RawXmlElement,
  type Tag,
} from '@twinentry/core';
import { findRawAttrValue, mergeRawAttrs, tTag } from '../attrs.js';
import { deriveUuid, syncUuidIntoKvp } from '../kvp.js';
import {
  appendEntityMetaChildren,
  buildSectionElement,
  parseEntityMeta,
} from '../xml-section-builder.js';
import { childElements, firstChildElement, getAttr } from '../xml-ast.js';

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

function parseRawPayeeMatchFields(rawAttrs: ReadonlyArray<readonly [string, string]> | undefined): {
  readonly matchingEnabled: boolean;
  readonly usingMatchKey?: boolean;
  readonly matchIgnoreCase?: boolean;
  readonly matchKeys?: readonly string[];
  readonly matchType: PayeeMatchType;
} {
  const enabledAttr = findRawAttrValue(rawAttrs, 'matchingenabled');
  const matchingEnabled = Boolean(enabledAttr && enabledAttr !== '0');
  if (!matchingEnabled) {
    return {
      matchingEnabled: false,
      matchType: 'disabled',
    };
  }

  const usingAttr = findRawAttrValue(rawAttrs, 'usingmatchkey');
  const ignoreAttr = findRawAttrValue(rawAttrs, 'matchignorecase');
  const matchKeyAttr = findRawAttrValue(rawAttrs, 'matchkey');

  const usingMatchKey =
    usingAttr !== undefined
      ? usingAttr !== '0' && usingAttr !== ''
      : Boolean(matchKeyAttr && matchKeyAttr !== '^$' && /\S/.test(matchKeyAttr));
  const matchIgnoreCase =
    ignoreAttr !== undefined ? ignoreAttr !== '0' && ignoreAttr !== '' : false;

  if (usingMatchKey) {
    const rawParts = matchKeyAttr
      ? matchKeyAttr.includes('\n')
        ? matchKeyAttr.split('\n')
        : matchKeyAttr.split(';')
      : [];
    const cleaned = sanitizePayeeMatchKeys(rawParts);
    return {
      matchingEnabled: true,
      usingMatchKey: true,
      matchIgnoreCase,
      matchKeys: cleaned.length > 0 ? cleaned : undefined,
      matchType: 'keys',
    };
  }

  const isExact = matchKeyAttr === '^$';
  return {
    matchingEnabled: true,
    usingMatchKey: false,
    matchIgnoreCase,
    matchType: isExact ? 'name-exact' : 'name',
  };
}

const KVP_PAYEE_LINK_PATTERN = 'te-link-pattern';
const KVP_PAYEE_LINK_URL = 'te-link-url';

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
    const matchFields = parseRawPayeeMatchFields(pEl.attrs);

    const rawPattern = pKvp[KVP_PAYEE_LINK_PATTERN];
    const rawUrl = pKvp[KVP_PAYEE_LINK_URL];
    const linkRule: PayeeLinkRule | undefined =
      rawPattern && rawUrl && rawPattern.trim().length > 0 && rawUrl.trim().length > 0
        ? { pattern: rawPattern, urlTemplate: rawUrl }
        : undefined;

    const cleanKvp: Record<string, string> = { ...pKvp };
    delete cleanKvp[KVP_PAYEE_LINK_PATTERN];
    delete cleanKvp[KVP_PAYEE_LINK_URL];
    const nextKmyMeta = {
      ...kmyMeta,
      kvp: Object.keys(cleanKvp).length > 0 ? cleanKvp : undefined,
    };

    payees[id] = {
      id,
      uuid: deriveUuid(id, pKvp),
      name: getAttr(pEl, 'name') ?? id,
      email: getAttr(pEl, 'email') || undefined,
      reference: getAttr(pEl, 'reference') || undefined,
      notes: getAttr(pEl, 'notes') || undefined,
      defaultAccountId: getAttr(pEl, 'defaultaccountid') || undefined,
      ...matchFields,
      ...(linkRule ? { linkRule } : {}),
      kmyMeta: nextKmyMeta,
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
      delete pKvp[KVP_PAYEE_LINK_PATTERN];
      delete pKvp[KVP_PAYEE_LINK_URL];
      if (
        p.linkRule &&
        p.linkRule.pattern.trim().length > 0 &&
        p.linkRule.urlTemplate.trim().length > 0
      ) {
        pKvp[KVP_PAYEE_LINK_PATTERN] = p.linkRule.pattern;
        pKvp[KVP_PAYEE_LINK_URL] = p.linkRule.urlTemplate;
      }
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
      const currentCfg = resolvePayeeMatchConfig(p);
      const origCfg = rawAttrs ? resolvePayeeMatchConfig(parseRawPayeeMatchFields(rawAttrs)) : null;
      const matchUnchanged =
        Boolean(origCfg) &&
        origCfg!.matchType === currentCfg.matchType &&
        origCfg!.matchIgnoreCase === currentCfg.matchIgnoreCase &&
        origCfg!.matchKeys.length === currentCfg.matchKeys.length &&
        origCfg!.matchKeys.every((k, i) => k === currentCfg.matchKeys[i]);

      let matchingEnabledAttr: string;
      let usingMatchKeyAttr: string | undefined;
      let matchIgnoreCaseAttr: string | undefined;
      let matchKeyAttr: string | undefined;

      if (matchUnchanged && rawAttrs) {
        matchingEnabledAttr =
          findRawAttrValue(rawAttrs, 'matchingenabled') ??
          (currentCfg.matchType !== 'disabled' ? '1' : '0');
        usingMatchKeyAttr = findRawAttrValue(rawAttrs, 'usingmatchkey');
        matchIgnoreCaseAttr = findRawAttrValue(rawAttrs, 'matchignorecase');
        matchKeyAttr = findRawAttrValue(rawAttrs, 'matchkey');
      } else if (currentCfg.matchType === 'disabled') {
        matchingEnabledAttr = '0';
        usingMatchKeyAttr = undefined;
        matchIgnoreCaseAttr = undefined;
        matchKeyAttr = undefined;
      } else {
        matchingEnabledAttr = '1';
        usingMatchKeyAttr = currentCfg.matchType === 'keys' ? '1' : '0';
        matchIgnoreCaseAttr = currentCfg.matchIgnoreCase ? '1' : '0';
        matchKeyAttr =
          currentCfg.matchType === 'keys'
            ? currentCfg.matchKeys.length === 1
              ? `${currentCfg.matchKeys[0]}\n`
              : currentCfg.matchKeys.join('\n')
            : currentCfg.matchType === 'name-exact'
              ? '^$'
              : '';
      }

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
            ['matchingenabled', matchingEnabledAttr],
            ['usingmatchkey', usingMatchKeyAttr],
            ['matchignorecase', matchIgnoreCaseAttr],
            ['matchkey', matchKeyAttr],
            ['defaultaccountid', p.defaultAccountId],
            ['notes', p.notes],
          ],
          new Set(['defaultaccountid', 'usingmatchkey', 'matchignorecase', 'matchkey', 'notes']),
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
