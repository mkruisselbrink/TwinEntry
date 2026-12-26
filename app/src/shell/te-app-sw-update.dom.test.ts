// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * DOM tests for `<te-app>`'s dismissible Service Worker update & offline preload banner
 * backed by `ShellWindowController` (`stagebus@0d3da16`).
 */

import {
  registerOfflineServiceWorker,
  resetStagedServiceWorkerUpdateForTests,
} from 'stagebus/pwa/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import './te-app.js';
import type { TeApp } from './te-app.js';

describe('<te-app> dismissible SW update and offline preload banner', () => {
  const mounted: HTMLElement[] = [];

  afterEach(() => {
    while (mounted.length > 0) {
      mounted.pop()?.remove();
    }
    resetStagedServiceWorkerUpdateForTests();
    vi.restoreAllMocks();
  });

  async function mountApp(): Promise<TeApp> {
    const el = document.createElement('te-app') as TeApp;
    document.body.appendChild(el);
    mounted.push(el);
    await el.updateComplete;
    return el;
  }

  it('shows dismissible update banner when a waiting SW is published, dismisses it, and re-surfaces on online vite:preloadError', async () => {
    const postMessage = vi.fn();
    await registerOfflineServiceWorker(
      {
        controller: {},
        register: async () => ({
          waiting: { state: 'installed', postMessage },
        }),
        addEventListener: vi.fn(),
      },
      { autoApplyOnBoot: false },
    );

    const app = await mountApp();
    const bannerHost = app.renderRoot.querySelector('te-sw-update-banner');
    await (bannerHost as HTMLElement & { updateComplete?: Promise<boolean> })?.updateComplete;
    const bannerRoot = bannerHost?.shadowRoot;
    expect(bannerRoot?.querySelector('[data-testid="sw-update-banner"]')).not.toBeNull();
    expect(bannerRoot?.querySelector('[data-testid="sw-update-btn"]')).not.toBeNull();

    // Dismiss hides banner while preserving swUpdateReady
    bannerRoot?.querySelector<HTMLButtonElement>('[data-testid="sw-update-dismiss-btn"]')?.click();
    await app.updateComplete;
    await (bannerHost as HTMLElement & { updateComplete?: Promise<boolean> })?.updateComplete;
    expect(bannerRoot?.querySelector('[data-testid="sw-update-banner"]')).toBeNull();

    // Online vite:preloadError re-surfaces the update banner
    window.dispatchEvent(new Event('vite:preloadError'));
    await app.updateComplete;
    await (bannerHost as HTMLElement & { updateComplete?: Promise<boolean> })?.updateComplete;
    expect(bannerRoot?.querySelector('[data-testid="sw-update-banner"]')).not.toBeNull();

    // Clicking Reload to Update posts SKIP_WAITING
    bannerRoot?.querySelector<HTMLButtonElement>('[data-testid="sw-update-btn"]')?.click();
    expect(postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
  });
});
