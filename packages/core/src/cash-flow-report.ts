// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Liquidity-only Cash Flow Transactions report engine (`isLiquidAccountType`,
 * `computeLiquidityCashFlowReport`, and `exportCashFlowReportCsv`). Includes external
 * inflows and outflows touching liquid accounts while excluding internal transfers
 * strictly between liquid accounts.
 */

import type { IsoDate } from './calendar.js';
import type {
  AccountType,
  LedgerState,
  ReconcileState,
  TransactionFilterSpec,
} from './entities.js';
import { getLedgerIndex, sliceTransactionsByDateRange } from './index-cache.js';
import { decimalsForCommodity, formatAccountPath } from './lookup.js';
import { convertCommodityAmount } from './prices.js';
import {
  ZERO_RATIONAL,
  absRational,
  addRational,
  formatDecimal,
  negRational,
  sumRationals,
  type Rational,
} from './rational.js';
import { isEmptyTransactionFilter, matchesTransactionFilter } from './transaction-filter-match.js';

/**
 * Returns `true` when `type` is a liquid cash/payment account (`checking`, `savings`,
 * `cash`, `money-market`, or `credit-card`).
 */
export function isLiquidAccountType(type: AccountType): boolean {
  return (
    type === 'checking' ||
    type === 'savings' ||
    type === 'cash' ||
    type === 'money-market' ||
    type === 'credit-card'
  );
}

/** Flow direction for a liquidity cash-flow item. */
export type CashFlowDirection = 'inflow' | 'outflow';

/** Single itemized cash-flow entry touching liquid accounts. */
export interface CashFlowRow {
  readonly transactionId: string;
  readonly splitId: string;
  readonly postDate: IsoDate;
  readonly number: string;
  readonly direction: CashFlowDirection;
  readonly liquidAccountId: string;
  readonly liquidAccountPath: string;
  readonly counterAccountId: string;
  readonly counterAccountPath: string;
  readonly counterAccountType: AccountType | 'none';
  readonly payeeId: string;
  readonly payeeName: string;
  readonly memo: string;
  readonly tagIds: readonly string[];
  readonly tagNames: readonly string[];
  readonly reconcileState: ReconcileState;
  readonly signedBaseAmount: Rational;
  readonly magnitudeBase: Rational;
}

/** Grouped cash-flow bucket (by counter account/category) within inflows or outflows. */
export interface CashFlowGroup {
  readonly groupKey: string;
  readonly groupLabel: string;
  readonly direction: CashFlowDirection;
  readonly accountType: AccountType | 'none';
  readonly totalBase: Rational;
  readonly signedTotalBase: Rational;
  readonly transactionCount: number;
  readonly rows: readonly CashFlowRow[];
}

/** Complete liquidity-only Cash Flow report over `[startDate, endDate]`. */
export interface CashFlowReport {
  readonly startDate: IsoDate;
  readonly endDate: IsoDate;
  readonly baseCurrencyId: string;
  readonly liquidAccountIds: readonly string[];
  readonly inflows: Rational;
  readonly outflows: Rational;
  readonly netCashFlow: Rational;
  readonly inflowGroups: readonly CashFlowGroup[];
  readonly outflowGroups: readonly CashFlowGroup[];
  readonly rows: readonly CashFlowRow[];
  readonly transactionCount: number;
  readonly excludedInternalTransferCount: number;
}

function escapeCsv(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) && !/^[+-]?\d+(?:\.\d+)?%?$/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

/**
 * Computes a liquidity-only Cash Flow report across `[startDate, endDate]`.
 *
 * Internal transfers strictly between liquid accounts (e.g. Checking -> Savings or
 * Checking -> Credit Card) are excluded. Multi-split transactions contribute only their
 * non-liquid counter-flows (e.g. Checking `-250` -> Cash `+200` + Groceries `+50`
 * records only the `$50` Groceries outflow).
 */
export function computeLiquidityCashFlowReport(
  state: LedgerState,
  startDate: IsoDate,
  endDate: IsoDate,
  filter?: TransactionFilterSpec,
): CashFlowReport {
  const baseCurrencyId = state.fileMeta.baseCurrencyId;
  const liquidAccountIds = Object.values(state.accounts)
    .filter((a) => isLiquidAccountType(a.type))
    .map((a) => a.id)
    .sort();
  const liquidSet = new Set(liquidAccountIds);

  if (liquidSet.size === 0 || startDate > endDate) {
    return {
      startDate,
      endDate,
      baseCurrencyId,
      liquidAccountIds,
      inflows: ZERO_RATIONAL,
      outflows: ZERO_RATIONAL,
      netCashFlow: ZERO_RATIONAL,
      inflowGroups: [],
      outflowGroups: [],
      rows: [],
      transactionCount: 0,
      excludedInternalTransferCount: 0,
    };
  }

  const hasActiveFilter = Boolean(filter && !isEmptyTransactionFilter(filter));
  const catFilter =
    filter?.categoryIds && filter.categoryIds.length > 0 ? new Set(filter.categoryIds) : null;
  const slice = sliceTransactionsByDateRange(
    getLedgerIndex(state).sortedTransactions,
    startDate,
    endDate,
  );

  const rows: CashFlowRow[] = [];
  let inflows = ZERO_RATIONAL;
  let outflows = ZERO_RATIONAL;
  let excludedInternalTransferCount = 0;

  for (const tx of slice) {
    if (hasActiveFilter && !matchesTransactionFilter(state, tx, filter)) continue;

    const liquidSplits = tx.splits.filter((s) => liquidSet.has(s.accountId));
    if (liquidSplits.length === 0) continue;

    const nonLiquidSplits = tx.splits.filter((s) => !liquidSet.has(s.accountId));
    const repLiquid = liquidSplits[0];
    const liquidLabel =
      liquidSplits.length === 1
        ? formatAccountPath(state.accounts, repLiquid.accountId)
        : `Liquid (${liquidSplits.length}): ${liquidSplits
            .map((s) => state.accounts[s.accountId]?.name ?? s.accountId)
            .join(', ')}`;

    if (nonLiquidSplits.length === 0) {
      const netLiquid = sumRationals(liquidSplits.map((s) => s.value));
      if (tx.splits.length >= 2 && netLiquid.num === 0n) {
        excludedInternalTransferCount++;
        continue;
      }
      if (netLiquid.num === 0n) continue;

      const baseAmt = convertCommodityAmount(
        state,
        netLiquid,
        tx.commodity,
        baseCurrencyId,
        tx.postDate,
      );
      if (baseAmt.num === 0n) continue;
      const direction: CashFlowDirection = baseAmt.num > 0n ? 'inflow' : 'outflow';
      const mag = absRational(baseAmt);
      if (direction === 'inflow') inflows = addRational(inflows, mag);
      else outflows = addRational(outflows, mag);

      const payeeId =
        repLiquid.payeeId || tx.splits.find((cand) => Boolean(cand.payeeId))?.payeeId || '';
      const payeeName = payeeId ? (state.payees[payeeId]?.name ?? payeeId) : '';
      const tagIds = Array.from(new Set(tx.splits.flatMap((s) => s.tagIds)));
      const tagNames = tagIds.map((id) => state.tags[id]?.name ?? id);

      rows.push({
        transactionId: tx.id,
        splitId: repLiquid.id,
        postDate: tx.postDate,
        number: repLiquid.number || '',
        direction,
        liquidAccountId: repLiquid.accountId,
        liquidAccountPath: liquidLabel,
        counterAccountId: '',
        counterAccountPath: '(Unbalanced / Opening)',
        counterAccountType: 'none',
        payeeId,
        payeeName,
        memo: repLiquid.memo || tx.memo || '',
        tagIds,
        tagNames,
        reconcileState: repLiquid.reconcileState,
        signedBaseAmount: baseAmt,
        magnitudeBase: mag,
      });
      continue;
    }

    for (const nls of nonLiquidSplits) {
      if (catFilter && !catFilter.has(nls.accountId)) continue;
      const counterFlowTxCcy = negRational(nls.value);
      if (counterFlowTxCcy.num === 0n) continue;

      const baseAmt = convertCommodityAmount(
        state,
        counterFlowTxCcy,
        tx.commodity,
        baseCurrencyId,
        tx.postDate,
      );
      if (baseAmt.num === 0n) continue;

      const direction: CashFlowDirection = baseAmt.num > 0n ? 'inflow' : 'outflow';
      const mag = absRational(baseAmt);
      if (direction === 'inflow') inflows = addRational(inflows, mag);
      else outflows = addRational(outflows, mag);

      const counterAcct = state.accounts[nls.accountId];
      const payeeId =
        nls.payeeId ||
        repLiquid.payeeId ||
        tx.splits.find((cand) => Boolean(cand.payeeId))?.payeeId ||
        '';
      const payeeName = payeeId ? (state.payees[payeeId]?.name ?? payeeId) : '';
      const tagIds =
        nls.tagIds.length > 0
          ? [...nls.tagIds]
          : Array.from(new Set(tx.splits.flatMap((s) => s.tagIds)));
      const tagNames = tagIds.map((id) => state.tags[id]?.name ?? id);
      const memo = nls.memo || repLiquid.memo || tx.memo || '';
      const number = repLiquid.number || nls.number || '';

      rows.push({
        transactionId: tx.id,
        splitId: nls.id,
        postDate: tx.postDate,
        number,
        direction,
        liquidAccountId: repLiquid.accountId,
        liquidAccountPath: liquidLabel,
        counterAccountId: nls.accountId,
        counterAccountPath: formatAccountPath(state.accounts, nls.accountId),
        counterAccountType: counterAcct?.type ?? 'none',
        payeeId,
        payeeName,
        memo,
        tagIds,
        tagNames,
        reconcileState: repLiquid.reconcileState,
        signedBaseAmount: baseAmt,
        magnitudeBase: mag,
      });
    }
  }

  const buildGroups = (dir: CashFlowDirection): CashFlowGroup[] => {
    const map = new Map<
      string,
      { label: string; accountType: AccountType | 'none'; rows: CashFlowRow[] }
    >();
    for (const r of rows) {
      if (r.direction !== dir) continue;
      const key = r.counterAccountId || '__none__';
      let bucket = map.get(key);
      if (!bucket) {
        bucket = { label: r.counterAccountPath, accountType: r.counterAccountType, rows: [] };
        map.set(key, bucket);
      }
      bucket.rows.push(r);
    }
    return Array.from(map.entries())
      .map(([groupKey, bucket]) => {
        const totalBase = sumRationals(bucket.rows.map((r) => r.magnitudeBase));
        const signedTotalBase = sumRationals(bucket.rows.map((r) => r.signedBaseAmount));
        return {
          groupKey,
          groupLabel: bucket.label,
          direction: dir,
          accountType: bucket.accountType,
          totalBase,
          signedTotalBase,
          transactionCount: new Set(bucket.rows.map((r) => r.transactionId)).size,
          rows: bucket.rows,
        };
      })
      .sort((a, b) => {
        const lhs = b.totalBase.num * a.totalBase.denom;
        const rhs = a.totalBase.num * b.totalBase.denom;
        if (lhs !== rhs) return lhs > rhs ? 1 : -1;
        return a.groupLabel.localeCompare(b.groupLabel, undefined, { sensitivity: 'base' });
      });
  };

  return {
    startDate,
    endDate,
    baseCurrencyId,
    liquidAccountIds,
    inflows,
    outflows,
    netCashFlow: addRational(inflows, negRational(outflows)),
    inflowGroups: buildGroups('inflow'),
    outflowGroups: buildGroups('outflow'),
    rows,
    transactionCount: new Set(rows.map((r) => r.transactionId)).size,
    excludedInternalTransferCount,
  };
}

/** Formats a `CashFlowReport` as a formula-safe CSV string. */
export function exportCashFlowReportCsv(state: LedgerState, report: CashFlowReport): string {
  const baseDec = decimalsForCommodity(state, report.baseCurrencyId);
  const fmt = (r: Rational) => formatDecimal(r, baseDec, { groupThousands: false });
  const headers = [
    'Direction',
    'Category / Counter-Account',
    'Date',
    'Number',
    'Liquid Account',
    'Payee',
    'Memo',
    `Amount (${report.baseCurrencyId})`,
  ];
  const lines: string[] = [headers.map(escapeCsv).join(',')];

  for (const r of report.rows) {
    lines.push(
      [
        r.direction === 'inflow' ? 'Inflow' : 'Outflow',
        r.counterAccountPath,
        r.postDate,
        r.number,
        r.liquidAccountPath,
        r.payeeName,
        r.memo,
        fmt(r.signedBaseAmount),
      ]
        .map(escapeCsv)
        .join(','),
    );
  }
  lines.push(
    ['Total Inflows', '', '', '', '', '', '', fmt(report.inflows)].map(escapeCsv).join(','),
  );
  lines.push(
    ['Total Outflows', '', '', '', '', '', '', fmt(negRational(report.outflows))]
      .map(escapeCsv)
      .join(','),
  );
  lines.push(
    ['Net Cash Flow', '', '', '', '', '', '', fmt(report.netCashFlow)].map(escapeCsv).join(','),
  );
  return `${lines.join('\n')}\n`;
}
