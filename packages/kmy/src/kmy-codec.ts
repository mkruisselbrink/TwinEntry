// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Lossless KMyMoney 5.x `.kmy` (gzip) & `.xml` parser and dialect-preserving serializer.
 *
 * Preserves:
 * - KMyMoney 5.0/5.1 uppercase (`<KMYMONEY-FILE>`) and 5.2+ lowercase (`<kmymoney-file>`) tags
 * - Exact rational fractions (`N/D`), including unreduced input strings when numerically unchanged
 * - Unknown top-level XML sections (`<BUDGETS>`, `<ONLINEJOBS>`, `<COSTCENTERS>`)
 * - Entity-level `<KEYVALUEPAIRS>`, unknown attributes, and custom `<REPORTS>` XML nodes
 */

import {
  COMMON_CURRENCIES,
  ONE_RATIONAL,
  ZERO_RATIONAL,
  eqRational,
  formatRational,
  parseRational,
  tryParseRational,
  type Account,
  type AccountType,
  type CurrencyDef,
  type EntityIdCounters,
  type Institution,
  type IsoDate,
  type KmyPassthroughMeta,
  type KmyXmlDialect,
  type LedgerState,
  type LoanMetadata,
  type Payee,
  type PriceEntry,
  type Rational,
  type RawXmlChild,
  type RawXmlElement,
  type ReconcileState,
  type SavedReportConfig,
  type ScheduleFrequency,
  type ScheduleType,
  type ScheduledTransaction,
  type SecurityDef,
  type SecurityType,
  type Split,
  type SplitAction,
  type Tag,
  type Transaction,
  type WeekendOption,
} from '@twinentry/core';
import { gunzipBytes, gzipBytes, isGzipBytes } from './gzip.js';
import {
  childElements,
  firstChildElement,
  getAttr,
  parseXmlDocument,
  serializeXmlDocument,
  type XmlDocument,
} from './xml-ast.js';

const ACCOUNT_TYPE_FROM_KMY: Readonly<Record<string, AccountType>> = {
  '1': 'checking',
  '2': 'savings',
  '3': 'cash',
  '4': 'credit-card',
  '5': 'loan',
  '6': 'certificate-dep',
  '7': 'investment',
  '8': 'money-market',
  '9': 'asset',
  '10': 'liability',
  '11': 'currency',
  '12': 'income',
  '13': 'expense',
  '14': 'asset-loan',
  '15': 'stock',
  '16': 'equity',
};

const ACCOUNT_TYPE_TO_KMY: Readonly<Record<AccountType, string>> = {
  checking: '1',
  savings: '2',
  cash: '3',
  'credit-card': '4',
  loan: '5',
  'certificate-dep': '6',
  investment: '7',
  'money-market': '8',
  asset: '9',
  liability: '10',
  currency: '11',
  income: '12',
  expense: '13',
  'asset-loan': '14',
  stock: '15',
  equity: '16',
};

const ACTION_FROM_KMY: Readonly<Record<string, SplitAction>> = {
  '': '',
  Check: 'check',
  Deposit: 'deposit',
  Transfer: 'transfer',
  Withdrawal: 'withdrawal',
  ATM: 'atm',
  Amortization: 'amortization',
  Interest: 'interest',
  Buy: 'buy-shares',
  'Buy shares': 'buy-shares',
  Dividend: 'dividend',
  Reinvest: 'reinvest-dividend',
  'Reinvest dividend': 'reinvest-dividend',
  Yield: 'yield',
  Add: 'add-shares',
  'Add shares': 'add-shares',
  Split: 'split-shares',
  'Split shares': 'split-shares',
};

const ACTION_TO_KMY: Readonly<Record<SplitAction, string>> = {
  '': '',
  check: 'Check',
  deposit: 'Deposit',
  transfer: 'Transfer',
  withdrawal: 'Withdrawal',
  atm: 'ATM',
  amortization: 'Amortization',
  interest: 'Interest',
  'buy-shares': 'Buy',
  dividend: 'Dividend',
  'reinvest-dividend': 'Reinvest',
  yield: 'Yield',
  'add-shares': 'Add',
  'split-shares': 'Split',
};

const SCHEDULE_OCCURRENCE_FROM_KMY: Readonly<Record<string, ScheduleFrequency>> = {
  '1': 'once',
  once: 'once',
  '2': 'daily',
  daily: 'daily',
  '4': 'weekly',
  weekly: 'weekly',
  '8': 'every-other-week',
  'every-other-week': 'every-other-week',
  '16': 'every-half-month',
  'every-half-month': 'every-half-month',
  '18': 'every-three-weeks',
  '20': 'every-four-weeks',
  '30': 'every-thirty-days',
  '32': 'monthly',
  monthly: 'monthly',
  '64': 'every-eight-weeks',
  '128': 'every-two-months',
  '256': 'every-three-months',
  '512': 'twice-yearly',
  '1024': 'every-other-year',
  '2048': 'every-four-months',
  '4096': 'yearly',
  '16384': 'yearly',
  yearly: 'yearly',
};

const SCHEDULE_OCCURRENCE_TO_KMY: Readonly<Record<ScheduleFrequency, string>> = {
  once: '1',
  daily: '2',
  weekly: '4',
  'every-other-week': '8',
  'every-half-month': '16',
  'every-three-weeks': '18',
  'every-thirty-days': '30',
  'every-four-weeks': '20',
  monthly: '32',
  'every-eight-weeks': '64',
  'every-two-months': '128',
  'every-three-months': '256',
  'every-four-months': '2048',
  'twice-yearly': '512',
  yearly: '4096',
  'every-other-year': '1024',
};

function tTag(upperName: string, dialect: KmyXmlDialect): string {
  return dialect === 'kmy-5.2-lower' ? upperName.toLowerCase() : upperName;
}

function normalizeIsoPrefix(raw: string | undefined, fallback: IsoDate = '2026-01-01'): IsoDate {
  if (!raw) return fallback;
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(raw.trim());
  return m ? m[1] : fallback;
}

function parseKvpElement(container: RawXmlElement | undefined): Record<string, string> {
  const kvp: Record<string, string> = {};
  if (!container) return kvp;
  for (const pair of childElements(container, 'PAIR')) {
    const k = getAttr(pair, 'key');
    const v = getAttr(pair, 'value') ?? '';
    if (k !== undefined) {
      kvp[k] = v;
    }
  }
  return kvp;
}

function buildKvpElement(
  kvp: Readonly<Record<string, string>>,
  dialect: KmyXmlDialect
): RawXmlElement | null {
  const entries = Object.entries(kvp);
  if (entries.length === 0) return null;
  return {
    kind: 'element',
    tag: tTag('KEYVALUEPAIRS', dialect),
    attrs: [],
    children: entries.map(([k, v]) => ({
      kind: 'element',
      tag: tTag('PAIR', dialect),
      attrs: [
        ['key', k],
        ['value', v],
      ],
      children: [],
      selfClosing: true,
    })),
  };
}

function mergeRawAttrs(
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
      // Match either exact key or case-insensitive update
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

function formatPreservingRational(
  current: Rational,
  rawAttrs: ReadonlyArray<readonly [string, string]> | undefined,
  attrName: string
): string {
  if (rawAttrs) {
    const found = rawAttrs.find(([k]) => k.toLowerCase() === attrName.toLowerCase())?.[1];
    if (found !== undefined) {
      const parsed = tryParseRational(found);
      if (parsed && eqRational(parsed, current)) {
        return found;
      }
    }
  }
  return formatRational(current);
}

function parseNumericIdSuffix(id: string): number {
  const m = /(\d+)$/.exec(id);
  return m ? parseInt(m[1], 10) : 0;
}

function deriveUuid(id: string, kvp: Readonly<Record<string, string>>): string {
  return kvp['te-uuid'] || `kmy:${id}`;
}

function syncUuidIntoKvp(
  _id: string,
  uuid: string,
  baseKvp: Readonly<Record<string, string>> | undefined
): Record<string, string> {
  const kvp = { ...(baseKvp ?? {}) };
  if (
    uuid &&
    !uuid.startsWith('kmy:') &&
    !uuid.startsWith('tmpl') &&
    !uuid.startsWith('std-root-')
  ) {
    kvp['te-uuid'] = uuid;
  }
  return kvp;
}

function parseReconciliationHistoryKvp(
  raw: string | undefined
): Record<IsoDate, Rational> | undefined {
  if (!raw || !raw.trim()) return undefined;
  const out: Record<IsoDate, Rational> = {};
  for (const part of raw.split(';')) {
    const [dateStr, valStr] = part.split(':');
    if (dateStr && valStr) {
      const r = tryParseRational(valStr);
      if (r) out[dateStr.trim()] = r;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function formatReconciliationHistoryKvp(
  history: Readonly<Record<IsoDate, Rational>> | undefined,
  origRaw?: string
): string | undefined {
  if (!history || Object.keys(history).length === 0) return origRaw;
  if (origRaw) {
    const parsedOrig = parseReconciliationHistoryKvp(origRaw);
    if (parsedOrig) {
      const curKeys = Object.keys(history).sort();
      const origKeys = Object.keys(parsedOrig).sort();
      if (
        curKeys.length === origKeys.length &&
        curKeys.every((k, i) => k === origKeys[i] && eqRational(history[k], parsedOrig[k]))
      ) {
        return origRaw;
      }
    }
  }
  const origParts = new Map<string, string>();
  if (origRaw) {
    for (const part of origRaw.split(';')) {
      const [d, v] = part.split(':');
      if (d && v) origParts.set(d.trim(), v.trim());
    }
  }
  return Object.keys(history)
    .sort()
    .map((date) => {
      const current = history[date];
      const prevStr = origParts.get(date);
      if (prevStr) {
        const parsed = tryParseRational(prevStr);
        if (parsed && eqRational(parsed, current)) {
          return `${date}:${prevStr}`;
        }
      }
      return `${date}:${formatRational(current)}`;
    })
    .join(';');
}

function parseLoanFromKvp(kvp: Readonly<Record<string, string>>): LoanMetadata | undefined {
  const periodicStr = kvp['periodic-payment'];
  const irEntry = Object.entries(kvp)
    .filter(([k]) => k.startsWith('ir-'))
    .sort(([a], [b]) => b.localeCompare(a))[0];

  if (!periodicStr && !irEntry && !kvp['interest-account']) {
    return undefined;
  }

  return {
    interestRatePercent: irEntry
      ? (tryParseRational(irEntry[1]) ?? ZERO_RATIONAL)
      : ZERO_RATIONAL,
    interestRateType: kvp['fixed-interest'] === 'no' ? 'variable' : 'fixed',
    termMonths: kvp['term'] ? parseInt(kvp['term'], 10) : undefined,
    periodicPayment: periodicStr
      ? (tryParseRational(periodicStr) ?? ZERO_RATIONAL)
      : ZERO_RATIONAL,
    finalPayment: kvp['final-payment']
      ? (tryParseRational(kvp['final-payment']) ?? undefined)
      : undefined,
    compoundingFrequency: kvp['compounding']
      ? parseInt(kvp['compounding'], 10)
      : undefined,
    interestCategoryId: kvp['interest-account'] || undefined,
    scheduleId: kvp['schedule'] || undefined,
    borrower: kvp['payee'] || undefined,
  };
}

function parseTransactionElement(txEl: RawXmlElement): Transaction {
  const id = getAttr(txEl, 'id') ?? '';
  const postDate = normalizeIsoPrefix(getAttr(txEl, 'postdate'));
  const entryDate = getAttr(txEl, 'entrydate')
    ? normalizeIsoPrefix(getAttr(txEl, 'entrydate'))
    : undefined;
  const commodity = getAttr(txEl, 'commodity') ?? 'USD';
  const memo = getAttr(txEl, 'memo');
  const bankId = getAttr(txEl, 'bankid');

  const kvpEl = firstChildElement(txEl, 'KEYVALUEPAIRS');
  const kvp = parseKvpElement(kvpEl);
  const splitsContainer = firstChildElement(txEl, 'SPLITS');
  const splitEls = splitsContainer ? childElements(splitsContainer, 'SPLIT') : [];

  const splits: Split[] = splitEls.map((spEl, idx) => {
    const spId = getAttr(spEl, 'id') ?? `S${String(idx + 1).padStart(4, '0')}`;
    const flagStr = getAttr(spEl, 'reconcileflag') ?? '0';
    const reconcileState: ReconcileState =
      flagStr === '2' ? 'reconciled' : flagStr === '1' ? 'cleared' : 'not-reconciled';
    const recDateRaw = getAttr(spEl, 'reconciledate');
    const reconcileDate =
      recDateRaw && recDateRaw.trim().length > 0
        ? normalizeIsoPrefix(recDateRaw)
        : undefined;
    const rawAction = getAttr(spEl, 'action') ?? '';
    const action: SplitAction = ACTION_FROM_KMY[rawAction] ?? '';
    const value = tryParseRational(getAttr(spEl, 'value') ?? '0/1') ?? ZERO_RATIONAL;
    const shares =
      tryParseRational(getAttr(spEl, 'shares') ?? formatRational(value)) ?? value;
    const priceRaw = getAttr(spEl, 'price');
    const price =
      priceRaw && priceRaw.trim().length > 0
        ? (tryParseRational(priceRaw) ?? undefined)
        : undefined;

    const tagIds = childElements(spEl, 'TAG')
      .map((t) => getAttr(t, 'id') ?? '')
      .filter(Boolean);
    const spKvpEl = firstChildElement(spEl, 'KEYVALUEPAIRS');
    const spKvp = parseKvpElement(spKvpEl);
    const extraChildren = childElements(spEl).filter(
      (c) => c.tag.toUpperCase() !== 'TAG' && c.tag.toUpperCase() !== 'KEYVALUEPAIRS'
    );

    return {
      id: spId,
      accountId: getAttr(spEl, 'account') ?? '',
      payeeId: getAttr(spEl, 'payee') || undefined,
      tagIds,
      reconcileState,
      reconcileDate,
      value,
      shares,
      price,
      memo: getAttr(spEl, 'memo'),
      number: getAttr(spEl, 'number'),
      action,
      bankId: getAttr(spEl, 'bankid') || undefined,
      kmyMeta: {
        rawAttrs: spEl.attrs,
        kvp: Object.keys(spKvp).length > 0 ? spKvp : undefined,
        extraChildren: extraChildren.length > 0 ? extraChildren : undefined,
      },
    };
  });

  const extraTxChildren = childElements(txEl).filter(
    (c) => c.tag.toUpperCase() !== 'SPLITS' && c.tag.toUpperCase() !== 'KEYVALUEPAIRS'
  );

  return {
    id,
    uuid: deriveUuid(id || 'tmpl', kvp),
    postDate,
    entryDate,
    commodity,
    memo,
    bankId: bankId || undefined,
    splits,
    kmyMeta: {
      rawAttrs: txEl.attrs,
      kvp: Object.keys(kvp).length > 0 ? kvp : undefined,
      extraChildren: extraTxChildren.length > 0 ? extraTxChildren : undefined,
    },
  };
}

function serializeTransactionElement(
  tx: Transaction,
  dialect: KmyXmlDialect
): RawXmlElement {
  const splitEls: RawXmlElement[] = tx.splits.map((sp) => {
    const rawAttrs = sp.kmyMeta?.rawAttrs;
    const flagStr =
      sp.reconcileState === 'reconciled'
        ? '2'
        : sp.reconcileState === 'cleared'
          ? '1'
          : '0';

    const origActionStr = rawAttrs?.find(([k]) => k.toLowerCase() === 'action')?.[1];
    const mappedAction =
      origActionStr !== undefined && ACTION_FROM_KMY[origActionStr] === (sp.action ?? '')
        ? origActionStr
        : ACTION_TO_KMY[sp.action ?? ''];

    const attrs = mergeRawAttrs(
      rawAttrs,
      [
        ['payee', sp.payeeId ?? ''],
        ['reconciledate', sp.reconcileDate ?? ''],
        ['shares', formatPreservingRational(sp.shares, rawAttrs, 'shares')],
        ['action', mappedAction],
        ['bankid', sp.bankId ?? ''],
        ['number', sp.number ?? ''],
        ['reconcileflag', flagStr],
        ['memo', sp.memo ?? ''],
        ['value', formatPreservingRational(sp.value, rawAttrs, 'value')],
        [
          'price',
          sp.price
            ? formatPreservingRational(sp.price, rawAttrs, 'price')
            : rawAttrs?.some(([k]) => k.toLowerCase() === 'price')
              ? ''
              : undefined,
        ],
        ['id', sp.id],
        ['account', sp.accountId],
      ],
      new Set(['price'])
    );

    const children: RawXmlChild[] = [];
    for (const tagId of sp.tagIds) {
      children.push({
        kind: 'element',
        tag: tTag('TAG', dialect),
        attrs: [['id', tagId]],
        children: [],
        selfClosing: true,
      });
    }
    if (sp.kmyMeta?.kvp && Object.keys(sp.kmyMeta.kvp).length > 0) {
      const kvpNode = buildKvpElement(sp.kmyMeta.kvp, dialect);
      if (kvpNode) children.push(kvpNode);
    }
    for (const extra of sp.kmyMeta?.extraChildren ?? []) {
      children.push(extra);
    }

    return {
      kind: 'element',
      tag: tTag('SPLIT', dialect),
      attrs,
      children,
      selfClosing: children.length === 0,
    };
  });

  const txKvp = syncUuidIntoKvp(tx.id, tx.uuid, tx.kmyMeta?.kvp);
  const txChildren: RawXmlChild[] = [
    {
      kind: 'element',
      tag: tTag('SPLITS', dialect),
      attrs: [],
      children: splitEls,
    },
  ];
  const kvpNode = buildKvpElement(txKvp, dialect);
  if (kvpNode) txChildren.push(kvpNode);
  for (const extra of tx.kmyMeta?.extraChildren ?? []) {
    txChildren.push(extra);
  }

  const origPostDate = tx.kmyMeta?.rawAttrs?.find(
    ([k]) => k.toLowerCase() === 'postdate'
  )?.[1];
  const postDateOut =
    origPostDate && normalizeIsoPrefix(origPostDate) === tx.postDate
      ? origPostDate
      : tx.postDate;

  const origEntryDate = tx.kmyMeta?.rawAttrs?.find(
    ([k]) => k.toLowerCase() === 'entrydate'
  )?.[1];
  const entryDateOut =
    tx.entryDate
      ? origEntryDate && normalizeIsoPrefix(origEntryDate) === tx.entryDate
        ? origEntryDate
        : tx.entryDate
      : (origEntryDate ?? tx.postDate);

  const txAttrs = mergeRawAttrs(
    tx.kmyMeta?.rawAttrs,
    [
      ['postdate', postDateOut],
      ['memo', tx.memo ?? ''],
      ['id', tx.id],
      ['commodity', tx.commodity],
      ['entrydate', entryDateOut],
      ['bankid', tx.bankId],
    ],
    new Set(['bankid'])
  );

  return {
    kind: 'element',
    tag: tTag('TRANSACTION', dialect),
    attrs: txAttrs,
    children: txChildren,
  };
}

export function parseKmyXmlString(xmlSource: string): LedgerState {
  const doc = parseXmlDocument(xmlSource);
  const root = doc.root;
  const dialect: KmyXmlDialect =
    root.tag === root.tag.toLowerCase() ? 'kmy-5.2-lower' : 'kmy-5.1-upper';

  const sectionOrder: string[] = [];
  const passthroughBlocks: RawXmlElement[] = [];

  let fileInfoEl: RawXmlElement | undefined;
  let userEl: RawXmlElement | undefined;
  let institutionsEl: RawXmlElement | undefined;
  let payeesEl: RawXmlElement | undefined;
  let tagsEl: RawXmlElement | undefined;
  let accountsEl: RawXmlElement | undefined;
  let transactionsEl: RawXmlElement | undefined;
  let rootKvpEl: RawXmlElement | undefined;
  let schedulesEl: RawXmlElement | undefined;
  let securitiesEl: RawXmlElement | undefined;
  let currenciesEl: RawXmlElement | undefined;
  let pricesEl: RawXmlElement | undefined;
  let reportsEl: RawXmlElement | undefined;

  for (const child of childElements(root)) {
    const upper = child.tag.toUpperCase();
    sectionOrder.push(upper);
    switch (upper) {
      case 'FILEINFO':
        fileInfoEl = child;
        break;
      case 'USER':
        userEl = child;
        break;
      case 'INSTITUTIONS':
        institutionsEl = child;
        break;
      case 'PAYEES':
        payeesEl = child;
        break;
      case 'TAGS':
        tagsEl = child;
        break;
      case 'ACCOUNTS':
        accountsEl = child;
        break;
      case 'TRANSACTIONS':
        transactionsEl = child;
        break;
      case 'KEYVALUEPAIRS':
        rootKvpEl = child;
        break;
      case 'SCHEDULES':
        schedulesEl = child;
        break;
      case 'SECURITIES':
        securitiesEl = child;
        break;
      case 'CURRENCIES':
        currenciesEl = child;
        break;
      case 'PRICES':
        pricesEl = child;
        break;
      case 'REPORTS':
        reportsEl = child;
        break;
      default:
        passthroughBlocks.push(child);
        break;
    }
  }

  const rootKvp = parseKvpElement(rootKvpEl);
  const baseCurrencyId = rootKvp['kmm-baseCurrency'] || 'USD';

  const creationEl =
    (fileInfoEl && firstChildElement(fileInfoEl, 'CREATION_DATE')) ||
    (fileInfoEl && firstChildElement(fileInfoEl, 'CREATION-DATE'));
  const modifiedEl =
    (fileInfoEl && firstChildElement(fileInfoEl, 'LAST_MODIFIED_DATE')) ||
    (fileInfoEl && firstChildElement(fileInfoEl, 'LAST-MODIFIED-DATE'));
  const fixVersionEl = fileInfoEl && firstChildElement(fileInfoEl, 'FIXVERSION');
  const appVersionEl = fileInfoEl && firstChildElement(fileInfoEl, 'APPVERSION');

  const createdDate = normalizeIsoPrefix(getAttr(creationEl ?? root, 'date'), '2026-01-01');
  const lastModifiedDate = normalizeIsoPrefix(
    getAttr(modifiedEl ?? root, 'date'),
    createdDate
  );

  // Currencies
  const currencies: Record<string, CurrencyDef> = {};
  if (currenciesEl) {
    for (const cEl of childElements(currenciesEl, 'CURRENCY')) {
      const id = getAttr(cEl, 'id');
      if (!id) continue;
      const cKvp = parseKvpElement(firstChildElement(cEl, 'KEYVALUEPAIRS'));
      currencies[id] = {
        id,
        name: getAttr(cEl, 'name') ?? id,
        symbol: getAttr(cEl, 'symbol') ?? id,
        smallestCashFraction: Number(getAttr(cEl, 'scf') ?? '100') || 100,
        smallestAccountFraction: Number(getAttr(cEl, 'saf') ?? '100') || 100,
        pricePrecision: Number(getAttr(cEl, 'pp') ?? '4') || 4,
        kmyMeta: {
          rawAttrs: cEl.attrs,
          kvp: Object.keys(cKvp).length > 0 ? cKvp : undefined,
        },
      };
    }
  } else {
    for (const c of COMMON_CURRENCIES) {
      currencies[c.id] = c;
    }
  }

  // Securities
  const securities: Record<string, SecurityDef> = {};
  let maxSecurity = 0;
  if (securitiesEl) {
    for (const sEl of childElements(securitiesEl, 'SECURITY')) {
      const id = getAttr(sEl, 'id');
      if (!id) continue;
      maxSecurity = Math.max(maxSecurity, parseNumericIdSuffix(id));
      const sKvp = parseKvpElement(firstChildElement(sEl, 'KEYVALUEPAIRS'));
      const typeCode = getAttr(sEl, 'type') ?? '0';
      const secType: SecurityType =
        typeCode === '1'
          ? 'mutual-fund'
          : typeCode === '2'
            ? 'bond'
            : typeCode === '3'
              ? 'currency'
              : typeCode === '4'
                ? 'none'
                : 'stock';
      securities[id] = {
        id,
        uuid: deriveUuid(id, sKvp),
        name: getAttr(sEl, 'name') ?? id,
        symbol: getAttr(sEl, 'symbol') ?? id,
        type: secType,
        tradingCurrency: getAttr(sEl, 'trading-currency') ?? baseCurrencyId,
        tradingMarket: getAttr(sEl, 'trading-market'),
        smallestAccountFraction: Number(getAttr(sEl, 'saf') ?? '100') || 100,
        pricePrecision: Number(getAttr(sEl, 'pp') ?? '4') || 4,
        roundingMethod: getAttr(sEl, 'rounding-method')
          ? Number(getAttr(sEl, 'rounding-method'))
          : undefined,
        kmyMeta: {
          rawAttrs: sEl.attrs,
          kvp: Object.keys(sKvp).length > 0 ? sKvp : undefined,
        },
      };
    }
  }

  // Prices
  const prices: PriceEntry[] = [];
  if (pricesEl) {
    for (const pairEl of childElements(pricesEl, 'PRICEPAIR')) {
      const fromId = getAttr(pairEl, 'from') ?? '';
      const toId = getAttr(pairEl, 'to') ?? '';
      if (!fromId || !toId) continue;
      for (const pEl of childElements(pairEl, 'PRICE')) {
        const date = normalizeIsoPrefix(getAttr(pEl, 'date'), createdDate);
        const rate = tryParseRational(getAttr(pEl, 'price') ?? '1/1') ?? ONE_RATIONAL;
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
  }

  // Institutions
  const institutions: Record<string, Institution> = {};
  let maxInstitution = 0;
  if (institutionsEl) {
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
  }

  // Payees
  const payees: Record<string, Payee> = {};
  let maxPayee = 0;
  if (payeesEl) {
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
  }

  // Tags
  const tags: Record<string, Tag> = {};
  let maxTag = 0;
  if (tagsEl) {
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
  }

  // Accounts
  const accounts: Record<string, Account> = {};
  let maxAccount = 0;
  if (accountsEl) {
    for (const aEl of childElements(accountsEl, 'ACCOUNT')) {
      const id = getAttr(aEl, 'id');
      if (!id) continue;
      if (/^A\d+$/.test(id)) {
        maxAccount = Math.max(maxAccount, parseNumericIdSuffix(id));
      }
      const aKvp = parseKvpElement(firstChildElement(aEl, 'KEYVALUEPAIRS'));
      const subAcctEl = firstChildElement(aEl, 'SUBACCOUNTS');
      if (subAcctEl) {
        const origSubOrder = childElements(subAcctEl, 'SUBACCOUNT')
          .map((s) => getAttr(s, 'id') ?? '')
          .filter(Boolean);
        if (origSubOrder.length > 0) {
          aKvp.__te_subOrder = origSubOrder.join(',');
        }
      }
      const extraChildren = childElements(aEl).filter(
        (c) =>
          c.tag.toUpperCase() !== 'SUBACCOUNTS' &&
          c.tag.toUpperCase() !== 'KEYVALUEPAIRS'
      );
      const typeCode = getAttr(aEl, 'type') ?? '9';
      const type: AccountType = ACCOUNT_TYPE_FROM_KMY[typeCode] ?? 'asset';
      const parentRaw = getAttr(aEl, 'parentaccount');
      const instRaw = getAttr(aEl, 'institution');
      const openedRaw = getAttr(aEl, 'opened');
      const lastRecRaw = getAttr(aEl, 'lastreconciled');

      accounts[id] = {
        id,
        uuid: deriveUuid(id, aKvp),
        name: getAttr(aEl, 'name') ?? id,
        type,
        parentId: parentRaw && parentRaw.length > 0 ? parentRaw : null,
        institutionId: instRaw && instRaw.length > 0 ? instRaw : null,
        currencyId: getAttr(aEl, 'currency') || baseCurrencyId,
        openingDate:
          openedRaw && openedRaw.length > 0 ? normalizeIsoPrefix(openedRaw) : undefined,
        number: getAttr(aEl, 'number') || undefined,
        description: getAttr(aEl, 'description') || undefined,
        closed: (aKvp['mm-closed'] ?? '').toLowerCase() === 'yes',
        favorite: (aKvp['PreferredAccount'] ?? '').toLowerCase() === 'yes',
        brokerageAccountId: aKvp['kmm-brokerage-account'] || undefined,
        lastReconciledDate:
          lastRecRaw && lastRecRaw.length > 0
            ? normalizeIsoPrefix(lastRecRaw)
            : undefined,
        reconciliationHistory: parseReconciliationHistoryKvp(
          aKvp['reconciliationHistory']
        ),
        loan: type === 'loan' || type === 'asset-loan' ? parseLoanFromKvp(aKvp) : undefined,
        kmyMeta: {
          rawAttrs: aEl.attrs,
          kvp: Object.keys(aKvp).length > 0 ? aKvp : undefined,
          extraChildren: extraChildren.length > 0 ? extraChildren : undefined,
        },
      };
    }
  }

  // Transactions
  const transactions: Record<string, Transaction> = {};
  let maxTransaction = 0;
  if (transactionsEl) {
    for (const tEl of childElements(transactionsEl, 'TRANSACTION')) {
      const tx = parseTransactionElement(tEl);
      if (!tx.id) continue;
      maxTransaction = Math.max(maxTransaction, parseNumericIdSuffix(tx.id));
      transactions[tx.id] = tx;
    }
  }

  // Schedules
  const schedules: Record<string, ScheduledTransaction> = {};
  let maxSchedule = 0;
  if (schedulesEl) {
    for (const schEl of childElements(schedulesEl, 'SCHEDULED_TX')) {
      const id = getAttr(schEl, 'id');
      if (!id) continue;
      maxSchedule = Math.max(maxSchedule, parseNumericIdSuffix(id));
      const schKvp = parseKvpElement(firstChildElement(schEl, 'KEYVALUEPAIRS'));
      const txEl = firstChildElement(schEl, 'TRANSACTION');
      const tmplTx = txEl
        ? parseTransactionElement(txEl)
        : {
            id: '',
            uuid: `tmpl:${id}`,
            postDate: createdDate,
            commodity: baseCurrencyId,
            splits: [],
          };

      const paymentsEl = firstChildElement(schEl, 'PAYMENTS');
      const recordedDates = paymentsEl
        ? childElements(paymentsEl, 'PAYMENT')
            .map((p) => getAttr(p, 'date'))
            .filter((d): d is string => Boolean(d))
            .map((d) => normalizeIsoPrefix(d))
        : [];

      const typeCode = getAttr(schEl, 'type') ?? '1';
      const schType: ScheduleType =
        typeCode === '2'
          ? 'deposit'
          : typeCode === '4'
            ? 'transfer'
            : typeCode === '5'
              ? 'loan-payment'
              : 'bill';

      const occRaw =
        getAttr(schEl, 'occurence') ?? getAttr(schEl, 'occurrence') ?? '32';
      const occurrence: ScheduleFrequency =
        SCHEDULE_OCCURRENCE_FROM_KMY[occRaw.toLowerCase()] ?? 'monthly';
      const multRaw =
        getAttr(schEl, 'occurenceMultiplier') ??
        getAttr(schEl, 'occurrenceMultiplier') ??
        '1';

      const weekendRaw = getAttr(schEl, 'weekendOption') ?? '2';
      const weekendOption: WeekendOption =
        weekendRaw === '0'
          ? 'move-before'
          : weekendRaw === '1'
            ? 'move-after'
            : 'move-nothing';

      const startDate = normalizeIsoPrefix(getAttr(schEl, 'startDate'), createdDate);
      const endDateRaw = getAttr(schEl, 'endDate');
      const endDate =
        endDateRaw && endDateRaw.trim().length > 0
          ? normalizeIsoPrefix(endDateRaw)
          : undefined;
      const lastPaymentRaw = getAttr(schEl, 'lastPayment');
      const lastPaymentDate =
        lastPaymentRaw && lastPaymentRaw.trim().length > 0
          ? normalizeIsoPrefix(lastPaymentRaw)
          : undefined;

      const rawTxPostDate = txEl ? getAttr(txEl, 'postdate') : undefined;
      const hasExplicitNextDueDate = Boolean(
        rawTxPostDate && rawTxPostDate.trim().length > 0
      );
      const nextDueDate = hasExplicitNextDueDate
        ? normalizeIsoPrefix(rawTxPostDate, startDate)
        : startDate;

      // Match KMyMoney MyMoneySchedule::isFinished():
      // - Once schedules are finished as soon as lastPayment is recorded (even when paid before startDate and endDate is empty)
      // - Schedules with an empty template postdate="" have no remaining occurrences
      // - Schedules with endDate are finished once lastPayment >= endDate or nextDueDate > endDate
      const isFinished =
        !hasExplicitNextDueDate ||
        (occurrence === 'once' && Boolean(lastPaymentDate)) ||
        Boolean(
          endDate &&
            ((lastPaymentDate !== undefined && lastPaymentDate >= endDate) ||
              nextDueDate > endDate)
        );

      const childTagOrder = childElements(schEl).map((c) => c.tag.toUpperCase());
      const paymentsBeforeTx =
        childTagOrder.indexOf('PAYMENTS') >= 0 &&
        childTagOrder.indexOf('TRANSACTION') >= 0 &&
        childTagOrder.indexOf('PAYMENTS') < childTagOrder.indexOf('TRANSACTION');
      if (paymentsBeforeTx) {
        schKvp.__te_paymentsFirst = '1';
      }
      if (!hasExplicitNextDueDate) {
        schKvp.__te_emptyTxPostDate = '1';
      }

      const extraChildren = childElements(schEl).filter(
        (c) =>
          c.tag.toUpperCase() !== 'TRANSACTION' &&
          c.tag.toUpperCase() !== 'PAYMENTS' &&
          c.tag.toUpperCase() !== 'KEYVALUEPAIRS'
      );

      schedules[id] = {
        id,
        uuid: deriveUuid(id, schKvp),
        name: getAttr(schEl, 'name') ?? id,
        type: schType,
        occurrence,
        occurrenceMultiplier: Math.max(1, Number(multRaw) || 1),
        startDate,
        endDate,
        nextDueDate,
        lastPaymentDate,
        weekendOption,
        fixed: getAttr(schEl, 'fixed') === '1',
        autoEnter: getAttr(schEl, 'autoEnter') === '1',
        finished: isFinished,
        recordedDates,
        templateTransaction: tmplTx,
        kmyMeta: {
          rawAttrs: schEl.attrs,
          kvp: Object.keys(schKvp).length > 0 ? schKvp : undefined,
          extraChildren: extraChildren.length > 0 ? extraChildren : undefined,
        },
      };
    }
  }

  // Reports
  const reports: Record<string, SavedReportConfig> = {};
  let maxReport = 0;
  if (reportsEl) {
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
  }

  const nextCounters: EntityIdCounters = {
    institution: maxInstitution + 1,
    account: maxAccount + 1,
    transaction: maxTransaction + 1,
    payee: maxPayee + 1,
    tag: maxTag + 1,
    security: maxSecurity + 1,
    schedule: maxSchedule + 1,
    report: maxReport + 1,
  };

  const fileExtraNodes: RawXmlElement[] = [];
  if (fileInfoEl) fileExtraNodes.push(fileInfoEl);
  if (userEl) fileExtraNodes.push(userEl);

  const metaKvp: Record<string, string> = {
    ...rootKvp,
    __te_xmlDeclaration: doc.xmlDeclaration,
    __te_sectionOrder: sectionOrder.join(','),
  };

  return {
    fileMeta: {
      baseCurrencyId,
      createdDate,
      lastModifiedDate,
      fixVersion: (fixVersionEl && getAttr(fixVersionEl, 'id')) ?? '5',
      appVersion: (appVersionEl && getAttr(appVersionEl, 'id')) ?? '5.1.3',
      userName: userEl ? getAttr(userEl, 'name') : undefined,
      userEmail: userEl ? getAttr(userEl, 'email') : undefined,
      xmlDialect: dialect,
      doctype: doc.doctype,
      nextCounters,
      passthroughBlocks,
      kmyMeta: {
        rawAttrs: root.attrs,
        kvp: metaKvp,
        extraChildren: fileExtraNodes,
      },
    },
    currencies,
    securities,
    prices,
    institutions,
    accounts,
    payees,
    tags,
    transactions,
    schedules,
    reports,
  };
}

export function serializeLedgerToKmyXml(state: LedgerState): string {
  const dialect = state.fileMeta.xmlDialect;
  const savedMetaKvp = { ...(state.fileMeta.kmyMeta?.kvp ?? {}) };
  const xmlDeclaration =
    savedMetaKvp.__te_xmlDeclaration ?? '<?xml version="1.0" encoding="utf-8"?>';
  const savedOrderStr = savedMetaKvp.__te_sectionOrder ?? '';
  delete savedMetaKvp.__te_xmlDeclaration;
  delete savedMetaKvp.__te_sectionOrder;
  savedMetaKvp['kmm-baseCurrency'] = state.fileMeta.baseCurrencyId;

  const extraNodes = state.fileMeta.kmyMeta?.extraChildren ?? [];
  const origFileInfo = extraNodes.find((n) => n.tag.toUpperCase() === 'FILEINFO');
  const origUser = extraNodes.find((n) => n.tag.toUpperCase() === 'USER');

  // 1. FILEINFO
  const fileInfoNode: RawXmlElement = origFileInfo ?? {
    kind: 'element',
    tag: tTag('FILEINFO', dialect),
    attrs: [],
    children: [
      {
        kind: 'element',
        tag: tTag('CREATION_DATE', dialect),
        attrs: [['date', state.fileMeta.createdDate]],
        children: [],
        selfClosing: true,
      },
      {
        kind: 'element',
        tag: tTag('LAST_MODIFIED_DATE', dialect),
        attrs: [['date', state.fileMeta.lastModifiedDate]],
        children: [],
        selfClosing: true,
      },
      {
        kind: 'element',
        tag: tTag('VERSION', dialect),
        attrs: [['id', '1']],
        children: [],
        selfClosing: true,
      },
      {
        kind: 'element',
        tag: tTag('FIXVERSION', dialect),
        attrs: [['id', state.fileMeta.fixVersion]],
        children: [],
        selfClosing: true,
      },
      {
        kind: 'element',
        tag: tTag('APPVERSION', dialect),
        attrs: [['id', state.fileMeta.appVersion]],
        children: [],
        selfClosing: true,
      },
    ],
  };

  // 2. USER
  const userNode: RawXmlElement = origUser ?? {
    kind: 'element',
    tag: tTag('USER', dialect),
    attrs: [
      ['email', state.fileMeta.userEmail ?? ''],
      ['name', state.fileMeta.userName ?? ''],
    ],
    children: [
      {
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
      },
    ],
  };

  // Build parent -> child account map and institution -> account map
  const subAccountsMap = new Map<string, string[]>();
  const instAccountsMap = new Map<string, string[]>();
  for (const acct of Object.values(state.accounts)) {
    if (acct.parentId) {
      const list = subAccountsMap.get(acct.parentId) ?? [];
      list.push(acct.id);
      subAccountsMap.set(acct.parentId, list);
    }
    if (acct.institutionId) {
      const list = instAccountsMap.get(acct.institutionId) ?? [];
      list.push(acct.id);
      instAccountsMap.set(acct.institutionId, list);
    }
  }

  // 3. INSTITUTIONS
  const instIds = Object.keys(state.institutions);
  const institutionsNode: RawXmlElement = {
    kind: 'element',
    tag: tTag('INSTITUTIONS', dialect),
    attrs: [['count', String(instIds.length)]],
    children: instIds.map((id) => {
      const inst = state.institutions[id];
      const origAddr = inst.kmyMeta?.extraChildren?.find(
        (c) => c.tag.toUpperCase() === 'ADDRESS'
      );
      const addrNode: RawXmlElement = origAddr
        ? {
            ...origAddr,
            attrs: mergeRawAttrs(origAddr.attrs, [
              ['street', inst.street ?? ''],
              ['city', inst.city ?? ''],
              ['zip', inst.postcode ?? ''],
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

  // 4. PAYEES
  const payeeIds = Object.keys(state.payees);
  const payeesNode: RawXmlElement = {
    kind: 'element',
    tag: tTag('PAYEES', dialect),
    attrs: [['count', String(payeeIds.length)]],
    children: payeeIds.map((id) => {
      const p = state.payees[id];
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

      return {
        kind: 'element',
        tag: tTag('PAYEE', dialect),
        attrs: mergeRawAttrs(
          p.kmyMeta?.rawAttrs,
          [
            ['id', p.id],
            ['name', p.name],
            ['reference', ''],
            ['email', ''],
            ['matchingenabled', p.matchingEnabled ? '1' : '0'],
            ['defaultaccountid', p.defaultAccountId],
            ['matchkey', p.matchKeys?.join('\n')],
            ['notes', p.notes],
          ],
          new Set(['defaultaccountid', 'matchkey', 'notes'])
        ),
        children,
      };
    }),
  };

  // 5. TAGS
  const tagIds = Object.keys(state.tags);
  const tagsNode: RawXmlElement = {
    kind: 'element',
    tag: tTag('TAGS', dialect),
    attrs: [['count', String(tagIds.length)]],
    children: tagIds.map((id) => {
      const g = state.tags[id];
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

  // 6. ACCOUNTS
  const accountIds = Object.keys(state.accounts);
  const accountsNode: RawXmlElement = {
    kind: 'element',
    tag: tTag('ACCOUNTS', dialect),
    attrs: [['count', String(accountIds.length)]],
    children: accountIds.map((id) => {
      const acct = state.accounts[id];
      const kvp = syncUuidIntoKvp(acct.id, acct.uuid, acct.kmyMeta?.kvp);
      const savedSubOrder = (kvp.__te_subOrder ?? '').split(',').filter(Boolean);
      delete kvp.__te_subOrder;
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
      }
      const recHistStr = formatReconciliationHistoryKvp(
        acct.reconciliationHistory,
        acct.kmyMeta?.kvp?.['reconciliationHistory']
      );
      if (recHistStr) {
        kvp['reconciliationHistory'] = recHistStr;
      }
      if (acct.loan) {
        kvp['periodic-payment'] = formatPreservingRational(
          acct.loan.periodicPayment,
          [['periodic-payment', kvp['periodic-payment'] ?? '']],
          'periodic-payment'
        );
        kvp['fixed-interest'] = acct.loan.interestRateType === 'variable' ? 'no' : 'yes';
        if (acct.loan.termMonths !== undefined) {
          kvp['term'] = String(acct.loan.termMonths);
        }
        if (acct.loan.compoundingFrequency !== undefined) {
          kvp['compounding'] = String(acct.loan.compoundingFrequency);
        }
        if (acct.loan.interestCategoryId) {
          kvp['interest-account'] = acct.loan.interestCategoryId;
        }
        if (acct.loan.scheduleId) {
          kvp['schedule'] = acct.loan.scheduleId;
        }
        const existingIrKeys = Object.keys(kvp)
          .filter((k) => k.startsWith('ir-'))
          .sort();
        const irKey =
          existingIrKeys[existingIrKeys.length - 1] ??
          `ir-${acct.openingDate ?? state.fileMeta.createdDate}`;
        kvp[irKey] = formatPreservingRational(
          acct.loan.interestRatePercent,
          [[irKey, kvp[irKey] ?? '']],
          irKey
        );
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
        attrs: mergeRawAttrs(acct.kmyMeta?.rawAttrs, [
          ['parentaccount', acct.parentId ?? ''],
          ['lastreconciled', acct.lastReconciledDate ?? ''],
          [
            'lastmodified',
            acct.kmyMeta?.rawAttrs?.find(([k]) => k.toLowerCase() === 'lastmodified')?.[1] ??
              '',
          ],
          ['institution', acct.institutionId ?? ''],
          ['number', acct.number ?? ''],
          ['opened', acct.openingDate ?? ''],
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

  // 7. TRANSACTIONS
  const txIds = Object.keys(state.transactions);
  const transactionsNode: RawXmlElement = {
    kind: 'element',
    tag: tTag('TRANSACTIONS', dialect),
    attrs: [['count', String(txIds.length)]],
    children: txIds.map((id) => serializeTransactionElement(state.transactions[id], dialect)),
  };

  // 8. KEYVALUEPAIRS (root)
  const rootKvpNode =
    buildKvpElement(savedMetaKvp, dialect) ??
    ({
      kind: 'element',
      tag: tTag('KEYVALUEPAIRS', dialect),
      attrs: [],
      children: [],
    } satisfies RawXmlElement);

  // 9. SCHEDULES
  const schIds = Object.keys(state.schedules);
  const schedulesNode: RawXmlElement = {
    kind: 'element',
    tag: tTag('SCHEDULES', dialect),
    attrs: [['count', String(schIds.length)]],
    children: schIds.map((id) => {
      const sch = state.schedules[id];
      const rawAttrs = sch.kmyMeta?.rawAttrs;
      const typeStr =
        sch.type === 'deposit'
          ? '2'
          : sch.type === 'transfer'
            ? '4'
            : sch.type === 'loan-payment'
              ? '5'
              : '1';
      const weekendStr =
        sch.weekendOption === 'move-before'
          ? '0'
          : sch.weekendOption === 'move-after'
            ? '1'
            : '2';

      const occAttrKey =
        rawAttrs?.find(([k]) => k.toLowerCase() === 'occurrence')?.[0] ?? 'occurence';
      const multAttrKey =
        rawAttrs?.find(([k]) => k.toLowerCase() === 'occurrencemultiplier')?.[0] ??
        'occurenceMultiplier';
      const origOccVal = rawAttrs?.find(
        ([k]) => k.toLowerCase() === occAttrKey.toLowerCase()
      )?.[1];
      const occVal =
        origOccVal &&
        SCHEDULE_OCCURRENCE_FROM_KMY[origOccVal.toLowerCase()] === sch.occurrence
          ? origOccVal
          : SCHEDULE_OCCURRENCE_TO_KMY[sch.occurrence];

      const rawSchKvp = { ...(sch.kmyMeta?.kvp ?? {}) };
      const paymentsFirst = rawSchKvp.__te_paymentsFirst === '1';
      const emptyTxPostDate = rawSchKvp.__te_emptyTxPostDate === '1' && sch.finished;
      delete rawSchKvp.__te_paymentsFirst;
      delete rawSchKvp.__te_emptyTxPostDate;

      const tmplWithNextDate: Transaction = {
        ...sch.templateTransaction,
        postDate: emptyTxPostDate ? '' : sch.nextDueDate,
      };
      const serializedTmplTx = serializeTransactionElement(tmplWithNextDate, dialect);
      const paymentsNode: RawXmlElement = {
        kind: 'element',
        tag: tTag('PAYMENTS', dialect),
        attrs: [],
        children: sch.recordedDates.map((d) => ({
          kind: 'element',
          tag: tTag('PAYMENT', dialect),
          attrs: [['date', d]],
          children: [],
          selfClosing: true,
        })),
        selfClosing: sch.recordedDates.length === 0,
      };
      const children: RawXmlChild[] = paymentsFirst
        ? [paymentsNode, serializedTmplTx]
        : [serializedTmplTx, paymentsNode];
      for (const extra of sch.kmyMeta?.extraChildren ?? []) {
        children.push(extra);
      }
      const schKvp = syncUuidIntoKvp(sch.id, sch.uuid, rawSchKvp);
      const kvpNode = buildKvpElement(schKvp, dialect);
      if (kvpNode) children.push(kvpNode);

      return {
        kind: 'element',
        tag: tTag('SCHEDULED_TX', dialect),
        attrs: mergeRawAttrs(rawAttrs, [
          ['id', sch.id],
          ['name', sch.name],
          ['type', typeStr],
          [occAttrKey, occVal],
          [multAttrKey, String(sch.occurrenceMultiplier)],
          [
            'paymentType',
            rawAttrs?.find(([k]) => k.toLowerCase() === 'paymenttype')?.[1] ?? '1',
          ],
          ['startDate', sch.startDate],
          ['endDate', sch.endDate ?? ''],
          ['fixed', sch.fixed ? '1' : '0'],
          ['autoEnter', sch.autoEnter ? '1' : '0'],
          ['lastPayment', sch.lastPaymentDate ?? ''],
          ['weekendOption', weekendStr],
        ]),
        children,
      };
    }),
  };

  // 10. SECURITIES
  const secIds = Object.keys(state.securities);
  const securitiesNode: RawXmlElement = {
    kind: 'element',
    tag: tTag('SECURITIES', dialect),
    attrs: [['count', String(secIds.length)]],
    children: secIds.map((id) => {
      const sec = state.securities[id];
      const typeStr =
        sec.type === 'mutual-fund'
          ? '1'
          : sec.type === 'bond'
            ? '2'
            : sec.type === 'currency'
              ? '3'
              : sec.type === 'none'
                ? '4'
                : '0';
      const secKvp = syncUuidIntoKvp(sec.id, sec.uuid, sec.kmyMeta?.kvp);
      const kvpNode = buildKvpElement(secKvp, dialect);
      return {
        kind: 'element',
        tag: tTag('SECURITY', dialect),
        attrs: mergeRawAttrs(
          sec.kmyMeta?.rawAttrs,
          [
            ['id', sec.id],
            ['name', sec.name],
            ['symbol', sec.symbol],
            ['type', typeStr],
            ['rounding-method', String(sec.roundingMethod ?? 7)],
            ['saf', String(sec.smallestAccountFraction)],
            ['pp', String(sec.pricePrecision)],
            ['trading-currency', sec.tradingCurrency],
            ['trading-market', sec.tradingMarket ?? ''],
          ]
        ),
        children: kvpNode ? [kvpNode] : [],
        selfClosing: !kvpNode,
      };
    }),
  };

  // 11. CURRENCIES
  const curIds = Object.keys(state.currencies);
  const currenciesNode: RawXmlElement = {
    kind: 'element',
    tag: tTag('CURRENCIES', dialect),
    attrs: [['count', String(curIds.length)]],
    children: curIds.map((id) => {
      const c = state.currencies[id];
      const kvpNode = c.kmyMeta?.kvp ? buildKvpElement(c.kmyMeta.kvp, dialect) : null;
      return {
        kind: 'element',
        tag: tTag('CURRENCY', dialect),
        attrs: mergeRawAttrs(c.kmyMeta?.rawAttrs, [
          ['id', c.id],
          ['name', c.name],
          ['symbol', c.symbol],
          ['type', '3'],
          ['rounding-method', '0'],
          ['saf', String(c.smallestAccountFraction)],
          ['pp', String(c.pricePrecision)],
          ['scf', String(c.smallestCashFraction)],
        ]),
        children: kvpNode ? [kvpNode] : [],
        selfClosing: !kvpNode,
      };
    }),
  };

  // 12. PRICES
  const pairGroups = new Map<string, { fromId: string; toId: string; entries: PriceEntry[] }>();
  for (const p of state.prices) {
    const key = `${p.fromId}:::${p.toId}`;
    let grp = pairGroups.get(key);
    if (!grp) {
      grp = { fromId: p.fromId, toId: p.toId, entries: [] };
      pairGroups.set(key, grp);
    }
    grp.entries.push(p);
  }
  const pricesNode: RawXmlElement = {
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
          ['date', e.date],
          ['price', formatPreservingRational(e.rate, e.kmyMeta?.rawAttrs, 'price')],
          ['source', e.source],
        ]),
        children: [],
        selfClosing: true,
      })),
    })),
  };

  // 13. REPORTS
  const repIds = Object.keys(state.reports);
  const reportsNode: RawXmlElement = {
    kind: 'element',
    tag: tTag('REPORTS', dialect),
    attrs: [['count', String(repIds.length)]],
    children: repIds.map((id) => {
      const rep = state.reports[id];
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

  const standardSections = new Map<string, RawXmlElement>([
    ['FILEINFO', fileInfoNode],
    ['USER', userNode],
    ['INSTITUTIONS', institutionsNode],
    ['PAYEES', payeesNode],
    ['TAGS', tagsNode],
    ['ACCOUNTS', accountsNode],
    ['TRANSACTIONS', transactionsNode],
    ['KEYVALUEPAIRS', rootKvpNode],
    ['SCHEDULES', schedulesNode],
    ['SECURITIES', securitiesNode],
    ['CURRENCIES', currenciesNode],
    ['PRICES', pricesNode],
    ['REPORTS', reportsNode],
  ]);

  const passthroughByUpper = new Map<string, RawXmlElement>();
  for (const block of state.fileMeta.passthroughBlocks) {
    passthroughByUpper.set(block.tag.toUpperCase(), block);
  }

  const defaultOrder = [
    'FILEINFO',
    'USER',
    'INSTITUTIONS',
    'PAYEES',
    'COSTCENTERS',
    'TAGS',
    'ACCOUNTS',
    'TRANSACTIONS',
    'KEYVALUEPAIRS',
    'SCHEDULES',
    'SECURITIES',
    'CURRENCIES',
    'PRICES',
    'REPORTS',
    'BUDGETS',
    'ONLINEJOBS',
  ];

  const orderedKeys = savedOrderStr
    ? savedOrderStr.split(',').filter(Boolean)
    : defaultOrder;

  const emitted = new Set<string>();
  const rootChildren: RawXmlElement[] = [];

  for (const key of orderedKeys) {
    if (emitted.has(key)) continue;
    const std = standardSections.get(key);
    if (std) {
      rootChildren.push(std);
      emitted.add(key);
      continue;
    }
    const pass = passthroughByUpper.get(key);
    if (pass) {
      rootChildren.push(pass);
      emitted.add(key);
    }
  }

  for (const [key, std] of standardSections) {
    if (!emitted.has(key)) {
      rootChildren.push(std);
      emitted.add(key);
    }
  }
  for (const [key, pass] of passthroughByUpper) {
    if (!emitted.has(key)) {
      rootChildren.push(pass);
      emitted.add(key);
    }
  }

  const outDoc: XmlDocument = {
    xmlDeclaration,
    doctype:
      state.fileMeta.doctype ??
      (dialect === 'kmy-5.2-lower'
        ? '<!DOCTYPE kmymoney-file>'
        : '<!DOCTYPE KMYMONEY-FILE>'),
    leadingComments: [],
    root: {
      kind: 'element',
      tag: tTag('KMYMONEY-FILE', dialect),
      attrs: state.fileMeta.kmyMeta?.rawAttrs ?? [],
      children: rootChildren,
    },
  };

  return serializeXmlDocument(outDoc);
}

export async function decodeKmyBytes(bytes: Uint8Array): Promise<{
  readonly state: LedgerState;
  readonly xmlText: string;
  readonly wasCompressed: boolean;
}> {
  const wasCompressed = isGzipBytes(bytes);
  const xmlBytes = wasCompressed ? await gunzipBytes(bytes) : bytes;
  const xmlText = new TextDecoder('utf-8').decode(xmlBytes);
  return {
    state: parseKmyXmlString(xmlText),
    xmlText,
    wasCompressed,
  };
}

export async function encodeKmyBytes(
  state: LedgerState,
  options: { readonly compress?: boolean } = {}
): Promise<Uint8Array> {
  const xmlText = serializeLedgerToKmyXml(state);
  const rawBytes = new TextEncoder().encode(xmlText);
  return options.compress === false ? rawBytes : gzipBytes(rawBytes);
}
