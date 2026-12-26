// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import js from '@eslint/js';
import prettierConfig from 'eslint-config-prettier';
import globals from 'globals';
import { createSbusEslintConfig } from 'stagebus/eslint';
import tseslint from 'typescript-eslint';

/**
 * TwinEntry-specific ESLint rules supplementing `stagebus/eslint`:
 * - Use `todayIsoDate()` instead of `.toISOString().slice(0, 10)`
 */
const twinEntryPlugin = {
  rules: {
    'no-utc-iso-date-slice': {
      meta: {
        type: 'problem',
        docs: { description: 'Disallow .toISOString().slice(0, 10); use todayIsoDate().' },
        schema: [],
      },
      create(context) {
        return {
          CallExpression(node) {
            if (
              node.callee.type === 'MemberExpression' &&
              node.callee.property.type === 'Identifier' &&
              node.callee.property.name === 'slice' &&
              node.callee.object.type === 'CallExpression' &&
              node.callee.object.callee.type === 'MemberExpression' &&
              node.callee.object.callee.property.type === 'Identifier' &&
              node.callee.object.callee.property.name === 'toISOString'
            ) {
              context.report({
                node,
                message:
                  'Avoid .toISOString().slice(0, 10) (UTC day drift); use todayIsoDate() from @twinentry/core.',
              });
            }
          },
        };
      },
    },
  },
};

const FORBIDDEN_STAGEBUS_AUDIO_IMPORTS = {
  group: [
    'stagebus/contracts',
    'stagebus/dsp',
    'stagebus/acoustics',
    'stagebus/canvas',
    'stagebus/charts',
    'stagebus/audio-ui',
  ],
  message:
    'TwinEntry must only consume domain-agnostic stagebus Generic Web Foundation subpaths (never audio/live-sound subpaths).',
};

const FORBIDDEN_INTERNAL_BARREL_IMPORTS = {
  group: ['./index.js', '../index.js', '**/index.js', './index', '../index', '**/index'],
  message:
    'Internal package modules must import sibling modules directly rather than through index.js.',
};

const PACKAGE_DAG_RULES = [
  {
    pkg: 'core',
    patterns: [
      {
        group: ['lit', 'lit/*'],
        message: '@twinentry/core must remain zero-DOM (no lit).',
      },
      {
        group: ['stagebus', 'stagebus/*'],
        message: '@twinentry/core must remain zero-dependency (no stagebus).',
      },
      {
        group: ['@twinentry/*'],
        message: '@twinentry/core must have zero @twinentry/* dependencies.',
      },
      {
        group: ['**/app/**', '**/docs/**', '**/tools/**', '../../*', '../../**'],
        message:
          'Workspace packages must never import upward from app/, docs/, tools/, or sibling packages via relative paths.',
      },
    ],
  },
  {
    pkg: 'kmy',
    patterns: [
      { group: ['lit', 'lit/*'], message: '@twinentry/kmy must remain zero-DOM (no lit).' },
      {
        group: ['stagebus', 'stagebus/*'],
        message: '@twinentry/kmy may only depend on @twinentry/core.',
      },
      {
        group: ['@twinentry/state', '@twinentry/ui', '@twinentry/charts'],
        message: '@twinentry/kmy may only depend on @twinentry/core.',
      },
      {
        group: ['**/app/**', '**/docs/**', '**/tools/**', '../../*', '../../**'],
        message:
          'Workspace packages must never import upward from app/, docs/, tools/, or sibling packages via relative paths.',
      },
    ],
  },
  {
    pkg: 'state',
    patterns: [
      {
        group: [
          'lit',
          'lit/*',
          'stagebus/ui',
          'stagebus/ui/*',
          'stagebus/define',
          'stagebus/define/*',
          'stagebus/session/browser',
          'stagebus/pwa',
          'stagebus/pwa/*',
          'stagebus/doc-tools',
          'stagebus/doc-tools/*',
          'stagebus/eslint',
        ],
        message:
          '@twinentry/state must remain zero-DOM (only stagebus/state|session|utils allowed).',
      },
      {
        group: ['@twinentry/kmy', '@twinentry/ui', '@twinentry/charts'],
        message:
          '@twinentry/state may only depend on @twinentry/core and stagebus/state|session|utils.',
      },
      {
        group: ['**/app/**', '**/docs/**', '**/tools/**', '../../*', '../../**'],
        message:
          'Workspace packages must never import upward from app/, docs/, tools/, or sibling packages via relative paths.',
      },
    ],
  },
  {
    pkg: 'ui',
    patterns: [
      {
        group: [
          'stagebus/state',
          'stagebus/pwa',
          'stagebus/pwa/*',
          'stagebus/doc-tools',
          'stagebus/doc-tools/*',
          'stagebus/eslint',
        ],
        message: '@twinentry/ui may only depend on lit, @twinentry/core, and stagebus/ui|utils.',
      },
      {
        group: ['@twinentry/kmy', '@twinentry/state', '@twinentry/charts'],
        message: '@twinentry/ui may only depend on lit, @twinentry/core, and stagebus/ui|utils.',
      },
      {
        group: ['**/app/**', '**/docs/**', '**/tools/**', '../../*', '../../**'],
        message:
          'Workspace packages must never import upward from app/, docs/, tools/, or sibling packages via relative paths.',
      },
    ],
  },
  {
    pkg: 'charts',
    patterns: [
      {
        group: ['stagebus', 'stagebus/*'],
        message: '@twinentry/charts may only depend on lit, @twinentry/core, and @twinentry/ui.',
      },
      {
        group: ['@twinentry/kmy', '@twinentry/state'],
        message: '@twinentry/charts may only depend on lit, @twinentry/core, and @twinentry/ui.',
      },
      {
        group: ['**/app/**', '**/docs/**', '**/tools/**', '../../*', '../../**'],
        message:
          'Workspace packages must never import upward from app/, docs/, tools/, or sibling packages via relative paths.',
      },
    ],
  },
];

export default createSbusEslintConfig({
  js,
  tseslint,
  globals,
  prettierConfig,
  extraIgnores: ['app/public/**', 'app/docs/**', 'docs/tutorials/**'],
  spdxLicense: 'GPL-3.0-or-later',
  spdxFiles: [
    'packages/*/src/**/*.{ts,js}',
    'app/src/**/*.{ts,js}',
    'app/tests/**/*.ts',
    'docs/scripts/**/*.ts',
    'tools/**/*.ts',
    'scripts/**/*.{js,mjs}',
    '**/*.config.{ts,js}',
  ],
  docCommentFiles: ['packages/*/src/**/*.ts', 'app/src/**/*.ts'],
  docCommentIgnores: ['**/*.test.ts', '**/*.d.ts', '**/index.ts'],
  docCommentScope: 'exported-classes',
  maxLines: {
    files: ['packages/*/src/**/*.{ts,js}', 'app/src/**/*.{ts,js}'],
    ignores: ['**/*.test.ts', '**/*.d.ts', 'packages/kmy/src/fixtures/**'],
  },
  boundaries: [
    {
      from: ['app/src/features'],
      isolateSiblings: { root: 'app/src/features' },
    },
  ],
  bannedFilenamePatterns: true,
  disallowDynamicImports: {
    files: ['app/src/**/*.ts'],
    allowFiles: ['app/src/routing/routes.ts', 'app/src/shell/file-persistence-controller.ts'],
  },
  noDomGlobals: {
    files: ['packages/core/src/**/*.ts', 'packages/kmy/src/**/*.ts', 'packages/state/src/**/*.ts'],
    ignores: ['**/*.test.ts', '**/*.d.ts'],
  },
  pureElementFiles: {
    files: ['packages/ui/src/**/*.ts', 'packages/charts/src/**/*.ts'],
    ignores: ['**/define/*.ts', '**/*.test.ts', '**/*.d.ts'],
  },
  extraConfigs: [
    {
      plugins: {
        twinentry: twinEntryPlugin,
      },
      rules: {
        'twinentry/no-utc-iso-date-slice': 'error',
        'no-restricted-imports': ['error', { patterns: [FORBIDDEN_STAGEBUS_AUDIO_IMPORTS] }],
      },
    },

    // Strict Package Dependency DAG & No Internal Barrel Imports (AGENTS.md)
    ...PACKAGE_DAG_RULES.flatMap(({ pkg, patterns }) => [
      {
        files: [`packages/${pkg}/src/**/*.ts`],
        rules: {
          'no-restricted-imports': [
            'error',
            { patterns: [FORBIDDEN_STAGEBUS_AUDIO_IMPORTS, ...patterns] },
          ],
        },
      },
      {
        files: [`packages/${pkg}/src/**/*.ts`],
        ignores: ['**/*.test.ts', '**/*.d.ts'],
        rules: {
          'no-restricted-imports': [
            'error',
            {
              patterns: [
                FORBIDDEN_STAGEBUS_AUDIO_IMPORTS,
                ...patterns,
                FORBIDDEN_INTERNAL_BARREL_IMPORTS,
              ],
            },
          ],
        },
      },
    ]),
  ],
});
