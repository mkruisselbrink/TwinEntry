// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Privacy-safe application preferences stored in `localStorage` under
 * `'twin-entry:settings:v1'` (with `finnhubApiKey` synchronized with
 * `'twin-entry:finnhub-api-key'`), change subscriptions, and `https://` quote
 * endpoint validation.
 */

import {
  DEFAULT_REGISTER_SORT,
  HOLIDAY_CALENDAR_REGIONS,
  sanitizeHttpsUrl,
  type HolidayCalendarRegion,
  type RegisterSortCriterion,
  type RegisterSortKey,
} from '@twinentry/core';
import { readStorageJson, writeStorageJson, type StorageLike } from 'stagebus/state';
import { loadFinnhubApiKey, saveFinnhubApiKey } from './quote-provider.js';
import { loadWorkspacePrefs, resolveActiveWorkspaceDocId } from './workspace-state.js';

export const APP_SETTINGS_STORAGE_KEY = 'twin-entry:settings:v1';
export const APP_SETTINGS_CHANGED_EVENT = 'twin-entry:settings-changed';
export const DEFAULT_SCHEDULE_PREVIEW_DAYS = 30;
export const MIN_SCHEDULE_PREVIEW_DAYS = 1;
export const MAX_SCHEDULE_PREVIEW_DAYS = 365;

export interface AppSettings {
  readonly version: 1;
  readonly defaultRegisterSort: readonly RegisterSortCriterion[];
  readonly defaultHideReconciled: boolean;
  readonly schedulePreviewDays: number;
  readonly holidayRegion: HolidayCalendarRegion;
  readonly customQuoteEndpoint: string;
  readonly googleDriveClientId: string;
  readonly googleDriveApiKey: string;
  readonly finnhubApiKey: string;
}

export const DEFAULT_APP_SETTINGS: AppSettings = Object.freeze({
  version: 1,
  defaultRegisterSort: DEFAULT_REGISTER_SORT,
  defaultHideReconciled: true,
  schedulePreviewDays: DEFAULT_SCHEDULE_PREVIEW_DAYS,
  holidayRegion: 'none',
  customQuoteEndpoint: '',
  googleDriveClientId: '',
  googleDriveApiKey: '',
  finnhubApiKey: '',
});

const VALID_SORT_KEYS: ReadonlySet<RegisterSortKey> = new Set<RegisterSortKey>([
  'postDate',
  'entryDate',
  'number',
  'payee',
  'amount',
  'reconcileState',
]);

/** Display options for multi-key register sort fields. */
export const REGISTER_SORT_KEY_OPTIONS: ReadonlyArray<{
  readonly key: RegisterSortKey;
  readonly label: string;
}> = Object.freeze([
  { key: 'postDate', label: 'Post Date' },
  { key: 'entryDate', label: 'Entry Date' },
  { key: 'number', label: 'Number / Ref' },
  { key: 'payee', label: 'Payee' },
  { key: 'amount', label: 'Amount' },
  { key: 'reconcileState', label: 'Reconcile Status' },
]);

/** Adds the next unused register sort key to `criteria`, returning a new array. */
export function appendDefaultSortCriterion(
  criteria: readonly RegisterSortCriterion[],
): readonly RegisterSortCriterion[] {
  if (criteria.length >= REGISTER_SORT_KEY_OPTIONS.length) return criteria;
  const used = new Set(criteria.map((c) => c.key));
  const nextKey = REGISTER_SORT_KEY_OPTIONS.find((opt) => !used.has(opt.key))?.key ?? 'payee';
  return [...criteria, { key: nextKey, direction: 'asc' }];
}

const VALID_HOLIDAY_REGIONS: ReadonlySet<HolidayCalendarRegion> = new Set(
  HOLIDAY_CALENDAR_REGIONS.map((r) => r.id),
);

function sanitizeDefaultRegisterSort(raw: unknown): readonly RegisterSortCriterion[] {
  if (!Array.isArray(raw) || raw.length === 0) return DEFAULT_REGISTER_SORT;
  const out: RegisterSortCriterion[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Partial<RegisterSortCriterion>;
    if (
      typeof rec.key === 'string' &&
      VALID_SORT_KEYS.has(rec.key as RegisterSortKey) &&
      (rec.direction === 'asc' || rec.direction === 'desc')
    ) {
      out.push({ key: rec.key as RegisterSortKey, direction: rec.direction });
    }
  }
  return out.length > 0 ? out : DEFAULT_REGISTER_SORT;
}

/** Clamps `schedulePreviewDays` into `[1, 365]`, falling back to `30` on invalid input. */
export function clampSchedulePreviewDays(raw: unknown): number {
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num)) return DEFAULT_SCHEDULE_PREVIEW_DAYS;
  return Math.max(MIN_SCHEDULE_PREVIEW_DAYS, Math.min(MAX_SCHEDULE_PREVIEW_DAYS, Math.round(num)));
}

/**
 * Validates an optional custom quote endpoint template or URL, permitting only `''`
 * or strictly `https://` URLs without embedded credentials.
 */
export function validateCustomQuoteEndpoint(
  raw: string,
): { readonly ok: true; readonly value: string } | { readonly ok: false; readonly error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: '' };
  if (/\s/.test(trimmed)) {
    return {
      ok: false,
      error: 'Custom quote endpoint must not contain whitespace.',
    };
  }
  const probe = trimmed.replace(/\{symbol\}/gi, 'AAPL');
  const safe = sanitizeHttpsUrl(probe);
  if (!safe) {
    return {
      ok: false,
      error: 'Custom quote endpoint must use https:// and must not include credentials.',
    };
  }
  if (/\{symbol\}/i.test(trimmed)) {
    return { ok: true, value: trimmed.replace(/\{symbol\}/gi, '{symbol}') };
  }
  return { ok: true, value: safe };
}

function sanitizeHolidayRegion(raw: unknown): HolidayCalendarRegion {
  return typeof raw === 'string' && VALID_HOLIDAY_REGIONS.has(raw as HolidayCalendarRegion)
    ? (raw as HolidayCalendarRegion)
    : 'none';
}

function sanitizeAppSettings(
  raw: Partial<AppSettings> | null | undefined,
  finnhubFromKeyStore: string,
): AppSettings {
  const rawEndpoint = typeof raw?.customQuoteEndpoint === 'string' ? raw.customQuoteEndpoint : '';
  const endpointRes = validateCustomQuoteEndpoint(rawEndpoint);
  const storedKey = typeof raw?.finnhubApiKey === 'string' ? raw.finnhubApiKey.trim() : '';

  return {
    version: 1,
    defaultRegisterSort: sanitizeDefaultRegisterSort(raw?.defaultRegisterSort),
    defaultHideReconciled:
      raw?.defaultHideReconciled === undefined ? true : Boolean(raw.defaultHideReconciled),
    schedulePreviewDays: clampSchedulePreviewDays(raw?.schedulePreviewDays),
    holidayRegion: sanitizeHolidayRegion(raw?.holidayRegion),
    customQuoteEndpoint: endpointRes.ok ? endpointRes.value : '',
    googleDriveClientId:
      typeof raw?.googleDriveClientId === 'string' ? raw.googleDriveClientId.trim() : '',
    googleDriveApiKey:
      typeof raw?.googleDriveApiKey === 'string' ? raw.googleDriveApiKey.trim() : '',
    finnhubApiKey: finnhubFromKeyStore || storedKey,
  };
}

/** Loads sanitized application preferences from `localStorage` (`'twin-entry:settings:v1'`). */
export function loadAppSettings(storage?: Pick<StorageLike, 'getItem'> | null): AppSettings {
  const parsed = readStorageJson<Partial<AppSettings>>(APP_SETTINGS_STORAGE_KEY, storage);
  const keyStoreVal = loadFinnhubApiKey(storage);
  return sanitizeAppSettings(parsed, keyStoreVal);
}

const appSettingsListeners = new Set<(settings: AppSettings) => void>();

function notifyAppSettingsChanged(settings: AppSettings): void {
  for (const listener of appSettingsListeners) {
    listener(settings);
  }
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(
      new CustomEvent<AppSettings>(APP_SETTINGS_CHANGED_EVENT, { detail: settings }),
    );
  }
}

/**
 * Validates, persists, and broadcasts updated `AppSettings`, synchronizing `finnhubApiKey`
 * with `'twin-entry:finnhub-api-key'`.
 */
export function saveAppSettings(
  next: Partial<AppSettings>,
  storage?: Partial<Pick<StorageLike, 'getItem' | 'setItem' | 'removeItem'>> | null,
): AppSettings {
  const current = loadAppSettings(storage as Pick<StorageLike, 'getItem'> | null | undefined);
  const merged: Partial<AppSettings> = { ...current, ...next, version: 1 };
  const endpointRes = validateCustomQuoteEndpoint(String(merged.customQuoteEndpoint ?? ''));
  if (!endpointRes.ok) {
    throw new Error(endpointRes.error);
  }

  const normalizedKey =
    typeof merged.finnhubApiKey === 'string' ? merged.finnhubApiKey.trim() : current.finnhubApiKey;

  const sanitized: AppSettings = {
    version: 1,
    defaultRegisterSort: sanitizeDefaultRegisterSort(merged.defaultRegisterSort),
    defaultHideReconciled:
      merged.defaultHideReconciled === undefined
        ? current.defaultHideReconciled
        : Boolean(merged.defaultHideReconciled),
    schedulePreviewDays: clampSchedulePreviewDays(merged.schedulePreviewDays),
    holidayRegion: sanitizeHolidayRegion(merged.holidayRegion),
    customQuoteEndpoint: endpointRes.value,
    googleDriveClientId:
      typeof merged.googleDriveClientId === 'string'
        ? merged.googleDriveClientId.trim()
        : current.googleDriveClientId,
    googleDriveApiKey:
      typeof merged.googleDriveApiKey === 'string'
        ? merged.googleDriveApiKey.trim()
        : current.googleDriveApiKey,
    finnhubApiKey: normalizedKey,
  };

  writeStorageJson(
    APP_SETTINGS_STORAGE_KEY,
    sanitized,
    storage as Pick<StorageLike, 'setItem'> | null | undefined,
  );
  saveFinnhubApiKey(normalizedKey, storage);
  notifyAppSettingsChanged(sanitized);
  return sanitized;
}

/** Subscribes to live `AppSettings` updates across active views and browser tabs. */
export function subscribeAppSettings(listener: (settings: AppSettings) => void): () => void {
  appSettingsListeners.add(listener);
  const onStorage = (ev: StorageEvent): void => {
    if (
      ev.key === APP_SETTINGS_STORAGE_KEY ||
      ev.key === 'twin-entry:finnhub-api-key' ||
      ev.key === null
    ) {
      listener(loadAppSettings());
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage);
  }
  return () => {
    appSettingsListeners.delete(listener);
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage);
    }
  };
}

/**
 * Resolves the effective register sort criteria for `accountId`, returning the persisted
 * per-account override when configured or falling back to `AppSettings.defaultRegisterSort`.
 */
export function resolveDefaultedAccountRegisterSort(
  accountId: string,
  docId: string | null = resolveActiveWorkspaceDocId(),
  storage?: Partial<StorageLike> | null,
): readonly RegisterSortCriterion[] {
  const prefs = loadWorkspacePrefs(storage);
  const map = docId ? prefs.perDoc?.[docId]?.registerSorts : prefs.registerSorts;
  const saved = map?.[accountId];
  if (saved && saved.length > 0) return saved;
  return loadAppSettings(storage as Pick<StorageLike, 'getItem'> | null | undefined)
    .defaultRegisterSort;
}
