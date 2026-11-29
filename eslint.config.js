// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import js from '@eslint/js';
import prettierConfig from 'eslint-config-prettier';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/**
 * Custom lightweight plugin enforcing TwinEntry's AGENTS.md invariants:
 * - Compact GPL-3.0-or-later SPDX header on every source file
 * - Zero `:host-context()` in Shadow DOM styles
 * - Use `todayIsoDate()` instead of `.toISOString().slice(0, 10)`
 */
const twinEntryPlugin = {
  rules: {
    'spdx-header': {
      meta: {
        type: 'layout',
        docs: { description: 'Require compact GPL-3.0-or-later SPDX header.' },
        schema: [],
      },
      create(context) {
        return {
          Program(node) {
            const text = context.sourceCode.getText();
            if (
              !text.startsWith('// Copyright (C) ') ||
              !text.includes('SPDX-License-Identifier: GPL-3.0-or-later')
            ) {
              context.report({
                node,
                loc: { line: 1, column: 0 },
                message:
                  'Source files must start with the 2-line GPL-3.0-or-later SPDX header (see AGENTS.md).',
              });
            }
          },
        };
      },
    },
    'no-host-context': {
      meta: {
        type: 'problem',
        docs: { description: 'Disallow :host-context() in Shadow DOM CSS templates.' },
        schema: [],
      },
      create(context) {
        return {
          TemplateElement(node) {
            if (node.value.raw.includes(':host-context(')) {
              context.report({
                node,
                message:
                  'Do not use :host-context() in Shadow DOM styles; use light-dark() tokens instead.',
              });
            }
          },
        };
      },
    },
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

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/coverage/**',
      '**/playwright-report/**',
      '**/test-results/**',
      'app/public/**',
      'app/docs/**',
      'docs/tutorials/**',
    ],
  },

  js.configs.recommended,
  ...tseslint.configs.recommended,

  {
    plugins: {
      twinentry: twinEntryPlugin,
    },
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: {
        ...globals.browser,
        ...globals.node,
        ...globals.es2022,
      },
    },
    rules: {
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'no-var': 'error',
      'prefer-const': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
        },
      ],
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-non-null-assertion': 'off',
      'twinentry/no-host-context': 'error',
      'twinentry/no-utc-iso-date-slice': 'error',
    },
  },

  // SPDX header enforcement on project source, test, declaration, and config files
  {
    files: [
      'packages/*/src/**/*.{ts,js}',
      'app/src/**/*.{ts,js}',
      'app/tests/**/*.ts',
      'docs/scripts/**/*.ts',
      'tools/**/*.ts',
      'scripts/**/*.{js,mjs}',
      '**/*.config.{ts,js}',
    ],
    rules: {
      'twinentry/spdx-header': 'error',
    },
  },

  // Strict Package Dependency DAG (AGENTS.md)
  {
    files: ['packages/core/src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['lit', 'lit/*'], message: '@twinentry/core must remain zero-DOM (no lit).' },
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
            { group: ['lit', 'lit/*'], message: '@twinentry/kmy must remain zero-DOM (no lit).' },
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
            { group: ['lit', 'lit/*'], message: '@twinentry/state must remain zero-DOM (no lit).' },
            {
              group: ['@twinentry/kmy', '@twinentry/ui', '@twinentry/charts', '@twinentry/pwa'],
              message: '@twinentry/state may only depend on @twinentry/core.',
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
            { group: ['lit', 'lit/*'], message: '@twinentry/pwa must have zero lit dependencies.' },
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
            {
              group: ['@twinentry/kmy', '@twinentry/state', '@twinentry/charts', '@twinentry/pwa'],
              message: '@twinentry/ui may only depend on lit and @twinentry/core.',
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

  prettierConfig,
);
