// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { registerOfflineServiceWorker } from './register-sw.js';
import { buildCacheName, selectObsoleteCaches, shouldInterceptSameOriginGet } from './sw-core.js';
import {
  buildServiceWorkerScript,
  computeAssetDigest,
  computeShortHash,
} from './vite-pwa-plugin.js';

function createMemoryCacheStorage() {
  const stores = new Map<string, Map<string, Response>>();
  const keyOf = (req: RequestInfo | URL): string => {
    if (typeof req === 'string') return req;
    if (req instanceof URL) return req.toString();
    return req.url;
  };
  return {
    stores,
    async open(name: string) {
      let map = stores.get(name);
      if (!map) {
        map = new Map();
        stores.set(name, map);
      }
      const store = map;
      return {
        async addAll(urls: string[]) {
          for (const u of urls) {
            store.set(u, new Response(`precached:${u}`, { status: 200 }));
          }
        },
        async put(req: RequestInfo | URL, res: Response) {
          store.set(keyOf(req), res);
        },
        async match(req: RequestInfo | URL) {
          const k = keyOf(req);
          const hit = store.get(k);
          if (hit) return hit.clone();
          try {
            const parsed = new URL(k, 'https://app.example');
            const byPath = store.get(parsed.pathname);
            return byPath ? byPath.clone() : undefined;
          } catch {
            return undefined;
          }
        },
      } as unknown as Cache;
    },
    async keys() {
      return Array.from(stores.keys());
    },
    async delete(name: string) {
      return stores.delete(name);
    },
  };
}

describe('@twinentry/pwa Service Worker runtime, content digest & update lifecycle', () => {
  it('computes content-sensitive SHA-256 digests so unhashed file edits invalidate precache', () => {
    const d1 = computeAssetDigest([
      { name: 'index.html', content: '<html>v1</html>' },
      { name: 'manifest.webmanifest', content: '{"name":"TwinEntry"}' },
    ]);
    const d2 = computeAssetDigest([
      { name: 'index.html', content: '<html>v2-updated</html>' },
      { name: 'manifest.webmanifest', content: '{"name":"TwinEntry"}' },
    ]);
    expect(d1).not.toBe(d2);

    const active = buildCacheName('te-precache-v1-', computeShortHash(['a.js', 'b.css']));
    const obsolete = selectObsoleteCaches(
      ['te-precache-v1-old123', active, 'unrelated-cache'],
      active,
      'te-precache-',
    );
    expect(obsolete).toEqual(['te-precache-v1-old123']);

    expect(
      shouldInterceptSameOriginGet(
        'GET',
        'https://app.example/assets/main.js',
        'https://app.example',
      ),
    ).toBe(true);
    expect(
      shouldInterceptSameOriginGet(
        'GET',
        'https://app.example/@vite/client',
        'https://app.example',
      ),
    ).toBe(false);
    expect(
      shouldInterceptSameOriginGet('GET', 'https://api.ecb.europa.eu/rates', 'https://app.example'),
    ).toBe(false);
  });

  it('executes the actual emitted sw.js script: waits until SKIP_WAITING before claiming clients & serves offline shell', async () => {
    const cacheStorage = createMemoryCacheStorage();
    await cacheStorage.open('te-precache-v1-stale');

    const listeners = new Map<string, (event: unknown) => void>();
    let skipWaitingCount = 0;
    let claimCount = 0;
    let networkOnline = true;

    const swSelf = {
      caches: cacheStorage,
      location: { origin: 'https://app.example' },
      registration: { scope: 'https://app.example/' },
      clients: {
        async claim() {
          claimCount += 1;
        },
      },
      skipWaiting() {
        skipWaitingCount += 1;
      },
      async fetch(req: Request) {
        if (!networkOnline) {
          throw new Error('Offline');
        }
        return new Response(`live:${req.url}`, { status: 200 });
      },
      addEventListener(type: string, cb: (event: unknown) => void) {
        listeners.set(type, cb);
      },
    };

    const script = buildServiceWorkerScript('te-precache-', 'te-precache-v1-current', [
      '/index.html',
      '/assets/app.js',
    ]);
    const runGeneratedSw = new Function('self', script);
    runGeneratedSw(swSelf);

    // 1. Install precaches URLs WITHOUT calling skipWaiting() automatically
    let installPromise = Promise.resolve();
    listeners.get('install')!({
      waitUntil(p: Promise<void>) {
        installPromise = p;
      },
    });
    await installPromise;
    expect(skipWaitingCount).toBe(0);
    expect(cacheStorage.stores.has('te-precache-v1-current')).toBe(true);

    // 2. Posting { type: 'SKIP_WAITING' } triggers skipWaiting() and subsequent activate claims clients + purges stale cache
    listeners.get('message')!({ data: { type: 'SKIP_WAITING' } });
    expect(skipWaitingCount).toBe(1);

    let activatePromise = Promise.resolve();
    listeners.get('activate')!({
      waitUntil(p: Promise<void>) {
        activatePromise = p;
      },
    });
    await activatePromise;
    expect(claimCount).toBe(1);
    expect(cacheStorage.stores.has('te-precache-v1-stale')).toBe(false);

    // 3. Offline navigation falls back cleanly to cached /index.html
    networkOnline = false;
    let fetchResponsePromise!: Promise<Response>;
    const navReq = new Request('https://app.example/?view=ledgers', {
      headers: { accept: 'text/html' },
    });
    listeners.get('fetch')!({
      request: navReq,
      respondWith(p: Promise<Response>) {
        fetchResponsePromise = p;
      },
    });
    const offlineRes = await fetchResponsePromise;
    expect(offlineRes.status).toBe(200);
    expect(await offlineRes.text()).toBe('precached:/index.html');
  });

  it('registers the offline service worker and notifies onUpdateWaiting when an update finishes installing', async () => {
    let registeredUrl = '';
    let updateListener: (() => void) | undefined;
    let stateListener: (() => void) | undefined;
    const waitingWorkers: unknown[] = [];

    const installingWorker = {
      state: 'installing',
      postMessage() {},
      addEventListener(_type: string, cb: () => void) {
        stateListener = cb;
      },
    };

    const ok = await registerOfflineServiceWorker(
      {
        controller: {},
        async register(url) {
          registeredUrl = url;
          return {
            installing: installingWorker,
            addEventListener(_type: string, cb: () => void) {
              updateListener = cb;
            },
          };
        },
      },
      {
        onUpdateWaiting: (sw) => waitingWorkers.push(sw),
      },
    );

    expect(ok).toBe(true);
    expect(registeredUrl).toBe('/sw.js');

    updateListener?.();
    installingWorker.state = 'installed';
    stateListener?.();
    expect(waitingWorkers).toHaveLength(1);
    expect(await registerOfflineServiceWorker(undefined)).toBe(false);
  });
});
