// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Lossless KMyMoney `<BUDGETS>` section parser and serializer.
 *
 * KMyMoney schema:
 * ```xml
 * <BUDGETS count="1">
 *  <BUDGET id="B000001" name="2026 Household" start="2026-01-01" version="2">
 *   <ACCOUNT id="A000025" budgetlevel="monthly" budgetsubaccounts="0">
 *    <PERIOD amount="850/1" start="2026-01-01"/>
 *   </ACCOUNT>
 *  </BUDGET>
 * </BUDGETS>
 * ```
 */

import {
  ZERO_RATIONAL,
  formatRational,
  parseNumericIdSuffix,
  tryParseRational,
  type Budget,
  type BudgetAccountAllocation,
  type BudgetLevel,
  type IsoDate,
  type KmyXmlDialect,
  type Rational,
  type RawXmlChild,
  type RawXmlElement,
} from '@twinentry/core';
import {
  extractIsoDatePrefix,
  findRawAttrValue,
  formatPreservingRational,
  mergeRawAttrs,
  preserveDateAttrIfEquivalent,
  tTag,
} from '../attrs.js';
import { childElements, getAttr } from '../xml-ast.js';

function parseBudgetLevel(raw: string | undefined): BudgetLevel {
  switch ((raw ?? '').toLowerCase()) {
    case 'yearly':
      return 'yearly';
    case 'monthbymonth':
    case 'month-by-month':
      return 'month-by-month';
    default:
      return 'monthly';
  }
}

function serializeBudgetLevel(level: BudgetLevel): string {
  switch (level) {
    case 'yearly':
      return 'yearly';
    case 'month-by-month':
      return 'monthbymonth';
    default:
      return 'monthly';
  }
}

export function parseBudgetsSection(
  sectionEl: RawXmlElement | undefined,
  fallbackDate: IsoDate,
): {
  budgets: Record<string, Budget>;
  maxBudget: number;
} {
  const budgets: Record<string, Budget> = {};
  let maxBudget = 0;
  if (!sectionEl) return { budgets, maxBudget };

  for (const bEl of childElements(sectionEl)) {
    if (bEl.tag.toUpperCase() !== 'BUDGET') continue;
    const id = getAttr(bEl, 'id') ?? '';
    if (!id) continue;
    maxBudget = Math.max(maxBudget, parseNumericIdSuffix(id));

    const name = getAttr(bEl, 'name') ?? id;
    const startDate = extractIsoDatePrefix(getAttr(bEl, 'start')) ?? fallbackDate;
    const versionRaw = getAttr(bEl, 'version');
    const versionParsed = versionRaw !== undefined ? parseInt(versionRaw, 10) : NaN;
    const version = Number.isFinite(versionParsed) ? versionParsed : 2;

    const allocations: Record<string, BudgetAccountAllocation> = {};
    const extraChildren: RawXmlElement[] = [];

    for (const child of childElements(bEl)) {
      if (child.tag.toUpperCase() !== 'ACCOUNT') {
        extraChildren.push(child);
        continue;
      }
      const accountId = getAttr(child, 'id') ?? '';
      if (!accountId) continue;

      const level = parseBudgetLevel(getAttr(child, 'budgetlevel'));
      const includeSubaccounts = getAttr(child, 'budgetsubaccounts') === '1';
      const periods: Record<IsoDate, Rational> = {};
      const periodRawMap: Record<string, string> = {};

      for (const pEl of childElements(child)) {
        if (pEl.tag.toUpperCase() !== 'PERIOD') continue;
        const pStart = extractIsoDatePrefix(getAttr(pEl, 'start'));
        if (!pStart) continue;
        const rawAmt = getAttr(pEl, 'amount') ?? '0/1';
        const amount = tryParseRational(rawAmt) ?? ZERO_RATIONAL;
        periods[pStart] = amount;
        periodRawMap[pStart] = rawAmt;
      }

      allocations[accountId] = {
        accountId,
        level,
        includeSubaccounts,
        periods,
        kmyMeta: {
          rawAttrs: child.attrs,
          ...(Object.keys(periodRawMap).length > 0 ? { kvp: periodRawMap } : {}),
        },
      };
    }

    budgets[id] = {
      id,
      uuid: `kmy-budget-${id}`,
      name,
      startDate,
      version,
      allocations,
      kmyMeta: {
        rawAttrs: bEl.attrs,
        extraChildren: extraChildren.length > 0 ? extraChildren : undefined,
      },
    };
  }

  return { budgets, maxBudget };
}

export function serializeBudgetsSection(
  budgets: Readonly<Record<string, Budget>>,
  dialect: KmyXmlDialect,
): RawXmlElement {
  const budgetIds = Object.keys(budgets);
  return {
    kind: 'element',
    tag: tTag('BUDGETS', dialect),
    attrs: [['count', String(budgetIds.length)]],
    selfClosing: budgetIds.length === 0,
    children: budgetIds.map((id) => {
      const b = budgets[id];
      const rawAttrs = b.kmyMeta?.rawAttrs;
      const startAttr = preserveDateAttrIfEquivalent(b.startDate, rawAttrs, 'start') ?? b.startDate;

      // Preserve insertion order of <ACCOUNT> children rather than sorting alphabetically
      const accountIds = Object.keys(b.allocations);
      const children: RawXmlChild[] = accountIds.map((accountId) => {
        const alloc = b.allocations[accountId];
        const allocRawAttrs = alloc.kmyMeta?.rawAttrs;
        const rawPeriodMap = alloc.kmyMeta?.kvp;
        const periodStarts = Object.keys(alloc.periods).sort();
        const periodChildren: RawXmlElement[] = periodStarts.map((pStart) => {
          const rawAmt = rawPeriodMap?.[pStart];
          const formattedAmt = rawAmt
            ? formatPreservingRational(alloc.periods[pStart], [['amount', rawAmt]], 'amount')
            : formatRational(alloc.periods[pStart]);
          return {
            kind: 'element',
            tag: tTag('PERIOD', dialect),
            attrs: [
              ['amount', formattedAmt],
              ['start', pStart],
            ],
            children: [],
            selfClosing: true,
          };
        });

        const accountUpdates: [string, string | undefined][] = [
          ['id', alloc.accountId],
          ['budgetlevel', serializeBudgetLevel(alloc.level)],
        ];
        if (
          alloc.includeSubaccounts ||
          !allocRawAttrs ||
          findRawAttrValue(allocRawAttrs, 'budgetsubaccounts') !== undefined
        ) {
          accountUpdates.push(['budgetsubaccounts', alloc.includeSubaccounts ? '1' : '0']);
        }

        return {
          kind: 'element',
          tag: tTag('ACCOUNT', dialect),
          attrs: mergeRawAttrs(allocRawAttrs, accountUpdates),
          children: periodChildren,
          selfClosing: periodChildren.length === 0,
        };
      });

      if (b.kmyMeta?.extraChildren) {
        children.push(...b.kmyMeta.extraChildren);
      }

      const budgetUpdates: [string, string | undefined][] = [
        ['id', b.id],
        ['name', b.name],
        ['start', startAttr],
      ];
      if (!rawAttrs || findRawAttrValue(rawAttrs, 'version') !== undefined) {
        budgetUpdates.push(['version', String(b.version ?? 2)]);
      }

      return {
        kind: 'element',
        tag: tTag('BUDGET', dialect),
        attrs: mergeRawAttrs(rawAttrs, budgetUpdates),
        children,
        selfClosing: children.length === 0,
      };
    }),
  };
}
