// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    name: '@twinentry/charts',
    include: ['src/**/*.test.ts'],
    environment: 'happy-dom',
  },
});
