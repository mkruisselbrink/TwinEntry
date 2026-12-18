// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Stylesheet for `<te-investments-view>`.
 */

import { css } from 'lit';

export const teInvestmentsViewCss = css`
  :host {
    display: block;
    height: 100%;
    overflow-y: auto;
    padding: 16px 20px 28px;
  }

  .wrap {
    max-width: 1280px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .head-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  .head-title {
    margin: 0;
    font-size: 16px;
    font-weight: 700;
  }

  .kpi-row {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
    gap: 12px;
  }

  .kpi-box {
    background: var(--_te-bg-surface);
    border: 1px solid var(--_te-border);
    border-radius: var(--_te-radius-md);
    padding: 10px 14px;
  }

  .kpi-lbl {
    font-size: 11px;
    font-weight: 600;
    text-transform: uppercase;
    color: var(--_te-text-muted);
  }

  .kpi-val {
    margin-top: 4px;
    font-size: 18px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  th {
    background: var(--_te-bg-surface);
  }

  td {
    padding: 7px 12px;
    border-bottom: 1px solid var(--_te-border);
  }

  tr:last-child td {
    border-bottom: none;
  }

  tr.clickable-row {
    cursor: pointer;
  }

  tr.clickable-row:hover td {
    background: var(--_te-bg-hover);
  }

  .head-title-group {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .account-picker {
    min-width: 210px;
  }

  .head-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .quote-status {
    align-self: start;
    padding: 4px 10px;
  }

  .memo-cell {
    color: var(--_te-text-muted);
  }
`;
