// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/** Shared Shadow-DOM `light-dark()` design tokens, utility classes, buttons, and badges. */

import { css } from 'lit';

/**
 * Shared Shadow-DOM design tokens using private `--_te-*` aliases backed by `light-dark()`
 * so consumer `--te-*` overrides inherit across shadow roots without `:host` seeding or
 * `:host-context()`.
 */
export const teTokensCss = css`
  :host {
    --_te-bg-app: var(--te-bg-app, light-dark(#f8fafc, #0b1120));
    --_te-bg-surface: var(--te-bg-surface, light-dark(#ffffff, #0f172a));
    --_te-bg-subtle: var(--te-bg-subtle, light-dark(#f1f5f9, #162033));
    --_te-bg-hover: var(--te-bg-hover, light-dark(#e2e8f0, #1e293b));
    --_te-bg-selected: var(--te-bg-selected, light-dark(#dbeafe, #1e3a5f));
    --_te-border: var(--te-border, light-dark(#cbd5e1, #263449));
    --_te-border-strong: var(--te-border-strong, light-dark(#94a3b8, #3b4f6b));

    --_te-text: var(--te-text, light-dark(#0f172a, #f1f5f9));
    --_te-text-muted: var(--te-text-muted, light-dark(#475569, #94a3b8));
    --_te-text-subtle: var(--te-text-subtle, light-dark(#64748b, #64748b));

    --_te-accent: var(--te-accent, light-dark(#1d4ed8, #60a5fa));
    --_te-accent-strong: var(--te-accent-strong, light-dark(#1e40af, #2563eb));
    --_te-accent-fg: var(--te-accent-fg, #ffffff);

    --_te-positive: var(--te-positive, light-dark(#047857, #34d399));
    --_te-positive-bg: var(--te-positive-bg, light-dark(#ecfdf5, #063327));
    --_te-negative: var(--te-negative, light-dark(#b91c1c, #f87171));
    --_te-negative-bg: var(--te-negative-bg, light-dark(#fef2f2, #3b1219));
    --_te-warning: var(--te-warning, light-dark(#b45309, #fbbf24));
    --_te-warning-bg: var(--te-warning-bg, light-dark(#fffbeb, #3b2608));

    --_te-radius-sm: 4px;
    --_te-radius-md: 6px;
    --_te-radius-lg: 8px;

    color: var(--_te-text);
    box-sizing: border-box;
  }

  @media print {
    :host {
      color-scheme: light !important;
    }
  }

  *,
  *::before,
  *::after {
    box-sizing: border-box;
  }

  /* Native form controls do not inherit font from the host by default */
  button,
  input,
  select,
  textarea {
    font: inherit;
    color: inherit;
  }

  .te-num {
    font-variant-numeric: tabular-nums;
    text-align: right;
    white-space: nowrap;
  }

  .te-pos {
    color: var(--_te-positive);
  }

  .te-neg {
    color: var(--_te-negative);
  }

  .te-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    min-height: 28px;
    padding: 4px 10px;
    border-radius: var(--_te-radius-sm);
    border: 1px solid var(--_te-border-strong);
    background: var(--_te-bg-surface);
    color: var(--_te-text);
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    white-space: nowrap;
  }

  .te-btn:hover:not(:disabled) {
    background: var(--_te-bg-hover);
  }

  .te-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .te-btn-primary {
    background: var(--_te-accent-strong);
    border-color: var(--_te-accent-strong);
    color: var(--_te-accent-fg);
  }

  .te-btn-primary:hover:not(:disabled) {
    filter: brightness(1.08);
    background: var(--_te-accent-strong);
  }

  .te-btn-danger {
    color: var(--_te-negative);
    border-color: var(--_te-negative);
  }

  .te-btn-sm {
    min-height: 23px;
    padding: 2px 7px;
    font-size: 11px;
  }

  .te-input,
  .te-select {
    min-height: 28px;
    padding: 3px 8px;
    border-radius: var(--_te-radius-sm);
    border: 1px solid var(--_te-border-strong);
    background-color: var(--_te-bg-surface);
    color: var(--_te-text);
    font-size: 12px;
  }

  .te-select {
    appearance: none;
    padding-inline-end: 26px;
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 12 12' fill='none' stroke='%2364748b' stroke-width='1.75' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m3 4.5 3 3 3-3'/%3E%3C/svg%3E");
    background-repeat: no-repeat;
    background-position: right 8px center;
    background-size: 12px 12px;
    text-overflow: ellipsis;
    cursor: pointer;
  }

  .te-input:disabled,
  .te-select:disabled {
    opacity: 0.55;
    cursor: not-allowed;
    background-color: var(--_te-bg-subtle);
  }

  .te-input:focus-visible,
  .te-select:focus-visible,
  .te-btn:focus-visible {
    outline: 2px solid var(--_te-accent);
    outline-offset: 1px;
  }

  .te-badge {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 1px 6px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 600;
    white-space: nowrap;
    background: var(--_te-bg-subtle);
    color: var(--_te-text-muted);
    border: 1px solid var(--_te-border);
  }

  .te-badge-warn {
    background: var(--_te-warning-bg);
    color: var(--_te-warning);
    border-color: var(--_te-warning);
  }

  .te-badge-danger {
    background: var(--_te-negative-bg);
    color: var(--_te-negative);
    border-color: var(--_te-negative);
  }

  .te-badge-ok {
    background: var(--_te-positive-bg);
    color: var(--_te-positive);
    border-color: var(--_te-positive);
  }

  .te-badge-info {
    background: var(--_te-bg-selected);
    color: var(--_te-accent);
    border-color: var(--_te-accent);
  }

  .te-status-dot {
    display: inline-block;
    width: 7px;
    height: 7px;
    border-radius: 999px;
    vertical-align: middle;
    flex-shrink: 0;
  }

  .te-status-dot-warn {
    background: var(--_te-warning);
  }

  .te-status-dot-info {
    background: var(--_te-accent);
  }
`;
