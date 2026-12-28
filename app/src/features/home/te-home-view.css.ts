// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Shadow DOM stylesheet for `<te-home-view>`.
 */

import { css } from 'lit';

export const teHomeViewCss = css`
  :host {
    display: block;
    height: 100%;
    overflow-y: auto;
    padding: 16px 20px 28px;
  }

  .dash-grid {
    display: flex;
    flex-direction: column;
    gap: 16px;
    max-width: 1320px;
    margin: 0 auto;
  }

  .dash-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  .dash-title {
    margin: 0;
    font-size: 16px;
    font-weight: 700;
  }

  .kpi-strip {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
    gap: 12px;
  }

  .kpi-card {
    background: var(--_te-bg-surface);
    border: 1px solid var(--_te-border);
    border-radius: var(--_te-radius-md);
    padding: 12px 14px;
  }

  .kpi-label {
    font-size: 11px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--_te-text-muted);
  }

  .kpi-value {
    margin-top: 4px;
    font-size: 20px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .kpi-sub {
    margin-top: 2px;
    font-size: 11px;
    color: var(--_te-text-muted);
  }

  .card {
    background: var(--_te-bg-surface);
    border: 1px solid var(--_te-border);
    border-radius: var(--_te-radius-md);
    overflow: hidden;
  }

  .card-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 14px;
    background: var(--_te-bg-subtle);
    border-bottom: 1px solid var(--_te-border);
  }

  .card-title {
    margin: 0;
    font-size: 13px;
    font-weight: 700;
  }

  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 12px;
  }

  th {
    padding: 7px 12px;
    text-align: left;
    font-weight: 600;
    color: var(--_te-text-muted);
    border-bottom: 1px solid var(--_te-border);
    background: var(--_te-bg-surface);
  }

  th.te-num {
    text-align: right;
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

  tr.subtotal-row td {
    font-weight: 700;
    background: color-mix(in srgb, var(--_te-bg-subtle) 55%, var(--_te-bg-surface));
    border-top: 1px solid var(--_te-border-strong);
  }

  .acct-link {
    border: none;
    background: none;
    padding: 0;
    color: var(--_te-accent);
    font-weight: 600;
    cursor: pointer;
    text-align: left;
  }

  .acct-link:hover {
    text-decoration: underline;
  }

  .acct-link:focus-visible {
    outline: 2px solid var(--_te-accent);
    outline-offset: 2px;
    border-radius: 2px;
  }

  .nw-columns {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(340px, 1fr));
    gap: 0;
  }

  .nw-col {
    border-inline-end: 1px solid var(--_te-border);
  }

  .nw-col:last-child {
    border-inline-end: none;
  }

  .nw-col-head {
    padding: 8px 12px;
    font-size: 12px;
    font-weight: 700;
    background: color-mix(in srgb, var(--_te-bg-subtle) 55%, var(--_te-bg-surface));
    border-bottom: 1px solid var(--_te-border);
  }

  .nw-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 10px 14px;
    background: var(--_te-bg-subtle);
    border-top: 1px solid var(--_te-border-strong);
    font-size: 13px;
    font-weight: 700;
  }

  .muted-cell {
    color: var(--_te-text-muted);
  }

  .muted-note {
    color: var(--_te-text-muted);
    font-size: 11px;
  }

  .nowrap {
    white-space: nowrap;
  }

  .tree-branch {
    color: var(--_te-text-muted);
    margin-right: 4px;
  }

  .acct-link.summary-link {
    color: inherit;
    font-weight: 500;
  }

  .acct-link.summary-link-group {
    color: inherit;
    font-weight: 600;
  }

  .reconcile-status-dot {
    margin-inline-start: 6px;
  }

  .kpi-badge {
    vertical-align: middle;
  }

  .owed-badge {
    margin-inline-start: 4px;
  }

  .reconcile-cell {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .bal-strong {
    font-weight: 600;
  }
`;
