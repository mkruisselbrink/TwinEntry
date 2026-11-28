// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Lossless KMyMoney XML codec for `<CURRENCIES>`, `<SECURITIES>`, and `<PRICES>`.
 */

import {
  COMMON_CURRENCIES,
  parseNumericIdSuffix,
  type CurrencyDef,
  type IsoDate,
  type KmyXmlDialect,
  type PriceEntry,
  type RawXmlElement,
  type SecurityDef,
} from '@twinentry/core';
import {
  findRawAttrValue,
  formatPreservingRational,
  mergeRawAttrs,
  normalizeIsoPrefix,
  parseStrictRationalAttr,
  preserveDateAttrIfEquivalent,
  tTag,
} from './../attrs.js';
import { decodeSecurityType, encodeSecurityType } from './../enums.js';
import { buildKvpElement, deriveUuid, parseKvpElement, syncUuidIntoKvp } from './../kvp.js';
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
