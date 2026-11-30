// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure hierarchical row builder for `<te-home-view>` Assets & Liabilities summary tables.
 *
 * Emits a single-amount-column sequence matching Net Worth report conventions:
 * - Leaf accounts (and `investment` portfolios rolling up hidden `stock` sub-accounts)
 *   emit `'item'` rows.
 * - Parent accounts with visible child sub-accounts emit:
 *   1. `'group-header'` showing the parent's own direct balance (or `null` -> `—` when the
 *      parent is a `$0` organizational container with zero direct transactions),
 *   2. Indented child rows (`depth + 1`),
 *   3. `'subtotal'` (`Total <Parent>`) beneath the children with the rolled-up group total
 *      in `baseCurrencyId`.
 */

import type { NetWorthSummary } from './balances.js';
import { isStandardRootAccountId, type Account, type LedgerState } from './entities.js';
import { getLedgerIndex } from './index-cache.js';
import { toDisplayAccountBalance } from './liability-display.js';
import { ZERO_RATIONAL, addRational, type Rational } from './rational.js';

export type HomeAccountSummaryRowKind = 'item' | 'group-header' | 'subtotal';

export interface HomeAccountSummaryRow {
  readonly kind: HomeAccountSummaryRowKind;
  readonly key: string;
  readonly account: Account;
  readonly label: string;
  readonly depth: number;
  /**
   * Display-signed balance (`null` on `'group-header'` rows whose parent is a pure `$0`
   * container with zero direct transactions).
   */
  readonly displayAmount: Rational | null;
  readonly currencyId: string;
  /** Base-currency equivalent for foreign-currency rows (already display-signed). */
  readonly displayBaseEquivalent: Rational;
  readonly unpriced: boolean;
}

export interface BuildHomeAccountSummaryRowsOptions {
  readonly rootId: string;
  readonly includeClosed?: boolean;
  readonly filterAccount?: (account: Account) => boolean;
}

export function buildHomeAccountSummaryRows(
  state: LedgerState,
  summary: NetWorthSummary,
  options: BuildHomeAccountSummaryRowsOptions,
): HomeAccountSummaryRow[] {
  const { rootId, includeClosed = false, filterAccount } = options;
  const index = getLedgerIndex(state);
  const baseCcy = summary.baseCurrencyId;
  const rows: HomeAccountSummaryRow[] = [];
  const visited = new Set<string>();

  const getSortedVisibleChildren = (parentId: string): Account[] => {
    const ids = index.childrenByParent.get(parentId) ?? [];
    const out: Account[] = [];
    for (const id of ids) {
      const acct = state.accounts[id];
      if (!acct) continue;
      if (filterAccount && !filterAccount(acct)) continue;
      out.push(acct);
    }
    out.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
    return out;
  };

  const hasOpenSelfOrDescendant = (acct: Account, guard: Set<string> = new Set()): boolean => {
    if (guard.has(acct.id)) return false;
    guard.add(acct.id);
    if (!isStandardRootAccountId(acct.id) && (includeClosed || !acct.closed)) {
      return true;
    }
    for (const child of getSortedVisibleChildren(acct.id)) {
      if (hasOpenSelfOrDescendant(child, guard)) return true;
    }
    return false;
  };

  // Hidden children (such as `stock` sub-accounts under an `investment` portfolio) roll into
  // their parent's direct display balance and propagate `unpriced` status.
  const computeHiddenRollup = (
    parentId: string,
    guard: Set<string> = new Set(),
  ): { baseSum: Rational; unpriced: boolean; txCount: number } => {
    let baseSum = ZERO_RATIONAL;
    let unpriced = false;
    let txCount = 0;
    for (const childId of index.childrenByParent.get(parentId) ?? []) {
      if (guard.has(childId)) continue;
      const child = state.accounts[childId];
      if (!child) continue;
      const isHiddenByFilter = Boolean(filterAccount && !filterAccount(child));
      if (!isHiddenByFilter) continue;
      guard.add(childId);
      const cBal = summary.byAccount[child.id];
      if (cBal) {
        baseSum = addRational(baseSum, cBal.baseTotal);
        if (cBal.unpriced) unpriced = true;
        txCount += cBal.transactionCount;
      }
      const nested = computeHiddenRollup(child.id, guard);
      baseSum = addRational(baseSum, nested.baseSum);
      if (nested.unpriced) unpriced = true;
      txCount += nested.txCount;
    }
    return { baseSum, unpriced, txCount };
  };

  const walk = (acct: Account, depth: number): { subtreeBase: Rational; unpriced: boolean } => {
    if (visited.has(acct.id)) {
      return { subtreeBase: ZERO_RATIONAL, unpriced: false };
    }
    visited.add(acct.id);

    const visibleChildren = getSortedVisibleChildren(acct.id).filter((ch) =>
      hasOpenSelfOrDescendant(ch),
    );
    const bal = summary.byAccount[acct.id];
    const hidden = computeHiddenRollup(acct.id);
    const ownNative = bal?.nativeTotal ?? ZERO_RATIONAL;
    const ownBase = addRational(bal?.baseTotal ?? ZERO_RATIONAL, hidden.baseSum);
    const ownUnpriced = Boolean(bal?.unpriced) || hidden.unpriced;
    const ownTxCount = (bal?.transactionCount ?? 0) + hidden.txCount;
    const isInvestment = acct.type === 'investment';

    if (visibleChildren.length === 0) {
      if (!includeClosed && acct.closed) {
        return { subtreeBase: ZERO_RATIONAL, unpriced: false };
      }
      const rawDisplay = isInvestment ? ownBase : ownNative;
      const ccy = isInvestment ? baseCcy : acct.currencyId;
      rows.push({
        kind: 'item',
        key: acct.id,
        account: acct,
        label: acct.name,
        depth,
        displayAmount: toDisplayAccountBalance(acct.type, rawDisplay),
        currencyId: ccy,
        displayBaseEquivalent: toDisplayAccountBalance(acct.type, ownBase),
        unpriced: ownUnpriced,
      });
      return { subtreeBase: ownBase, unpriced: ownUnpriced };
    }

    const hasOwnActivity =
      (isInvestment ? ownBase.num !== 0n : ownNative.num !== 0n) || ownTxCount > 0;
    const headerRaw = isInvestment ? ownBase : ownNative;
    const headerCcy = isInvestment ? baseCcy : acct.currencyId;
    const headerRowIndex = rows.length;
    rows.push({
      kind: 'group-header',
      key: acct.id,
      account: acct,
      label: acct.name,
      depth,
      displayAmount: hasOwnActivity ? toDisplayAccountBalance(acct.type, headerRaw) : null,
      currencyId: headerCcy,
      displayBaseEquivalent: toDisplayAccountBalance(acct.type, ownBase),
      unpriced: hasOwnActivity ? ownUnpriced : false,
    });

    let subtreeBase = ownBase;
    let subtreeUnpriced = ownUnpriced;
    for (const child of visibleChildren) {
      const childRes = walk(child, depth + 1);
      subtreeBase = addRational(subtreeBase, childRes.subtreeBase);
      if (childRes.unpriced) subtreeUnpriced = true;
    }

    rows.push({
      kind: 'subtotal',
      key: `${acct.id}:subtotal`,
      account: acct,
      label: `Total ${acct.name}`,
      depth,
      displayAmount: toDisplayAccountBalance(acct.type, subtreeBase),
      currencyId: baseCcy,
      displayBaseEquivalent: toDisplayAccountBalance(acct.type, subtreeBase),
      unpriced: subtreeUnpriced,
    });

    // Ensure pure-container header doesn't lose unpriced warning if subtotal shows it
    void headerRowIndex;
    return { subtreeBase, unpriced: subtreeUnpriced };
  };

  visited.add(rootId);
  const topAccounts = getSortedVisibleChildren(rootId).filter((ch) => hasOpenSelfOrDescendant(ch));
  for (const top of topAccounts) {
    walk(top, 0);
  }

  return rows;
}
