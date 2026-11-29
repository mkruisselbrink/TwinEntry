// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure client-side Account Register CSV exporter (`exportAccountRegisterCsv`) over any
 * filtered `RegisterRow[]` slice, using exact `Rational` decimal formatting and formula-safe
 * CSV cell escaping.
 */

import type { LedgerState, ReconcileState } from './entities.js';
import { decimalsForCommodity, smallestFractionForCommodity } from './lookup.js';
import { decimalsForSmallestFraction, formatDecimal } from './rational.js';
import type { RegisterRow } from './register.js';
import { escapeCsvCell } from './report-csv.js';

export interface ExportRegisterCsvOptions {
  /** Force including or omitting the leading `Account` column (auto-enabled when rows span >1 account). */
  readonly includeAccountColumn?: boolean;
}

function formatReconcileToken(state: ReconcileState): string {
  switch (state) {
    case 'cleared':
      return 'C';
    case 'reconciled':
      return 'R';
    case 'frozen':
      return 'F';
    case 'not-reconciled':
      return '';
  }
}

function commodityDisplayAndDecimals(
  state: LedgerState,
  accountId: string,
): { readonly symbol: string; readonly decimals: number } {
  const acct = state.accounts[accountId];
  if (!acct) {
    const base = state.fileMeta.baseCurrencyId;
    return { symbol: base, decimals: decimalsForCommodity(state, base) };
  }
  if (acct.type === 'stock') {
    const sec = state.securities[acct.currencyId];
    const sf = smallestFractionForCommodity(state, acct.currencyId);
    return {
      symbol: sec?.symbol || acct.currencyId,
      decimals: decimalsForSmallestFraction(sf),
    };
  }
  return {
    symbol: acct.currencyId,
    decimals: decimalsForCommodity(state, acct.currencyId),
  };
}

export function exportAccountRegisterCsv(
  state: LedgerState,
  rows: readonly RegisterRow[],
  options: ExportRegisterCsvOptions = {},
): string {
  const distinctAccounts = new Set(rows.map((r) => r.accountId));
  const includeAcct = options.includeAccountColumn ?? distinctAccounts.size > 1;

  const header = [
    ...(includeAcct ? ['Account'] : []),
    'Date',
    'Number',
    'Payee',
    'Category',
    'Tags',
    'Memo',
    'Status',
    'Amount',
    'Balance',
    'Currency',
  ];

  const lines: string[] = [header.join(',')];

  for (const row of rows) {
    const acctName = state.accounts[row.accountId]?.name ?? row.accountId;
    const { symbol, decimals } = commodityDisplayAndDecimals(state, row.accountId);
    const tagsLabel = row.tagIds.map((id) => state.tags[id]?.name ?? id).join('; ');

    const cols = [
      ...(includeAcct ? [escapeCsvCell(acctName)] : []),
      row.postDate,
      escapeCsvCell(row.number),
      escapeCsvCell(row.payeeName),
      escapeCsvCell(row.counterAccountLabel),
      escapeCsvCell(tagsLabel),
      escapeCsvCell(row.memo),
      formatReconcileToken(row.reconcileState),
      formatDecimal(row.amount, decimals, { groupThousands: false }),
      formatDecimal(row.runningBalance, decimals, { groupThousands: false }),
      escapeCsvCell(symbol),
    ];
    lines.push(cols.join(','));
  }

  return `${lines.join('\n')}\n`;
}
