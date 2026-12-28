// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { ReactiveController, ReactiveControllerHost } from 'lit';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { VALID_NAV_SECTIONS } from '../state/workspace-state.js';
import {
  LazyDialogController,
  LazyViewController,
  type LazyDialogLoader,
  type LazyRouteAndDialogLoader,
} from './lazy-view-controller.js';
import {
  ALL_NAV_SECTIONS,
  createLazyModuleRegistry,
  isDialogLoaded,
  isRouteLoaded,
  loadRoute,
  type AppDialogId,
  type AppRouteId,
} from './routes.js';

function createFakeHost(): ReactiveControllerHost & {
  controllers: ReactiveController[];
  updateCount: number;
} {
  const host = {
    controllers: [] as ReactiveController[],
    updateCount: 0,
    addController(controller: ReactiveController) {
      host.controllers.push(controller);
    },
    removeController(controller: ReactiveController) {
      host.controllers = host.controllers.filter((c) => c !== controller);
    },
    requestUpdate() {
      host.updateCount += 1;
    },
    updateComplete: Promise.resolve(true),
  };
  return host;
}

describe('lazy route & dialog module registry', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('covers all 12 NavSection views plus welcome in ALL_NAV_SECTIONS and route loaders', () => {
    expect(ALL_NAV_SECTIONS).toHaveLength(12);
    expect(new Set(ALL_NAV_SECTIONS)).toEqual(VALID_NAV_SECTIONS);
    expect(isRouteLoaded('welcome')).toBe(false);
    expect(isDialogLoaded('settings')).toBe(false);
    expect(isDialogLoaded('finnhub-settings')).toBe(false);
    expect(typeof loadRoute).toBe('function');
  });

  it('deduplicates concurrent in-flight loads and returns synchronous isLoaded afterward', async () => {
    let resolveAlpha!: (mod: object) => void;
    const alphaLoader = vi.fn(
      () =>
        new Promise<object>((resolve) => {
          resolveAlpha = resolve;
        }),
    );
    const registry = createLazyModuleRegistry({
      alpha: alphaLoader,
      beta: () => Promise.resolve({}),
    });

    expect(registry.isLoaded('alpha')).toBe(false);

    const p1 = registry.load('alpha');
    const p2 = registry.load('alpha');
    expect(p1).toBe(p2);
    expect(alphaLoader).toHaveBeenCalledTimes(1);
    expect(registry.isLoaded('alpha')).toBe(false);

    resolveAlpha({});
    await Promise.all([p1, p2]);

    expect(registry.isLoaded('alpha')).toBe(true);
    await registry.load('alpha');
    expect(alphaLoader).toHaveBeenCalledTimes(1);
  });

  it('allows retrying a failed module load and ignores prefetch errors', async () => {
    let attempt = 0;
    const flakyLoader = vi.fn(async () => {
      attempt += 1;
      if (attempt === 1) {
        throw new Error('transient network error');
      }
      return {};
    });
    const registry = createLazyModuleRegistry({ flaky: flakyLoader });

    registry.prefetch('flaky');
    await Promise.resolve();
    await Promise.resolve();
    expect(registry.isLoaded('flaky')).toBe(false);

    await registry.load('flaky');
    expect(registry.isLoaded('flaky')).toBe(true);
    expect(flakyLoader).toHaveBeenCalledTimes(2);
  });

  it('schedules fallback idle prefetch timer and cancels cleanly on hostDisconnected', () => {
    vi.useFakeTimers();
    const prefetched: AppRouteId[] = [];
    const loader: LazyRouteAndDialogLoader = {
      isRouteLoaded: (r) => r === 'home',
      loadRoute: async () => {},
      prefetchRoute: (r) => prefetched.push(r),
      isDialogLoaded: () => false,
      loadDialog: async () => {},
    };

    const host = createFakeHost();
    const ctrl = new LazyViewController(host, loader);
    ctrl.hostConnected();
    ctrl.scheduleIdlePrefetch('home');
    expect(prefetched).toEqual([]);

    vi.advanceTimersByTime(1500);
    expect(prefetched).toHaveLength(11);
    expect(prefetched).not.toContain('home');

    // Disconnecting before timer fires prevents prefetching and allows rescheduling on reconnect
    const prefetched2: AppRouteId[] = [];
    const ctrl2 = new LazyViewController(createFakeHost(), {
      ...loader,
      prefetchRoute: (r) => prefetched2.push(r),
    });
    ctrl2.hostConnected();
    ctrl2.scheduleIdlePrefetch('home');
    ctrl2.hostDisconnected();
    vi.advanceTimersByTime(2000);
    expect(prefetched2).toEqual([]);

    ctrl2.hostConnected();
    ctrl2.scheduleIdlePrefetch('home');
    vi.advanceTimersByTime(1500);
    expect(prefetched2).toHaveLength(11);

    vi.useRealTimers();
  });

  it('cancels pending requestIdleCallback on hostDisconnected and reschedules on reconnect', () => {
    const callbacks = new Map<number, () => void>();
    const canceled: number[] = [];
    let nextId = 1;
    vi.stubGlobal('window', {
      requestIdleCallback: (cb: () => void) => {
        const id = nextId++;
        callbacks.set(id, cb);
        return id;
      },
      cancelIdleCallback: (id: number) => {
        canceled.push(id);
        callbacks.delete(id);
      },
    });

    const prefetched: AppRouteId[] = [];
    const ctrl = new LazyViewController(createFakeHost(), {
      isRouteLoaded: (r) => r === 'home',
      loadRoute: async () => {},
      prefetchRoute: (r) => prefetched.push(r),
      isDialogLoaded: () => false,
      loadDialog: async () => {},
    });
    ctrl.hostConnected();
    ctrl.scheduleIdlePrefetch('home');
    expect(callbacks.size).toBe(1);

    ctrl.hostDisconnected();
    expect(canceled).toEqual([1]);
    expect(callbacks.size).toBe(0);
    expect(prefetched).toEqual([]);

    ctrl.hostConnected();
    ctrl.scheduleIdlePrefetch('home');
    expect(callbacks.size).toBe(1);
    callbacks.get(2)?.();
    expect(prefetched).toHaveLength(11);
  });

  it('tracks dialog loading busy state for syncPendingDialogs and ensureDialogLoaded', async () => {
    const loadedDialogs = new Set<AppDialogId>();
    let resolveFind!: () => void;
    let resolveEnter!: () => void;
    const loader: LazyRouteAndDialogLoader = {
      isRouteLoaded: () => true,
      loadRoute: async () => {},
      prefetchRoute: () => {},
      isDialogLoaded: (id) => loadedDialogs.has(id),
      loadDialog: (id) =>
        new Promise<void>((resolve) => {
          if (id === 'find-transactions') {
            resolveFind = () => {
              loadedDialogs.add(id);
              resolve();
            };
          } else {
            resolveEnter = () => {
              loadedDialogs.add(id);
              resolve();
            };
          }
        }),
    };

    const host = createFakeHost();
    const ctrl = new LazyViewController(host, loader);
    ctrl.hostConnected();

    ctrl.syncPendingDialogs(['find-transactions']);
    expect(ctrl.hasLoadingDialog).toBe(true);
    expect(host.updateCount).toBe(0);

    resolveFind();
    await Promise.resolve();
    await Promise.resolve();
    expect(ctrl.hasLoadingDialog).toBe(false);
    expect(ctrl.isDialogLoaded('find-transactions')).toBe(true);
    expect(host.updateCount).toBe(1);

    const enterPromise = ctrl.ensureDialogLoaded('enter-schedule');
    expect(ctrl.hasLoadingDialog).toBe(true);
    expect(host.updateCount).toBe(2);
    resolveEnter();
    await enterPromise;
    expect(ctrl.hasLoadingDialog).toBe(false);
    expect(ctrl.isDialogLoaded('enter-schedule')).toBe(true);
    expect(host.updateCount).toBe(3);
  });

  it('does not infinitely retry failed syncPendingDialogs and retries cleanly after request clears', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const loadedDialogs = new Set<AppDialogId>();
    let attempts = 0;
    const loadDialog = vi.fn(async (id: AppDialogId) => {
      attempts += 1;
      if (attempts === 1) {
        throw new Error('network failed');
      }
      loadedDialogs.add(id);
    });
    const onDialogLoadError = vi.fn();

    const host = createFakeHost();
    const ctrl = new LazyViewController(
      host,
      {
        isRouteLoaded: () => true,
        loadRoute: async () => {},
        prefetchRoute: () => {},
        isDialogLoaded: (id) => loadedDialogs.has(id),
        loadDialog,
      },
      { onDialogLoadError },
    );
    ctrl.hostConnected();

    ctrl.syncPendingDialogs(['quick-switcher']);
    expect(ctrl.hasLoadingDialog).toBe(true);
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(ctrl.hasLoadingDialog).toBe(false);
    expect(ctrl.isDialogLoaded('quick-switcher')).toBe(false);
    expect(loadDialog).toHaveBeenCalledTimes(1);
    expect(onDialogLoadError).toHaveBeenCalledTimes(1);
    expect(onDialogLoadError).toHaveBeenCalledWith('quick-switcher', expect.any(Error));
    expect(host.updateCount).toBe(1);

    // Re-syncing while the dialog remains requested must NOT re-trigger loadDialog
    ctrl.syncPendingDialogs(['quick-switcher']);
    ctrl.syncPendingDialogs(['quick-switcher']);
    expect(ctrl.hasLoadingDialog).toBe(false);
    expect(loadDialog).toHaveBeenCalledTimes(1);

    // Once cleared from activeDialogs, a subsequent open retries cleanly
    ctrl.syncPendingDialogs([]);
    ctrl.syncPendingDialogs(['quick-switcher']);
    expect(ctrl.hasLoadingDialog).toBe(true);
    await Promise.resolve();
    await Promise.resolve();

    expect(ctrl.hasLoadingDialog).toBe(false);
    expect(ctrl.isDialogLoaded('quick-switcher')).toBe(true);
    expect(loadDialog).toHaveBeenCalledTimes(2);
  });

  it('tracks LazyDialogController loading state, no-op when loaded, and resets on error', async () => {
    const loaded = new Set<AppDialogId>();
    let resolveLoad!: () => void;
    let shouldFail = false;
    const loader: LazyDialogLoader = {
      isDialogLoaded: (id) => loaded.has(id),
      loadDialog: vi.fn(
        (id) =>
          new Promise<void>((resolve, reject) => {
            if (shouldFail) {
              reject(new Error('chunk failed'));
              return;
            }
            resolveLoad = () => {
              loaded.add(id);
              resolve();
            };
          }),
      ),
    };

    const host = createFakeHost();
    const ctrl = new LazyDialogController(host, 'finnhub-settings', loader);
    ctrl.hostConnected();

    expect(ctrl.isLoaded).toBe(false);
    expect(ctrl.isLoading).toBe(false);

    shouldFail = true;
    await expect(ctrl.ensureLoaded()).rejects.toThrow('chunk failed');
    expect(ctrl.isLoading).toBe(false);
    expect(ctrl.isLoaded).toBe(false);
    expect(host.updateCount).toBe(2);

    shouldFail = false;
    const pending = ctrl.ensureLoaded();
    expect(ctrl.isLoading).toBe(true);
    expect(host.updateCount).toBe(3);
    resolveLoad();
    await pending;

    expect(ctrl.isLoading).toBe(false);
    expect(ctrl.isLoaded).toBe(true);
    expect(host.updateCount).toBe(4);

    // Already loaded -> synchronous no-op
    await ctrl.ensureLoaded();
    expect(loader.loadDialog).toHaveBeenCalledTimes(2);
    expect(host.updateCount).toBe(4);
  });

  it('retries transient failures with exponential backoff and exposes getState/clear/prefetchIdle', async () => {
    vi.useFakeTimers();
    let attempt = 0;
    const loader = vi.fn(async () => {
      attempt += 1;
      if (attempt < 3) {
        throw new Error(`blip ${attempt}`);
      }
      return {};
    });
    const registry = createLazyModuleRegistry(
      { chunk: loader },
      { retry: { maxRetries: 2, baseDelayMs: 100, backoffFactor: 2 } },
    );

    expect(registry.getState('chunk')).toEqual({ status: 'idle', error: null, attempts: 0 });
    const pending = registry.load('chunk');
    expect(registry.getState('chunk').status).toBe('loading');

    await vi.advanceTimersByTimeAsync(100);
    await vi.advanceTimersByTimeAsync(200);
    await pending;

    expect(attempt).toBe(3);
    expect(registry.isLoaded('chunk')).toBe(true);
    expect(registry.getState('chunk')).toEqual({ status: 'loaded', error: null, attempts: 3 });

    registry.clear('chunk');
    expect(registry.isLoaded('chunk')).toBe(false);
    expect(registry.getState('chunk').status).toBe('idle');

    // Idle prefetch schedules via stagebus prefetchIdle and cancels cleanly
    const cancel = registry.prefetchIdle('chunk', { timeoutMs: 500 });
    cancel();
    await vi.advanceTimersByTimeAsync(600);
    expect(loader).toHaveBeenCalledTimes(3);

    const idleCancel = registry.prefetchIdle('chunk', { timeoutMs: 500 });
    await vi.advanceTimersByTimeAsync(500);
    expect(registry.isLoaded('chunk')).toBe(true);
    expect(loader).toHaveBeenCalledTimes(4);
    idleCancel();
  });

  it('cancels prefetchRouteIdle handles on hostDisconnected and clears failed dialog entries', async () => {
    vi.useFakeTimers();
    const cancelFns = new Map<AppRouteId, ReturnType<typeof vi.fn<() => void>>>();
    const prefetchRouteIdle = vi.fn((route: AppRouteId) => {
      const cancel = vi.fn<() => void>();
      cancelFns.set(route, cancel);
      return cancel;
    });
    const clearDialogLoadEntry = vi.fn();
    const loadDialog = vi.fn(async () => {
      throw new Error('offline');
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const ctrl = new LazyViewController(createFakeHost(), {
      isRouteLoaded: (r) => r === 'home',
      loadRoute: async () => {},
      prefetchRoute: () => {},
      prefetchRouteIdle,
      isDialogLoaded: () => false,
      loadDialog,
      clearDialogLoadEntry,
    });

    ctrl.hostConnected();
    ctrl.scheduleIdlePrefetch('home');
    expect(prefetchRouteIdle).toHaveBeenCalledTimes(11);
    expect(prefetchRouteIdle).not.toHaveBeenCalledWith('home', expect.anything());

    ctrl.syncPendingDialogs(['confirm']);
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    ctrl.syncPendingDialogs([]);
    expect(clearDialogLoadEntry).toHaveBeenCalledWith('confirm');

    ctrl.hostDisconnected();
    for (const cancel of cancelFns.values()) {
      expect(cancel).toHaveBeenCalledTimes(1);
    }
  });
});
