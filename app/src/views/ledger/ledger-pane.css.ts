// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { css } from 'lit';

export const teLedgerPaneCss = css`
  :host {
    display: flex;
    flex-direction: column;
    container-type: inline-size;
    height: 100%;
    min-width: 0;
    gap: 8px;
    padding: 10px 12px;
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
    max-width: 190px;
    min-width: 110px;
  }

  .search-input {
    flex: 1 1 110px;
    min-width: 80px;
    max-width: 180px;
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

  @container (width < 1260px) {
    .cleared-part {
      display: none;
    }
  }

  @container (width < 1100px) {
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

  .ledger-wrap {
    flex: 1;
    min-height: 180px;
  }
`;
