// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Lazy-loaded workspace route and global/shared dialog module registry.
 *
 * Maps all 12 `NavSection` views plus `'welcome'` (13 workspace routes total) and all
 * on-demand dialogs to Vite dynamic `import()` chunks backed by `stagebus/ui/lazy-load`
 * for synchronous loaded-state lookup, in-flight promise deduplication, exponential-backoff
 * retry, and idle/hover prefetching.
 */

import {
  clearLazyLoadEntry,
  getLazyLoadState,
  loadOnce,
  prefetchIdle,
  prefetchOnHover,
  type LazyLoadEntryState,
  type LazyLoadRetryOptions,
  type PrefetchIdleOptions,
} from 'stagebus/ui/lazy-load';
import type { NavSection } from '../state/workspace-state.js';

/** Route identifier for all lazy-loaded workspace views including the first-run welcome screen. */
export type AppRouteId = NavSection | 'welcome';

/** Identifier for on-demand global and shared dialogs loaded lazily when first opened. */
export type AppDialogId =
  | 'quick-switcher'
  | 'find-transactions'
  | 'consistency-check'
  | 'statement-import'
  | 'conflict'
  | 'confirm'
  | 'enter-schedule'
  | 'finnhub-settings'
  | 'settings';

/** Ordered list of all 12 navigation workspace sections used for idle prefetching. */
export const ALL_NAV_SECTIONS: readonly NavSection[] = [
  'home',
  'ledgers',
  'accounts',
  'institutions',
  'scheduled',
  'categories',
  'payees',
  'tags',
  'investments',
  'prices',
  'budgets',
  'reports',
];

/** Configuration options for {@link createLazyModuleRegistry}. */
export interface LazyModuleRegistryOptions {
  /** Cache key namespace isolating entries in the shared `stagebus/ui/lazy-load` cache. */
  readonly namespace?: string;
  /** Default exponential-backoff retry configuration forwarded to `loadOnce`. */
  readonly retry?: LazyLoadRetryOptions;
}

/** Cached lazy module loader registry with synchronous loaded lookup and promise deduplication. */
export interface LazyModuleRegistry<K extends string> {
  /** Synchronously returns `true` once the module for `key` has finished loading. */
  isLoaded(key: K): boolean;
  /** Returns the current `stagebus/ui/lazy-load` state snapshot for `key`. */
  getState(key: K): LazyLoadEntryState;
  /** Loads the module for `key`, deduplicating concurrent in-flight imports with retry/backoff. */
  load(key: K): Promise<void>;
  /** Fires a hover/intent background prefetch for `key` without throwing on failure. */
  prefetch(key: K): void;
  /** Schedules an idle background prefetch for `key`, returning a cancellation callback. */
  prefetchIdle(key: K, options?: PrefetchIdleOptions): () => void;
  /** Clears cached state, errors, and in-flight promises for `key`. */
  clear(key: K): void;
}

let nextRegistryNamespaceId = 0;

/** Creates a deduplicated lazy module loader registry backed by `stagebus/ui/lazy-load`. */
export function createLazyModuleRegistry<K extends string>(
  loaders: Readonly<Record<K, () => Promise<unknown>>>,
  options?: LazyModuleRegistryOptions,
): LazyModuleRegistry<K> {
  const namespace = options?.namespace ?? `lazy-registry-${nextRegistryNamespaceId++}`;
  const defaultRetry = options?.retry;
  const cacheKey = (key: K): string => `${namespace}:${key}`;

  return {
    isLoaded: (key: K): boolean => getLazyLoadState(cacheKey(key)).status === 'loaded',
    getState: (key: K): LazyLoadEntryState => getLazyLoadState(cacheKey(key)),
    load: (key: K): Promise<void> =>
      loadOnce(cacheKey(key), loaders[key] as () => Promise<void>, defaultRetry),
    prefetch: (key: K): void => {
      prefetchOnHover(cacheKey(key), loaders[key], defaultRetry);
    },
    prefetchIdle: (key: K, idleOptions?: PrefetchIdleOptions): (() => void) =>
      prefetchIdle(cacheKey(key), loaders[key], {
        timeoutMs: idleOptions?.timeoutMs,
        retry: idleOptions?.retry ?? defaultRetry,
      }),
    clear: (key: K): void => {
      clearLazyLoadEntry(cacheKey(key));
    },
  };
}

const ROUTE_LOADERS: Readonly<Record<AppRouteId, () => Promise<unknown>>> = {
  welcome: () => import('../shell/te-welcome-screen.js'),
  home: () => import('../features/home/te-home-view.js'),
  ledgers: () => import('../features/ledger/te-ledger-pane.js'),
  accounts: () => import('../features/entities/te-accounts-view.js'),
  institutions: () => import('../features/entities/te-institutions-view.js'),
  scheduled: () => import('../features/schedules/te-schedules-view.js'),
  categories: () => import('../features/entities/te-categories-view.js'),
  payees: () => import('../features/entities/te-payees-view.js'),
  tags: () => import('../features/entities/te-tags-view.js'),
  investments: () => import('../features/investments/te-investments-view.js'),
  prices: () => import('../features/prices/te-prices-view.js'),
  budgets: () => import('../features/budgets/te-budgets-view.js'),
  reports: () => import('../features/reports/te-reports-view.js'),
};

const DIALOG_LOADERS: Readonly<Record<AppDialogId, () => Promise<unknown>>> = {
  'quick-switcher': () => import('../shell/te-quick-switcher.js'),
  'find-transactions': () => import('../features/find-transactions/te-find-transactions-dialog.js'),
  'consistency-check': () => import('../features/consistency-check/te-consistency-check-dialog.js'),
  'statement-import': () => import('../features/statement-import/te-statement-import-dialog.js'),
  conflict: () => import('stagebus/define/sbus-session-conflict-dialog'),
  confirm: () => import('stagebus/define/sbus-confirm-dialog'),
  'enter-schedule': () => import('../features/schedules/te-enter-schedule-dialog.js'),
  'finnhub-settings': () => import('../shared/te-finnhub-settings-dialog.js'),
  settings: () => import('../shared/te-settings-dialog.js'),
};

const routeRegistry = createLazyModuleRegistry(ROUTE_LOADERS, { namespace: 'route' });
const dialogRegistry = createLazyModuleRegistry(DIALOG_LOADERS, { namespace: 'dialog' });

/** Synchronously returns `true` once the workspace route chunk has loaded. */
export function isRouteLoaded(section: AppRouteId): boolean {
  return routeRegistry.isLoaded(section);
}

/** Returns the current lazy-load state snapshot for the workspace route chunk. */
export function getRouteLoadState(section: AppRouteId): LazyLoadEntryState {
  return routeRegistry.getState(section);
}

/** Loads the workspace route chunk, deduplicating concurrent requests with retry/backoff. */
export function loadRoute(section: AppRouteId): Promise<void> {
  return routeRegistry.load(section);
}

/** Prefetches a workspace route chunk in the background on hover/intent if not yet loaded. */
export function prefetchRoute(section: AppRouteId): void {
  routeRegistry.prefetch(section);
}

/** Schedules an idle prefetch for a workspace route chunk, returning a cancel callback. */
export function prefetchRouteIdle(section: AppRouteId, options?: PrefetchIdleOptions): () => void {
  return routeRegistry.prefetchIdle(section, options);
}

/** Clears cached lazy-load state and errors for a workspace route chunk. */
export function clearRouteLoadEntry(section: AppRouteId): void {
  routeRegistry.clear(section);
}

/** Synchronously returns `true` once the dialog chunk has loaded. */
export function isDialogLoaded(dialogId: AppDialogId): boolean {
  return dialogRegistry.isLoaded(dialogId);
}

/** Returns the current lazy-load state snapshot for the dialog chunk. */
export function getDialogLoadState(dialogId: AppDialogId): LazyLoadEntryState {
  return dialogRegistry.getState(dialogId);
}

/** Loads the dialog chunk on demand, deduplicating concurrent requests with retry/backoff. */
export function loadDialog(dialogId: AppDialogId): Promise<void> {
  return dialogRegistry.load(dialogId);
}

/** Clears cached lazy-load state and errors for a dialog chunk. */
export function clearDialogLoadEntry(dialogId: AppDialogId): void {
  dialogRegistry.clear(dialogId);
}
