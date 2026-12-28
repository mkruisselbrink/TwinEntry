// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Shadow-DOM styles for `<te-forecast-report-panel>` using `light-dark()` tokens,
 * `tabular-nums`, sticky table headers, and accessible tablist styling.
 */

import { teDataTableCss, teSurfaceCss } from '@twinentry/ui';
import { css } from 'lit';

/** Stylesheet array for `<te-forecast-report-panel>`. */
export const teForecastReportPanelCss = [
  teSurfaceCss,
  teDataTableCss,
  css`
    :host {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    .controls-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px 12px;
      padding: 10px 12px;
      background: var(--_te-bg-surface);
      border: 1px solid var(--_te-border);
      border-radius: var(--_te-radius-md);
      font-size: 12px;
    }

    .ctrl-group {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 10px;
    }

    .ctrl-label {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      color: var(--_te-text-muted);
      font-weight: 500;
    }

    .method-group {
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }

    .horizon-range {
      font-size: 11px;
      color: var(--_te-text-muted);
      font-variant-numeric: tabular-nums;
    }

    .forecast-tabs {
      display: flex;
      align-items: center;
      gap: 4px;
      overflow-x: auto;
      border-bottom: 1px solid var(--_te-border);
      padding-bottom: 2px;
    }

    .forecast-tab {
      position: relative;
      flex: none;
      padding: 7px 12px;
      border: 1px solid transparent;
      border-radius: var(--_te-radius-sm) var(--_te-radius-sm) 0 0;
      background: transparent;
      color: var(--_te-text-muted);
      font: inherit;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      white-space: nowrap;
    }

    .forecast-tab:hover {
      background: var(--_te-bg-hover);
      color: var(--_te-text);
    }

    .forecast-tab:focus-visible {
      outline: 2px solid var(--_te-accent);
      outline-offset: -2px;
    }

    .forecast-tab[aria-selected='true'] {
      color: var(--_te-accent);
      background: var(--_te-bg-surface);
    }

    .forecast-tab[aria-selected='true']::after {
      content: '';
      position: absolute;
      inset: auto 0 -2px;
      border-block-end: 3px solid var(--_te-accent);
    }

    .alerts-banner {
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding: 10px 12px;
      border-radius: var(--_te-radius-md);
      border: 1px solid var(--_te-warning);
      background: var(--_te-warning-bg);
      font-size: 12px;
    }

    .alerts-title {
      font-weight: 700;
      color: var(--_te-warning);
    }

    .alerts-list {
      display: flex;
      flex-wrap: wrap;
      gap: 6px 10px;
      align-items: center;
    }

    .alert-chip {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 3px 8px;
      border-radius: var(--_te-radius-sm);
      background: var(--_te-bg-surface);
      border: 1px solid var(--_te-border);
      font-variant-numeric: tabular-nums;
    }

    .table-scroll {
      overflow-x: auto;
      max-inline-size: 100%;
      background: var(--_te-bg-surface);
    }

    .table-scroll:focus-visible {
      outline: 2px solid var(--_te-accent);
      outline-offset: -2px;
    }

    table {
      width: 100%;
      border-collapse: separate;
      border-spacing: 0;
      font-size: 12px;
    }

    th,
    td {
      padding: 7px 10px;
      border-bottom: 1px solid var(--_te-border);
      white-space: nowrap;
      text-align: left;
      background: var(--_te-bg-surface);
    }

    thead th {
      font-size: 11px;
      font-weight: 700;
      color: var(--_te-text-muted);
      background: var(--_te-bg-subtle);
      border-bottom: 1px solid var(--_te-border-strong);
    }

    th.te-num,
    td.te-num {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }

    th.group-head {
      text-align: center;
      border-inline-start: 1px solid var(--_te-border);
    }

    th.sub-col,
    td.sub-col {
      border-inline-start: 1px solid var(--_te-border);
    }

    th.sticky-col,
    tbody th.row-label {
      position: sticky;
      inset-inline-start: 0;
      z-index: 2;
      min-width: 175px;
      max-width: 260px;
      overflow: hidden;
      text-overflow: ellipsis;
      border-inline-end: 1px solid var(--_te-border);
      font-weight: 500;
      color: var(--_te-text);
    }

    thead th.sticky-col {
      z-index: 4;
      font-weight: 700;
      color: var(--_te-text-muted);
      background: var(--_te-bg-subtle);
    }

    th.sticky-end,
    td.sticky-end {
      position: sticky;
      inset-inline-end: 0;
      z-index: 1;
      border-inline-start: 1px solid var(--_te-border);
      background: var(--_te-bg-surface);
      font-weight: 600;
    }

    thead th.sticky-end {
      z-index: 3;
      background: var(--_te-bg-subtle);
    }

    tr.total-row th,
    tr.total-row td {
      font-weight: 700;
      background: var(--_te-bg-subtle);
      border-top: 1px solid var(--_te-border-strong);
      border-bottom: none;
    }

    tbody tr:last-child th,
    tbody tr:last-child td {
      border-bottom: none;
    }

    .acct-link {
      border: none;
      background: transparent;
      color: inherit;
      font: inherit;
      font-weight: 600;
      padding: 0;
      margin: 0;
      text-align: left;
      cursor: pointer;
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .acct-link:hover {
      color: var(--_te-accent);
      text-decoration: underline;
    }

    .acct-link:focus-visible {
      outline: 2px solid var(--_te-accent);
      outline-offset: 1px;
    }

    .cell-delta {
      display: block;
      font-size: 10px;
      font-weight: 500;
    }

    .sub-meta {
      font-size: 10px;
      font-weight: 400;
      color: var(--_te-text-muted);
    }

    .badge-row {
      display: inline-flex;
      flex-wrap: wrap;
      gap: 4px;
    }

    .empty-state {
      padding: 28px 18px;
      text-align: center;
      color: var(--_te-text-muted);
      background: var(--_te-bg-surface);
      border: 1px solid var(--_te-border);
      border-radius: var(--_te-radius-md);
      font-size: 12px;
    }

    .budget-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 9px 12px;
      background: var(--_te-bg-subtle);
      border-bottom: 1px solid var(--_te-border);
      font-size: 12px;
      font-weight: 700;
    }

    @media print {
      .no-print {
        display: none !important;
      }
      .table-scroll {
        overflow: visible !important;
      }
      th.sticky-col,
      tbody th.row-label,
      th.sticky-end,
      td.sticky-end {
        position: static !important;
      }
    }
  `,
];
