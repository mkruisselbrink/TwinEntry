// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Lossless KMyMoney XML codec for `<REPORTS>` and `<REPORT>` filter child elements,
 * plus legacy cached-report hydration (`hydrateSavedReportConfig`).
 */

import {
  formatRational,
  parseNumericIdSuffix,
  type AccountType,
  type IsoDate,
  type KmyXmlDialect,
  type RawXmlChild,
  type RawXmlElement,
  type ReconcileState,
  type SavedReportConfig,
  type TransactionFilterSpec,
  type TransactionTypeFilter,
  type TransactionValidityFilter,
} from '@twinentry/core';
import {
  findRawAttrValue,
  formatPreservingRational,
  mergeRawAttrs,
  normalizeIsoPrefix,
  parseStrictRationalAttr,
  tTag,
} from './../attrs.js';
import { buildSectionElement } from './../section-helpers.js';
import { childElements, getAttr } from './../xml-ast.js';
import {
  FILTER_TO_KMY_TYPE,
  FLAG_TO_KMY_STATE,
  KMY_ACCOUNT_GROUP_TO_TYPE,
  KMY_STATE_TO_FLAG,
  KMY_TYPE_TO_FILTER,
  REPORT_FILTER_CHILD_TAGS,
  TYPE_TO_KMY_ACCOUNT_GROUP,
  defaultGroupForReportKind,
  defaultXmlIdentityForReportKind,
  formatReportChartType,
  formatReportDetailLevel,
  formatReportInterval,
  parseReportChartType,
  parseReportDetailLevel,
  parseReportGroupBy,
  parseReportInterval,
  parseReportKind,
} from './report-enums.js';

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

function emptyTag(
  tagName: string,
  attrs: [string, string][],
  dialect: KmyXmlDialect,
): RawXmlElement {
  return {
    kind: 'element',
    tag: tTag(tagName, dialect),
    attrs,
    children: [],
    selfClosing: true,
  };
}

function serializeReportFilterChildren(
  filter: TransactionFilterSpec | undefined,
  dialect: KmyXmlDialect,
  rawKvp?: Readonly<Record<string, string>>,
): RawXmlElement[] {
  if (!filter) return [];
  const children: RawXmlElement[] = [];

  if (filter.text || filter.textInvert) {
    const csAttr = rawKvp?.['__raw_text_cs_attr'] ?? 'casesensitive';
    const rxAttr = rawKvp?.['__raw_text_rx_attr'] ?? 'regex';
    const attrs: [string, string][] = [['pattern', filter.text ?? '']];
    if (filter.textCaseSensitive !== undefined) {
      attrs.push([csAttr, filter.textCaseSensitive ? '1' : '0']);
    }
    if (filter.textRegex !== undefined) {
      attrs.push([rxAttr, filter.textRegex ? '1' : '0']);
    }
    if (filter.textInvert) attrs.push(['inverttext', '1']);
    children.push(emptyTag('TEXT', attrs, dialect));
  }
  for (const tp of filter.transactionTypes ?? []) {
    children.push(emptyTag('TYPE', [['type', FILTER_TO_KMY_TYPE[tp]]], dialect));
  }
  for (const st of filter.reconcileStates ?? []) {
    children.push(emptyTag('STATE', [['state', FLAG_TO_KMY_STATE[st]]], dialect));
  }
  if (filter.validity && filter.validity !== 'any') {
    children.push(
      emptyTag(
        'VALIDITY',
        [['validity', filter.validity === 'valid' ? 'valid' : 'invalid']],
        dialect,
      ),
    );
  }
  if (filter.minAmount || filter.maxAmount) {
    const attrs: [string, string][] = [];
    if (filter.minAmount) {
      const rawFrom = rawKvp?.['__raw_amount_from'];
      attrs.push([
        'from',
        rawFrom
          ? formatPreservingRational(filter.minAmount, [['from', rawFrom]], 'from')
          : formatRational(filter.minAmount),
      ]);
    }
    if (filter.maxAmount) {
      const rawTo = rawKvp?.['__raw_amount_to'];
      attrs.push([
        'to',
        rawTo
          ? formatPreservingRational(filter.maxAmount, [['to', rawTo]], 'to')
          : formatRational(filter.maxAmount),
      ]);
    }
    children.push(emptyTag('AMOUNT', attrs, dialect));
  }
  for (const id of filter.payeeIds ?? []) {
    children.push(emptyTag('PAYEE', [['id', id]], dialect));
  }
  if (filter.includeNoPayee) {
    children.push(emptyTag('PAYEE', [], dialect));
  }
  for (const id of filter.tagIds ?? []) {
    children.push(emptyTag('TAG', [['id', id]], dialect));
  }
  for (const grp of filter.accountGroups ?? []) {
    children.push(emptyTag('ACCOUNTGROUP', [['group', TYPE_TO_KMY_ACCOUNT_GROUP[grp]]], dialect));
  }
  for (const id of filter.accountIds ?? []) {
    children.push(emptyTag('ACCOUNT', [['id', id]], dialect));
  }
  for (const id of filter.categoryIds ?? []) {
    children.push(emptyTag('CATEGORY', [['id', id]], dialect));
  }
  if (filter.dateFrom || filter.dateTo) {
    const attrs: [string, string][] = [];
    if (filter.dateFrom) attrs.push(['from', filter.dateFrom]);
    if (filter.dateTo) attrs.push(['to', filter.dateTo]);
    children.push(emptyTag('DATES', attrs, dialect));
  }
  return children;
}

export function parseReportElement(rEl: RawXmlElement, fallbackId?: string): SavedReportConfig {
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
    investmentsOnly,
  );
  const filter = parseReportFilter(rEl);
  const favAttr = getAttr(rEl, 'favorite');
  const dateLockAttr = getAttr(rEl, 'datelock');
  const budgetAttr = getAttr(rEl, 'budget');
  const hideTransactions = getAttr(rEl, 'hidetransactions') === '1';
  const chartByDefaultAttr = getAttr(rEl, 'chartbydefault');
  const convertCurrencyAttr = getAttr(rEl, 'convertcurrency');
  const parsedDetail =
    parseReportDetailLevel(getAttr(rEl, 'detail')) ?? (hideTransactions ? 'groups' : undefined);
  const extraChildren = rEl.children.filter(
    (c): c is RawXmlElement =>
      c.kind === 'element' && !REPORT_FILTER_CHILD_TAGS.has(c.tag.toUpperCase()),
  );

  const filterRawKvp: Record<string, string> = {};
  for (const child of rEl.children) {
    if (child.kind !== 'element') continue;
    const tag = child.tag.toUpperCase();
    if (tag === 'TEXT') {
      if (
        getAttr(child, 'casesens') !== undefined &&
        getAttr(child, 'casesensitive') === undefined
      ) {
        filterRawKvp['__raw_text_cs_attr'] = 'casesens';
      }
      if (getAttr(child, 'treatasregexp') !== undefined && getAttr(child, 'regex') === undefined) {
        filterRawKvp['__raw_text_rx_attr'] = 'treatasregexp';
      }
    } else if (tag === 'AMOUNT') {
      const f = getAttr(child, 'from');
      const t = getAttr(child, 'to');
      if (f) filterRawKvp['__raw_amount_from'] = f;
      if (t) filterRawKvp['__raw_amount_to'] = t;
    }
  }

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
      ...(Object.keys(filterRawKvp).length > 0 ? { kvp: filterRawKvp } : {}),
      ...(extraChildren.length > 0 ? { extraChildren } : {}),
    },
  };
}

/**
 * Re-parses a legacy cached `SavedReportConfig` whose raw `<REPORT>` element was stored
 * verbatim in `kmyMeta.extraChildren[0]` before filter/datelock parsing was added.
 */
export function hydrateSavedReportConfig(rep: SavedReportConfig): SavedReportConfig {
  const legacyRaw = rep.kmyMeta?.extraChildren?.find((c) => c.tag.toUpperCase() === 'REPORT');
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
  return rep;
}

export function parseReportsSection(reportsEl: RawXmlElement | undefined): {
  readonly reports: Record<string, SavedReportConfig>;
  readonly maxReport: number;
} {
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

const REPORT_REMOVABLE_ATTRS = new Set([
  'datelock',
  'budget',
  'detail',
  'charttype',
  'includestransfers',
  'investments',
]);

export function serializeReportsSection(
  reports: Readonly<Record<string, SavedReportConfig>>,
  dialect: KmyXmlDialect,
): RawXmlElement {
  const repIds = Object.keys(reports);
  return buildSectionElement(
    'REPORTS',
    dialect,
    repIds.map((id) => {
      const rep = hydrateSavedReportConfig(reports[id]);
      const filterChildren = serializeReportFilterChildren(rep.filter, dialect, rep.kmyMeta?.kvp);
      const extraChildren = (rep.kmyMeta?.extraChildren ?? []).filter(
        (c) => c.tag.toUpperCase() !== 'REPORT',
      );
      const children: RawXmlChild[] = [...filterChildren, ...extraChildren];

      if (rep.kmyMeta?.rawAttrs && rep.kmyMeta.rawAttrs.length > 0) {
        const raw = rep.kmyMeta.rawAttrs;
        const origKind = parseReportKind(
          findRawAttrValue(raw, 'group') ?? '',
          findRawAttrValue(raw, 'type') ?? '',
          findRawAttrValue(raw, 'rowtype') ?? '',
          findRawAttrValue(raw, 'charttype') ?? '',
          findRawAttrValue(raw, 'columntype') ?? findRawAttrValue(raw, 'columns') ?? '',
          findRawAttrValue(raw, 'investments') === '1',
        );
        const updates: [string, string | undefined][] = [
          ['id', rep.id],
          ['name', rep.name],
        ];
        if (rep.group !== undefined) updates.push(['group', rep.group]);
        if (rep.comment !== undefined) updates.push(['comment', rep.comment]);
        if (rep.favorite !== undefined) updates.push(['favorite', rep.favorite ? '1' : '0']);
        updates.push(['datelock', rep.dateLock]);
        updates.push(['budget', rep.budgetId]);
        if (rep.filter?.includeTransfers !== undefined) {
          updates.push(['includestransfers', rep.filter.includeTransfers ? '1' : '0']);
        } else if (findRawAttrValue(raw, 'includestransfers') !== undefined) {
          updates.push(['includestransfers', undefined]);
        }

        if (origKind !== rep.kind) {
          const identity = defaultXmlIdentityForReportKind(rep.kind, rep.groupBy, rep.interval);
          updates.push(['type', identity.type]);
          updates.push(['rowtype', identity.rowtype]);
          updates.push(['investments', identity.investments]);
          if (identity.columntype) updates.push(['columntype', identity.columntype]);
          updates.push(['group', defaultGroupForReportKind(rep.kind)]);
        } else {
          if (rep.kind === 'transactions' && rep.groupBy) {
            const origRowType = findRawAttrValue(raw, 'rowtype');
            if (!origRowType || parseReportGroupBy(origRowType) !== rep.groupBy) {
              updates.push(['rowtype', rep.groupBy]);
            }
          }
          const origColType = findRawAttrValue(raw, 'columntype');
          const desiredColType = formatReportInterval(rep.interval);
          const isTimeSeriesKind =
            rep.kind === 'income-expense' ||
            rep.kind === 'net-worth' ||
            rep.kind === 'investment-worth' ||
            rep.kind === 'budget-vs-actual';
          if (
            isTimeSeriesKind &&
            ((origColType === undefined && rep.interval !== 'month') ||
              (origColType !== undefined &&
                origColType.toLowerCase() !== 'none' &&
                parseReportInterval(origColType) !== rep.interval))
          ) {
            updates.push(['columntype', desiredColType]);
          }
        }

        updates.push([
          'detail',
          rep.detailLevel ? formatReportDetailLevel(rep.detailLevel) : undefined,
        ]);
        updates.push([
          'charttype',
          rep.chartType ? formatReportChartType(rep.chartType) : undefined,
        ]);
        if (rep.showChart !== undefined) {
          updates.push(['chartbydefault', rep.showChart ? '1' : '0']);
        }
        if (rep.convertCurrency !== undefined) {
          updates.push(['convertcurrency', rep.convertCurrency ? '1' : '0']);
        }
        return {
          kind: 'element',
          tag: tTag('REPORT', dialect),
          attrs: mergeRawAttrs(raw, updates, REPORT_REMOVABLE_ATTRS),
          children,
          selfClosing: children.length === 0,
        };
      }

      const identity = defaultXmlIdentityForReportKind(rep.kind, rep.groupBy, rep.interval);
      const attrs: [string, string][] = [
        ['id', rep.id],
        ['name', rep.name],
        ['group', rep.group ?? defaultGroupForReportKind(rep.kind)],
        ['type', identity.type],
        ['rowtype', identity.rowtype],
        ['comment', rep.comment ?? ''],
      ];
      if (identity.columntype) attrs.push(['columntype', identity.columntype]);
      if (identity.investments) attrs.push(['investments', identity.investments]);
      if (rep.favorite !== undefined) attrs.push(['favorite', rep.favorite ? '1' : '0']);
      if (rep.dateLock) attrs.push(['datelock', rep.dateLock]);
      if (rep.budgetId) attrs.push(['budget', rep.budgetId]);
      if (rep.filter?.includeTransfers !== undefined) {
        attrs.push(['includestransfers', rep.filter.includeTransfers ? '1' : '0']);
      }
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
  );
}
