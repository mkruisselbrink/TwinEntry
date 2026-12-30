// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Shared entity lookup helpers (`smallestFractionForCommodity`, `currencySpecForCommodity`,
 * `formatAccountPath`, `findPayeeByName`, `defaultParentForAccountType`, and parent-cycle
 * validation).
 */

import {
  STANDARD_ACCOUNT_IDS,
  accountGroupForType,
  isStandardRootAccountId,
  type Account,
  type AccountType,
  type LedgerState,
  type Payee,
} from './entities.js';
import { getLedgerIndex } from './index-cache.js';
import {
  decimalsForSmallestFraction,
  formatMoney,
  type CurrencyFormatSpec,
  type Rational,
} from './rational.js';

export function smallestFractionForCommodity(state: LedgerState, commodityId: string): number {
  const ccy = state.currencies[commodityId];
  if (ccy) return ccy.smallestAccountFraction;
  const sec = state.securities[commodityId];
  if (sec) return sec.smallestAccountFraction;
  return commodityId === 'JPY' ? 1 : 100;
}

export function decimalsForCommodity(state: LedgerState, commodityId: string): number {
  return decimalsForSmallestFraction(smallestFractionForCommodity(state, commodityId));
}

export function formatCommodityMoney(
  state: LedgerState,
  commodityId: string,
  amount: Rational,
): string {
  const spec = currencySpecForCommodity(state, commodityId);
  const sf = smallestFractionForCommodity(state, commodityId);
  return formatMoney(amount, spec, sf);
}

/** O(1) indexed count of transactions touching `accountId`. */
export function countAccountTransactions(state: LedgerState, accountId: string): number {
  return getLedgerIndex(state).accountEntries.get(accountId)?.length ?? 0;
}

export function currencySpecForCommodity(
  state: LedgerState,
  commodityId: string,
): CurrencyFormatSpec {
  const ccy = state.currencies[commodityId];
  if (ccy) return ccy;
  const sec = state.securities[commodityId];
  if (sec) {
    return {
      id: sec.symbol || sec.id,
      symbol: `${sec.symbol || sec.id} `,
      smallestAccountFraction: sec.smallestAccountFraction,
    };
  }
  return {
    id: commodityId,
    smallestAccountFraction: commodityId === 'JPY' ? 1 : 100,
  };
}

const ACCOUNT_PATH_CACHE = new WeakMap<Readonly<Record<string, Account>>, Map<string, string>>();

/** Formats the colon-delimited hierarchy path for `accountId`, memoized per `accounts` snapshot. */
export function formatAccountPath(
  accounts: Readonly<Record<string, Account>>,
  accountId: string,
): string {
  let byId = ACCOUNT_PATH_CACHE.get(accounts);
  if (byId) {
    const cached = byId.get(accountId);
    if (cached !== undefined) return cached;
  } else {
    byId = new Map<string, string>();
    ACCOUNT_PATH_CACHE.set(accounts, byId);
  }
  const parts: string[] = [];
  let cursor: Account | undefined = accounts[accountId];
  const seen = new Set<string>();
  while (cursor && cursor.parentId !== null && !seen.has(cursor.id)) {
    seen.add(cursor.id);
    parts.unshift(cursor.name);
    cursor = accounts[cursor.parentId];
  }
  const formatted = parts.join(':') || accounts[accountId]?.name || accountId;
  byId.set(accountId, formatted);
  return formatted;
}

export function findPayeeByName(state: LedgerState, rawName: string): Payee | undefined {
  const needle = rawName.trim().toLowerCase();
  if (!needle) return undefined;
  return Object.values(state.payees).find((p) => p.name.trim().toLowerCase() === needle);
}

export function defaultParentForAccountType(type: AccountType): string {
  const group = accountGroupForType(type);
  switch (group) {
    case 'asset':
      return STANDARD_ACCOUNT_IDS.asset;
    case 'liability':
      return STANDARD_ACCOUNT_IDS.liability;
    case 'income':
      return STANDARD_ACCOUNT_IDS.income;
    case 'expense':
      return STANDARD_ACCOUNT_IDS.expense;
    case 'equity':
      return STANDARD_ACCOUNT_IDS.equity;
  }
}

export function hasAccountParentCycle(
  accounts: Readonly<Record<string, Account>>,
  accountId: string,
  candidateParentId: string | null,
): boolean {
  if (!candidateParentId) return false;
  if (candidateParentId === accountId) return true;
  const visited = new Set<string>([accountId]);
  let cursorId: string | null = candidateParentId;
  while (cursorId) {
    if (visited.has(cursorId)) return true;
    visited.add(cursorId);
    cursorId = accounts[cursorId]?.parentId ?? null;
  }
  return false;
}

export interface AccountHierarchyNode {
  readonly account: Account;
  readonly depth: number;
  readonly isRootGroup: boolean;
  readonly childIds: readonly string[];
  readonly hasVisibleChildren: boolean;
  readonly isCollapsed: boolean;
  readonly fullPath: string;
}

export interface AccountHierarchyOptions {
  readonly rootIds: readonly string[];
  readonly includeRootNodes?: boolean;
  readonly includeClosed?: boolean;
  readonly collapsedIds?: ReadonlySet<string>;
  readonly filterAccount?: (account: Account) => boolean;
}

/**
 * Projects KMyMoney's hierarchical account/category forest (`parentId` -> children)
 * into depth-annotated tree rows supporting collapsible parent nodes (`collapsedIds`)
 * and closed-account filtering while preserving ancestor paths.
 */
export function buildAccountHierarchyRows(
  state: LedgerState,
  options: AccountHierarchyOptions,
): AccountHierarchyNode[] {
  const {
    rootIds,
    includeRootNodes = false,
    includeClosed = false,
    collapsedIds,
    filterAccount,
  } = options;
  const index = getLedgerIndex(state);
  const visited = new Set<string>();
  const rows: AccountHierarchyNode[] = [];

  const getSortedChildren = (parentId: string): Account[] => {
    const ids = index.childrenByParent.get(parentId) ?? [];
    const list: Account[] = [];
    for (const id of ids) {
      const acct = state.accounts[id];
      if (!acct) continue;
      if (filterAccount && !filterAccount(acct)) continue;
      list.push(acct);
    }
    list.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
    return list;
  };

  const hasVisibleNodeOrDescendant = (acct: Account, guard: Set<string> = new Set()): boolean => {
    if (guard.has(acct.id)) return false;
    guard.add(acct.id);
    if (!isStandardRootAccountId(acct.id) && (includeClosed || !acct.closed)) {
      return true;
    }
    for (const child of getSortedChildren(acct.id)) {
      if (hasVisibleNodeOrDescendant(child, guard)) {
        return true;
      }
    }
    return false;
  };

  const walk = (acct: Account, depth: number, isRootGroup: boolean): void => {
    if (visited.has(acct.id)) return;
    visited.add(acct.id);

    const visibleChildren = getSortedChildren(acct.id).filter((child) =>
      hasVisibleNodeOrDescendant(child),
    );
    if (!isRootGroup && !includeClosed && acct.closed && visibleChildren.length === 0) {
      return;
    }
    if (isRootGroup && visibleChildren.length === 0) {
      return;
    }

    const isCollapsed = Boolean(collapsedIds?.has(acct.id));
    rows.push({
      account: acct,
      depth,
      isRootGroup,
      childIds: visibleChildren.map((c) => c.id),
      hasVisibleChildren: visibleChildren.length > 0,
      isCollapsed,
      fullPath: isRootGroup ? acct.name : formatAccountPath(state.accounts, acct.id),
    });

    if (!isCollapsed) {
      for (const child of visibleChildren) {
        walk(child, depth + 1, false);
      }
    }
  };

  for (const rootId of rootIds) {
    const rootAcct = state.accounts[rootId];
    if (!rootAcct) continue;
    if (includeRootNodes) {
      walk(rootAcct, 0, true);
    } else {
      visited.add(rootId);
      const topChildren = getSortedChildren(rootId).filter((child) =>
        hasVisibleNodeOrDescendant(child),
      );
      for (const child of topChildren) {
        walk(child, 0, false);
      }
    }
  }

  return rows;
}
