// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Shadow-DOM stylesheet for `<te-budget-allocation-editor>`.
 */

import { css } from 'lit';

/** Stylesheet for `<te-budget-allocation-editor>`. */
export const teBudgetAllocationEditorCss = css`
  :host {
    display: block;
  }

  .panel {
    background: var(--_te-bg-surface);
    border: 1px solid var(--_te-border);
    border-radius: var(--_te-radius-md);
    padding: 16px 18px;
    display: flex;
    flex-direction: column;
    gap: 14px;
    font-size: 12px;
  }

  .head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    border-bottom: 1px solid var(--_te-border);
    padding-bottom: 10px;
  }

  .title {
    font-size: 15px;
    font-weight: 700;
    margin: 0;
  }

  .sub {
    color: var(--_te-text-muted);
    font-size: 11px;
    margin-top: 2px;
  }

  .annual-pill {
    text-align: right;
    white-space: nowrap;
  }

  .annual-lbl {
    font-size: 10px;
    text-transform: uppercase;
    font-weight: 600;
    color: var(--_te-text-muted);
  }

  .annual-val {
    font-size: 16px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .mode-row {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .check-row {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 8px 10px;
    border-radius: var(--_te-radius-sm);
    background: var(--_te-bg-subtle);
  }

  .check-row input {
    margin-top: 2px;
  }

  .check-hint {
    color: var(--_te-text-muted);
    font-size: 11px;
    margin-top: 2px;
  }

  .single-field {
    display: flex;
    flex-direction: column;
    gap: 5px;
    max-width: 260px;
  }

  .single-field label {
    font-weight: 600;
    color: var(--_te-text-muted);
  }

  .derived {
    color: var(--_te-text-muted);
    font-size: 11px;
    font-variant-numeric: tabular-nums;
  }

  .month-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(128px, 1fr));
    gap: 8px;
  }

  .month-cell {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .month-cell label {
    font-size: 11px;
    font-weight: 600;
    color: var(--_te-text-muted);
  }

  .grid-tools {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
  }

  .actions {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding-top: 8px;
    border-top: 1px solid var(--_te-border);
  }

  .empty {
    padding: 28px 18px;
    text-align: center;
    color: var(--_te-text-muted);
    background: var(--_te-bg-surface);
    border: 1px solid var(--_te-border);
    border-radius: var(--_te-radius-md);
    font-size: 12px;
  }

  .mode-label {
    margin-bottom: 6px;
    font-weight: 600;
  }

  .error-text {
    color: var(--_te-negative);
    font-size: 12px;
    font-weight: 600;
  }
`;
