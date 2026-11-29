// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Plugin } from 'vite';

export interface TwinEntryPwaPluginOptions {
  readonly cachePrefix: string;
  readonly cacheVersion?: string;
  readonly staticPaths?: readonly string[];
}

export interface AssetDigestEntry {
  readonly name: string;
  readonly content: string | Uint8Array;
}

export declare function computeAssetDigest(entries: readonly AssetDigestEntry[]): string;

export declare function computeShortHash(items: readonly string[]): string;

export declare function buildServiceWorkerScript(
  cachePrefix: string,
  cacheName: string,
  precacheUrls: readonly string[],
): string;

export declare function twinEntryPwaPlugin(options: TwinEntryPwaPluginOptions): Plugin;
