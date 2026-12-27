// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/** Shadow DOM stylesheet for `<te-ledger-bulk-bar>`. */

import { css } from 'lit';

export const teLedgerBulkBarCss = css`
  :host {
    display: block;
    flex-shrink: 0;
  }

  .bulk-bar {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 8px 12px;
    background: color-mix(in srgb, var(--_te-bg-selected) 58%, var(--_te-bg-surface));
    border: 1px solid color-mix(in srgb, var(--_te-accent) 45%, var(--_te-border-strong));
    border-radius: var(--_te-radius-md);
    box-shadow: 0 4px 14px rgb(0 0 0 / 0.08);
    font-size: 12px;
  }

  .bulk-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }

  .bulk-count {
    font-variant-numeric: tabular-nums;
  }

  .bulk-sep {
    width: 1px;
    height: 18px;
    background: var(--_te-border-strong);
    margin: 0 2px;
  }

  .bulk-spacer {
    flex: 1 0 0;
  }

  .bulk-picker-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    padding-top: 6px;
    border-top: 1px solid var(--_te-border);
  }

  .bulk-picker-label {
    font-weight: 600;
    color: var(--_te-text);
    white-space: nowrap;
  }

  .bulk-picker-control {
    min-width: 220px;
    max-width: 340px;
    flex: 1 1 220px;
  }

  .bulk-notice {
    padding: 4px 8px;
    border-radius: var(--_te-radius-sm);
    font-size: 11.5px;
    font-weight: 500;
    background: var(--_te-bg-surface);
    border: 1px solid var(--_te-border-strong);
    color: var(--_te-text);
  }

  .bulk-notice.error {
    background: var(--_te-negative-bg);
    border-color: var(--_te-negative);
    color: var(--_te-negative);
  }
`;
