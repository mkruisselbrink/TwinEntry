// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

export interface ServiceWorkerScopeLike {
  readonly caches: CacheStorage;
  readonly location?: { readonly origin: string };
  readonly registration?: { readonly scope?: string };
  readonly clients?: { claim(): Promise<void> };
  skipWaiting?(): Promise<void> | void;
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
  addEventListener(type: string, listener: (event: unknown) => void): void;
}

export interface ServiceWorkerRuntimeConfig {
  readonly cachePrefix: string;
  readonly cacheName: string;
  readonly precacheUrls: readonly string[];
  readonly fetchImpl?: typeof fetch;
}

export declare function buildCacheName(prefix: string, versionHash: string): string;

export declare function selectObsoleteCaches(
  existingCacheNames: readonly string[],
  activeCacheName: string,
  prefix: string,
): string[];

export declare function installPrecache(
  cacheStorage: Pick<CacheStorage, 'open'>,
  cacheName: string,
  urls: readonly string[],
): Promise<void>;

export declare function cleanupOldCaches(
  cacheStorage: Pick<CacheStorage, 'keys' | 'delete'>,
  activeCacheName: string,
  prefix: string,
): Promise<string[]>;

export declare function shouldInterceptSameOriginGet(
  method: string,
  requestUrl: string,
  selfOrigin: string,
  scopeUrl?: string,
): boolean;

export declare function handleServiceWorkerFetch(
  request: Request,
  cacheStorage: Pick<CacheStorage, 'open'>,
  cacheName: string,
  fetchImpl?: typeof fetch,
  indexShellPath?: string,
): Promise<Response>;

export declare function resolveIndexShellPath(scopeUrl?: string): string;

export declare function attachServiceWorkerListeners(
  swScope: ServiceWorkerScopeLike,
  config: ServiceWorkerRuntimeConfig,
): void;
