// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Lossless KMyMoney XML codec for `<REPORTS>`, including `pivottable` and `querytable`
 * layout/totals/unused/day-column attributes and legacy cached-report hydration.
 */

import {
  parseNumericIdSuffix,
  type AccountBalanceGroupBy,
  type KmyXmlDialect,
  type RawXmlChild,
  type RawXmlElement,
  type SavedReportConfig,
} from '@twinentry/core';
import { findRawAttrValue, mergeRawAttrs, tTag } from '../attrs.js';
import { buildSectionElement } from '../xml-section-builder.js';
import { childElements, getAttr } from '../xml-ast.js';
import {
  REPORT_FILTER_CHILD_TAGS,
  defaultGroupForReportKind,
  defaultXmlIdentityForReportKind,
  formatReportChartType,
  formatReportDetailLevel,
  formatReportInterval,
  isDayBasedReportInterval,
  parseReportChartType,
  parseReportDetailLevel,
  parseReportGroupBy,
  parseReportInterval,
  parseReportKind,
} from './report-enums.js';
import { parseReportFilter, serializeReportFilterChildren } from './report-filter-xml.js';

function parseOptionalBool(val: string | undefined): boolean | undefined {
  if (val === '1' || val === 'true') return true;
  if (val === '0' || val === 'false') return false;
  return undefined;
}

export function parseReportElement(rEl: RawXmlElement, fallbackId?: string): SavedReportConfig {
  const id = getAttr(rEl, 'id') ?? fallbackId ?? 'R000001';
  const groupAttr = getAttr(rEl, 'group') ?? '';
  const typeAttr = getAttr(rEl, 'type') ?? '';
  const rowTypeAttr = getAttr(rEl, 'rowtype') ?? '';
  const chartTypeAttr = getAttr(rEl, 'charttype') ?? '';
  const columnTypeAttr = getAttr(rEl, 'columntype') ?? getAttr(rEl, 'columns') ?? '';
  const columnsAreDaysAttr = getAttr(rEl, 'columnsaredays');
  const chartByDefaultAttr = getAttr(rEl, 'chartbydefault');
  const investmentsOnly = getAttr(rEl, 'investments') === '1';
  const includesForecastAttr = getAttr(rEl, 'includesforecast');

  const kind = parseReportKind(
    groupAttr,
    typeAttr,
    rowTypeAttr,
    chartTypeAttr,
    columnTypeAttr,
    investmentsOnly,
    chartByDefaultAttr,
    includesForecastAttr,
  );
  const filter = parseReportFilter(rEl);
  const favAttr = parseOptionalBool(getAttr(rEl, 'favorite'));
  const dateLockAttr = getAttr(rEl, 'datelock');
  const budgetAttr = getAttr(rEl, 'budget');
  const hideTransactions = parseOptionalBool(getAttr(rEl, 'hidetransactions'));
  const showChart = parseOptionalBool(chartByDefaultAttr);
  const convertCurrency = parseOptionalBool(getAttr(rEl, 'convertcurrency'));
  const showRowTotals = parseOptionalBool(getAttr(rEl, 'showrowtotals'));
  const showColumnTotals = parseOptionalBool(getAttr(rEl, 'showcolumntotals'));
  const includeUnused = parseOptionalBool(getAttr(rEl, 'includeunused'));
  const skipZero = parseOptionalBool(getAttr(rEl, 'skipZero') ?? getAttr(rEl, 'skipzero'));
  const negateExpenses = parseOptionalBool(getAttr(rEl, 'negexpenses'));
  const includeForecast = parseOptionalBool(includesForecastAttr);
  const includeSchedules = parseOptionalBool(getAttr(rEl, 'includeschedules'));
  const includeActuals = parseOptionalBool(getAttr(rEl, 'includesactuals'));
  const includeMovingAverage = parseOptionalBool(getAttr(rEl, 'includesmovingaverage'));
  const rawHistDays = getAttr(rEl, 'te-forecast-history-days');
  const forecastHistoryDays =
    rawHistDays && /^\d+$/.test(rawHistDays) ? Number(rawHistDays) : undefined;
  const parsedDetail = parseReportDetailLevel(getAttr(rEl, 'detail'));

  const accountBalanceGroupBy: AccountBalanceGroupBy | undefined =
    kind === 'account-balances'
      ? rowTypeAttr.toLowerCase() === 'institution'
        ? 'institution'
        : 'type'
      : undefined;

  const extraChildren = rEl.children.filter(
    (c): c is RawXmlElement =>
      c.kind === 'element' && !REPORT_FILTER_CHILD_TAGS.has(c.tag.toUpperCase()),
  );

  const filterRawKvp: Record<string, string> = {
    __te_report_schema: '2',
  };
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
    interval: parseReportInterval(columnTypeAttr, columnsAreDaysAttr),
    ...(dateLockAttr ? { dateLock: dateLockAttr } : {}),
    ...(budgetAttr ? { budgetId: budgetAttr } : {}),
    startDate: filter?.dateFrom,
    endDate: filter?.dateTo,
    comment: getAttr(rEl, 'comment'),
    ...(favAttr !== undefined ? { favorite: favAttr } : {}),
    ...(kind === 'transactions' && parseReportGroupBy(rowTypeAttr)
      ? { groupBy: parseReportGroupBy(rowTypeAttr) }
      : {}),
    ...(accountBalanceGroupBy ? { accountBalanceGroupBy } : {}),
    ...(hideTransactions !== undefined ? { hideTransactions } : {}),
    ...(parseReportChartType(chartTypeAttr)
      ? { chartType: parseReportChartType(chartTypeAttr) }
      : {}),
    ...(showChart !== undefined ? { showChart } : {}),
    ...(parsedDetail ? { detailLevel: parsedDetail } : {}),
    ...(convertCurrency !== undefined ? { convertCurrency } : {}),
    ...(showRowTotals !== undefined ? { showRowTotals } : {}),
    ...(showColumnTotals !== undefined ? { showColumnTotals } : {}),
    ...(includeUnused !== undefined ? { includeUnused } : {}),
    ...(skipZero !== undefined ? { skipZero } : {}),
    ...(negateExpenses !== undefined ? { negateExpenses } : {}),
    ...(includeForecast !== undefined ? { includeForecast } : {}),
    ...(includeSchedules !== undefined ? { includeSchedules } : {}),
    ...(includeActuals !== undefined ? { includeActuals } : {}),
    ...(includeMovingAverage !== undefined ? { includeMovingAverage } : {}),
    ...(forecastHistoryDays !== undefined ? { forecastHistoryDays } : {}),
    ...(filter ? { filter } : {}),
    kmyMeta: {
      rawAttrs: rEl.attrs,
      ...(Object.keys(filterRawKvp).length > 0 ? { kvp: filterRawKvp } : {}),
      ...(extraChildren.length > 0 ? { extraChildren } : {}),
    },
  };
}

/**
 * Re-parses or upgrades a cached `SavedReportConfig` from `kmyMeta.extraChildren` or
 * `kmyMeta.rawAttrs` so existing `IndexedDB` sessions pick up newly supported `<REPORT>`
 * kinds (`account-balances`) and attributes (`columnsaredays`, `showrowtotals`, etc.)
 * without requiring the user to re-import their `.kmy` file.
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

  const raw = rep.kmyMeta?.rawAttrs;
  if (!raw || raw.length === 0 || rep.kmyMeta?.kvp?.['__te_report_schema'] === '2') {
    return rep;
  }

  const rowTypeAttr = findRawAttrValue(raw, 'rowtype') ?? '';
  const colTypeAttr = findRawAttrValue(raw, 'columntype') ?? findRawAttrValue(raw, 'columns') ?? '';
  const colsAreDaysAttr = findRawAttrValue(raw, 'columnsaredays');
  const chartByDefaultAttr = findRawAttrValue(raw, 'chartbydefault');
  const includesForecastAttr = findRawAttrValue(raw, 'includesforecast');
  const rawKind = parseReportKind(
    findRawAttrValue(raw, 'group') ?? '',
    findRawAttrValue(raw, 'type') ?? '',
    rowTypeAttr,
    findRawAttrValue(raw, 'charttype') ?? '',
    colTypeAttr,
    findRawAttrValue(raw, 'investments') === '1',
    chartByDefaultAttr,
    includesForecastAttr,
  );
  const rawInterval = parseReportInterval(colTypeAttr, colsAreDaysAttr);

  const kind =
    rawKind === 'account-balances' && rep.kind === 'transactions' && rep.groupBy === undefined
      ? 'account-balances'
      : rawKind === 'income-expense' && rep.kind === 'category-breakdown'
        ? 'income-expense'
        : rawKind === 'forecast' && rep.kind === 'net-worth'
          ? 'forecast'
          : rep.kind;
  const interval = rep.interval === 'month' && rawInterval !== 'month' ? rawInterval : rep.interval;
  const accountBalanceGroupBy: AccountBalanceGroupBy | undefined =
    kind === 'account-balances'
      ? (rep.accountBalanceGroupBy ??
        (rowTypeAttr.toLowerCase() === 'institution' ? 'institution' : 'type'))
      : rep.accountBalanceGroupBy;

  const hideTransactions =
    rep.hideTransactions ?? parseOptionalBool(findRawAttrValue(raw, 'hidetransactions'));
  const origDetailAttr = findRawAttrValue(raw, 'detail');
  const rawDetail = parseReportDetailLevel(origDetailAttr);
  const detailLevel =
    (origDetailAttr === undefined && rep.detailLevel === 'groups' && hideTransactions === true) ||
    (origDetailAttr?.toLowerCase() === 'none' && rep.detailLevel === 'total')
      ? undefined
      : (rep.detailLevel ?? rawDetail);

  const showRowTotals =
    rep.showRowTotals ?? parseOptionalBool(findRawAttrValue(raw, 'showrowtotals'));
  const showColumnTotals =
    rep.showColumnTotals ?? parseOptionalBool(findRawAttrValue(raw, 'showcolumntotals'));
  const includeUnused =
    rep.includeUnused ?? parseOptionalBool(findRawAttrValue(raw, 'includeunused'));
  const skipZero =
    rep.skipZero ??
    parseOptionalBool(findRawAttrValue(raw, 'skipZero') ?? findRawAttrValue(raw, 'skipzero'));
  const negateExpenses =
    rep.negateExpenses ?? parseOptionalBool(findRawAttrValue(raw, 'negexpenses'));
  const includeForecast = rep.includeForecast ?? parseOptionalBool(includesForecastAttr);
  const includeSchedules =
    rep.includeSchedules ?? parseOptionalBool(findRawAttrValue(raw, 'includeschedules'));
  const includeActuals =
    rep.includeActuals ?? parseOptionalBool(findRawAttrValue(raw, 'includesactuals'));
  const includeMovingAverage =
    rep.includeMovingAverage ?? parseOptionalBool(findRawAttrValue(raw, 'includesmovingaverage'));

  return {
    ...rep,
    kind,
    interval,
    detailLevel,
    ...(accountBalanceGroupBy ? { accountBalanceGroupBy } : {}),
    ...(hideTransactions !== undefined ? { hideTransactions } : {}),
    ...(showRowTotals !== undefined ? { showRowTotals } : {}),
    ...(showColumnTotals !== undefined ? { showColumnTotals } : {}),
    ...(includeUnused !== undefined ? { includeUnused } : {}),
    ...(skipZero !== undefined ? { skipZero } : {}),
    ...(negateExpenses !== undefined ? { negateExpenses } : {}),
    ...(includeForecast !== undefined ? { includeForecast } : {}),
    ...(includeSchedules !== undefined ? { includeSchedules } : {}),
    ...(includeActuals !== undefined ? { includeActuals } : {}),
    ...(includeMovingAverage !== undefined ? { includeMovingAverage } : {}),
    kmyMeta: {
      ...rep.kmyMeta,
      kvp: {
        ...(rep.kmyMeta?.kvp ?? {}),
        __te_report_schema: '2',
      },
    },
  };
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

const REPORT_BOOL_ATTR_MAP: ReadonlyArray<readonly [keyof SavedReportConfig, string]> = [
  ['showChart', 'chartbydefault'],
  ['convertCurrency', 'convertcurrency'],
  ['hideTransactions', 'hidetransactions'],
  ['showRowTotals', 'showrowtotals'],
  ['showColumnTotals', 'showcolumntotals'],
  ['includeUnused', 'includeunused'],
  ['negateExpenses', 'negexpenses'],
  ['includeForecast', 'includesforecast'],
  ['includeSchedules', 'includeschedules'],
  ['includeActuals', 'includesactuals'],
  ['includeMovingAverage', 'includesmovingaverage'],
];

function appendCommonReportFlags(
  rep: SavedReportConfig,
  push: (key: string, val: string) => void,
): void {
  for (const [prop, attr] of REPORT_BOOL_ATTR_MAP) {
    const val = rep[prop];
    if (typeof val === 'boolean') push(attr, val ? '1' : '0');
  }
  if (rep.forecastHistoryDays !== undefined) {
    push('te-forecast-history-days', String(rep.forecastHistoryDays));
  }
}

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
          findRawAttrValue(raw, 'chartbydefault'),
          findRawAttrValue(raw, 'includesforecast'),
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
          const identity = defaultXmlIdentityForReportKind(
            rep.kind,
            rep.groupBy,
            rep.interval,
            rep.accountBalanceGroupBy,
          );
          updates.push(['type', identity.type]);
          updates.push(['rowtype', identity.rowtype]);
          updates.push(['investments', identity.investments]);
          if (identity.columntype) updates.push(['columntype', identity.columntype]);
          if (identity.columnsaredays) {
            updates.push(['columnsaredays', identity.columnsaredays]);
          } else if (findRawAttrValue(raw, 'columnsaredays') !== undefined) {
            updates.push(['columnsaredays', '0']);
          }
          updates.push(['group', defaultGroupForReportKind(rep.kind)]);
        } else {
          if (rep.kind === 'transactions' && rep.groupBy) {
            const origRowType = findRawAttrValue(raw, 'rowtype');
            if (!origRowType || parseReportGroupBy(origRowType) !== rep.groupBy) {
              updates.push(['rowtype', rep.groupBy]);
            }
          }
          if (rep.kind === 'account-balances' && rep.accountBalanceGroupBy) {
            const desiredRowType =
              rep.accountBalanceGroupBy === 'institution' ? 'institution' : 'accounttype';
            if ((findRawAttrValue(raw, 'rowtype') ?? '').toLowerCase() !== desiredRowType) {
              updates.push(['rowtype', desiredRowType]);
            }
          }
          const origColType =
            findRawAttrValue(raw, 'columntype') ?? findRawAttrValue(raw, 'columns');
          const origColsAreDays = findRawAttrValue(raw, 'columnsaredays');
          const isTimeSeriesKind =
            rep.kind === 'income-expense' ||
            rep.kind === 'net-worth' ||
            rep.kind === 'investment-worth' ||
            rep.kind === 'budget-vs-actual' ||
            rep.kind === 'forecast';
          if (
            isTimeSeriesKind &&
            parseReportInterval(origColType, origColsAreDays) !== rep.interval
          ) {
            updates.push(['columntype', formatReportInterval(rep.interval)]);
            if (isDayBasedReportInterval(rep.interval)) {
              updates.push(['columnsaredays', '1']);
            } else if (origColsAreDays !== undefined) {
              updates.push(['columnsaredays', '0']);
            }
          }
        }

        const origDetail = findRawAttrValue(raw, 'detail');
        if (rep.detailLevel) {
          updates.push(['detail', formatReportDetailLevel(rep.detailLevel)]);
        } else if (parseReportDetailLevel(origDetail) !== undefined) {
          updates.push(['detail', undefined]);
        }

        updates.push([
          'charttype',
          rep.chartType ? formatReportChartType(rep.chartType) : undefined,
        ]);
        if (rep.skipZero !== undefined) {
          const rawSkipAttr = raw.some(([k]) => k === 'skipzero') ? 'skipzero' : 'skipZero';
          updates.push([rawSkipAttr, rep.skipZero ? '1' : '0']);
        }
        appendCommonReportFlags(rep, (k, v) => updates.push([k, v]));
        if (rep.includeForecast === undefined && origKind !== rep.kind && rep.kind === 'forecast') {
          updates.push(['includesforecast', '1']);
        }
        return {
          kind: 'element',
          tag: tTag('REPORT', dialect),
          attrs: mergeRawAttrs(raw, updates, REPORT_REMOVABLE_ATTRS),
          children,
          selfClosing: children.length === 0,
        };
      }

      const identity = defaultXmlIdentityForReportKind(
        rep.kind,
        rep.groupBy,
        rep.interval,
        rep.accountBalanceGroupBy,
      );
      const attrs: [string, string][] = [
        ['id', rep.id],
        ['name', rep.name],
        ['group', rep.group ?? defaultGroupForReportKind(rep.kind)],
        ['type', identity.type],
        ['rowtype', identity.rowtype],
        ['comment', rep.comment ?? ''],
      ];
      if (identity.columntype) attrs.push(['columntype', identity.columntype]);
      if (identity.columnsaredays) attrs.push(['columnsaredays', identity.columnsaredays]);
      if (identity.investments) attrs.push(['investments', identity.investments]);
      if (rep.favorite !== undefined) attrs.push(['favorite', rep.favorite ? '1' : '0']);
      if (rep.dateLock) attrs.push(['datelock', rep.dateLock]);
      if (rep.budgetId) attrs.push(['budget', rep.budgetId]);
      if (rep.filter?.includeTransfers !== undefined) {
        attrs.push(['includestransfers', rep.filter.includeTransfers ? '1' : '0']);
      }
      if (rep.detailLevel) attrs.push(['detail', formatReportDetailLevel(rep.detailLevel)]);
      if (rep.chartType) attrs.push(['charttype', formatReportChartType(rep.chartType)]);
      if (rep.skipZero !== undefined) {
        attrs.push(['skipZero', rep.skipZero ? '1' : '0']);
      }
      appendCommonReportFlags(rep, (k, v) => attrs.push([k, v]));
      if (rep.includeForecast === undefined && identity.includesforecast === '1') {
        attrs.push(['includesforecast', '1']);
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
