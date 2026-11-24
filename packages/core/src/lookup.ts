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
  type Account,
  type AccountType,
  type LedgerState,
  type Payee,
} from './entities.js';
import type { CurrencyFormatSpec } from './rational.js';

export function smallestFractionForCommodity(
  state: LedgerState,
  commodityId: string
): number {
  const ccy = state.currencies[commodityId];
  if (ccy) return ccy.smallestAccountFraction;
  const sec = state.securities[commodityId];
  if (sec) return sec.smallestAccountFraction;
  return commodityId === 'JPY' ? 1 : 100;
}

export function currencySpecForCommodity(
  state: LedgerState,
  commodityId: string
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

export function formatAccountPath(
  accounts: Readonly<Record<string, Account>>,
  accountId: string
): string {
  const parts: string[] = [];
  let cursor: Account | undefined = accounts[accountId];
  const seen = new Set<string>();
  while (cursor && cursor.parentId !== null && !seen.has(cursor.id)) {
    seen.add(cursor.id);
    parts.unshift(cursor.name);
    cursor = accounts[cursor.parentId];
  }
  return parts.join(':') || accounts[accountId]?.name || accountId;
}

export function findPayeeByName(
  state: LedgerState,
  rawName: string
): Payee | undefined {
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
  candidateParentId: string | null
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
