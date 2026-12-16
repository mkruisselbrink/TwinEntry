// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import js from '@eslint/js';
import prettierConfig from 'eslint-config-prettier';
import globals from 'globals';
import { createSbusEslintConfig } from 'stagebus/eslint';
import tseslint from 'typescript-eslint';

/**
 * Shrink-only ceiling for pre-existing source modules above the 500-line cap (excluding blank
 * lines and comments). New files must stay <= 500 lines; when modifying a ratcheted file for a
 * new feature, extract a `.css.ts` or sub-domain module rather than raising its ceiling.
 */
const LEGACY_LARGE_MODULE_RATCHET = [
  ['app/src/te-app.ts', 845],
  ['app/src/views/schedules/te-schedule-editor-dialog.ts', 650],
  ['app/src/views/schedules/te-enter-schedule-dialog.ts', 645],
  ['app/src/views/ledger/te-transaction-entry-form.ts', 635],
  ['packages/state/src/ledger-session-store.ts', 615],
  ['app/src/views/reports-view.ts', 615],
  ['packages/core/src/transaction-filter.ts', 590],
  ['app/src/views/budgets-view.ts', 570],
  ['app/src/views/schedules/te-loan-dialog.ts', 560],
  ['app/src/views/entities/te-account-dialog.ts', 550],
  ['app/src/views/investments-view.ts', 545],
  ['packages/core/src/reports.ts', 540],
  ['packages/core/src/budgets.ts', 515],
  ['app/src/views/budgets/te-budget-allocation-editor.ts', 510],
];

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

    // Module size cap (AGENTS.md): <= 500 non-blank, non-comment lines on source modules
    {
      files: ['packages/*/src/**/*.{ts,js}', 'app/src/**/*.{ts,js}'],
      ignores: ['**/*.test.ts', '**/*.d.ts', 'packages/kmy/src/fixtures/**'],
      rules: {
        'max-lines': ['error', { max: 500, skipBlankLines: true, skipComments: true }],
      },
    },
    ...LEGACY_LARGE_MODULE_RATCHET.map(([file, max]) => ({
      files: [file],
      rules: {
        'max-lines': ['error', { max, skipBlankLines: true, skipComments: true }],
      },
    })),

    // Strict Package Dependency DAG (AGENTS.md)
    {
      files: ['packages/core/src/**/*.ts'],
      rules: {
        'no-restricted-imports': [
          'error',
          {
            patterns: [
              FORBIDDEN_STAGEBUS_AUDIO_IMPORTS,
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
        ],
      },
    },
    {
      files: ['packages/kmy/src/**/*.ts'],
      rules: {
        'no-restricted-imports': [
          'error',
          {
            patterns: [
              FORBIDDEN_STAGEBUS_AUDIO_IMPORTS,
              { group: ['lit', 'lit/*'], message: '@twinentry/kmy must remain zero-DOM (no lit).' },
              {
                group: ['stagebus', 'stagebus/*'],
                message: '@twinentry/kmy may only depend on @twinentry/core.',
              },
              {
                group: ['@twinentry/state', '@twinentry/ui', '@twinentry/charts', '@twinentry/pwa'],
                message: '@twinentry/kmy may only depend on @twinentry/core.',
              },
              {
                group: ['**/app/**', '**/docs/**', '**/tools/**', '../../*', '../../**'],
                message:
                  'Workspace packages must never import upward from app/, docs/, tools/, or sibling packages via relative paths.',
              },
            ],
          },
        ],
      },
    },
    {
      files: ['packages/state/src/**/*.ts'],
      rules: {
        'no-restricted-imports': [
          'error',
          {
            patterns: [
              FORBIDDEN_STAGEBUS_AUDIO_IMPORTS,
              {
                group: [
                  'lit',
                  'lit/*',
                  'stagebus/ui',
                  'stagebus/doc-tools',
                  'stagebus/doc-tools/*',
                ],
                message: '@twinentry/state must remain zero-DOM (no lit or UI imports).',
              },
              {
                group: ['@twinentry/kmy', '@twinentry/ui', '@twinentry/charts', '@twinentry/pwa'],
                message:
                  '@twinentry/state may only depend on @twinentry/core and stagebus/state|utils.',
              },
              {
                group: ['**/app/**', '**/docs/**', '**/tools/**', '../../*', '../../**'],
                message:
                  'Workspace packages must never import upward from app/, docs/, tools/, or sibling packages via relative paths.',
              },
            ],
          },
        ],
      },
    },
    {
      files: ['packages/pwa/src/**/*.{ts,js}'],
      rules: {
        'no-restricted-imports': [
          'error',
          {
            patterns: [
              FORBIDDEN_STAGEBUS_AUDIO_IMPORTS,
              {
                group: ['lit', 'lit/*'],
                message: '@twinentry/pwa must have zero lit dependencies.',
              },
              {
                group: ['@twinentry/*'],
                message: '@twinentry/pwa must have zero @twinentry/* dependencies.',
              },
              {
                group: ['**/app/**', '**/docs/**', '**/tools/**', '../../*', '../../**'],
                message:
                  'Workspace packages must never import upward from app/, docs/, tools/, or sibling packages via relative paths.',
              },
            ],
          },
        ],
      },
    },
    {
      files: ['packages/ui/src/**/*.ts'],
      rules: {
        'no-restricted-imports': [
          'error',
          {
            patterns: [
              FORBIDDEN_STAGEBUS_AUDIO_IMPORTS,
              {
                group: [
                  '@twinentry/kmy',
                  '@twinentry/state',
                  '@twinentry/charts',
                  '@twinentry/pwa',
                ],
                message:
                  '@twinentry/ui may only depend on lit, @twinentry/core, and stagebus/ui|utils.',
              },
              {
                group: ['**/app/**', '**/docs/**', '**/tools/**', '../../*', '../../**'],
                message:
                  'Workspace packages must never import upward from app/, docs/, tools/, or sibling packages via relative paths.',
              },
            ],
          },
        ],
      },
    },
    {
      files: ['packages/charts/src/**/*.ts'],
      rules: {
        'no-restricted-imports': [
          'error',
          {
            patterns: [
              FORBIDDEN_STAGEBUS_AUDIO_IMPORTS,
              {
                group: ['@twinentry/kmy', '@twinentry/state', '@twinentry/pwa'],
                message:
                  '@twinentry/charts may only depend on lit, @twinentry/core, and @twinentry/ui.',
              },
              {
                group: ['**/app/**', '**/docs/**', '**/tools/**', '../../*', '../../**'],
                message:
                  'Workspace packages must never import upward from app/, docs/, tools/, or sibling packages via relative paths.',
              },
            ],
          },
        ],
      },
    },
  ],
});
