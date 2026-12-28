// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  DEFAULT_REGISTER_SORT,
  STANDARD_ACCOUNT_IDS,
  applyLedgerCommand,
  createEmptyLedgerState,
  formatDecimal,
} from '@twinentry/core';
import { describe, expect, it, vi } from 'vitest';
import {
  APP_SETTINGS_STORAGE_KEY,
  DEFAULT_APP_SETTINGS,
  loadAppSettings,
  resolveDefaultedAccountRegisterSort,
  saveAppSettings,
  subscribeAppSettings,
  validateCustomQuoteEndpoint,
} from './app-settings.js';
import {
  DEFAULT_HOME_WIDGETS,
  HOME_WIDGETS_STORAGE_KEY,
  loadHomeWidgets,
  moveHomeWidget,
  saveHomeWidgets,
  toggleHomeWidget,
} from './home-widgets.js';
import {
  FINNHUB_API_KEY_STORAGE_KEY,
  buildCustomQuoteRequestUrl,
  fetchFinnhubSecurityQuotes,
  loadFinnhubApiKey,
  saveFinnhubApiKey,
} from './quote-provider.js';
import { saveAccountRegisterSort } from './workspace-state.js';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
}

describe('M5 AppSettings, Custom Quote Endpoint & Home Widgets', () => {
  it('loads defaults, clamps schedulePreviewDays, syncs finnhubApiKey, and notifies subscribers', () => {
    const storage = createMemoryStorage();
    expect(loadAppSettings(storage)).toEqual(DEFAULT_APP_SETTINGS);

    const listener = vi.fn();
    const unsub = subscribeAppSettings(listener);
    try {
      const saved = saveAppSettings(
        {
          defaultRegisterSort: [{ key: 'amount', direction: 'desc' }],
          defaultHideReconciled: false,
          schedulePreviewDays: 999,
          holidayRegion: 'us-federal',
          customQuoteEndpoint: 'https://quotes.example.com/v1/quote?symbol={symbol}',
          googleDriveClientId: '  12345.apps.googleusercontent.com  ',
          finnhubApiKey: '  fh_live_999  ',
        },
        storage,
      );

      expect(saved.schedulePreviewDays).toBe(365);
      expect(saved.defaultHideReconciled).toBe(false);
      expect(saved.holidayRegion).toBe('us-federal');
      expect(saved.googleDriveClientId).toBe('12345.apps.googleusercontent.com');
      expect(saved.finnhubApiKey).toBe('fh_live_999');
      expect(storage.map.has(APP_SETTINGS_STORAGE_KEY)).toBe(true);
      expect(storage.map.get(FINNHUB_API_KEY_STORAGE_KEY)).toBe('fh_live_999');
      expect(loadFinnhubApiKey(storage)).toBe('fh_live_999');
      expect(loadAppSettings(storage)).toEqual(saved);
      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener).toHaveBeenLastCalledWith(saved);

      // Clearing via legacy saveFinnhubApiKey also clears settings.finnhubApiKey
      saveFinnhubApiKey('', storage);
      expect(loadFinnhubApiKey(storage)).toBe('');
      expect(loadAppSettings(storage).finnhubApiKey).toBe('');

      // Clamps low values to 1
      const minDays = saveAppSettings({ schedulePreviewDays: -5 }, storage);
      expect(minDays.schedulePreviewDays).toBe(1);
    } finally {
      unsub();
    }
  });

  it('strictly enforces https:// without credentials on customQuoteEndpoint', () => {
    expect(validateCustomQuoteEndpoint('')).toEqual({ ok: true, value: '' });
    expect(validateCustomQuoteEndpoint('https://quotes.example.com/quote?symbol={SYMBOL}')).toEqual(
      {
        ok: true,
        value: 'https://quotes.example.com/quote?symbol={symbol}',
      },
    );
    expect(validateCustomQuoteEndpoint('http://quotes.example.com/quote').ok).toBe(false);
    expect(validateCustomQuoteEndpoint('javascript:alert(1)').ok).toBe(false);
    expect(validateCustomQuoteEndpoint('https://user:pass@quotes.example.com/quote').ok).toBe(
      false,
    );
    expect(validateCustomQuoteEndpoint('https://quotes.example.com/a b').ok).toBe(false);

    const storage = createMemoryStorage();
    expect(() =>
      saveAppSettings({ customQuoteEndpoint: 'http://insecure.example.com/quote' }, storage),
    ).toThrow(/https:\/\//i);
  });

  it('falls back to AppSettings.defaultRegisterSort when an account has no custom sort', () => {
    const storage = createMemoryStorage();
    expect(resolveDefaultedAccountRegisterSort('A000001', 'doc-1', storage)).toEqual(
      DEFAULT_REGISTER_SORT,
    );

    saveAppSettings(
      {
        defaultRegisterSort: [
          { key: 'postDate', direction: 'desc' },
          { key: 'number', direction: 'desc' },
        ],
      },
      storage,
    );

    expect(resolveDefaultedAccountRegisterSort('A000001', 'doc-1', storage)).toEqual([
      { key: 'postDate', direction: 'desc' },
      { key: 'number', direction: 'desc' },
    ]);

    // Account-specific override takes precedence over AppSettings default
    saveAccountRegisterSort('A000001', [{ key: 'payee', direction: 'asc' }], 'doc-1', storage);
    expect(resolveDefaultedAccountRegisterSort('A000001', 'doc-1', storage)).toEqual([
      { key: 'payee', direction: 'asc' },
    ]);
    expect(resolveDefaultedAccountRegisterSort('A000002', 'doc-1', storage)).toEqual([
      { key: 'postDate', direction: 'desc' },
      { key: 'number', direction: 'desc' },
    ]);
  });

  it('fetches security quotes from a validated https:// customQuoteEndpoint without a Finnhub key', async () => {
    expect(buildCustomQuoteRequestUrl('https://quotes.example.com/api/{symbol}', 'BRK.B')).toBe(
      'https://quotes.example.com/api/BRK.B',
    );
    expect(buildCustomQuoteRequestUrl('https://quotes.example.com/api?fmt=json', 'VTI')).toBe(
      'https://quotes.example.com/api?fmt=json&symbol=VTI',
    );
    expect(buildCustomQuoteRequestUrl('http://quotes.example.com/api', 'VTI')).toBeNull();

    let state = createEmptyLedgerState('USD', '2026-01-01');
    state = applyLedgerCommand(state, {
      type: 'upsert-account',
      account: {
        id: 'A000005',
        name: 'Brokerage',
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
        name: 'Vanguard Total Stock',
        symbol: 'VTI',
        type: 'stock',
        tradingCurrency: 'USD',
        smallestAccountFraction: 10000,
        pricePrecision: 4,
      },
    });

    const requestedUrls: string[] = [];
    const outcome = await fetchFinnhubSecurityQuotes({
      ledgerState: state,
      apiKey: '',
      customQuoteEndpoint: 'https://quotes.example.com/v1/quote?symbol={symbol}',
      fallbackDate: '2026-05-01',
      fetchImpl: async (url) => {
        requestedUrls.push(url);
        return {
          ok: true,
          status: 200,
          async json() {
            return { price: 301.25, date: '2026-05-01' };
          },
        };
      },
    });

    expect(requestedUrls).toEqual(['https://quotes.example.com/v1/quote?symbol=VTI']);
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.updatedSymbols).toEqual(['VTI']);
      expect(outcome.prices[0].source).toBe('Custom Quote');
      expect(outcome.prices[0].date).toBe('2026-05-01');
      expect(formatDecimal(outcome.prices[0].rate, 2)).toBe('301.25');
    }

    const badEndpoint = await fetchFinnhubSecurityQuotes({
      ledgerState: state,
      apiKey: '',
      customQuoteEndpoint: 'http://bad.example.com/quote',
      fallbackDate: '2026-05-01',
    });
    expect(badEndpoint.ok).toBe(false);
  });

  it('toggles, reorders, sanitizes, and persists Home Dashboard widgets', () => {
    const storage = createMemoryStorage();
    expect(loadHomeWidgets(storage)).toEqual(DEFAULT_HOME_WIDGETS);

    let widgets = toggleHomeWidget(loadHomeWidgets(storage), 'budget-overruns', false);
    widgets = moveHomeWidget(widgets, 'favorite-reports', 'up');
    widgets = moveHomeWidget(widgets, 'net-worth-summary', 'up'); // clamped at index 0

    const persisted = saveHomeWidgets(widgets, storage);
    expect(storage.map.has(HOME_WIDGETS_STORAGE_KEY)).toBe(true);
    expect(loadHomeWidgets(storage)).toEqual(persisted);
    expect(persisted.find((w) => w.id === 'budget-overruns')?.enabled).toBe(false);
    expect(persisted[2].id).toBe('favorite-reports');
    expect(persisted[0].id).toBe('net-worth-summary');

    // Partial/duplicate payloads automatically deduplicate and backfill missing defaults
    storage.setItem(
      HOME_WIDGETS_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        widgets: [
          { id: 'cash-flow-summary', enabled: true },
          { id: 'cash-flow-summary', enabled: false },
          { id: 'unknown-widget', enabled: true },
        ],
      }),
    );
    const recovered = loadHomeWidgets(storage);
    expect(recovered[0]).toEqual({ id: 'cash-flow-summary', enabled: true });
    expect(recovered).toHaveLength(DEFAULT_HOME_WIDGETS.length);
  });
});
