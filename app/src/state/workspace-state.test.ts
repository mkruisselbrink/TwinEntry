// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  DEFAULT_REGISTER_SORT,
  STANDARD_ACCOUNT_IDS,
  applyLedgerCommand,
  createEmptyLedgerState,
  formatDecimal,
} from '@twinentry/core';
import { describe, expect, it } from 'vitest';
import { WorkspaceRouterController } from '../routing/workspace-router-controller.js';
import {
  fetchFinnhubSecurityQuotes,
  loadFinnhubApiKey,
  saveFinnhubApiKey,
  selectQuoteableSecurities,
} from './quote-provider.js';
import {
  loadAccountRegisterSort,
  loadWorkspacePrefs,
  parseUrlViewState,
  resolveReferenceDate,
  saveAccountRegisterSort,
  serializeUrlViewState,
} from './workspace-state.js';

describe('Privacy-safe URL view state & Finnhub client-side quote fetcher', () => {
  it('parses and serializes opaque route IDs while rejecting unsafe account strings', () => {
    const parsed = parseUrlViewState('?view=ledgers&acct=A000001&demoDate=2026-04-15');
    expect(parsed).toEqual({
      view: 'ledgers',
      accountId: 'A000001',
      demoDate: '2026-04-15',
    });
    expect(resolveReferenceDate(parsed, '2026-11-23')).toBe('2026-04-15');
    expect(serializeUrlViewState(parsed)).toBe('?view=ledgers&acct=A000001&demoDate=2026-04-15');

    const sanitized = parseUrlViewState('?view=unknown&acct=My%20Secret%20Checking');
    expect(sanitized.view).toBe('home');
    expect(sanitized.accountId).toBeUndefined();
  });

  it('fetches Finnhub quotes via CORS simple GET (zero custom headers), skips closed/unquoted symbols, and handles 401', async () => {
    const mem = new Map<string, string>();
    const mockStorage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => {
        mem.set(k, v);
      },
      removeItem: (k: string) => {
        mem.delete(k);
      },
    };
    saveFinnhubApiKey('  fh_test_123  ', mockStorage);
    expect(loadFinnhubApiKey(mockStorage)).toBe('fh_test_123');
    saveFinnhubApiKey('', mockStorage);
    expect(loadFinnhubApiKey(mockStorage)).toBe('');

    let state = createEmptyLedgerState('USD', '2026-01-01');
    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        id: 'A000005',
        name: 'Portfolio',
        type: 'investment',
        parentId: STANDARD_ACCOUNT_IDS.asset,
        institutionId: null,
        currencyId: 'USD',
        closed: false,
        favorite: false,
      },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-security',
      security: {
        id: 'E000001',
        name: 'Vanguard Total Stock Market ETF',
        symbol: 'VTI',
        type: 'stock',
        tradingCurrency: 'USD',
        smallestAccountFraction: 10000,
        pricePrecision: 4,
      },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-security',
      security: {
        id: 'E000002',
        name: 'Closed Legacy Stock',
        symbol: 'OLDCO',
        type: 'stock',
        tradingCurrency: 'USD',
        smallestAccountFraction: 10000,
        pricePrecision: 4,
      },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-security',
      security: {
        id: 'E000003',
        name: 'Unquoted Fund',
        symbol: 'UNQ',
        type: 'mutual-fund',
        tradingCurrency: 'USD',
        smallestAccountFraction: 10000,
        pricePrecision: 4,
      },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        id: 'A000006',
        name: 'VTI',
        type: 'stock',
        parentId: 'A000005',
        institutionId: null,
        currencyId: 'E000001',
        closed: false,
        favorite: false,
      },
    });
    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        id: 'A000007',
        name: 'OLDCO',
        type: 'stock',
        parentId: 'A000005',
        institutionId: null,
        currencyId: 'E000002',
        closed: true,
        favorite: false,
      },
    });

    // OLDCO is linked only to a closed stock sub-account so it is excluded automatically
    expect(selectQuoteableSecurities(state).map((s) => s.symbol)).toEqual(['UNQ', 'VTI']);

    const seenCalls: Array<{ url: string; init?: RequestInit }> = [];
    const okOutcome = await fetchFinnhubSecurityQuotes({
      ledgerState: state,
      apiKey: 'fh_live_key',
      fallbackDate: '2026-04-15',
      fetchImpl: async (url, init) => {
        seenCalls.push({ url, init });
        if (url.includes('symbol=VTI')) {
          return {
            ok: true,
            status: 200,
            async json() {
              return { c: 294.375, pc: 291.1, t: 1776211200 };
            },
          };
        }
        return {
          ok: true,
          status: 200,
          async json() {
            return { c: 0, pc: 0, t: 0 };
          },
        };
      },
    });

    // Verify NO custom request headers were sent (keeps CORS simple GET without preflight)
    expect(seenCalls.every((c) => c.init === undefined)).toBe(true);
    expect(okOutcome.ok).toBe(true);
    if (okOutcome.ok) {
      expect(okOutcome.updatedSymbols).toEqual(['VTI']);
      expect(okOutcome.skippedSymbols).toEqual(['UNQ']);
      expect(okOutcome.prices).toHaveLength(1);
      expect(okOutcome.prices[0].fromId).toBe('E000001');
      expect(okOutcome.prices[0].toId).toBe('USD');
      expect(okOutcome.prices[0].source).toBe('Finnhub');
      expect(formatDecimal(okOutcome.prices[0].rate, 4)).toBe('294.3750');
    }

    const authFail = await fetchFinnhubSecurityQuotes({
      ledgerState: state,
      apiKey: 'bad_key',
      fallbackDate: '2026-04-15',
      fetchImpl: async () => ({
        ok: false,
        status: 401,
        async json() {
          return { error: 'Invalid API key' };
        },
      }),
    });
    expect(authFail).toEqual({
      ok: false,
      error: 'Finnhub rejected the API key (HTTP 401). Check your key and try again.',
    });
  });

  it('persists per-account registerSorts and preserves them across tab switches and nav toggles', () => {
    const mem = new Map<string, string>();
    const mockStorage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => {
        mem.set(k, v);
      },
    };
    const origLocalStorage = (globalThis as { localStorage?: Storage }).localStorage;
    Object.defineProperty(globalThis, 'localStorage', {
      value: mockStorage,
      configurable: true,
    });
    try {
      const host = {
        addController: () => {},
        removeController: () => {},
        requestUpdate: () => {},
        updateComplete: Promise.resolve(true),
      };
      const router = new WorkspaceRouterController(host, '?doc=doc-1&view=ledgers&acct=A000001');
      expect(loadAccountRegisterSort('A000001', 'doc-1')).toEqual(DEFAULT_REGISTER_SORT);

      saveAccountRegisterSort(
        'A000001',
        [
          { key: 'amount', direction: 'desc' },
          { key: 'payee', direction: 'asc' },
        ],
        'doc-1',
      );
      expect(loadAccountRegisterSort('A000001', 'doc-1')).toEqual([
        { key: 'amount', direction: 'desc' },
        { key: 'payee', direction: 'asc' },
      ]);
      expect(loadAccountRegisterSort('A000002', 'doc-1')).toEqual(DEFAULT_REGISTER_SORT);

      // Simulate nav toggle and tab switch via WorkspaceRouterController
      router.updatePrefs({ navCollapsed: true });
      router.updatePrefs({ openAccountTabs: ['A000001', 'A000002'], activeAccountId: 'A000002' });

      const prefs = loadWorkspacePrefs(mockStorage);
      expect(prefs.navCollapsed).toBe(true);
      expect(prefs.perDoc?.['doc-1']?.activeAccountId).toBe('A000002');
      expect(prefs.perDoc?.['doc-1']?.registerSorts?.['A000001']).toEqual([
        { key: 'amount', direction: 'desc' },
        { key: 'payee', direction: 'asc' },
      ]);

      // Resetting back to default sort removes the account key cleanly
      saveAccountRegisterSort('A000001', DEFAULT_REGISTER_SORT, 'doc-1');
      expect(loadAccountRegisterSort('A000001', 'doc-1')).toEqual(DEFAULT_REGISTER_SORT);
    } finally {
      Object.defineProperty(globalThis, 'localStorage', {
        value: origLocalStorage,
        configurable: true,
      });
    }
  });
});
