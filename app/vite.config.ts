// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { twinEntryPwaPlugin } from '@twinentry/pwa/vite';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [
    twinEntryPwaPlugin({
      cachePrefix: 'te-precache-',
      cacheVersion: 'v1',
      staticPaths: [
        '/index.html',
        '/theme-init.js',
        '/manifest.webmanifest',
        '/icons/icon.svg',
        '/screenshots/01-home-dashboard.png',
        '/screenshots/02-investments-and-reports.png',
      ],
    }),
  ],
  optimizeDeps: {
    entries: ['index.html'],
  },
  server: {
    watch: {
      ignored: ['**/dist/**', '**/test-results/**', '**/playwright-report/**'],
    },
  },
  worker: {
    format: 'es',
  },
  test: {
    name: 'twin-entry-web',
    include: ['src/**/*.test.ts', 'tests/integration/**/*.test.ts'],
    environment: 'node',
  },
});
