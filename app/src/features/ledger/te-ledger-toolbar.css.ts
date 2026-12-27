// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/** Shadow DOM stylesheet for `<te-ledger-toolbar>`. */

import { css } from 'lit';

export const teLedgerToolbarCss = css`
  :host {
    display: block;
    flex-shrink: 0;
  }

  .toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    min-height: 32px;
  }

  .review-chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-height: 26px;
    padding: 2px 9px;
    border-radius: 999px;
    border: 1px solid color-mix(in srgb, var(--_te-accent) 45%, var(--_te-border-strong));
    background: var(--_te-bg-selected);
    color: var(--_te-accent);
    font-size: 11.5px;
    font-weight: 600;
    cursor: pointer;
    flex-shrink: 0;
    white-space: nowrap;
  }

  .review-chip:hover {
    background: color-mix(in srgb, var(--_te-accent) 18%, var(--_te-bg-surface));
  }

  .review-chip.active {
    background: var(--_te-accent-strong);
    border-color: var(--_te-accent-strong);
    color: var(--_te-accent-fg);
  }

  .acct-select {
    max-width: 170px;
    min-width: 105px;
  }

  .search-input {
    flex: 1 1 88px;
    min-width: 72px;
    max-width: 165px;
  }

  .status-select {
    max-width: 118px;
  }

  .secondary-toggle {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 12px;
    flex-shrink: 0;
  }

  .toolbar-btn {
    flex-shrink: 0;
  }

  .toolbar-spacer {
    flex: 1 0 0;
  }

  .bal-summary {
    font-size: 12px;
    color: var(--_te-text-muted);
    white-space: nowrap;
    flex-shrink: 0;
  }

  @container (width < 1320px) {
    .cleared-part {
      display: none;
    }
  }

  @container (width < 1220px) {
    .bal-summary {
      display: none !important;
    }
  }

  @container (width < 960px) {
    .secondary-toggle,
    .history-toolbar-btn {
      display: none !important;
    }
    .acct-select {
      max-width: 140px;
      min-width: 100px;
    }
    .search-input {
      max-width: 130px;
      min-width: 75px;
    }
    .status-select {
      max-width: 106px;
    }
  }

  @container (width < 840px) {
    .secondary-toolbar-btn {
      display: none !important;
    }
  }

  @container (width < 700px) {
    .toolbar-spacer {
      display: none;
    }
    .acct-select {
      max-width: 118px;
      min-width: 85px;
    }
    .search-input {
      max-width: 104px;
      min-width: 64px;
    }
    .status-select {
      max-width: 88px;
    }
  }
`;
