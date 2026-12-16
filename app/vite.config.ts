// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import path from 'node:path';
import { twinEntryPwaPlugin } from '@twinentry/pwa/vite';
import { sbusLocalDevPlugin } from 'stagebus/pwa/vite';
import { defineConfig } from 'vitest/config';

function resolveBasePath(rawBase: string | undefined, command: 'build' | 'serve'): string {
  const trimmed = rawBase?.trim();
  if (!trimmed || trimmed === '.' || trimmed === './') {
    return command === 'build' ? './' : '/';
  }
  const withLeading = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return withLeading.endsWith('/') ? withLeading : `${withLeading}/`;
}

export default defineConfig(({ command }) => ({
  base: resolveBasePath(process.env.TE_BASE_PATH, command),
  resolve: {
    dedupe: ['lit'],
  },
  plugins: [
    sbusLocalDevPlugin({
      baseDir: path.resolve(import.meta.dirname, '..'),
    }),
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
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
}));
