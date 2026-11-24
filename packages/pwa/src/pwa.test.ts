// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { registerOfflineServiceWorker } from './register-sw.js';
import {
  buildCacheName,
  selectObsoleteCaches,
  shouldInterceptSameOriginGet,
} from './sw-core.js';
import { computeShortHash } from './vite-pwa-plugin.js';

describe('@twinentry/pwa Service Worker precache & routing', () => {
  it('selects obsolete caches with matching prefix and ignores Vite dev internals', () => {
    const active = buildCacheName('te-precache-v1-', computeShortHash(['a.js', 'b.css']));
    const obsolete = selectObsoleteCaches(
      ['te-precache-v1-old123', active, 'unrelated-cache'],
      active,
      'te-precache-'
    );
    expect(obsolete).toEqual(['te-precache-v1-old123']);

    expect(
      shouldInterceptSameOriginGet('GET', 'https://app.example/assets/main.js', 'https://app.example')
    ).toBe(true);
    expect(
      shouldInterceptSameOriginGet('GET', 'https://app.example/@vite/client', 'https://app.example')
    ).toBe(false);
    expect(
      shouldInterceptSameOriginGet('GET', 'https://api.ecb.europa.eu/rates', 'https://app.example')
    ).toBe(false);
  });

  it('registers the offline service worker gracefully', async () => {
    let registeredUrl = '';
    const ok = await registerOfflineServiceWorker({
      async register(url) {
        registeredUrl = url;
        return {};
      },
    });
    expect(ok).toBe(true);
    expect(registeredUrl).toBe('/sw.js');
    expect(await registerOfflineServiceWorker(undefined)).toBe(false);
  });
});
