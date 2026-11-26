// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Parsing and lossless serialization for `<CURRENCIES>`, `<SECURITIES>`, `<PRICES>`,
 * `<INSTITUTIONS>`, `<PAYEES>`, `<TAGS>`, `<ACCOUNTS>`, and `<REPORTS>`.
 */

import {
  COMMON_CURRENCIES,
  formatRational,
  parseNumericIdSuffix,
  type Account,
  type AccountType,
  type CurrencyDef,
  type Institution,
  type IsoDate,
  type KmyXmlDialect,
  type Payee,
  type PriceEntry,
  type RawXmlChild,
  type RawXmlElement,
  type SavedReportConfig,
  type SecurityDef,
  type Tag,
} from '@twinentry/core';
import {
  extractIsoDatePrefix,
  findRawAttrValue,
  formatPreservingRational,
  mergeRawAttrs,
  normalizeIsoPrefix,
  parseStrictRationalAttr,
  preserveDateAttrIfEquivalent,
  tTag,
} from './../attrs.js';
import {
  ACCOUNT_TYPE_FROM_KMY,
  ACCOUNT_TYPE_TO_KMY,
  decodeSecurityType,
  encodeSecurityType,
} from './../enums.js';
import {
  buildKvpElement,
  deriveUuid,
  formatReconciliationHistoryKvp,
  parseKvpElement,
  parseLoanFromKvp,
  parseReconciliationHistoryKvp,
  syncLoanIntoKvp,
  syncUuidIntoKvp,
} from './../kvp.js';
import { childElements, firstChildElement, getAttr } from './../xml-ast.js';

export function parseCurrenciesSection(
  currenciesEl: RawXmlElement | undefined
): Record<string, CurrencyDef> {
  const currencies: Record<string, CurrencyDef> = {};
  if (!currenciesEl) {
    for (const c of COMMON_CURRENCIES) {
      currencies[c.id] = c;
    }
    return currencies;
  }

  for (const cEl of childElements(currenciesEl, 'CURRENCY')) {
    const id = getAttr(cEl, 'id');
    if (!id) continue;
    const cKvp = parseKvpElement(firstChildElement(cEl, 'KEYVALUEPAIRS'));
    const rmAttr = getAttr(cEl, 'rounding-method');
    currencies[id] = {
      id,
      name: getAttr(cEl, 'name') ?? id,
      symbol: getAttr(cEl, 'symbol') ?? id,
      smallestCashFraction: Number(getAttr(cEl, 'scf') ?? '100') || 100,
      smallestAccountFraction: Number(getAttr(cEl, 'saf') ?? '100') || 100,
      pricePrecision: Number(getAttr(cEl, 'pp') ?? '4') || 4,
      roundingMethod: rmAttr !== undefined ? Number(rmAttr) : undefined,
      kmyMeta: {
        rawAttrs: cEl.attrs,
        kvp: Object.keys(cKvp).length > 0 ? cKvp : undefined,
      },
    };
  }
  return currencies;
}

export function serializeCurrenciesSection(
  currencies: Readonly<Record<string, CurrencyDef>>,
  dialect: KmyXmlDialect
): RawXmlElement {
  const curIds = Object.keys(currencies);
  return {
    kind: 'element',
    tag: tTag('CURRENCIES', dialect),
    attrs: [['count', String(curIds.length)]],
    children: curIds.map((id) => {
      const c = currencies[id];
      const rawAttrs = c.kmyMeta?.rawAttrs;
      const kvpNode = c.kmyMeta?.kvp ? buildKvpElement(c.kmyMeta.kvp, dialect) : null;
      return {
        kind: 'element',
        tag: tTag('CURRENCY', dialect),
        attrs: mergeRawAttrs(rawAttrs, [
          ['id', c.id],
          ['name', c.name],
          ['symbol', c.symbol],
          ['type', findRawAttrValue(rawAttrs, 'type') ?? '3'],
          [
            'rounding-method',
            c.roundingMethod !== undefined
              ? String(c.roundingMethod)
              : (findRawAttrValue(rawAttrs, 'rounding-method') ?? '0'),
          ],
          ['saf', String(c.smallestAccountFraction)],
          ['pp', String(c.pricePrecision)],
          ['scf', String(c.smallestCashFraction)],
        ]),
        children: kvpNode ? [kvpNode] : [],
        selfClosing: !kvpNode,
      };
    }),
  };
}

export function parseSecuritiesSection(
  securitiesEl: RawXmlElement | undefined,
  baseCurrencyId: string
): { readonly securities: Record<string, SecurityDef>; readonly maxSecurity: number } {
  const securities: Record<string, SecurityDef> = {};
  let maxSecurity = 0;
  if (!securitiesEl) return { securities, maxSecurity };

  for (const sEl of childElements(securitiesEl, 'SECURITY')) {
    const id = getAttr(sEl, 'id');
    if (!id) continue;
    maxSecurity = Math.max(maxSecurity, parseNumericIdSuffix(id));
    const sKvp = parseKvpElement(firstChildElement(sEl, 'KEYVALUEPAIRS'));
    const rmAttr = getAttr(sEl, 'rounding-method');
    securities[id] = {
      id,
      uuid: deriveUuid(id, sKvp),
      name: getAttr(sEl, 'name') ?? id,
      symbol: getAttr(sEl, 'symbol') ?? id,
      type: decodeSecurityType(getAttr(sEl, 'type')),
      tradingCurrency: getAttr(sEl, 'trading-currency') ?? baseCurrencyId,
      tradingMarket: getAttr(sEl, 'trading-market'),
      smallestAccountFraction: Number(getAttr(sEl, 'saf') ?? '100') || 100,
      pricePrecision: Number(getAttr(sEl, 'pp') ?? '4') || 4,
      roundingMethod: rmAttr !== undefined ? Number(rmAttr) : undefined,
      kmyMeta: {
        rawAttrs: sEl.attrs,
        kvp: Object.keys(sKvp).length > 0 ? sKvp : undefined,
      },
    };
  }
  return { securities, maxSecurity };
}

export function serializeSecuritiesSection(
  securities: Readonly<Record<string, SecurityDef>>,
  dialect: KmyXmlDialect
): RawXmlElement {
  const secIds = Object.keys(securities);
  return {
    kind: 'element',
    tag: tTag('SECURITIES', dialect),
    attrs: [['count', String(secIds.length)]],
    children: secIds.map((id) => {
      const sec = securities[id];
      const rawAttrs = sec.kmyMeta?.rawAttrs;
      const secKvp = syncUuidIntoKvp(sec.id, sec.uuid, sec.kmyMeta?.kvp);
      const kvpNode = buildKvpElement(secKvp, dialect);
      return {
        kind: 'element',
        tag: tTag('SECURITY', dialect),
        attrs: mergeRawAttrs(rawAttrs, [
          ['id', sec.id],
          ['name', sec.name],
          ['symbol', sec.symbol],
          ['type', encodeSecurityType(sec.type)],
          [
            'rounding-method',
            sec.roundingMethod !== undefined
              ? String(sec.roundingMethod)
              : (findRawAttrValue(rawAttrs, 'rounding-method') ?? '7'),
          ],
          ['saf', String(sec.smallestAccountFraction)],
          ['pp', String(sec.pricePrecision)],
          ['trading-currency', sec.tradingCurrency],
          ['trading-market', sec.tradingMarket ?? ''],
        ]),
        children: kvpNode ? [kvpNode] : [],
        selfClosing: !kvpNode,
      };
    }),
  };
}

export function parsePricesSection(
  pricesEl: RawXmlElement | undefined,
  createdDate: IsoDate
): PriceEntry[] {
  const prices: PriceEntry[] = [];
  if (!pricesEl) return prices;

  for (const pairEl of childElements(pricesEl, 'PRICEPAIR')) {
    const fromId = getAttr(pairEl, 'from') ?? '';
    const toId = getAttr(pairEl, 'to') ?? '';
    if (!fromId || !toId) continue;
    for (const pEl of childElements(pairEl, 'PRICE')) {
      const date = normalizeIsoPrefix(getAttr(pEl, 'date'), createdDate);
      const rate = parseStrictRationalAttr(
        getAttr(pEl, 'price'),
        `price ${fromId}->${toId} (${date})`
      );
      prices.push({
        fromId,
        toId,
        date,
        rate,
        source: getAttr(pEl, 'source') ?? 'User',
        kmyMeta: { rawAttrs: pEl.attrs },
      });
    }
  }
  return prices;
}

export function serializePricesSection(
  prices: readonly PriceEntry[],
  dialect: KmyXmlDialect
): RawXmlElement {
  const pairGroups = new Map<
    string,
    { fromId: string; toId: string; entries: PriceEntry[] }
  >();
  for (const p of prices) {
    const key = `${p.fromId}\u0000${p.toId}`;
    let grp = pairGroups.get(key);
    if (!grp) {
      grp = { fromId: p.fromId, toId: p.toId, entries: [] };
      pairGroups.set(key, grp);
    }
    grp.entries.push(p);
  }
  return {
    kind: 'element',
    tag: tTag('PRICES', dialect),
    attrs: [['count', String(pairGroups.size)]],
    children: Array.from(pairGroups.values()).map((grp) => ({
      kind: 'element',
      tag: tTag('PRICEPAIR', dialect),
      attrs: [
        ['from', grp.fromId],
        ['to', grp.toId],
      ],
      children: grp.entries.map((e) => ({
        kind: 'element',
        tag: tTag('PRICE', dialect),
        attrs: mergeRawAttrs(e.kmyMeta?.rawAttrs, [
          [
            'date',
            preserveDateAttrIfEquivalent(e.date, e.kmyMeta?.rawAttrs, 'date') ?? e.date,
          ],
          ['price', formatPreservingRational(e.rate, e.kmyMeta?.rawAttrs, 'price')],
          ['source', e.source],
        ]),
        children: [],
        selfClosing: true,
      })),
    })),
  };
}

export function parseInstitutionsSection(
  institutionsEl: RawXmlElement | undefined
): { readonly institutions: Record<string, Institution>; readonly maxInstitution: number } {
  const institutions: Record<string, Institution> = {};
  let maxInstitution = 0;
  if (!institutionsEl) return { institutions, maxInstitution };

  for (const iEl of childElements(institutionsEl, 'INSTITUTION')) {
    const id = getAttr(iEl, 'id');
    if (!id) continue;
    maxInstitution = Math.max(maxInstitution, parseNumericIdSuffix(id));
    const addrEl = firstChildElement(iEl, 'ADDRESS');
    const iKvp = parseKvpElement(firstChildElement(iEl, 'KEYVALUEPAIRS'));
    const extraChildren = childElements(iEl).filter(
      (c) =>
        c.tag.toUpperCase() !== 'ADDRESS' &&
        c.tag.toUpperCase() !== 'ACCOUNTIDS' &&
        c.tag.toUpperCase() !== 'KEYVALUEPAIRS'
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
  dialect: KmyXmlDialect
): RawXmlElement {
  const instIds = Object.keys(institutions);
  return {
    kind: 'element',
    tag: tTag('INSTITUTIONS', dialect),
    attrs: [['count', String(instIds.length)]],
    children: instIds.map((id) => {
      const inst = institutions[id];
      const origAddr = inst.kmyMeta?.extraChildren?.find(
        (c) => c.tag.toUpperCase() === 'ADDRESS'
      );
      const postcodeKey =
        origAddr && findRawAttrValue(origAddr.attrs, 'postcode') !== undefined
          ? 'postcode'
          : 'zip';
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
      const kvpNode = buildKvpElement(instKvp, dialect);
      if (kvpNode) children.push(kvpNode);
      for (const extra of inst.kmyMeta?.extraChildren ?? []) {
        if (extra.tag.toUpperCase() !== 'ADDRESS') children.push(extra);
      }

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
  };
}

export function parsePayeesSection(
  payeesEl: RawXmlElement | undefined
): { readonly payees: Record<string, Payee>; readonly maxPayee: number } {
  const payees: Record<string, Payee> = {};
  let maxPayee = 0;
  if (!payeesEl) return { payees, maxPayee };

  for (const pEl of childElements(payeesEl, 'PAYEE')) {
    const id = getAttr(pEl, 'id');
    if (!id) continue;
    maxPayee = Math.max(maxPayee, parseNumericIdSuffix(id));
    const pKvp = parseKvpElement(firstChildElement(pEl, 'KEYVALUEPAIRS'));
    const extraChildren = childElements(pEl).filter(
      (c) => c.tag.toUpperCase() !== 'KEYVALUEPAIRS'
    );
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
      kmyMeta: {
        rawAttrs: pEl.attrs,
        kvp: Object.keys(pKvp).length > 0 ? pKvp : undefined,
        extraChildren: extraChildren.length > 0 ? extraChildren : undefined,
      },
    };
  }
  return { payees, maxPayee };
}

export function serializePayeesSection(
  payees: Readonly<Record<string, Payee>>,
  dialect: KmyXmlDialect
): RawXmlElement {
  const payeeIds = Object.keys(payees);
  return {
    kind: 'element',
    tag: tTag('PAYEES', dialect),
    attrs: [['count', String(payeeIds.length)]],
    children: payeeIds.map((id) => {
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
      const kvpNode = buildKvpElement(pKvp, dialect);
      if (kvpNode) children.push(kvpNode);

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
          new Set(['defaultaccountid', 'matchkey', 'notes'])
        ),
        children,
      };
    }),
  };
}

export function parseTagsSection(
  tagsEl: RawXmlElement | undefined
): { readonly tags: Record<string, Tag>; readonly maxTag: number } {
  const tags: Record<string, Tag> = {};
  let maxTag = 0;
  if (!tagsEl) return { tags, maxTag };

  for (const gEl of childElements(tagsEl, 'TAG')) {
    const id = getAttr(gEl, 'id');
    if (!id) continue;
    maxTag = Math.max(maxTag, parseNumericIdSuffix(id));
    const gKvp = parseKvpElement(firstChildElement(gEl, 'KEYVALUEPAIRS'));
    tags[id] = {
      id,
      uuid: deriveUuid(id, gKvp),
      name: getAttr(gEl, 'name') ?? id,
      color: getAttr(gEl, 'tagcolor') || undefined,
      closed: getAttr(gEl, 'closed') === '1',
      notes: getAttr(gEl, 'notes') || undefined,
      kmyMeta: {
        rawAttrs: gEl.attrs,
        kvp: Object.keys(gKvp).length > 0 ? gKvp : undefined,
      },
    };
  }
  return { tags, maxTag };
}

export function serializeTagsSection(
  tags: Readonly<Record<string, Tag>>,
  dialect: KmyXmlDialect
): RawXmlElement {
  const tagIds = Object.keys(tags);
  return {
    kind: 'element',
    tag: tTag('TAGS', dialect),
    attrs: [['count', String(tagIds.length)]],
    children: tagIds.map((id) => {
      const g = tags[id];
      const gKvp = syncUuidIntoKvp(g.id, g.uuid, g.kmyMeta?.kvp);
      const kvpNode = buildKvpElement(gKvp, dialect);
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
          new Set(['notes'])
        ),
        children: kvpNode ? [kvpNode] : [],
        selfClosing: !kvpNode,
      };
    }),
  };
}

export function parseAccountsSection(
  accountsEl: RawXmlElement | undefined,
  baseCurrencyId: string
): { readonly accounts: Record<string, Account>; readonly maxAccount: number } {
  const accounts: Record<string, Account> = {};
  let maxAccount = 0;
  if (!accountsEl) return { accounts, maxAccount };

  for (const aEl of childElements(accountsEl, 'ACCOUNT')) {
    const id = getAttr(aEl, 'id');
    if (!id) continue;
    if (/^A\d+$/.test(id)) {
      maxAccount = Math.max(maxAccount, parseNumericIdSuffix(id));
    }
    const aKvp = parseKvpElement(firstChildElement(aEl, 'KEYVALUEPAIRS'));
    const subAcctEl = firstChildElement(aEl, 'SUBACCOUNTS');
    const origSubOrder = subAcctEl
      ? childElements(subAcctEl, 'SUBACCOUNT')
          .map((s) => getAttr(s, 'id') ?? '')
          .filter(Boolean)
      : [];

    const extraChildren = childElements(aEl).filter(
      (c) =>
        c.tag.toUpperCase() !== 'SUBACCOUNTS' &&
        c.tag.toUpperCase() !== 'KEYVALUEPAIRS'
    );
    const typeCode = getAttr(aEl, 'type') ?? '9';
    const type: AccountType = ACCOUNT_TYPE_FROM_KMY[typeCode] ?? 'asset';
    const parentRaw = getAttr(aEl, 'parentaccount');
    const instRaw = getAttr(aEl, 'institution');

    accounts[id] = {
      id,
      uuid: deriveUuid(id, aKvp),
      name: getAttr(aEl, 'name') ?? id,
      type,
      parentId: parentRaw && parentRaw.length > 0 ? parentRaw : null,
      institutionId: instRaw && instRaw.length > 0 ? instRaw : null,
      currencyId: getAttr(aEl, 'currency') || baseCurrencyId,
      openingDate: extractIsoDatePrefix(getAttr(aEl, 'opened')),
      number: getAttr(aEl, 'number') || undefined,
      description: getAttr(aEl, 'description') || undefined,
      closed: (aKvp['mm-closed'] ?? '').toLowerCase() === 'yes',
      favorite: (aKvp['PreferredAccount'] ?? '').toLowerCase() === 'yes',
      brokerageAccountId: aKvp['kmm-brokerage-account'] || undefined,
      lastReconciledDate: extractIsoDatePrefix(getAttr(aEl, 'lastreconciled')),
      reconciliationHistory: parseReconciliationHistoryKvp(
        aKvp['reconciliationHistory']
      ),
      loan: type === 'loan' || type === 'asset-loan' ? parseLoanFromKvp(aKvp) : undefined,
      kmyMeta: {
        rawAttrs: aEl.attrs,
        kvp: Object.keys(aKvp).length > 0 ? aKvp : undefined,
        extraChildren: extraChildren.length > 0 ? extraChildren : undefined,
        codecHints:
          origSubOrder.length > 0 ? { subAccountOrder: origSubOrder } : undefined,
      },
    };
  }
  return { accounts, maxAccount };
}

export function serializeAccountsSection(
  accounts: Readonly<Record<string, Account>>,
  subAccountsMap: ReadonlyMap<string, readonly string[]>,
  createdDate: IsoDate,
  dialect: KmyXmlDialect
): RawXmlElement {
  const accountIds = Object.keys(accounts);
  return {
    kind: 'element',
    tag: tTag('ACCOUNTS', dialect),
    attrs: [['count', String(accountIds.length)]],
    children: accountIds.map((id) => {
      const acct = accounts[id];
      const rawAttrs = acct.kmyMeta?.rawAttrs;
      const kvp = syncUuidIntoKvp(acct.id, acct.uuid, acct.kmyMeta?.kvp);
      const savedSubOrder = acct.kmyMeta?.codecHints?.subAccountOrder ?? [];

      if (acct.closed) {
        kvp['mm-closed'] = kvp['mm-closed'] ?? 'yes';
      } else {
        delete kvp['mm-closed'];
      }
      if (acct.favorite) {
        kvp['PreferredAccount'] = kvp['PreferredAccount'] ?? 'Yes';
      } else {
        delete kvp['PreferredAccount'];
      }
      if (acct.brokerageAccountId) {
        kvp['kmm-brokerage-account'] = acct.brokerageAccountId;
      } else {
        delete kvp['kmm-brokerage-account'];
      }

      const origRecHistRaw = acct.kmyMeta?.kvp?.['reconciliationHistory'];
      const recHistStr = formatReconciliationHistoryKvp(
        acct.reconciliationHistory,
        origRecHistRaw
      );
      if (recHistStr) {
        kvp['reconciliationHistory'] = recHistStr;
      } else {
        delete kvp['reconciliationHistory'];
      }
      if (recHistStr !== origRecHistRaw) {
        const histDates = Object.keys(acct.reconciliationHistory ?? {}).sort();
        if (histDates.length > 0 && acct.reconciliationHistory) {
          const latestBal = acct.reconciliationHistory[histDates[histDates.length - 1]];
          kvp['lastStatementBalance'] = formatRational(latestBal);
        } else {
          delete kvp['lastStatementBalance'];
        }
      }
      if (acct.loan) {
        syncLoanIntoKvp(kvp, acct.loan, acct.openingDate ?? createdDate);
      }

      const rawSubIds = subAccountsMap.get(id) ?? [];
      const subIds =
        savedSubOrder.length > 0
          ? [
              ...savedSubOrder.filter((sid) => rawSubIds.includes(sid)),
              ...rawSubIds.filter((sid) => !savedSubOrder.includes(sid)),
            ]
          : rawSubIds;

      const children: RawXmlChild[] = [];
      if (subIds.length > 0) {
        children.push({
          kind: 'element',
          tag: tTag('SUBACCOUNTS', dialect),
          attrs: [],
          children: subIds.map((subId) => ({
            kind: 'element',
            tag: tTag('SUBACCOUNT', dialect),
            attrs: [['id', subId]],
            children: [],
            selfClosing: true,
          })),
        });
      }
      for (const extra of acct.kmyMeta?.extraChildren ?? []) {
        children.push(extra);
      }
      const kvpNode = buildKvpElement(kvp, dialect);
      if (kvpNode) children.push(kvpNode);

      return {
        kind: 'element',
        tag: tTag('ACCOUNT', dialect),
        attrs: mergeRawAttrs(rawAttrs, [
          ['parentaccount', acct.parentId ?? ''],
          [
            'lastreconciled',
            preserveDateAttrIfEquivalent(
              acct.lastReconciledDate,
              rawAttrs,
              'lastreconciled',
              ''
            ),
          ],
          ['lastmodified', findRawAttrValue(rawAttrs, 'lastmodified') ?? ''],
          ['institution', acct.institutionId ?? ''],
          ['number', acct.number ?? ''],
          ['opened', preserveDateAttrIfEquivalent(acct.openingDate, rawAttrs, 'opened', '')],
          ['currency', acct.currencyId],
          ['type', ACCOUNT_TYPE_TO_KMY[acct.type]],
          ['id', acct.id],
          ['name', acct.name],
          ['description', acct.description ?? ''],
        ]),
        children,
        selfClosing: children.length === 0,
      };
    }),
  };
}

export function parseReportsSection(
  reportsEl: RawXmlElement | undefined
): { readonly reports: Record<string, SavedReportConfig>; readonly maxReport: number } {
  const reports: Record<string, SavedReportConfig> = {};
  let maxReport = 0;
  if (!reportsEl) return { reports, maxReport };

  for (const rEl of childElements(reportsEl, 'REPORT')) {
    const id = getAttr(rEl, 'id') ?? `R${String(++maxReport).padStart(6, '0')}`;
    maxReport = Math.max(maxReport, parseNumericIdSuffix(id));
    const groupAttr = (getAttr(rEl, 'group') ?? '').toLowerCase();
    const kind = groupAttr.includes('net worth')
      ? 'net-worth'
      : groupAttr.includes('investment')
        ? 'investment-worth'
        : 'income-expense';
    reports[id] = {
      id,
      uuid: `kmy:${id}`,
      name: getAttr(rEl, 'name') ?? id,
      kind,
      interval: 'month',
      comment: getAttr(rEl, 'comment'),
      kmyMeta: {
        rawAttrs: rEl.attrs,
        extraChildren: [rEl],
      },
    };
  }
  return { reports, maxReport };
}

export function serializeReportsSection(
  reports: Readonly<Record<string, SavedReportConfig>>,
  dialect: KmyXmlDialect
): RawXmlElement {
  const repIds = Object.keys(reports);
  return {
    kind: 'element',
    tag: tTag('REPORTS', dialect),
    attrs: [['count', String(repIds.length)]],
    children: repIds.map((id) => {
      const rep = reports[id];
      const preserved = rep.kmyMeta?.extraChildren?.[0];
      if (preserved && preserved.tag.toUpperCase() === 'REPORT') {
        return {
          ...preserved,
          attrs: mergeRawAttrs(preserved.attrs, [
            ['id', rep.id],
            ['name', rep.name],
            ['comment', rep.comment ?? ''],
          ]),
        };
      }
      return {
        kind: 'element',
        tag: tTag('REPORT', dialect),
        attrs: [
          ['id', rep.id],
          ['name', rep.name],
          ['group', rep.kind],
          ['comment', rep.comment ?? ''],
        ],
        children: [],
        selfClosing: true,
      };
    }),
  };
}
