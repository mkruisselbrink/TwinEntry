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
  ['app/src/shell/te-app.ts', 845],
  ['app/src/features/schedules/te-schedule-editor-dialog.ts', 650],
  ['app/src/features/schedules/te-enter-schedule-dialog.ts', 645],
  ['app/src/features/ledger/te-transaction-entry-form.ts', 635],
  ['packages/state/src/ledger-session-store.ts', 615],
  ['app/src/features/reports/te-reports-view.ts', 615],
  ['packages/core/src/transaction-filter.ts', 590],
  ['app/src/features/budgets/te-budgets-view.ts', 570],
  ['app/src/shared/te-loan-dialog.ts', 560],
  ['app/src/features/entities/te-account-dialog.ts', 550],
  ['app/src/features/investments/te-investments-view.ts', 545],
  ['packages/core/src/reports.ts', 540],
  ['packages/core/src/budgets.ts', 515],
  ['app/src/features/budgets/te-budget-allocation-editor.ts', 510],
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

const FORBIDDEN_INTERNAL_BARREL_IMPORTS = {
  group: ['./index.js', '../index.js', '**/index.js', './index', '../index', '**/index'],
  message:
    'Internal package modules must import sibling modules directly rather than through index.js.',
};

const APP_FEATURES = [
  'home',
  'ledger',
  'entities',
  'schedules',
  'investments',
  'prices',
  'budgets',
  'reports',
  'statement-import',
  'find-transactions',
  'consistency-check',
];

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
          'stagebus/pwa',
          'stagebus/pwa/*',
          'stagebus/doc-tools',
          'stagebus/doc-tools/*',
          'stagebus/eslint',
        ],
        message: '@twinentry/state must remain zero-DOM (only stagebus/state|utils allowed).',
      },
      {
        group: ['@twinentry/kmy', '@twinentry/ui', '@twinentry/charts'],
        message: '@twinentry/state may only depend on @twinentry/core and stagebus/state|utils.',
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

    ...LEGACY_LARGE_MODULE_RATCHET.map(([file, max]) => ({
      files: [file],
      rules: {
        'max-lines': ['error', { max, skipBlankLines: true, skipComments: true }],
      },
    })),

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

    // Prevent cross-feature imports in app/src/features/<feature>/ (SPEC.md §4.3)
    ...APP_FEATURES.map((feat) => ({
      files: [`app/src/features/${feat}/**/*.ts`],
      rules: {
        'no-restricted-imports': [
          'error',
          {
            patterns: [
              FORBIDDEN_STAGEBUS_AUDIO_IMPORTS,
              ...APP_FEATURES.filter((other) => other !== feat).map((other) => ({
                group: [
                  `../${other}`,
                  `../${other}/**`,
                  `../../${other}/**`,
                  `**/features/${other}/**`,
                ],
                message: `Feature "${feat}" must not import directly from sibling feature "${other}". Move shared code to app/src/shared/ or app/src/state/.`,
              })),
            ],
          },
        ],
      },
    })),
  ],
});
