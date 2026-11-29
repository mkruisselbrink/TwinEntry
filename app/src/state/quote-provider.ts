// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Browser-direct Finnhub security quote client (`fetchFinnhubSecurityQuotes`) and
 * `localStorage` API-key persistence (`'twin-entry:finnhub-api-key'`).
 *
 * CORS invariant:
 * - Finnhub's `/api/v1/quote` endpoint returns `Access-Control-Allow-Origin: *`, while
 *   `Access-Control-Allow-Headers` only permits `Origin`. Always pass `?token=...` in the
 *   query string with NO custom HTTP request headers so browsers issue a CORS simple `GET`
 *   without a rejected preflight.
 */

import {
  isValidIsoDate,
  tryParseRational,
  type IsoDate,
  type LedgerState,
  type PriceEntry,
  type SecurityDef,
} from '@twinentry/core';
import type { StorageLike } from './workspace-autosave.js';

export const FINNHUB_API_KEY_STORAGE_KEY = 'twin-entry:finnhub-api-key';

function defaultStorage(): Partial<StorageLike> | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function loadFinnhubApiKey(storage?: Pick<StorageLike, 'getItem'> | null): string {
  const target = storage === undefined ? defaultStorage() : storage;
  if (!target?.getItem) return '';
  try {
    return (target.getItem(FINNHUB_API_KEY_STORAGE_KEY) ?? '').trim();
  } catch {
    return '';
  }
}

export function saveFinnhubApiKey(
  apiKey: string,
  storage?: Partial<Pick<StorageLike, 'setItem' | 'removeItem'>> | null,
): void {
  const target = storage === undefined ? defaultStorage() : storage;
  if (!target) return;
  const trimmed = apiKey.trim();
  try {
    if (trimmed) {
      target.setItem?.(FINNHUB_API_KEY_STORAGE_KEY, trimmed);
    } else if (target.removeItem) {
      target.removeItem(FINNHUB_API_KEY_STORAGE_KEY);
    } else {
      target.setItem?.(FINNHUB_API_KEY_STORAGE_KEY, '');
    }
  } catch {
    // Ignore storage quota / private-mode errors
  }
}

/**
 * Selects securities eligible for online quote updates: non-currency securities with a
 * ticker symbol that either have at least one open `stock` sub-account or have not yet
 * been linked to any `stock` sub-account (skipping purely closed historical securities).
 */
export function selectQuoteableSecurities(ledgerState: LedgerState): SecurityDef[] {
  const stockAccountsBySec = new Map<string, { openCount: number; totalCount: number }>();
  for (const acct of Object.values(ledgerState.accounts)) {
    if (acct.type !== 'stock') continue;
    const prev = stockAccountsBySec.get(acct.currencyId) ?? {
      openCount: 0,
      totalCount: 0,
    };
    stockAccountsBySec.set(acct.currencyId, {
      openCount: prev.openCount + (acct.closed ? 0 : 1),
      totalCount: prev.totalCount + 1,
    });
  }

  return Object.values(ledgerState.securities)
    .filter((sec) => {
      if (sec.type === 'currency' || !sec.symbol.trim()) return false;
      const usage = stockAccountsBySec.get(sec.id);
      if (!usage || usage.totalCount === 0) return true;
      return usage.openCount > 0;
    })
    .sort((a, b) => a.symbol.localeCompare(b.symbol));
}

export type FetchLike = (
  input: string,
  init?: RequestInit,
) => Promise<{
  readonly ok: boolean;
  readonly status: number;
  json(): Promise<unknown>;
}>;

export type FinnhubQuoteBatchOutcome =
  | {
      readonly ok: true;
      readonly prices: readonly PriceEntry[];
      readonly updatedSymbols: readonly string[];
      readonly skippedSymbols: readonly string[];
    }
  | {
      readonly ok: false;
      readonly error: string;
    };

interface FinnhubQuotePayload {
  readonly c?: number;
  readonly pc?: number;
  readonly t?: number;
  readonly error?: string;
}

function unixSecondsToIsoDate(unixSec: number | undefined, fallback: IsoDate): IsoDate {
  if (typeof unixSec === 'number' && Number.isFinite(unixSec) && unixSec > 86_400) {
    // eslint-disable-next-line twinentry/no-utc-iso-date-slice -- Finnhub quote timestamp is UTC epoch
    const iso = new Date(unixSec * 1000).toISOString().slice(0, 10);
    if (isValidIsoDate(iso)) return iso;
  }
  return fallback;
}

/**
 * Fetches latest share prices from Finnhub (`/api/v1/quote`) for all active securities in
 * `ledgerState`, converting quotes into exact `Rational` `PriceEntry` records.
 */
export async function fetchFinnhubSecurityQuotes(params: {
  readonly ledgerState: LedgerState;
  readonly apiKey: string;
  readonly fallbackDate: IsoDate;
  readonly fetchImpl?: FetchLike;
}): Promise<FinnhubQuoteBatchOutcome> {
  const trimmedKey = params.apiKey.trim();
  if (!trimmedKey) {
    return { ok: false, error: 'Enter a Finnhub API key first.' };
  }

  const securities = selectQuoteableSecurities(params.ledgerState);
  if (securities.length === 0) {
    return {
      ok: true,
      prices: [],
      updatedSymbols: [],
      skippedSymbols: [],
    };
  }

  const fetchFn: FetchLike = params.fetchImpl ?? ((url) => fetch(url));
  const prices: PriceEntry[] = [];
  const updatedSymbols: string[] = [];
  const skippedSymbols: string[] = [];

  const CONCURRENCY = 5;
  for (let offset = 0; offset < securities.length; offset += CONCURRENCY) {
    const chunk = securities.slice(offset, offset + CONCURRENCY);
    const results = await Promise.all(
      chunk.map(async (sec) => {
        const symbol = sec.symbol.trim();
        const url = `https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(symbol)}&token=${encodeURIComponent(trimmedKey)}`;
        // Intentionally pass NO second `init` / `headers` argument so CORS stays a simple GET
        const res = await fetchFn(url);
        if (res.status === 401 || res.status === 403) {
          return { kind: 'auth-error' as const, status: res.status };
        }
        if (res.status === 429) {
          return { kind: 'rate-limit' as const };
        }
        if (!res.ok) {
          return { kind: 'skip' as const, symbol };
        }
        const payload = (await res.json()) as FinnhubQuotePayload;
        if (payload?.error) {
          return { kind: 'api-error' as const, error: payload.error };
        }
        const numPrice =
          typeof payload.c === 'number' && payload.c > 0
            ? payload.c
            : typeof payload.pc === 'number' && payload.pc > 0
              ? payload.pc
              : 0;
        if (!(numPrice > 0)) {
          return { kind: 'skip' as const, symbol };
        }

        const precision = Math.max(2, Math.min(8, sec.pricePrecision || 4));
        const rate = tryParseRational(numPrice.toFixed(precision));
        if (!rate || rate.num <= 0n) {
          return { kind: 'skip' as const, symbol };
        }

        const quoteDate = unixSecondsToIsoDate(payload.t, params.fallbackDate);
        const toId = sec.tradingCurrency || params.ledgerState.fileMeta.baseCurrencyId;

        return {
          kind: 'price' as const,
          symbol,
          entry: {
            fromId: sec.id,
            toId,
            date: quoteDate,
            rate,
            source: 'Finnhub',
          } satisfies PriceEntry,
        };
      }),
    );

    for (const item of results) {
      if (item.kind === 'auth-error') {
        return {
          ok: false,
          error: `Finnhub rejected the API key (HTTP ${item.status}). Check your key and try again.`,
        };
      }
      if (item.kind === 'rate-limit') {
        return {
          ok: false,
          error:
            'Finnhub rate limit reached (60 requests/min on free tier). Wait a minute and retry.',
        };
      }
      if (item.kind === 'api-error') {
        return { ok: false, error: `Finnhub error: ${item.error}` };
      }
      if (item.kind === 'skip') {
        skippedSymbols.push(item.symbol);
      } else {
        prices.push(item.entry);
        updatedSymbols.push(item.symbol);
      }
    }
  }

  return {
    ok: true,
    prices,
    updatedSymbols,
    skippedSymbols,
  };
}
