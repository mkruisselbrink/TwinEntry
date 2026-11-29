// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Shared hierarchical tree rollup, grand-total aggregation, adaptive layout selection,
 * and multi-series chart extraction for KMyMoney-compatible 2D Pivot Tables.
 */

import type { IsoDate } from './calendar.js';
import {
  accountGroupForType,
  isCategoryAccountType,
  isStandardRootAccountId,
  type Account,
  type LedgerState,
  type ReportDetailLevel,
  type ReportInterval,
  type TransactionFilterSpec,
} from './entities.js';
import { formatAccountPath, formatCommodityMoney } from './lookup.js';
import {
  ZERO_RATIONAL,
  absRational,
  addRational,
  rationalToApproxNumber,
  subRational,
  type Rational,
} from './rational.js';

export const PIVOT_AUTO_MAX_COLUMNS = 24;

export type PivotTableLayoutMode = 'auto' | 'pivot' | 'timeline';

export interface PivotColumn {
  readonly key: string;
  readonly label: string;
  readonly startDate: IsoDate;
  readonly endDate: IsoDate;
}

export type PivotRowKind = 'item' | 'group-header' | 'subtotal' | 'section-total';

export interface PivotRow {
  readonly kind: PivotRowKind;
  readonly id: string;
  readonly accountId?: string;
  readonly label: string;
  readonly fullPath: string;
  readonly depth: number;
  readonly commodityId: string;
  readonly cells: ReadonlyArray<Rational | null>;
  readonly rowTotal: Rational | null;
  readonly unpriced?: boolean;
}

export type PivotSectionKey = 'income' | 'expense' | 'transfer' | 'asset' | 'liability';

export interface PivotSection {
  readonly key: PivotSectionKey;
  readonly title: string;
  readonly totalLabel: string;
  readonly invertedInGrandTotal: boolean;
  readonly commodityId: string;
  readonly rows: readonly PivotRow[];
  readonly sectionTotals: ReadonlyArray<Rational | null>;
  readonly sectionRowTotal: Rational | null;
}

export interface PivotReportOptions {
  readonly interval?: ReportInterval;
  readonly fiscalStartMonth?: number;
  readonly detailLevel?: ReportDetailLevel;
  readonly showRowTotals?: boolean;
  readonly showColumnTotals?: boolean;
  readonly includeUnused?: boolean;
  readonly negateExpenses?: boolean;
  readonly convertCurrency?: boolean;
  readonly filter?: TransactionFilterSpec;
}

export interface PivotReportGrid {
  readonly mode: 'income-expense' | 'net-worth';
  readonly baseCurrencyId: string;
  readonly grandTotalCommodityId: string;
  readonly convertCurrency: boolean;
  readonly detailLevel: ReportDetailLevel;
  readonly showRowTotals: boolean;
  readonly showColumnTotals: boolean;
  readonly negateExpenses: boolean;
  readonly columns: readonly PivotColumn[];
  readonly sections: readonly PivotSection[];
  readonly grandTotalLabel: string;
  readonly grandTotals: ReadonlyArray<Rational | null>;
  readonly grandRowTotal: Rational | null;
  readonly hasUnpricedValues: boolean;
}

export interface ExtractedPivotSeries {
  readonly key: string;
  readonly label: string;
  readonly accountId?: string;
  readonly commodityId: string;
  readonly values: readonly number[];
  readonly formattedValues: readonly string[];
}

export function resolveEffectivePivotLayout(params: {
  readonly mode: PivotTableLayoutMode;
  readonly columnCount: number;
  readonly isSavedReport: boolean;
  readonly detailLevel: ReportDetailLevel;
}): 'pivot' | 'timeline' {
  if (params.mode === 'pivot' || params.mode === 'timeline') {
    return params.mode;
  }
  if (
    params.isSavedReport &&
    (params.detailLevel === 'all' || params.detailLevel === 'top-level')
  ) {
    return 'pivot';
  }
  return params.columnCount <= PIVOT_AUTO_MAX_COLUMNS ? 'pivot' : 'timeline';
}

export function sumNullableRationals(cells: ReadonlyArray<Rational | null>): Rational | null {
  let sum = ZERO_RATIONAL;
  for (const c of cells) {
    if (c === null) return null;
    sum = addRational(sum, c);
  }
  return sum;
}

export function splitAccountAndCategoryFilterIds(
  state: LedgerState,
  filter?: TransactionFilterSpec,
): {
  readonly acctIds: ReadonlySet<string> | null;
  readonly catIds: ReadonlySet<string> | null;
} {
  if (!filter) return { acctIds: null, catIds: null };
  const acctSet = new Set<string>();
  const catSet = new Set<string>();
  for (const id of filter.accountIds ?? []) {
    const acct = state.accounts[id];
    if (acct && isCategoryAccountType(acct.type)) catSet.add(id);
    else acctSet.add(id);
  }
  for (const id of filter.categoryIds ?? []) {
    const acct = state.accounts[id];
    if (acct && !isCategoryAccountType(acct.type)) acctSet.add(id);
    else catSet.add(id);
  }
  return {
    acctIds: acctSet.size > 0 ? acctSet : null,
    catIds: catSet.size > 0 ? catSet : null,
  };
}

interface EvaluatedTreeNode {
  readonly account: Account;
  readonly fullPath: string;
  readonly visible: boolean;
  readonly selfHasActivity: boolean;
  readonly directCommodity: string;
  readonly subtreeCommodity: string;
  readonly directCells: readonly Rational[];
  readonly subtreeCells: ReadonlyArray<Rational | null>;
  readonly visibleChildren: readonly EvaluatedTreeNode[];
  readonly directUnpriced: boolean;
  readonly subtreeUnpriced: boolean;
}

export function buildPivotGroupSection(params: {
  readonly state: LedgerState;
  readonly group: 'income' | 'expense' | 'asset' | 'liability';
  readonly key: PivotSectionKey;
  readonly title: string;
  readonly totalLabel: string;
  readonly invertedInGrandTotal: boolean;
  readonly colCount: number;
  readonly directByAccount: ReadonlyMap<string, readonly Rational[]>;
  readonly directCommodities?: ReadonlyMap<string, string>;
  readonly eligibleIds: ReadonlySet<string>;
  readonly unpricedIds: ReadonlySet<string>;
  readonly convertCurrency: boolean;
  readonly detailLevel: ReportDetailLevel;
  readonly showRowTotals: boolean;
  readonly includeUnused: boolean;
}): PivotSection | null {
  const {
    state,
    group,
    key,
    title,
    totalLabel,
    invertedInGrandTotal,
    colCount,
    directByAccount,
    directCommodities,
    eligibleIds,
    unpricedIds,
    convertCurrency,
    detailLevel,
    showRowTotals,
    includeUnused,
  } = params;
  const baseId = state.fileMeta.baseCurrencyId;
  const zeroRow = (): Rational[] => Array.from({ length: colCount }, () => ZERO_RATIONAL);

  const childrenMap = new Map<string, Account[]>();
  const topAccounts: Account[] = [];
  for (const acct of Object.values(state.accounts)) {
    if (isStandardRootAccountId(acct.id)) continue;
    if (accountGroupForType(acct.type) !== group) continue;
    const parent = acct.parentId ? state.accounts[acct.parentId] : undefined;
    if (
      parent &&
      !isStandardRootAccountId(parent.id) &&
      accountGroupForType(parent.type) === group
    ) {
      const list = childrenMap.get(parent.id) ?? [];
      list.push(acct);
      childrenMap.set(parent.id, list);
    } else {
      topAccounts.push(acct);
    }
  }
  const sortAccounts = (arr: Account[]) =>
    arr.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  sortAccounts(topAccounts);
  for (const list of childrenMap.values()) sortAccounts(list);

  const evalVisited = new Set<string>();
  const evalNode = (acct: Account): EvaluatedTreeNode => {
    evalVisited.add(acct.id);
    const rawChildren = (childrenMap.get(acct.id) ?? []).filter((c) => !evalVisited.has(c.id));
    const visibleChildren = rawChildren.map(evalNode).filter((c) => c.visible);
    const eligible = eligibleIds.has(acct.id);
    const directCells = eligible ? (directByAccount.get(acct.id) ?? zeroRow()) : zeroRow();
    const selfHasActivity = directCells.some((v) => v.num !== 0n);
    const isInvestmentWrapper = acct.type === 'investment' && rawChildren.length > 0;
    const selfUnusedVisible = includeUnused && eligible && !acct.closed && !isInvestmentWrapper;
    const visible = selfHasActivity || selfUnusedVisible || visibleChildren.length > 0;

    const directCommodity = convertCurrency
      ? baseId
      : (directCommodities?.get(acct.id) ?? acct.currencyId);
    let subtreeCommodity = directCommodity;
    let mixed = false;
    if (!convertCurrency) {
      const ccySet = new Set<string>();
      if (selfHasActivity || (visibleChildren.length === 0 && eligible && !isInvestmentWrapper)) {
        ccySet.add(directCommodity);
      }
      for (const ch of visibleChildren) {
        if (ch.subtreeCommodity === '__mixed__') mixed = true;
        else ccySet.add(ch.subtreeCommodity);
      }
      if (ccySet.size > 1) mixed = true;
      else if (ccySet.size === 1) subtreeCommodity = Array.from(ccySet)[0];
    }

    const subtreeCells: Array<Rational | null> = mixed
      ? Array.from({ length: colCount }, () => null)
      : directCells.map((dVal, idx) => {
          let sum = dVal;
          for (const ch of visibleChildren) {
            const cVal = ch.subtreeCells[idx];
            if (cVal === null) return null;
            sum = addRational(sum, cVal);
          }
          return sum;
        });

    const directUnpriced = eligible && unpricedIds.has(acct.id);
    return {
      account: acct,
      fullPath: formatAccountPath(state.accounts, acct.id),
      visible,
      selfHasActivity,
      directCommodity,
      subtreeCommodity: mixed ? '__mixed__' : subtreeCommodity,
      directCells,
      subtreeCells,
      visibleChildren,
      directUnpriced,
      subtreeUnpriced: directUnpriced || visibleChildren.some((c) => c.subtreeUnpriced),
    };
  };

  const visibleTop = topAccounts.map(evalNode).filter((n) => n.visible);
  if (visibleTop.length === 0) return null;

  let sectionCommodity = baseId;
  let sectionMixed = false;
  if (!convertCurrency) {
    const ccySet = new Set<string>();
    for (const top of visibleTop) {
      if (top.subtreeCommodity === '__mixed__') sectionMixed = true;
      else ccySet.add(top.subtreeCommodity);
    }
    if (ccySet.size > 1) sectionMixed = true;
    else if (ccySet.size === 1) sectionCommodity = Array.from(ccySet)[0];
  }

  const sectionTotals: Array<Rational | null> = sectionMixed
    ? Array.from({ length: colCount }, () => null)
    : Array.from({ length: colCount }, (_, idx) => {
        let sum = ZERO_RATIONAL;
        for (const top of visibleTop) {
          const v = top.subtreeCells[idx];
          if (v === null) return null;
          sum = addRational(sum, v);
        }
        return sum;
      });

  const rows: PivotRow[] = [];
  if (detailLevel === 'all') {
    const emitAll = (node: EvaluatedTreeNode, depth: number): void => {
      if (node.visibleChildren.length === 0) {
        rows.push({
          kind: 'item',
          id: node.account.id,
          accountId: node.account.id,
          label: node.account.name,
          fullPath: node.fullPath,
          depth,
          commodityId: node.directCommodity,
          cells: node.directCells,
          rowTotal: showRowTotals ? sumNullableRationals(node.directCells) : null,
          ...(node.directUnpriced ? { unpriced: true } : {}),
        });
        return;
      }
      rows.push({
        kind: 'group-header',
        id: node.account.id,
        accountId: node.account.id,
        label: node.account.name,
        fullPath: node.fullPath,
        depth,
        commodityId: node.directCommodity,
        cells: node.selfHasActivity
          ? node.directCells
          : Array.from({ length: colCount }, () => null),
        rowTotal:
          showRowTotals && node.selfHasActivity ? sumNullableRationals(node.directCells) : null,
        ...(node.directUnpriced ? { unpriced: true } : {}),
      });
      for (const ch of node.visibleChildren) emitAll(ch, depth + 1);
      rows.push({
        kind: 'subtotal',
        id: `${node.account.id}:subtotal`,
        accountId: node.account.id,
        label: `Total ${node.account.name}`,
        fullPath: node.fullPath,
        depth,
        commodityId: node.subtreeCommodity === '__mixed__' ? baseId : node.subtreeCommodity,
        cells: node.subtreeCells,
        rowTotal: showRowTotals ? sumNullableRationals(node.subtreeCells) : null,
        ...(node.subtreeUnpriced ? { unpriced: true } : {}),
      });
    };
    for (const top of visibleTop) emitAll(top, 0);
  } else if (detailLevel === 'top-level') {
    for (const top of visibleTop) {
      rows.push({
        kind: 'item',
        id: top.account.id,
        accountId: top.account.id,
        label: top.account.name,
        fullPath: top.fullPath,
        depth: 0,
        commodityId: top.subtreeCommodity === '__mixed__' ? baseId : top.subtreeCommodity,
        cells: top.subtreeCells,
        rowTotal: showRowTotals ? sumNullableRationals(top.subtreeCells) : null,
        ...(top.subtreeUnpriced ? { unpriced: true } : {}),
      });
    }
  }

  return {
    key,
    title,
    totalLabel,
    invertedInGrandTotal,
    commodityId: sectionMixed ? '__mixed__' : sectionCommodity,
    rows,
    sectionTotals,
    sectionRowTotal: showRowTotals ? sumNullableRationals(sectionTotals) : null,
  };
}

export function combinePivotGrandTotals(
  sections: readonly PivotSection[],
  colCount: number,
  convertCurrency: boolean,
  baseId: string,
  showRowTotals: boolean,
): {
  readonly grandTotalCommodityId: string;
  readonly grandTotals: ReadonlyArray<Rational | null>;
  readonly grandRowTotal: Rational | null;
} {
  let mixed = false;
  let grandTotalCommodityId = baseId;
  if (!convertCurrency && sections.length > 0) {
    const ccySet = new Set<string>();
    for (const s of sections) {
      if (s.commodityId === '__mixed__') mixed = true;
      else ccySet.add(s.commodityId);
    }
    if (ccySet.size > 1) mixed = true;
    else if (ccySet.size === 1) grandTotalCommodityId = Array.from(ccySet)[0];
  }
  const grandTotals: Array<Rational | null> = mixed
    ? Array.from({ length: colCount }, () => null)
    : Array.from({ length: colCount }, (_, idx) => {
        let sum = ZERO_RATIONAL;
        for (const s of sections) {
          const v = s.sectionTotals[idx];
          if (v === null) return null;
          sum = s.invertedInGrandTotal ? subRational(sum, v) : addRational(sum, v);
        }
        return sum;
      });
  return {
    grandTotalCommodityId,
    grandTotals,
    grandRowTotal: showRowTotals ? sumNullableRationals(grandTotals) : null,
  };
}

export function extractPivotChartSeries(
  state: LedgerState,
  grid: PivotReportGrid,
  maxSeries: number = 10,
): ExtractedPivotSeries[] {
  const baseCcy = grid.baseCurrencyId;
  const grandCcy = grid.grandTotalCommodityId;
  const colCount = grid.columns.length;
  if (colCount === 0) return [];

  if (grid.detailLevel === 'total') {
    return [
      {
        key: '__grand_total__',
        label: grid.grandTotalLabel,
        commodityId: grandCcy,
        values: grid.grandTotals.map((c) => rationalToApproxNumber(c ?? ZERO_RATIONAL)),
        formattedValues: grid.grandTotals.map((c) =>
          c ? formatCommodityMoney(state, grandCcy, c) : '—',
        ),
      },
    ];
  }

  if (grid.detailLevel === 'groups') {
    return grid.sections.map((sec) => {
      const ccy = sec.commodityId === '__mixed__' ? baseCcy : sec.commodityId;
      return {
        key: sec.key,
        label: sec.title,
        commodityId: ccy,
        values: sec.sectionTotals.map((c) => rationalToApproxNumber(c ?? ZERO_RATIONAL)),
        formattedValues: sec.sectionTotals.map((c) =>
          c ? formatCommodityMoney(state, ccy, c) : '—',
        ),
      };
    });
  }

  const candidates = grid.sections.flatMap((sec) =>
    sec.rows
      .filter(
        (r) =>
          r.kind === 'item' ||
          (r.kind === 'group-header' && r.cells.some((c) => c !== null && c.num !== 0n)),
      )
      .map((row) => ({ row, inverted: sec.invertedInGrandTotal })),
  );
  if (candidates.length === 0) return [];

  const toSeries = (r: PivotRow): ExtractedPivotSeries => ({
    key: r.accountId ?? r.id,
    label: r.fullPath || r.label,
    accountId: r.accountId,
    commodityId: r.commodityId,
    values: r.cells.map((c) => rationalToApproxNumber(c ?? ZERO_RATIONAL)),
    formattedValues: r.cells.map((c) => (c ? formatCommodityMoney(state, r.commodityId, c) : '—')),
  });

  if (candidates.length <= maxSeries) {
    return candidates.map((c) => toSeries(c.row));
  }

  const scored = candidates.map((item, idx) => {
    let mag = ZERO_RATIONAL;
    for (const c of item.row.cells) {
      if (c) mag = addRational(mag, absRational(c));
    }
    return { idx, mag };
  });
  scored.sort((a, b) => {
    const lhs = b.mag.num * a.mag.denom;
    const rhs = a.mag.num * b.mag.denom;
    return lhs !== rhs ? (lhs > rhs ? 1 : -1) : a.idx - b.idx;
  });
  const keepIndices = new Set(scored.slice(0, maxSeries - 1).map((s) => s.idx));
  const kept = candidates.filter((_, idx) => keepIndices.has(idx)).map((c) => toSeries(c.row));
  const dropped = candidates.filter((_, idx) => !keepIndices.has(idx));

  const droppedCcys = new Set(dropped.map((d) => d.row.commodityId));
  if (!grid.convertCurrency && droppedCcys.size > 1) {
    return kept;
  }
  const otherCcy = droppedCcys.size === 1 ? Array.from(droppedCcys)[0] : baseCcy;
  const spansBothSigns = dropped.some((d) => d.inverted) && dropped.some((d) => !d.inverted);

  const otherRationals = Array.from({ length: colCount }, (_, colIdx) => {
    let sum = ZERO_RATIONAL;
    for (const d of dropped) {
      const cell = d.row.cells[colIdx];
      if (!cell) continue;
      sum = spansBothSigns && d.inverted ? subRational(sum, cell) : addRational(sum, cell);
    }
    return sum;
  });
  kept.push({
    key: '__other__',
    label: `Other (${dropped.length})`,
    commodityId: otherCcy,
    values: otherRationals.map(rationalToApproxNumber),
    formattedValues: otherRationals.map((c) => formatCommodityMoney(state, otherCcy, c)),
  });
  return kept;
}
