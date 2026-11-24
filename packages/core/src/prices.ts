// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Date-bounded commodity & foreign-exchange rate lookup using binary search over
 * `LedgerIndex.pricesByPair`, plus CSV historical price parsing and implied-rate extraction.
 *
 * Invariants:
 * - Never returns a future price (`price.date > asOfDate`) when `asOfDate` is supplied.
 * - Never fabricates a `1:1` fallback rate between distinct commodities (`fromId !== toId`);
 *   returns `null` when no direct, inverse, or hub-routed rate is known on or before `asOfDate`.
 */

import { isValidIsoDate, type IsoDate } from './calendar.js';
import type { LedgerState, PriceEntry } from './entities.js';
import { getLedgerIndex, pricePairKey } from './index-cache.js';
import {
  ONE_RATIONAL,
  ZERO_RATIONAL,
  absRational,
  divRational,
  mulRational,
  tryParseRational,
  type Rational,
} from './rational.js';

function binarySearchLatestPriceOnOrBefore(
  sortedPrices: readonly PriceEntry[],
  asOfDate?: IsoDate
): PriceEntry | null {
  if (sortedPrices.length === 0) return null;
  if (!asOfDate) {
    return sortedPrices[sortedPrices.length - 1];
  }

  let lo = 0;
  let hi = sortedPrices.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (sortedPrices[mid].date <= asOfDate) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans >= 0 ? sortedPrices[ans] : null;
}

function findDirectOrInverseRate(
  state: LedgerState,
  fromId: string,
  toId: string,
  asOfDate?: IsoDate
): Rational | null {
  const { pricesByPair } = getLedgerIndex(state);
  const direct = binarySearchLatestPriceOnOrBefore(
    pricesByPair.get(pricePairKey(fromId, toId)) ?? [],
    asOfDate
  );
  const inverse = binarySearchLatestPriceOnOrBefore(
    pricesByPair.get(pricePairKey(toId, fromId)) ?? [],
    asOfDate
  );

  if (direct && inverse) {
    return direct.date >= inverse.date
      ? direct.rate
      : divRational(ONE_RATIONAL, inverse.rate);
  }
  if (direct) return direct.rate;
  if (inverse) return divRational(ONE_RATIONAL, inverse.rate);
  return null;
}

function findRateRecursive(
  state: LedgerState,
  fromId: string,
  toId: string,
  asOfDate: IsoDate | undefined,
  visited: Set<string>
): Rational | null {
  if (fromId === toId) return ONE_RATIONAL;

  const direct = findDirectOrInverseRate(state, fromId, toId, asOfDate);
  if (direct) return direct;

  const hubs = [
    state.securities[fromId]?.tradingCurrency,
    state.securities[toId]?.tradingCurrency,
    state.fileMeta.baseCurrencyId,
  ];

  for (const hub of hubs) {
    if (!hub || hub === fromId || hub === toId || visited.has(hub)) continue;
    const leg1 = findDirectOrInverseRate(state, fromId, hub, asOfDate);
    if (!leg1) continue;
    visited.add(hub);
    const leg2 = findRateRecursive(state, hub, toId, asOfDate, visited);
    visited.delete(hub);
    if (leg2) {
      return mulRational(leg1, leg2);
    }
  }

  return null;
}

/**
 * Finds the exact exchange/market rate from `fromId` into `toId` as of `asOfDate`
 * (or the latest known date when `asOfDate` is omitted). Returns `null` if no rate exists.
 */
export function findExchangeRate(
  state: LedgerState,
  fromId: string,
  toId: string,
  asOfDate?: IsoDate
): Rational | null {
  if (!fromId || !toId) return null;
  if (fromId === toId) return ONE_RATIONAL;
  return findRateRecursive(state, fromId, toId, asOfDate, new Set([fromId]));
}

export const lookupExchangeRate = findExchangeRate;

export interface ConvertedCommodityAmount {
  readonly value: Rational;
  readonly unpriced: boolean;
}

export function convertCommodityAmountWithStatus(
  state: LedgerState,
  amount: Rational,
  fromId: string,
  toId: string,
  asOfDate?: IsoDate
): ConvertedCommodityAmount {
  if (amount.num === 0n || fromId === toId) {
    return { value: amount, unpriced: false };
  }
  const rate = findExchangeRate(state, fromId, toId, asOfDate);
  if (!rate) {
    return { value: ZERO_RATIONAL, unpriced: true };
  }
  return { value: mulRational(amount, rate), unpriced: false };
}

/**
 * Converts `amount` from `fromId` to `toId` as of `asOfDate`. When no rate exists on or
 * before `asOfDate`, returns `ZERO_RATIONAL` rather than fabricating a `1:1` rate.
 */
export function convertCommodityAmount(
  state: LedgerState,
  amount: Rational,
  fromId: string,
  toId: string,
  asOfDate?: IsoDate
): Rational {
  return convertCommodityAmountWithStatus(state, amount, fromId, toId, asOfDate).value;
}

/**
 * Parses CSV lines (`YYYY-MM-DD,SYMBOL,RATE[,QUOTE_CURRENCY]`) into normalized `PriceEntry` records.
 */
export function parsePriceCsv(
  state: LedgerState,
  csvText: string,
  source: string = 'CSV Import'
): PriceEntry[] {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.toLowerCase().startsWith('date'));

  const bySymbol = new Map<string, string>();
  for (const c of Object.values(state.currencies)) {
    bySymbol.set(c.id.toUpperCase(), c.id);
  }
  for (const sec of Object.values(state.securities)) {
    if (sec.symbol) bySymbol.set(sec.symbol.toUpperCase(), sec.id);
    bySymbol.set(sec.id.toUpperCase(), sec.id);
  }

  const parsed: PriceEntry[] = [];
  for (const line of lines) {
    const [dateStr, symStr, rateStr, toStr] = line.split(/[,\t;]/).map((s) => s.trim());
    if (!dateStr || !symStr || !rateStr || !isValidIsoDate(dateStr)) continue;
    const fromId = bySymbol.get(symStr.toUpperCase()) ?? symStr.toUpperCase();
    const toId = toStr ? toStr.toUpperCase() : state.fileMeta.baseCurrencyId;
    if (fromId === toId) continue;
    const rate = tryParseRational(rateStr);
    if (!rate || rate.num <= 0n) continue;
    parsed.push({ fromId, toId, date: dateStr, rate, source });
  }
  return parsed;
}

/**
 * Extracts implied commodity/FX exchange rates from cross-commodity ledger splits.
 */
export function extractImpliedLedgerPrices(
  state: LedgerState,
  source: string = 'Implied Ledger'
): PriceEntry[] {
  const { sortedTransactions } = getLedgerIndex(state);
  const extracted: PriceEntry[] = [];
  for (const tx of sortedTransactions) {
    for (const sp of tx.splits) {
      const acct = state.accounts[sp.accountId];
      if (!acct || acct.currencyId === tx.commodity) continue;
      if (sp.value.num === 0n || sp.shares.num === 0n) continue;
      const rate = divRational(absRational(sp.value), absRational(sp.shares));
      extracted.push({
        fromId: acct.currencyId,
        toId: tx.commodity,
        date: tx.postDate,
        rate,
        source,
      });
    }
  }
  return extracted;
}
