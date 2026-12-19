// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { createSbusVitestProjects } from 'stagebus/vitest';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      'packages/core',
      'packages/kmy',
      'packages/state',
      ...createSbusVitestProjects({
        root: './packages/ui',
        namePrefix: '@twinentry/ui',
        domIncludes: ['src/**/*.dom.test.ts', 'src/pure-barrels.test.ts'],
        nodeIncludes: ['src/**/*.test.ts'],
      }),
      ...createSbusVitestProjects({
        root: './packages/charts',
        namePrefix: '@twinentry/charts',
        domIncludes: ['src/**/*.dom.test.ts', 'src/pure-barrels.test.ts'],
        nodeIncludes: ['src/**/*.test.ts'],
      }),
      ...createSbusVitestProjects({
        root: './app',
        namePrefix: 'twin-entry-web',
        domIncludes: ['src/**/*.dom.test.ts', 'src/routing/routes.test.ts'],
        nodeIncludes: ['src/**/*.test.ts'],
      }),
      'docs',
    ],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html', 'json', 'json-summary', 'lcov'],
      reportsDirectory: './coverage/unit',
      include: ['packages/*/src/**/*.ts', 'app/src/**/*.ts'],
      exclude: ['**/*.test.ts', '**/*.d.ts', '**/index.ts', '**/main.ts', '**/vite-env.d.ts'],
    },
  },
});
