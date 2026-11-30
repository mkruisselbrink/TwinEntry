// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Shared Service Worker runtime (`@twinentry/pwa/sw`).
 *
 * Imported directly by TypeScript/Vitest (`sw-core.ts`) AND embedded verbatim into
 * the generated `sw.js` bundle by `vite-pwa-plugin.js` so there is zero drift between
 * unit-tested caching/lifecycle logic and the shipped Service Worker.
 */

export function buildCacheName(prefix, versionHash) {
  return `${prefix}${versionHash}`;
}

export function selectObsoleteCaches(existingCacheNames, activeCacheName, prefix) {
  return existingCacheNames.filter((name) => name.startsWith(prefix) && name !== activeCacheName);
}

export async function installPrecache(cacheStorage, cacheName, urls) {
  const cache = await cacheStorage.open(cacheName);
  if (urls.length > 0) {
    await cache.addAll([...urls]);
  }
}

export async function cleanupOldCaches(cacheStorage, activeCacheName, prefix) {
  const keys = await cacheStorage.keys();
  const obsolete = selectObsoleteCaches(keys, activeCacheName, prefix);
  for (const key of obsolete) {
    await cacheStorage.delete(key);
  }
  return obsolete;
}

export function shouldInterceptSameOriginGet(method, requestUrl, selfOrigin, scopeUrl = '') {
  if (String(method).toUpperCase() !== 'GET') return false;
  try {
    const parsed = new URL(requestUrl);
    if (parsed.origin !== selfOrigin) return false;
    if (scopeUrl) {
      const scopeParsed = new URL(scopeUrl);
      if (scopeParsed.origin === selfOrigin) {
        const scopePath = scopeParsed.pathname.endsWith('/')
          ? scopeParsed.pathname
          : `${scopeParsed.pathname}/`;
        if (!parsed.pathname.startsWith(scopePath) && `${parsed.pathname}/` !== scopePath) {
          return false;
        }
      }
    }
    if (
      parsed.pathname.startsWith('/@vite') ||
      parsed.pathname.includes('/@vite/') ||
      parsed.pathname.startsWith('/@fs') ||
      parsed.pathname.includes('/@fs/') ||
      parsed.pathname.startsWith('/node_modules/') ||
      parsed.pathname.includes('/node_modules/') ||
      parsed.searchParams.has('html-proxy')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function handleServiceWorkerFetch(
  request,
  cacheStorage,
  cacheName,
  fetchImpl = fetch,
  indexShellPath = '/index.html',
) {
  const cache = await cacheStorage.open(cacheName);
  const acceptHeader =
    request.headers && typeof request.headers.get === 'function'
      ? request.headers.get('accept') || ''
      : '';
  const isNavigation = request.mode === 'navigate' || acceptHeader.includes('text/html');

  if (isNavigation) {
    try {
      const networkResponse = await fetchImpl(request);
      if (networkResponse && networkResponse.ok) {
        await cache.put(indexShellPath, networkResponse.clone());
        return networkResponse;
      }
    } catch {
      // Offline — fall through to cached application shell
    }

    const scopeDirPath = indexShellPath.endsWith('index.html')
      ? indexShellPath.slice(0, -'index.html'.length) || '/'
      : '/';
    const cachedHtml =
      (await cache.match(indexShellPath)) ||
      (await cache.match(scopeDirPath)) ||
      (await cache.match('./index.html')) ||
      (await cache.match('./')) ||
      (await cache.match('/index.html')) ||
      (await cache.match('/')) ||
      (await cache.match(request));

    if (cachedHtml) {
      return cachedHtml;
    }

    return new Response('Offline and application shell not cached.', {
      status: 503,
      statusText: 'Service Unavailable',
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }

  try {
    const networkResponse = await fetchImpl(request);
    if (networkResponse && networkResponse.ok) {
      await cache.put(request, networkResponse.clone());
      return networkResponse;
    }
  } catch {
    // Offline — fall through to cached static asset
  }

  const cachedAsset = await cache.match(request);
  if (cachedAsset) {
    return cachedAsset;
  }

  return new Response('Offline and asset not in cache.', {
    status: 503,
    statusText: 'Service Unavailable',
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
}

export function resolveIndexShellPath(scopeUrl) {
  if (!scopeUrl) return '/index.html';
  try {
    const parsed = new URL(scopeUrl);
    const basePath = parsed.pathname.endsWith('/') ? parsed.pathname : `${parsed.pathname}/`;
    return `${basePath}index.html`;
  } catch {
    return '/index.html';
  }
}

export function attachServiceWorkerListeners(swScope, config) {
  const {
    cachePrefix,
    cacheName,
    precacheUrls,
    fetchImpl = (...args) => swScope.fetch(...args),
  } = config;
  let skipWaitingRequested = false;

  swScope.addEventListener('install', (event) => {
    event.waitUntil(installPrecache(swScope.caches, cacheName, precacheUrls));
  });

  swScope.addEventListener('message', (event) => {
    const data = event && event.data;
    if (data && data.type === 'SKIP_WAITING') {
      skipWaitingRequested = true;
      if (typeof swScope.skipWaiting === 'function') {
        swScope.skipWaiting();
      }
    }
  });

  swScope.addEventListener('activate', (event) => {
    event.waitUntil(
      (async () => {
        await cleanupOldCaches(swScope.caches, cacheName, cachePrefix);
        if (
          skipWaitingRequested &&
          swScope.clients &&
          typeof swScope.clients.claim === 'function'
        ) {
          await swScope.clients.claim();
        }
      })(),
    );
  });

  swScope.addEventListener('fetch', (event) => {
    const request = event.request;
    const selfOrigin = (swScope.location && swScope.location.origin) || '';
    const scopeUrl = (swScope.registration && swScope.registration.scope) || selfOrigin;
    if (!shouldInterceptSameOriginGet(request.method, request.url, selfOrigin, scopeUrl)) {
      return;
    }
    const indexShellPath = resolveIndexShellPath(scopeUrl);
    event.respondWith(
      handleServiceWorkerFetch(request, swScope.caches, cacheName, fetchImpl, indexShellPath),
    );
  });
}
