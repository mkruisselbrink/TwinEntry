// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure Service Worker caching & lifecycle core (`@twinentry/pwa/sw`).
 *
 * Re-exports the single-source `sw-runtime.js` primitives embedded directly into `sw.js`
 * by `@twinentry/pwa/vite`.
 */

export {
  attachServiceWorkerListeners,
  buildCacheName,
  cleanupOldCaches,
  handleServiceWorkerFetch,
  installPrecache,
  resolveIndexShellPath,
  selectObsoleteCaches,
  shouldInterceptSameOriginGet,
  type ServiceWorkerRuntimeConfig,
  type ServiceWorkerScopeLike,
} from './sw-runtime.js';
