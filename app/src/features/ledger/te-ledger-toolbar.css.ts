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
    flex-wrap: nowrap;
    align-items: center;
    gap: 6px;
    min-height: 32px;
    overflow-x: auto;
    white-space: nowrap;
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
