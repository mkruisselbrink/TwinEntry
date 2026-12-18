// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { ReactiveController, ReactiveControllerHost } from 'lit';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { VALID_NAV_SECTIONS } from '../state/workspace-state.js';
import { LazyViewController, type LazyRouteAndDialogLoader } from './lazy-view-controller.js';
import {
  ALL_NAV_SECTIONS,
  createLazyModuleRegistry,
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
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('covers all 12 NavSection views plus welcome in ALL_NAV_SECTIONS and route loaders', () => {
    expect(ALL_NAV_SECTIONS).toHaveLength(12);
    expect(new Set(ALL_NAV_SECTIONS)).toEqual(VALID_NAV_SECTIONS);
    expect(isRouteLoaded('welcome')).toBe(false);
    expect(typeof loadRoute).toBe('function');
  });

  it('deduplicates concurrent in-flight loads and returns synchronous isLoaded afterward', async () => {
    let resolveAlpha!: () => void;
    const alphaLoader = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveAlpha = resolve;
        }),
    );
    const registry = createLazyModuleRegistry({
      alpha: alphaLoader,
      beta: () => Promise.resolve(),
    });

    expect(registry.isLoaded('alpha')).toBe(false);

    const p1 = registry.load('alpha');
    const p2 = registry.load('alpha');
    expect(p1).toBe(p2);
    expect(alphaLoader).toHaveBeenCalledTimes(1);
    expect(registry.isLoaded('alpha')).toBe(false);

    resolveAlpha();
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

    // Disconnecting before timer fires prevents prefetching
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

    vi.useRealTimers();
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
});
