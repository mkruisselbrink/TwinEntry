// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Top-level KMyMoney 5.x `<KMYMONEY-FILE>` / `<kmymoney-file>` document parser and
 * serializer (`parseKmyXmlString` & `serializeLedgerToKmyXml`).
 */

import {
  parseTransactionTemplatesJson,
  serializeTransactionTemplatesJson,
  type EntityIdCounters,
  type FileCodecHints,
  type KmyXmlDialect,
  type LedgerState,
  type RawXmlElement,
} from '@twinentry/core';
import {
  extractIsoDatePrefix,
  mergeRawAttrs,
  preserveDateAttrIfEquivalent,
  tTag,
} from './attrs.js';
import { buildKvpElement, parseKvpElement } from './kvp.js';
import { parseAccountsSection, serializeAccountsSection } from './sections/accounts.js';
import {
  parseCurrenciesSection,
  parsePricesSection,
  parseSecuritiesSection,
  serializeCurrenciesSection,
  serializePricesSection,
  serializeSecuritiesSection,
} from './sections/commodities-prices.js';
import {
  parseInstitutionsSection,
  parsePayeesSection,
  parseTagsSection,
  serializeInstitutionsSection,
  serializePayeesSection,
  serializeTagsSection,
} from './sections/entities.js';
import { parseReportsSection, serializeReportsSection } from './sections/reports.js';
import {
  parseSchedulesSection,
  parseTransactionsSection,
  serializeSchedulesSection,
  serializeTransactionsSection,
} from './sections/transactions-schedules.js';
import { parseBudgetsSection, serializeBudgetsSection } from './sections/budgets.js';
import {
  childElements,
  firstChildElement,
  getAttr,
  parseXmlDocument,
  serializeXmlDocument,
  type XmlDocument,
} from './xml-ast.js';

const KVP_TX_TEMPLATES = 'te-tx-templates';

const STANDARD_SECTION_NAMES = new Set([
  'FILEINFO',
  'USER',
  'INSTITUTIONS',
  'PAYEES',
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
]);

const DEFAULT_SECTION_ORDER = [
  'FILEINFO',
  'USER',
  'INSTITUTIONS',
  'PAYEES',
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
] as const;

export function parseKmyXmlString(xmlSource: string): LedgerState {
  const doc = parseXmlDocument(xmlSource);
  const root = doc.root;
  const upperRoot = root.tag.toUpperCase();
  if (upperRoot !== 'KMYMONEY-FILE') {
    throw new SyntaxError(`Expected <KMYMONEY-FILE> root element, got <${root.tag}>`);
  }
  const dialect: KmyXmlDialect =
    root.tag === root.tag.toLowerCase() ? 'kmy-5.2-lower' : 'kmy-5.1-upper';

  const topLevelOrder: Array<
    | { readonly kind: 'standard'; readonly section: string }
    | { readonly kind: 'passthrough'; readonly index: number }
  > = [];
  const presentStandardSections: string[] = [];
  const passthroughBlocks: RawXmlElement[] = [];
  const standardEls = new Map<string, RawXmlElement>();

  for (const child of childElements(root)) {
    const upper = child.tag.toUpperCase();
    if (STANDARD_SECTION_NAMES.has(upper) && !standardEls.has(upper)) {
      standardEls.set(upper, child);
      presentStandardSections.push(upper);
      topLevelOrder.push({ kind: 'standard', section: upper });
    } else {
      const index = passthroughBlocks.length;
      passthroughBlocks.push(child);
      topLevelOrder.push({ kind: 'passthrough', index });
    }
  }

  const fileInfoEl = standardEls.get('FILEINFO');
  const userEl = standardEls.get('USER');
  const rootKvpEl = standardEls.get('KEYVALUEPAIRS');

  const rootKvp = parseKvpElement(rootKvpEl);
  const baseCurrencyId = rootKvp['kmm-baseCurrency'] || 'USD';
  const { transactionTemplates, maxTemplate } = parseTransactionTemplatesJson(
    rootKvp[KVP_TX_TEMPLATES],
  );
  delete rootKvp[KVP_TX_TEMPLATES];

  const creationEl =
    (fileInfoEl && firstChildElement(fileInfoEl, 'CREATION_DATE')) ||
    (fileInfoEl && firstChildElement(fileInfoEl, 'CREATION-DATE'));
  const modifiedEl =
    (fileInfoEl && firstChildElement(fileInfoEl, 'LAST_MODIFIED_DATE')) ||
    (fileInfoEl && firstChildElement(fileInfoEl, 'LAST-MODIFIED-DATE'));
  const fixVersionEl = fileInfoEl && firstChildElement(fileInfoEl, 'FIXVERSION');
  const appVersionEl = fileInfoEl && firstChildElement(fileInfoEl, 'APPVERSION');

  const parsedCreated = creationEl ? extractIsoDatePrefix(getAttr(creationEl, 'date')) : undefined;
  const parsedModified = modifiedEl ? extractIsoDatePrefix(getAttr(modifiedEl, 'date')) : undefined;
  const createdDate = parsedCreated ?? parsedModified ?? '1970-01-01';
  const lastModifiedDate = parsedModified ?? createdDate;

  const currencies = parseCurrenciesSection(standardEls.get('CURRENCIES'));
  const { securities, maxSecurity } = parseSecuritiesSection(
    standardEls.get('SECURITIES'),
    baseCurrencyId,
  );
  const prices = parsePricesSection(standardEls.get('PRICES'), createdDate);
  const { institutions, maxInstitution } = parseInstitutionsSection(
    standardEls.get('INSTITUTIONS'),
  );
  const { payees, maxPayee } = parsePayeesSection(standardEls.get('PAYEES'));
  const { tags, maxTag } = parseTagsSection(standardEls.get('TAGS'));
  const { accounts, maxAccount } = parseAccountsSection(
    standardEls.get('ACCOUNTS'),
    baseCurrencyId,
  );
  const { transactions, maxTransaction } = parseTransactionsSection(
    standardEls.get('TRANSACTIONS'),
    createdDate,
  );
  const { schedules, maxSchedule } = parseSchedulesSection(
    standardEls.get('SCHEDULES'),
    createdDate,
    baseCurrencyId,
  );
  const { reports, maxReport } = parseReportsSection(standardEls.get('REPORTS'));
  const { budgets, maxBudget } = parseBudgetsSection(standardEls.get('BUDGETS'), createdDate);

  const nextCounters: EntityIdCounters = {
    institution: maxInstitution + 1,
    account: maxAccount + 1,
    transaction: maxTransaction + 1,
    payee: maxPayee + 1,
    tag: maxTag + 1,
    security: maxSecurity + 1,
    schedule: maxSchedule + 1,
    report: maxReport + 1,
    budget: maxBudget + 1,
    transactionTemplate: maxTemplate + 1,
  };

  const fileExtraNodes: RawXmlElement[] = [];
  if (fileInfoEl) fileExtraNodes.push(fileInfoEl);
  if (userEl) fileExtraNodes.push(userEl);

  const anyStandardHasCount = Array.from(standardEls.values()).some(
    (el) => getAttr(el, 'count') !== undefined,
  );
  const omitSectionCountAttrs =
    dialect === 'kmy-5.2-lower' && standardEls.size > 0 && !anyStandardHasCount;

  const codecHints: FileCodecHints = {
    xmlDeclaration: doc.xmlDeclaration,
    hasDoctype: doc.doctype !== undefined,
    leadingComments: doc.leadingComments.length > 0 ? doc.leadingComments : undefined,
    topLevelOrder,
    presentStandardSections,
    creationDateMissing: creationEl ? !parsedCreated : true,
    ...(omitSectionCountAttrs ? { omitSectionCountAttrs: true } : {}),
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
      codecHints,
      kmyMeta: {
        rawAttrs: root.attrs,
        kvp: Object.keys(rootKvp).length > 0 ? rootKvp : undefined,
        extraChildren: fileExtraNodes.length > 0 ? fileExtraNodes : undefined,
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
    budgets,
    transactionTemplates,
  };
}

function buildUpdatedFileInfoNode(
  state: LedgerState,
  origFileInfo: RawXmlElement | undefined,
  dialect: KmyXmlDialect,
): RawXmlElement {
  if (origFileInfo) {
    return {
      ...origFileInfo,
      children: origFileInfo.children.map((child) => {
        if (child.kind !== 'element') return child;
        const upper = child.tag.toUpperCase();
        if (upper === 'CREATION_DATE' || upper === 'CREATION-DATE') {
          const nextDate = state.fileMeta.codecHints?.creationDateMissing
            ? (getAttr(child, 'date') ?? '')
            : (preserveDateAttrIfEquivalent(state.fileMeta.createdDate, child.attrs, 'date') ??
              state.fileMeta.createdDate);
          return {
            ...child,
            attrs: mergeRawAttrs(child.attrs, [['date', nextDate]]),
          };
        }
        if (upper === 'LAST_MODIFIED_DATE' || upper === 'LAST-MODIFIED-DATE') {
          const nextDate =
            preserveDateAttrIfEquivalent(state.fileMeta.lastModifiedDate, child.attrs, 'date') ??
            state.fileMeta.lastModifiedDate;
          return {
            ...child,
            attrs: mergeRawAttrs(child.attrs, [['date', nextDate]]),
          };
        }
        if (upper === 'FIXVERSION') {
          return {
            ...child,
            attrs: mergeRawAttrs(child.attrs, [['id', state.fileMeta.fixVersion]]),
          };
        }
        if (upper === 'APPVERSION') {
          return {
            ...child,
            attrs: mergeRawAttrs(child.attrs, [['id', state.fileMeta.appVersion]]),
          };
        }
        return child;
      }),
    };
  }

  return {
    kind: 'element',
    tag: tTag('FILEINFO', dialect),
    attrs: [],
    children: (
      [
        ['CREATION_DATE', 'date', state.fileMeta.createdDate],
        ['LAST_MODIFIED_DATE', 'date', state.fileMeta.lastModifiedDate],
        ['VERSION', 'id', '1'],
        ['FIXVERSION', 'id', state.fileMeta.fixVersion],
        ['APPVERSION', 'id', state.fileMeta.appVersion],
      ] as const
    ).map(([tag, attr, val]) => ({
      kind: 'element' as const,
      tag: tTag(tag, dialect),
      attrs: [[attr, val]] as const,
      children: [],
      selfClosing: true,
    })),
  };
}

function buildUpdatedUserNode(
  state: LedgerState,
  origUser: RawXmlElement | undefined,
  dialect: KmyXmlDialect,
): RawXmlElement {
  if (origUser) {
    return {
      ...origUser,
      attrs: mergeRawAttrs(origUser.attrs, [
        ['email', state.fileMeta.userEmail ?? ''],
        ['name', state.fileMeta.userName ?? ''],
      ]),
    };
  }
  return {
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
}

export function serializeLedgerToKmyXml(state: LedgerState): string {
  const dialect = state.fileMeta.xmlDialect;
  const hints = state.fileMeta.codecHints;
  const rawDeclaration = hints?.xmlDeclaration ?? '<?xml version="1.0" encoding="utf-8"?>';
  // Always normalize encoding to utf-8 since serializeLedgerToKmyXml / encodeKmyBytes emit UTF-8 bytes
  const xmlDeclaration = /\bencoding\s*=\s*['"][^'"]*['"]/i.test(rawDeclaration)
    ? rawDeclaration.replace(/\bencoding\s*=\s*(['"])[^'"]*\1/i, 'encoding=$1utf-8$1')
    : rawDeclaration;

  const rootKvp: Record<string, string> = {
    ...(state.fileMeta.kmyMeta?.kvp ?? {}),
    'kmm-baseCurrency': state.fileMeta.baseCurrencyId,
  };
  delete rootKvp[KVP_TX_TEMPLATES];
  const templates = Object.values(state.transactionTemplates ?? {}).sort((a, b) =>
    a.id.localeCompare(b.id),
  );
  if (templates.length > 0) {
    rootKvp[KVP_TX_TEMPLATES] = serializeTransactionTemplatesJson(templates);
  }

  const extraNodes = state.fileMeta.kmyMeta?.extraChildren ?? [];
  const origFileInfo = extraNodes.find((n) => n.tag.toUpperCase() === 'FILEINFO');
  const origUser = extraNodes.find((n) => n.tag.toUpperCase() === 'USER');

  const subAccountsMap = new Map<string, string[]>();
  const instAccountsMap = new Map<string, string[]>();
  for (const acct of Object.values(state.accounts)) {
    if (acct.parentId) {
      let list = subAccountsMap.get(acct.parentId);
      if (!list) {
        list = [];
        subAccountsMap.set(acct.parentId, list);
      }
      list.push(acct.id);
    }
    if (acct.institutionId) {
      let list = instAccountsMap.get(acct.institutionId);
      if (!list) {
        list = [];
        instAccountsMap.set(acct.institutionId, list);
      }
      list.push(acct.id);
    }
  }

  const rootKvpNode =
    buildKvpElement(rootKvp, dialect) ??
    ({
      kind: 'element',
      tag: tTag('KEYVALUEPAIRS', dialect),
      attrs: [],
      children: [],
    } satisfies RawXmlElement);

  const standardSections = new Map<string, RawXmlElement>([
    ['FILEINFO', buildUpdatedFileInfoNode(state, origFileInfo, dialect)],
    ['USER', buildUpdatedUserNode(state, origUser, dialect)],
    ['INSTITUTIONS', serializeInstitutionsSection(state.institutions, instAccountsMap, dialect)],
    ['PAYEES', serializePayeesSection(state.payees, dialect)],
    ['TAGS', serializeTagsSection(state.tags, dialect)],
    [
      'ACCOUNTS',
      serializeAccountsSection(state.accounts, subAccountsMap, state.fileMeta.createdDate, dialect),
    ],
    ['TRANSACTIONS', serializeTransactionsSection(state.transactions, dialect)],
    ['KEYVALUEPAIRS', rootKvpNode],
    ['SCHEDULES', serializeSchedulesSection(state.schedules, dialect)],
    ['SECURITIES', serializeSecuritiesSection(state.securities, dialect)],
    ['CURRENCIES', serializeCurrenciesSection(state.currencies, dialect)],
    ['PRICES', serializePricesSection(state.prices, dialect)],
    ['REPORTS', serializeReportsSection(state.reports, dialect)],
    ['BUDGETS', serializeBudgetsSection(state.budgets, dialect)],
  ]);

  const presentSet = hints?.presentStandardSections ? new Set(hints.presentStandardSections) : null;

  const isNonEmptySection = (sectionName: string): boolean => {
    switch (sectionName) {
      case 'INSTITUTIONS':
        return Object.keys(state.institutions).length > 0;
      case 'PAYEES':
        return Object.keys(state.payees).length > 0;
      case 'TAGS':
        return Object.keys(state.tags).length > 0;
      case 'SCHEDULES':
        return Object.keys(state.schedules).length > 0;
      case 'SECURITIES':
        return Object.keys(state.securities).length > 0;
      case 'PRICES':
        return state.prices.length > 0;
      case 'REPORTS':
        return Object.keys(state.reports).length > 0;
      case 'BUDGETS':
        return Object.keys(state.budgets).length > 0;
      default:
        return true;
    }
  };

  const rootChildren: RawXmlElement[] = [];
  const emittedStandard = new Set<string>();
  const emittedPassthroughIdx = new Set<number>();

  const maybeStripCount = (el: RawXmlElement): RawXmlElement => {
    if (!hints?.omitSectionCountAttrs) return el;
    const filtered = el.attrs.filter(([k]) => k.toLowerCase() !== 'count');
    return filtered.length === el.attrs.length ? el : { ...el, attrs: filtered };
  };

  if (hints?.topLevelOrder && hints.topLevelOrder.length > 0) {
    for (const slot of hints.topLevelOrder) {
      if (slot.kind === 'standard') {
        const node = standardSections.get(slot.section);
        if (node && !emittedStandard.has(slot.section)) {
          rootChildren.push(maybeStripCount(node));
          emittedStandard.add(slot.section);
        }
      } else {
        const block = state.fileMeta.passthroughBlocks[slot.index];
        if (block && !emittedPassthroughIdx.has(slot.index)) {
          rootChildren.push(block);
          emittedPassthroughIdx.add(slot.index);
        }
      }
    }
  } else {
    for (const sec of DEFAULT_SECTION_ORDER) {
      const node = standardSections.get(sec);
      if (node) {
        rootChildren.push(maybeStripCount(node));
        emittedStandard.add(sec);
      }
    }
  }

  for (const [sec, node] of standardSections) {
    if (emittedStandard.has(sec)) continue;
    if (!presentSet || presentSet.has(sec) || isNonEmptySection(sec)) {
      rootChildren.push(maybeStripCount(node));
      emittedStandard.add(sec);
    }
  }

  for (let i = 0; i < state.fileMeta.passthroughBlocks.length; i++) {
    if (!emittedPassthroughIdx.has(i)) {
      rootChildren.push(state.fileMeta.passthroughBlocks[i]);
      emittedPassthroughIdx.add(i);
    }
  }

  const doctype =
    hints?.hasDoctype === false
      ? state.fileMeta.doctype
      : (state.fileMeta.doctype ??
        (dialect === 'kmy-5.2-lower' ? '<!DOCTYPE kmymoney-file>' : '<!DOCTYPE KMYMONEY-FILE>'));

  const outDoc: XmlDocument = {
    xmlDeclaration,
    doctype,
    leadingComments: hints?.leadingComments ?? [],
    root: {
      kind: 'element',
      tag: tTag('KMYMONEY-FILE', dialect),
      attrs: state.fileMeta.kmyMeta?.rawAttrs ?? [],
      children: rootChildren,
    },
  };

  return serializeXmlDocument(outDoc);
}
