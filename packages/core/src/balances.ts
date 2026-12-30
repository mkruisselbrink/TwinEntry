// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Indexed $O(\log N)$ account balance & Net Worth computation across native account
 * commodities and base-currency rollups, with explicit `unpriced` tracking whenever
 * foreign-currency or security prices are missing as of `asOfDate`.
 */

import type { IsoDate } from './calendar.js';
import { accountGroupForType, type Account, type LedgerState } from './entities.js';
import { getLedgerIndex, type IndexedAccountSplitEntry } from './index-cache.js';
import { isLiabilityAccountType, toDisplayAccountBalance } from './liability-display.js';
import { convertCommodityAmountWithStatus } from './prices.js';
import { ZERO_RATIONAL, addRational, cmpRational, type Rational } from './rational.js';

export type AccountBalanceLimitKind =
  'min-early' | 'min-absolute' | 'max-credit-early' | 'max-credit-absolute';

export interface AccountBalanceLimitEvaluation {
  readonly level: 'ok' | 'early' | 'absolute';
  readonly kind?: AccountBalanceLimitKind;
  readonly message?: string;
  readonly limitValue?: Rational;
}

/**
 * Evaluates configured early/absolute minimum balance and credit ceilings against an
 * account's `nativeBalance` (`toDisplayAccountBalance` for liability credit limits).
 */
export function evaluateAccountBalanceLimits(
  account: Account,
  nativeBalance: Rational,
): AccountBalanceLimitEvaluation {
  const limits = account.balanceLimits;
  if (!limits) return { level: 'ok' };

  if (
    limits.minBalanceAbsolute !== undefined &&
    cmpRational(nativeBalance, limits.minBalanceAbsolute) < 0
  ) {
    return {
      level: 'absolute',
      kind: 'min-absolute',
      limitValue: limits.minBalanceAbsolute,
      message: `Balance fell below absolute minimum limit for "${account.name}".`,
    };
  }

  const isLiability = isLiabilityAccountType(account.type);
  const displayOwed = isLiability ? toDisplayAccountBalance(account.type, nativeBalance) : null;

  if (
    isLiability &&
    displayOwed !== null &&
    limits.maxCreditAbsolute !== undefined &&
    cmpRational(displayOwed, limits.maxCreditAbsolute) > 0
  ) {
    return {
      level: 'absolute',
      kind: 'max-credit-absolute',
      limitValue: limits.maxCreditAbsolute,
      message: `Credit balance exceeded absolute limit for "${account.name}".`,
    };
  }

  if (
    limits.minBalanceEarly !== undefined &&
    cmpRational(nativeBalance, limits.minBalanceEarly) < 0
  ) {
    return {
      level: 'early',
      kind: 'min-early',
      limitValue: limits.minBalanceEarly,
      message: `Balance fell below early minimum warning for "${account.name}".`,
    };
  }

  if (
    isLiability &&
    displayOwed !== null &&
    limits.maxCreditEarly !== undefined &&
    cmpRational(displayOwed, limits.maxCreditEarly) > 0
  ) {
    return {
      level: 'early',
      kind: 'max-credit-early',
      limitValue: limits.maxCreditEarly,
      message: `Credit balance exceeded early warning limit for "${account.name}".`,
    };
  }

  return { level: 'ok' };
}

export interface AccountBalanceSummary {
  readonly accountId: string;
  readonly commodityId: string;
  readonly nativeTotal: Rational;
  readonly nativeCleared: Rational;
  readonly nativeReconciled: Rational;
  readonly baseTotal: Rational;
  readonly rollupBaseTotal: Rational;
  readonly transactionCount: number;
  readonly unpriced: boolean;
}

export interface NetWorthSummary {
  readonly baseCurrencyId: string;
  readonly totalAssets: Rational;
  readonly totalLiabilities: Rational;
  readonly netWorth: Rational;
  readonly byAccount: Readonly<Record<string, AccountBalanceSummary>>;
  readonly unpricedAccountIds: readonly string[];
}

function findLastAccountEntryOnOrBefore(
  entries: readonly IndexedAccountSplitEntry[],
  asOfDate?: IsoDate,
): IndexedAccountSplitEntry | null {
  if (entries.length === 0) return null;
  if (!asOfDate) {
    return entries[entries.length - 1];
  }

  let lo = 0;
  let hi = entries.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (entries[mid].transaction.postDate <= asOfDate) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans >= 0 ? entries[ans] : null;
}

const ACCOUNT_BALANCES_CACHE = new WeakMap<LedgerState, Map<string, NetWorthSummary>>();

/** Computes (and memoizes per `state` + `asOfDate`) native and base-currency account balances and Net Worth. */
export function computeAccountBalances(state: LedgerState, asOfDate?: IsoDate): NetWorthSummary {
  const cacheKey = asOfDate ?? '';
  let byDate = ACCOUNT_BALANCES_CACHE.get(state);
  if (byDate) {
    const cached = byDate.get(cacheKey);
    if (cached) return cached;
  } else {
    byDate = new Map<string, NetWorthSummary>();
    ACCOUNT_BALANCES_CACHE.set(state, byDate);
  }

  const index = getLedgerIndex(state);
  const baseId = state.fileMeta.baseCurrencyId;

  const nativeTotals = new Map<string, Rational>();
  const nativeCleared = new Map<string, Rational>();
  const nativeReconciled = new Map<string, Rational>();
  const txCounts = new Map<string, number>();
  const baseTotals = new Map<string, Rational>();
  const unpricedSet = new Set<string>();

  for (const acct of Object.values(state.accounts)) {
    const entries = index.accountEntries.get(acct.id) ?? [];
    const snap = findLastAccountEntryOnOrBefore(entries, asOfDate);

    const total = snap ? snap.runningShares : ZERO_RATIONAL;
    const cleared = snap ? snap.runningClearedShares : ZERO_RATIONAL;
    const reconciled = snap ? snap.runningReconciledShares : ZERO_RATIONAL;
    const count = snap ? snap.runningTxCount : 0;

    nativeTotals.set(acct.id, total);
    nativeCleared.set(acct.id, cleared);
    nativeReconciled.set(acct.id, reconciled);
    txCounts.set(acct.id, count);

    const converted = convertCommodityAmountWithStatus(
      state,
      total,
      acct.currencyId,
      baseId,
      asOfDate,
    );
    baseTotals.set(acct.id, converted.value);
    if (converted.unpriced) {
      unpricedSet.add(acct.id);
    }
  }

  const rollupMemo = new Map<string, Rational>();
  const visiting = new Set<string>();

  const computeRollup = (accountId: string): Rational => {
    const cached = rollupMemo.get(accountId);
    if (cached) return cached;
    if (visiting.has(accountId)) return baseTotals.get(accountId) ?? ZERO_RATIONAL;
    visiting.add(accountId);

    let sum = baseTotals.get(accountId) ?? ZERO_RATIONAL;
    for (const childId of index.childrenByParent.get(accountId) ?? []) {
      sum = addRational(sum, computeRollup(childId));
    }
    visiting.delete(accountId);
    rollupMemo.set(accountId, sum);
    return sum;
  };

  const byAccount: Record<string, AccountBalanceSummary> = {};
  let totalAssets = ZERO_RATIONAL;
  let totalLiabilities = ZERO_RATIONAL;

  for (const acct of Object.values(state.accounts)) {
    const rollupBaseTotal = computeRollup(acct.id);
    const baseTotal = baseTotals.get(acct.id) ?? ZERO_RATIONAL;
    const unpriced = unpricedSet.has(acct.id);

    byAccount[acct.id] = {
      accountId: acct.id,
      commodityId: acct.currencyId,
      nativeTotal: nativeTotals.get(acct.id) ?? ZERO_RATIONAL,
      nativeCleared: nativeCleared.get(acct.id) ?? ZERO_RATIONAL,
      nativeReconciled: nativeReconciled.get(acct.id) ?? ZERO_RATIONAL,
      baseTotal,
      rollupBaseTotal,
      transactionCount: txCounts.get(acct.id) ?? 0,
      unpriced,
    };

    const group = accountGroupForType(acct.type);
    if (group === 'asset') {
      totalAssets = addRational(totalAssets, baseTotal);
    } else if (group === 'liability') {
      totalLiabilities = addRational(totalLiabilities, baseTotal);
    }
  }

  const summary: NetWorthSummary = {
    baseCurrencyId: baseId,
    totalAssets,
    totalLiabilities,
    netWorth: addRational(totalAssets, totalLiabilities),
    byAccount,
    unpricedAccountIds: Array.from(unpricedSet).sort(),
  };
  byDate.set(cacheKey, summary);
  return summary;
}
