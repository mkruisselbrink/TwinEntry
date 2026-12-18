// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Lazy-loaded workspace route and global/shared dialog module registry.
 *
 * Maps all 12 `NavSection` views plus `'welcome'` (13 workspace routes total) and all
 * on-demand dialogs to Vite dynamic `import()` chunks with synchronous loaded-state
 * tracking and in-flight promise deduplication.
 */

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
  | 'finnhub-settings';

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

/** Cached lazy module loader registry with synchronous loaded lookup and promise deduplication. */
export interface LazyModuleRegistry<K extends string> {
  /** Synchronously returns `true` once the module for `key` has finished loading. */
  isLoaded(key: K): boolean;
  /** Loads the module for `key`, deduplicating concurrent in-flight imports. */
  load(key: K): Promise<void>;
  /** Fires a background prefetch for `key` without throwing on failure. */
  prefetch(key: K): void;
}

/** Creates a deduplicated lazy module loader registry backed by `loaders`. */
export function createLazyModuleRegistry<K extends string>(
  loaders: Readonly<Record<K, () => Promise<unknown>>>,
): LazyModuleRegistry<K> {
  const loaded = new Set<K>();
  const inFlight = new Map<K, Promise<void>>();

  const load = (key: K): Promise<void> => {
    if (loaded.has(key)) {
      return Promise.resolve();
    }
    const existing = inFlight.get(key);
    if (existing) {
      return existing;
    }
    const promise = loaders[key]()
      .then(() => {
        loaded.add(key);
      })
      .finally(() => {
        inFlight.delete(key);
      });
    inFlight.set(key, promise);
    return promise;
  };

  return {
    isLoaded: (key: K): boolean => loaded.has(key),
    load,
    prefetch: (key: K): void => {
      if (!loaded.has(key)) {
        void load(key).catch(() => {});
      }
    },
  };
}

const ROUTE_LOADERS: Readonly<Record<AppRouteId, () => Promise<unknown>>> = {
  welcome: () => import('../components/te-welcome-screen.js'),
  home: () => import('../views/home-view.js'),
  ledgers: () => import('../views/ledger-pane.js'),
  accounts: () => import('../views/entities/te-accounts-view.js'),
  institutions: () => import('../views/entities/te-institutions-view.js'),
  scheduled: () => import('../views/schedules-view.js'),
  categories: () => import('../views/entities/te-categories-view.js'),
  payees: () => import('../views/entities/te-payees-view.js'),
  tags: () => import('../views/entities/te-tags-view.js'),
  investments: () => import('../views/investments-view.js'),
  prices: () => import('../views/prices-view.js'),
  budgets: () => import('../views/budgets-view.js'),
  reports: () => import('../views/reports-view.js'),
};

const DIALOG_LOADERS: Readonly<Record<AppDialogId, () => Promise<unknown>>> = {
  'quick-switcher': () => import('../components/te-quick-switcher.js'),
  'find-transactions': () => import('../components/te-find-transactions-dialog.js'),
  'consistency-check': () => import('../components/te-consistency-check-dialog.js'),
  'statement-import': () => import('../components/te-statement-import-dialog.js'),
  conflict: () => import('../components/te-conflict-dialog.js'),
  confirm: () => import('../components/te-confirm-dialog.js'),
  'enter-schedule': () => import('../views/schedules/te-enter-schedule-dialog.js'),
  'finnhub-settings': () => import('../shared/te-finnhub-settings-dialog.js'),
};

const routeRegistry = createLazyModuleRegistry(ROUTE_LOADERS);
const dialogRegistry = createLazyModuleRegistry(DIALOG_LOADERS);

/** Synchronously returns `true` once the workspace route chunk has loaded. */
export function isRouteLoaded(section: AppRouteId): boolean {
  return routeRegistry.isLoaded(section);
}

/** Loads the workspace route chunk, deduplicating concurrent requests. */
export function loadRoute(section: AppRouteId): Promise<void> {
  return routeRegistry.load(section);
}

/** Prefetches a workspace route chunk in the background if not yet loaded. */
export function prefetchRoute(section: AppRouteId): void {
  routeRegistry.prefetch(section);
}

/** Synchronously returns `true` once the dialog chunk has loaded. */
export function isDialogLoaded(dialogId: AppDialogId): boolean {
  return dialogRegistry.isLoaded(dialogId);
}

/** Loads the dialog chunk on demand, deduplicating concurrent requests. */
export function loadDialog(dialogId: AppDialogId): Promise<void> {
  return dialogRegistry.load(dialogId);
}
