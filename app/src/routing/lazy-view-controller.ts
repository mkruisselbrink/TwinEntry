// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Lit `ReactiveController`s coordinating lazy workspace route loading, idle route
 * prefetching (`requestIdleCallback` with `setTimeout` fallback), and on-demand
 * dialog chunk loading with `aria-busy` synchronization.
 */

import type { ReactiveController, ReactiveControllerHost } from 'lit';
import {
  ALL_NAV_SECTIONS,
  clearDialogLoadEntry,
  isDialogLoaded,
  isRouteLoaded,
  loadDialog,
  loadRoute,
  prefetchRoute,
  prefetchRouteIdle,
  type AppDialogId,
  type AppRouteId,
} from './routes.js';

const IDLE_FALLBACK_DELAY_MS = 1500;
const IDLE_CALLBACK_TIMEOUT_MS = 2500;

interface IdleWindowLike {
  requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number;
  cancelIdleCallback?: (id: number) => void;
}

/** Injectable loader interface used by `LazyViewController` (defaults to `routes.ts`). */
export interface LazyRouteAndDialogLoader {
  readonly isRouteLoaded: typeof isRouteLoaded;
  readonly loadRoute: typeof loadRoute;
  readonly prefetchRoute: typeof prefetchRoute;
  readonly prefetchRouteIdle?: typeof prefetchRouteIdle;
  readonly isDialogLoaded: typeof isDialogLoaded;
  readonly loadDialog: typeof loadDialog;
  readonly clearDialogLoadEntry?: typeof clearDialogLoadEntry;
}

/** Optional configuration callbacks for `LazyViewController`. */
export interface LazyViewControllerOptions {
  readonly onDialogLoadError?: (id: AppDialogId, err: unknown) => void;
}

/** Injectable dialog loader interface used by `LazyDialogController` (defaults to `routes.ts`). */
export interface LazyDialogLoader {
  readonly isDialogLoaded: typeof isDialogLoaded;
  readonly loadDialog: typeof loadDialog;
  readonly clearDialogLoadEntry?: typeof clearDialogLoadEntry;
}

const DEFAULT_LOADER: LazyRouteAndDialogLoader = {
  isRouteLoaded,
  loadRoute,
  prefetchRoute,
  prefetchRouteIdle,
  isDialogLoaded,
  loadDialog,
  clearDialogLoadEntry,
};

const DEFAULT_DIALOG_LOADER: LazyDialogLoader = {
  isDialogLoaded,
  loadDialog,
  clearDialogLoadEntry,
};

/**
 * Lit `ReactiveController` for `<te-app>` managing active route chunk loading,
 * idle background prefetching of remaining workspace views, and global dialog loading.
 */
export class LazyViewController implements ReactiveController {
  private readonly host: ReactiveControllerHost;
  private readonly loader: LazyRouteAndDialogLoader;
  private readonly onDialogLoadError?: (id: AppDialogId, err: unknown) => void;
  private activeRoute: AppRouteId | null = null;
  private readonly loadingDialogs = new Set<AppDialogId>();
  private readonly failedDialogs = new Set<AppDialogId>();
  private readonly idleCancelCallbacks: Array<() => void> = [];
  private idlePrefetchScheduled = false;
  private idleCallbackId: number | null = null;
  private idleTimeoutId: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;

  constructor(
    host: ReactiveControllerHost,
    loader: LazyRouteAndDialogLoader = DEFAULT_LOADER,
    options?: LazyViewControllerOptions,
  ) {
    this.host = host;
    this.loader = loader;
    this.onDialogLoadError = options?.onDialogLoadError;
    this.host.addController(this);
  }

  public hostConnected(): void {
    this.disposed = false;
  }

  public hostDisconnected(): void {
    this.disposed = true;
    this.failedDialogs.clear();
    for (const cancel of this.idleCancelCallbacks) {
      cancel();
    }
    this.idleCancelCallbacks.length = 0;
    const win = typeof window !== 'undefined' ? (window as unknown as IdleWindowLike) : null;
    if (this.idleCallbackId !== null) {
      win?.cancelIdleCallback?.(this.idleCallbackId);
      this.idleCallbackId = null;
    }
    if (this.idleTimeoutId !== null) {
      clearTimeout(this.idleTimeoutId);
      this.idleTimeoutId = null;
    }
    this.idlePrefetchScheduled = false;
  }

  /** Synchronously returns `true` once `route` has finished loading. */
  public isRouteLoaded(route: AppRouteId): boolean {
    return this.loader.isRouteLoaded(route);
  }

  /** Synchronously returns `true` once `dialogId` has finished loading. */
  public isDialogLoaded(dialogId: AppDialogId): boolean {
    return this.loader.isDialogLoaded(dialogId);
  }

  /** Returns `true` while any requested global dialog chunk is actively loading. */
  public get hasLoadingDialog(): boolean {
    return this.loadingDialogs.size > 0;
  }

  /**
   * Ensures `route` is loaded (setting it as the active route unless `markActive` is `false`).
   * Returns `true` synchronously if the route chunk is already loaded.
   */
  public ensureRoute(route: AppRouteId, options?: { readonly markActive?: boolean }): boolean {
    const markActive = options?.markActive !== false;
    if (markActive) {
      this.activeRoute = route;
    }
    if (this.loader.isRouteLoaded(route)) {
      return true;
    }
    void this.loader.loadRoute(route).then(
      () => {
        if (!this.disposed && (!markActive || this.activeRoute === route)) {
          this.host.requestUpdate();
        }
      },
      (err) => {
        console.error(`Failed to load workspace route "${route}":`, err);
      },
    );
    return false;
  }

  /** Prefetches `route` in the background without altering active busy state. */
  public prefetch(route: AppRouteId): void {
    this.loader.prefetchRoute(route);
  }

  /**
   * Schedules idle prefetching of all remaining `NavSection` routes once after the
   * initial active route and book have settled.
   */
  public scheduleIdlePrefetch(settledRoute: AppRouteId): void {
    if (this.idlePrefetchScheduled || this.disposed || !this.loader.isRouteLoaded(settledRoute)) {
      return;
    }
    this.idlePrefetchScheduled = true;

    const win = typeof window !== 'undefined' ? (window as unknown as IdleWindowLike) : null;
    const hasGlobalIdleCallback = typeof globalThis.requestIdleCallback === 'function';
    if (this.loader.prefetchRouteIdle && (hasGlobalIdleCallback || !win?.requestIdleCallback)) {
      const timeoutMs = hasGlobalIdleCallback ? IDLE_CALLBACK_TIMEOUT_MS : IDLE_FALLBACK_DELAY_MS;
      for (const section of ALL_NAV_SECTIONS) {
        if (section !== settledRoute) {
          this.idleCancelCallbacks.push(this.loader.prefetchRouteIdle(section, { timeoutMs }));
        }
      }
      return;
    }

    const runPrefetch = () => {
      this.idleCallbackId = null;
      this.idleTimeoutId = null;
      if (this.disposed) return;
      for (const section of ALL_NAV_SECTIONS) {
        if (section !== settledRoute) {
          this.loader.prefetchRoute(section);
        }
      }
    };

    if (win?.requestIdleCallback) {
      this.idleCallbackId = win.requestIdleCallback(runPrefetch, {
        timeout: IDLE_CALLBACK_TIMEOUT_MS,
      });
    } else {
      this.idleTimeoutId = setTimeout(runPrefetch, IDLE_FALLBACK_DELAY_MS);
    }
  }

  /**
   * Starts loading any open/requested dialogs from `willUpdate()` without scheduling a
   * synchronous re-render; sets `hasLoadingDialog` immediately for the current render pass.
   * Failed dialog IDs are latched per open cycle until cleared from `activeDialogs`.
   */
  public syncPendingDialogs(activeDialogs: readonly AppDialogId[]): void {
    const activeSet = new Set(activeDialogs);
    for (const failedId of this.failedDialogs) {
      if (!activeSet.has(failedId)) {
        this.failedDialogs.delete(failedId);
        this.loader.clearDialogLoadEntry?.(failedId);
      }
    }

    for (const id of activeDialogs) {
      if (
        this.loader.isDialogLoaded(id) ||
        this.loadingDialogs.has(id) ||
        this.failedDialogs.has(id)
      ) {
        continue;
      }
      this.loadingDialogs.add(id);
      void this.loader
        .loadDialog(id)
        .catch((err) => {
          console.error(`Failed to load dialog "${id}":`, err);
          this.failedDialogs.add(id);
          if (!this.disposed) {
            this.onDialogLoadError?.(id, err);
          }
        })
        .finally(() => {
          this.loadingDialogs.delete(id);
          if (!this.disposed) {
            this.host.requestUpdate();
          }
        });
    }
  }

  /** Imperatively loads a dialog chunk and triggers host updates around loading completion. */
  public async ensureDialogLoaded(id: AppDialogId): Promise<void> {
    if (this.loader.isDialogLoaded(id)) {
      return;
    }
    this.loadingDialogs.add(id);
    this.host.requestUpdate();
    try {
      await this.loader.loadDialog(id);
    } finally {
      this.loadingDialogs.delete(id);
      if (!this.disposed) {
        this.host.requestUpdate();
      }
    }
  }
}

/**
 * Lightweight Lit `ReactiveController` for individual views hosting an on-demand
 * shared dialog (such as `<te-finnhub-settings-dialog>`).
 */
export class LazyDialogController implements ReactiveController {
  private readonly host: ReactiveControllerHost;
  private readonly dialogId: AppDialogId;
  private readonly loader: LazyDialogLoader;
  private loading = false;
  private disposed = false;

  constructor(
    host: ReactiveControllerHost,
    dialogId: AppDialogId,
    loader: LazyDialogLoader = DEFAULT_DIALOG_LOADER,
  ) {
    this.host = host;
    this.dialogId = dialogId;
    this.loader = loader;
    this.host.addController(this);
  }

  public hostConnected(): void {
    this.disposed = false;
  }

  public hostDisconnected(): void {
    this.disposed = true;
  }

  /** Synchronously returns `true` once the dialog chunk is loaded. */
  public get isLoaded(): boolean {
    return this.loader.isDialogLoaded(this.dialogId);
  }

  /** Returns `true` while the dialog chunk is actively loading. */
  public get isLoading(): boolean {
    return this.loading;
  }

  /** Loads the dialog chunk on demand while exposing `isLoading` for `aria-busy`. */
  public async ensureLoaded(): Promise<void> {
    if (this.loader.isDialogLoaded(this.dialogId)) {
      return;
    }
    this.loading = true;
    this.host.requestUpdate();
    try {
      await this.loader.loadDialog(this.dialogId);
    } finally {
      this.loading = false;
      if (!this.disposed) {
        this.host.requestUpdate();
      }
    }
  }
}
