// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Styles for `<te-consistency-check-dialog>`.
 */

import { css } from 'lit';

export const teConsistencyCheckDialogCss = css`
  .summary-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 10px;
    padding: 10px 12px;
    border-radius: var(--_te-radius-sm);
    background: var(--_te-bg-subtle);
    border: 1px solid var(--_te-border);
    font-size: 12px;
  }

  .summary-meta {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
  }

  .summary-counts {
    color: var(--_te-text-muted);
    font-variant-numeric: tabular-nums;
  }

  .filter-strip {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 10px;
  }

  .filter-chip {
    padding: 3px 9px;
    border-radius: 999px;
    border: 1px solid var(--_te-border);
    background: var(--_te-bg-surface);
    color: var(--_te-text-muted);
    font: inherit;
    font-size: 11px;
    font-weight: 600;
    cursor: pointer;
  }

  .filter-chip:hover {
    background: var(--_te-bg-hover);
    color: var(--_te-text);
  }

  .filter-chip[aria-pressed='true'] {
    background: var(--_te-bg-selected);
    border-color: var(--_te-accent);
    color: var(--_te-text);
  }

  .clean-card {
    margin-top: 12px;
    padding: 16px;
    border-radius: var(--_te-radius-md);
    border: 1px solid var(--_te-border);
    background: var(--_te-bg-surface);
  }

  .clean-title {
    margin: 0 0 8px;
    font-size: 13px;
    font-weight: 700;
    color: var(--_te-positive);
  }

  .clean-list {
    margin: 0;
    padding-inline-start: 18px;
    color: var(--_te-text-muted);
    font-size: 12px;
    line-height: 1.6;
  }

  .table-wrap {
    margin-top: 10px;
    max-height: 360px;
    overflow-y: auto;
    border: 1px solid var(--_te-border);
    border-radius: var(--_te-radius-sm);
  }

  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 12px;
  }

  th {
    position: sticky;
    top: 0;
    z-index: 1;
    background: var(--_te-bg-subtle);
  }

  td {
    vertical-align: top;
  }

  .finding-title {
    font-weight: 600;
    color: var(--_te-text);
  }

  .finding-detail {
    margin-top: 2px;
    color: var(--_te-text-muted);
    font-size: 11px;
    line-height: 1.4;
  }

  .action-cell {
    white-space: nowrap;
    text-align: right;
  }

  .action-group {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .nowrap-cell {
    white-space: nowrap;
  }

  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  }
`;
