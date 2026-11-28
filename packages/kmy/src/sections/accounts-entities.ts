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
  type ReconcileState,
  type ReportChartType,
  type ReportDetailLevel,
  type ReportInterval,
  type ReportKind,
  type SavedReportConfig,
  type SecurityDef,
  type Tag,
  type TransactionFilterSpec,
  type TransactionReportGroupBy,
  type TransactionTypeFilter,
  type TransactionValidityFilter,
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

const REPORT_FILTER_CHILD_TAGS = new Set([
  'DATES',
  'ACCOUNT',
  'ACCOUNTGROUP',
  'CATEGORY',
  'PAYEE',
  'TAG',
  'TEXT',
  'AMOUNT',
  'STATE',
  'TYPE',
  'VALIDITY',
]);

const KMY_ACCOUNT_GROUP_TO_TYPE: Readonly<Record<string, AccountType>> = {
  checkings: 'checking',
  savings: 'savings',
  cash: 'cash',
  creditcard: 'credit-card',
  loan: 'loan',
  certificatedep: 'certificate-dep',
  investment: 'investment',
  moneymarket: 'money-market',
  asset: 'asset',
  liability: 'liability',
  currency: 'currency',
  income: 'income',
  expense: 'expense',
  assetloan: 'asset-loan',
  stock: 'stock',
  equity: 'equity',
};

const TYPE_TO_KMY_ACCOUNT_GROUP: Readonly<Record<AccountType, string>> = {
  checking: 'checkings',
  savings: 'savings',
  cash: 'cash',
  'credit-card': 'creditcard',
  loan: 'loan',
  'certificate-dep': 'certificatedep',
  investment: 'investment',
  'money-market': 'moneymarket',
  asset: 'asset',
  liability: 'liability',
  currency: 'currency',
  income: 'income',
  expense: 'expense',
  'asset-loan': 'assetloan',
  stock: 'stock',
  equity: 'equity',
};

const KMY_STATE_TO_FLAG: Readonly<Record<string, ReconcileState>> = {
  notreconciled: 'not-reconciled',
  cleared: 'cleared',
  reconciled: 'reconciled',
  frozen: 'frozen',
};

const FLAG_TO_KMY_STATE: Readonly<Record<ReconcileState, string>> = {
  'not-reconciled': 'notreconciled',
  cleared: 'cleared',
  reconciled: 'reconciled',
  frozen: 'frozen',
};

const KMY_TYPE_TO_FILTER: Readonly<Record<string, TransactionTypeFilter>> = {
  payments: 'payment',
  payment: 'payment',
  deposits: 'deposit',
  deposit: 'deposit',
  transfers: 'transfer',
  transfer: 'transfer',
};

const FILTER_TO_KMY_TYPE: Readonly<Record<TransactionTypeFilter, string>> = {
  payment: 'payments',
  deposit: 'deposits',
  transfer: 'transfers',
};

function parseReportKind(
  groupAttr: string,
  typeAttr: string,
  rowTypeAttr: string,
  chartTypeAttr: string,
  columnTypeAttr: string,
  investmentsOnly: boolean
): ReportKind {
  const g = groupAttr.toLowerCase();
  const t = typeAttr.toLowerCase();
  const r = rowTypeAttr.toLowerCase();
  const ch = chartTypeAttr.toLowerCase();
  const col = columnTypeAttr.toLowerCase();

  if (t.startsWith('querytable')) {
    if (r === 'performancetopaccount' || r === 'performancetype') return 'investment-worth';
    if (r === 'capitaltopaccount' || r === 'capitaltype') return 'capital-gains';
    if (r === 'accountreconcile') return 'reconciliation';
    return 'transactions';
  }
  if (r === 'budget' || r === 'budgetactual' || g.includes('budget')) return 'budget-vs-actual';
  if (investmentsOnly || g.includes('investment')) return 'investment-worth';
  if (r === 'assetliability' || g.includes('net worth')) return 'net-worth';
  if (ch === 'pie' || ch === 'ring' || (r === 'expenseincome' && col === 'none')) {
    return 'category-breakdown';
  }
  if (g.includes('transaction') || g.includes('tax')) return 'transactions';
  if (g.includes('category')) return 'category-breakdown';
  if (g.includes('payee')) return 'payee-summary';
  if (g.includes('tag')) return 'tag-summary';
  return 'income-expense';
}

function defaultGroupForReportKind(kind: ReportKind): string {
  switch (kind) {
    case 'net-worth':
      return 'Net Worth';
    case 'income-expense':
      return 'Income and Expenses';
    case 'category-breakdown':
      return 'Income and Expenses';
    case 'payee-summary':
      return 'Transactions';
    case 'tag-summary':
      return 'Transactions';
    case 'transactions':
      return 'Transactions';
    case 'budget-vs-actual':
      return 'Budgeting';
    case 'investment-worth':
    case 'capital-gains':
      return 'Investments';
    case 'reconciliation':
      return 'Transactions';
  }
}

function parseReportGroupBy(rowType: string | undefined): TransactionReportGroupBy | undefined {
  switch ((rowType ?? '').toLowerCase()) {
    case 'account':
    case 'topaccount':
      return 'account';
    case 'category':
    case 'topcategory':
      return 'category';
    case 'payee':
      return 'payee';
    case 'tag':
      return 'tag';
    case 'month':
      return 'month';
    case 'reconcile-state':
    case 'state':
      return 'reconcile-state';
    case 'none':
      return 'none';
    default:
      return undefined;
  }
}

function parseReportChartType(val: string | undefined): ReportChartType | undefined {
  switch ((val ?? '').toLowerCase()) {
    case 'none':
    case 'line':
    case 'bar':
    case 'pie':
    case 'ring':
      return val!.toLowerCase() as ReportChartType;
    case 'stackedbar':
    case 'stacked-bar':
      return 'stacked-bar';
    default:
      return undefined;
  }
}

function formatReportChartType(val: ReportChartType): string {
  return val === 'stacked-bar' ? 'stackedbar' : val;
}

function parseReportDetailLevel(val: string | undefined): ReportDetailLevel | undefined {
  switch ((val ?? '').toLowerCase()) {
    case 'all':
      return 'all';
    case 'top':
    case 'top-level':
      return 'top-level';
    case 'group':
    case 'groups':
      return 'groups';
    case 'total':
      return 'total';
    default:
      return undefined;
  }
}

function formatReportDetailLevel(val: ReportDetailLevel): string {
  if (val === 'top-level') return 'top';
  if (val === 'groups') return 'group';
  return val;
}

function parseReportInterval(columns: string | undefined): ReportInterval {
  switch ((columns ?? '').toLowerCase()) {
    case 'quarters':
    case 'quarter':
      return 'quarter';
    case 'years':
    case 'year':
      return 'year';
    default:
      return 'month';
  }
}

function parseReportFilter(rEl: RawXmlElement): TransactionFilterSpec | undefined {
  let dateFrom: IsoDate | undefined;
  let dateTo: IsoDate | undefined;
  const accountIds: string[] = [];
  const accountGroups: AccountType[] = [];
  const categoryIds: string[] = [];
  const payeeIds: string[] = [];
  let includeNoPayee = false;
  const tagIds: string[] = [];
  let text: string | undefined;
  let textInvert: boolean | undefined;
  let textCaseSensitive: boolean | undefined;
  let textRegex: boolean | undefined;
  let minAmount: TransactionFilterSpec['minAmount'];
  let maxAmount: TransactionFilterSpec['maxAmount'];
  const reconcileStates: ReconcileState[] = [];
  const transactionTypes: TransactionTypeFilter[] = [];
  let validity: TransactionValidityFilter | undefined;

  const incTransfersAttr = getAttr(rEl, 'includestransfers');
  const includeTransfers =
    incTransfersAttr === '0' || incTransfersAttr === 'false'
      ? false
      : incTransfersAttr === '1' || incTransfersAttr === 'true'
        ? true
        : undefined;

  for (const child of rEl.children) {
    if (child.kind !== 'element') continue;
    const tag = child.tag.toUpperCase();
    if (tag === 'DATES') {
      const f = getAttr(child, 'from');
      const t = getAttr(child, 'to');
      if (f) dateFrom = normalizeIsoPrefix(f);
      if (t) dateTo = normalizeIsoPrefix(t);
    } else if (tag === 'ACCOUNT') {
      const id = getAttr(child, 'id');
      if (id) accountIds.push(id);
    } else if (tag === 'ACCOUNTGROUP') {
      const grp = (getAttr(child, 'group') ?? '').toLowerCase();
      if (grp in KMY_ACCOUNT_GROUP_TO_TYPE) {
        accountGroups.push(KMY_ACCOUNT_GROUP_TO_TYPE[grp]);
      }
    } else if (tag === 'CATEGORY') {
      const id = getAttr(child, 'id');
      if (id) categoryIds.push(id);
    } else if (tag === 'PAYEE') {
      const id = getAttr(child, 'id');
      if (id) payeeIds.push(id);
      else includeNoPayee = true;
    } else if (tag === 'TAG') {
      const id = getAttr(child, 'id');
      if (id) tagIds.push(id);
    } else if (tag === 'TEXT') {
      const p = getAttr(child, 'pattern');
      if (p) text = p;
      if (getAttr(child, 'inverttext') === '1') textInvert = true;
      const cs = getAttr(child, 'casesensitive') ?? getAttr(child, 'casesens');
      if (cs === '1') textCaseSensitive = true;
      const rx = getAttr(child, 'regex') ?? getAttr(child, 'treatasregexp');
      if (rx === '1') textRegex = true;
    } else if (tag === 'AMOUNT') {
      const f = getAttr(child, 'from');
      const t = getAttr(child, 'to');
      if (f) minAmount = parseStrictRationalAttr(f, 'REPORT/AMOUNT/@from');
      if (t) maxAmount = parseStrictRationalAttr(t, 'REPORT/AMOUNT/@to');
    } else if (tag === 'STATE') {
      const st = (getAttr(child, 'state') ?? '').toLowerCase();
      if (st in KMY_STATE_TO_FLAG) reconcileStates.push(KMY_STATE_TO_FLAG[st]);
    } else if (tag === 'TYPE') {
      const tp = (getAttr(child, 'type') ?? '').toLowerCase();
      if (tp in KMY_TYPE_TO_FILTER) {
        transactionTypes.push(KMY_TYPE_TO_FILTER[tp]);
      }
    } else if (tag === 'VALIDITY') {
      const v = (getAttr(child, 'validity') ?? '').toLowerCase();
      if (v === 'valid') validity = 'valid';
      else if (v === 'invalid') validity = 'unbalanced';
    }
  }

  const filter: TransactionFilterSpec = {
    ...(dateFrom ? { dateFrom } : {}),
    ...(dateTo ? { dateTo } : {}),
    ...(accountIds.length > 0 ? { accountIds } : {}),
    ...(accountGroups.length > 0 ? { accountGroups } : {}),
    ...(categoryIds.length > 0 ? { categoryIds } : {}),
    ...(payeeIds.length > 0 ? { payeeIds } : {}),
    ...(includeNoPayee ? { includeNoPayee: true } : {}),
    ...(tagIds.length > 0 ? { tagIds } : {}),
    ...(text ? { text } : {}),
    ...(textInvert ? { textInvert } : {}),
    ...(textCaseSensitive ? { textCaseSensitive } : {}),
    ...(textRegex ? { textRegex } : {}),
    ...(minAmount ? { minAmount } : {}),
    ...(maxAmount ? { maxAmount } : {}),
    ...(reconcileStates.length > 0 ? { reconcileStates } : {}),
    ...(transactionTypes.length > 0 ? { transactionTypes } : {}),
    ...(validity ? { validity } : {}),
    ...(includeTransfers !== undefined ? { includeTransfers } : {}),
  };
  return Object.keys(filter).length > 0 ? filter : undefined;
}

function serializeReportFilterChildren(
  filter: TransactionFilterSpec | undefined,
  dialect: KmyXmlDialect
): RawXmlElement[] {
  if (!filter) return [];
  const children: RawXmlElement[] = [];

  if (filter.text) {
    const attrs: [string, string][] = [['pattern', filter.text]];
    if (filter.textCaseSensitive !== undefined) {
      attrs.push(['casesensitive', filter.textCaseSensitive ? '1' : '0']);
    }
    if (filter.textRegex !== undefined) {
      attrs.push(['regex', filter.textRegex ? '1' : '0']);
    }
    if (filter.textInvert) attrs.push(['inverttext', '1']);
    children.push({
      kind: 'element',
      tag: tTag('TEXT', dialect),
      attrs,
      children: [],
      selfClosing: true,
    });
  }
  for (const tp of filter.transactionTypes ?? []) {
    children.push({
      kind: 'element',
      tag: tTag('TYPE', dialect),
      attrs: [['type', FILTER_TO_KMY_TYPE[tp]]],
      children: [],
      selfClosing: true,
    });
  }
  for (const st of filter.reconcileStates ?? []) {
    children.push({
      kind: 'element',
      tag: tTag('STATE', dialect),
      attrs: [['state', FLAG_TO_KMY_STATE[st]]],
      children: [],
      selfClosing: true,
    });
  }
  if (filter.validity && filter.validity !== 'any') {
    children.push({
      kind: 'element',
      tag: tTag('VALIDITY', dialect),
      attrs: [['validity', filter.validity === 'valid' ? 'valid' : 'invalid']],
      children: [],
      selfClosing: true,
    });
  }
  if (filter.minAmount || filter.maxAmount) {
    const attrs: [string, string][] = [];
    if (filter.minAmount) attrs.push(['from', formatRational(filter.minAmount)]);
    if (filter.maxAmount) attrs.push(['to', formatRational(filter.maxAmount)]);
    children.push({
      kind: 'element',
      tag: tTag('AMOUNT', dialect),
      attrs,
      children: [],
      selfClosing: true,
    });
  }
  if (filter.includeNoPayee && (filter.payeeIds ?? []).length === 0) {
    children.push({
      kind: 'element',
      tag: tTag('PAYEE', dialect),
      attrs: [],
      children: [],
      selfClosing: true,
    });
  } else {
    for (const id of filter.payeeIds ?? []) {
      children.push({
        kind: 'element',
        tag: tTag('PAYEE', dialect),
        attrs: [['id', id]],
        children: [],
        selfClosing: true,
      });
    }
    if (filter.includeNoPayee) {
      children.push({
        kind: 'element',
        tag: tTag('PAYEE', dialect),
        attrs: [],
        children: [],
        selfClosing: true,
      });
    }
  }
  for (const id of filter.tagIds ?? []) {
    children.push({
      kind: 'element',
      tag: tTag('TAG', dialect),
      attrs: [['id', id]],
      children: [],
      selfClosing: true,
    });
  }
  for (const grp of filter.accountGroups ?? []) {
    children.push({
      kind: 'element',
      tag: tTag('ACCOUNTGROUP', dialect),
      attrs: [['group', TYPE_TO_KMY_ACCOUNT_GROUP[grp]]],
      children: [],
      selfClosing: true,
    });
  }
  for (const id of filter.accountIds ?? []) {
    children.push({
      kind: 'element',
      tag: tTag('ACCOUNT', dialect),
      attrs: [['id', id]],
      children: [],
      selfClosing: true,
    });
  }
  for (const id of filter.categoryIds ?? []) {
    children.push({
      kind: 'element',
      tag: tTag('CATEGORY', dialect),
      attrs: [['id', id]],
      children: [],
      selfClosing: true,
    });
  }
  if (filter.dateFrom || filter.dateTo) {
    const attrs: [string, string][] = [];
    if (filter.dateFrom) attrs.push(['from', filter.dateFrom]);
    if (filter.dateTo) attrs.push(['to', filter.dateTo]);
    children.push({
      kind: 'element',
      tag: tTag('DATES', dialect),
      attrs,
      children: [],
      selfClosing: true,
    });
  }
  return children;
}

export function parseReportElement(
  rEl: RawXmlElement,
  fallbackId?: string
): SavedReportConfig {
  const id = getAttr(rEl, 'id') ?? fallbackId ?? 'R000001';
  const groupAttr = getAttr(rEl, 'group') ?? '';
  const typeAttr = getAttr(rEl, 'type') ?? '';
  const rowTypeAttr = getAttr(rEl, 'rowtype') ?? '';
  const chartTypeAttr = getAttr(rEl, 'charttype') ?? '';
  const columnTypeAttr = getAttr(rEl, 'columntype') ?? getAttr(rEl, 'columns') ?? '';
  const investmentsOnly = getAttr(rEl, 'investments') === '1';
  const kind = parseReportKind(
    groupAttr,
    typeAttr,
    rowTypeAttr,
    chartTypeAttr,
    columnTypeAttr,
    investmentsOnly
  );
  const filter = parseReportFilter(rEl);
  const favAttr = getAttr(rEl, 'favorite');
  const dateLockAttr = getAttr(rEl, 'datelock');
  const budgetAttr = getAttr(rEl, 'budget');
  const hideTransactions = getAttr(rEl, 'hidetransactions') === '1';
  const chartByDefaultAttr = getAttr(rEl, 'chartbydefault');
  const convertCurrencyAttr = getAttr(rEl, 'convertcurrency');
  const parsedDetail =
    parseReportDetailLevel(getAttr(rEl, 'detail')) ??
    (hideTransactions ? 'groups' : undefined);
  const extraChildren = rEl.children.filter(
    (c): c is RawXmlElement =>
      c.kind === 'element' && !REPORT_FILTER_CHILD_TAGS.has(c.tag.toUpperCase())
  );

  return {
    id,
    uuid: `kmy:${id}`,
    name: getAttr(rEl, 'name') ?? id,
    kind,
    group: groupAttr || undefined,
    interval: parseReportInterval(columnTypeAttr),
    ...(dateLockAttr ? { dateLock: dateLockAttr } : {}),
    ...(budgetAttr ? { budgetId: budgetAttr } : {}),
    startDate: filter?.dateFrom,
    endDate: filter?.dateTo,
    comment: getAttr(rEl, 'comment'),
    ...(favAttr !== undefined ? { favorite: favAttr === '1' || favAttr === 'true' } : {}),
    ...(kind === 'transactions' && parseReportGroupBy(rowTypeAttr)
      ? { groupBy: parseReportGroupBy(rowTypeAttr) }
      : {}),
    ...(parseReportChartType(chartTypeAttr)
      ? { chartType: parseReportChartType(chartTypeAttr) }
      : {}),
    ...(chartByDefaultAttr !== undefined
      ? { showChart: chartByDefaultAttr === '1' || chartByDefaultAttr === 'true' }
      : {}),
    ...(parsedDetail ? { detailLevel: parsedDetail } : {}),
    ...(convertCurrencyAttr !== undefined
      ? { convertCurrency: convertCurrencyAttr === '1' || convertCurrencyAttr === 'true' }
      : {}),
    ...(filter ? { filter } : {}),
    kmyMeta: {
      rawAttrs: rEl.attrs,
      ...(extraChildren.length > 0 ? { extraChildren } : {}),
    },
  };
}

/**
 * Re-parses a legacy cached `SavedReportConfig` whose raw `<REPORT>` element was stored
 * verbatim in `kmyMeta.extraChildren[0]` before filter/datelock parsing was added.
 */
export function hydrateSavedReportConfig(rep: SavedReportConfig): SavedReportConfig {
  const legacyRaw = rep.kmyMeta?.extraChildren?.find(
    (c) => c.tag.toUpperCase() === 'REPORT'
  );
  if (legacyRaw) {
    const parsed = parseReportElement(legacyRaw, rep.id);
    return {
      ...parsed,
      uuid: rep.uuid || parsed.uuid,
      name: rep.name || parsed.name,
      comment: rep.comment ?? parsed.comment,
      favorite: rep.favorite ?? parsed.favorite,
    };
  }
  if (rep.kmyMeta?.rawAttrs && rep.kmyMeta.rawAttrs.length > 0) {
    const raw = rep.kmyMeta.rawAttrs;
    const investmentsOnly = findRawAttrValue(raw, 'investments') === '1';
    const groupAttr = findRawAttrValue(raw, 'group') ?? rep.group ?? '';
    const typeAttr = findRawAttrValue(raw, 'type') ?? '';
    const rowTypeAttr = findRawAttrValue(raw, 'rowtype') ?? '';
    const chartTypeAttr = findRawAttrValue(raw, 'charttype') ?? '';
    const columnTypeAttr =
      findRawAttrValue(raw, 'columntype') ?? findRawAttrValue(raw, 'columns') ?? '';
    const inferredKind = parseReportKind(
      groupAttr,
      typeAttr,
      rowTypeAttr,
      chartTypeAttr,
      columnTypeAttr,
      investmentsOnly
    );
    if (inferredKind !== rep.kind) {
      return { ...rep, kind: inferredKind };
    }
  }
  return rep;
}

export function parseReportsSection(
  reportsEl: RawXmlElement | undefined
): { readonly reports: Record<string, SavedReportConfig>; readonly maxReport: number } {
  const reports: Record<string, SavedReportConfig> = {};
  let maxReport = 0;
  if (!reportsEl) return { reports, maxReport };

  for (const rEl of childElements(reportsEl, 'REPORT')) {
    const fallbackId = `R${String(++maxReport).padStart(6, '0')}`;
    const parsed = parseReportElement(rEl, fallbackId);
    maxReport = Math.max(maxReport, parseNumericIdSuffix(parsed.id));
    reports[parsed.id] = parsed;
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
      const filterChildren = serializeReportFilterChildren(rep.filter, dialect);
      const extraChildren = (rep.kmyMeta?.extraChildren ?? []).filter(
        (c) => c.tag.toUpperCase() !== 'REPORT'
      );
      const children: RawXmlChild[] = [...filterChildren, ...extraChildren];

      if (rep.kmyMeta?.rawAttrs && rep.kmyMeta.rawAttrs.length > 0) {
        const updates: [string, string][] = [
          ['id', rep.id],
          ['name', rep.name],
        ];
        if (rep.group !== undefined) updates.push(['group', rep.group]);
        if (rep.comment !== undefined) updates.push(['comment', rep.comment]);
        if (rep.favorite !== undefined) updates.push(['favorite', rep.favorite ? '1' : '0']);
        if (rep.dateLock) updates.push(['datelock', rep.dateLock]);
        if (rep.kind === 'transactions' && rep.groupBy) {
          const origRowType = findRawAttrValue(rep.kmyMeta.rawAttrs, 'rowtype');
          if (!origRowType || parseReportGroupBy(origRowType) !== rep.groupBy) {
            updates.push(['rowtype', rep.groupBy]);
          }
        }
        if (rep.detailLevel) updates.push(['detail', formatReportDetailLevel(rep.detailLevel)]);
        if (rep.chartType) updates.push(['charttype', formatReportChartType(rep.chartType)]);
        if (rep.showChart !== undefined) {
          updates.push(['chartbydefault', rep.showChart ? '1' : '0']);
        }
        if (rep.convertCurrency !== undefined) {
          updates.push(['convertcurrency', rep.convertCurrency ? '1' : '0']);
        }
        return {
          kind: 'element',
          tag: tTag('REPORT', dialect),
          attrs: mergeRawAttrs(rep.kmyMeta.rawAttrs, updates),
          children,
          selfClosing: children.length === 0,
        };
      }

      const attrs: [string, string][] = [
        ['id', rep.id],
        ['name', rep.name],
        ['group', rep.group ?? defaultGroupForReportKind(rep.kind)],
        ['type', rep.kind === 'transactions' ? 'querytable' : 'pivottable'],
        ['comment', rep.comment ?? ''],
      ];
      if (rep.favorite !== undefined) attrs.push(['favorite', rep.favorite ? '1' : '0']);
      if (rep.dateLock) attrs.push(['datelock', rep.dateLock]);
      if (rep.kind === 'transactions' && rep.groupBy) attrs.push(['rowtype', rep.groupBy]);
      if (rep.detailLevel) attrs.push(['detail', formatReportDetailLevel(rep.detailLevel)]);
      if (rep.chartType) attrs.push(['charttype', formatReportChartType(rep.chartType)]);
      if (rep.showChart !== undefined) {
        attrs.push(['chartbydefault', rep.showChart ? '1' : '0']);
      }
      if (rep.convertCurrency !== undefined) {
        attrs.push(['convertcurrency', rep.convertCurrency ? '1' : '0']);
      }

      return {
        kind: 'element',
        tag: tTag('REPORT', dialect),
        attrs,
        children,
        selfClosing: children.length === 0,
      };
    }),
  };
}
