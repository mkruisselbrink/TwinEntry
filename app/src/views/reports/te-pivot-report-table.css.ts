// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Shadow DOM styles for `<te-pivot-report-table>` with sticky row headers
 * (`inset-inline-start: 0`), sticky right-hand `Total` column, `tabular-nums`
 * alignment, and print-clean layout.
 */

import { css } from 'lit';

export const tePivotReportTableCss = css`
  :host {
    display: block;
  }

  .pivot-scroll {
    overflow-x: auto;
    max-inline-size: 100%;
    background: var(--_te-bg-surface);
  }

  .pivot-scroll:focus-visible {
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
    padding: 6px 10px;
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

  th.num,
  td.num {
    text-align: right;
    font-variant-numeric: tabular-nums;
  }

  th.sticky-label,
  tbody th.row-label {
    position: sticky;
    inset-inline-start: 0;
    z-index: 2;
    min-width: 180px;
    max-width: 280px;
    overflow: hidden;
    text-overflow: ellipsis;
    border-inline-end: 1px solid var(--_te-border);
    font-weight: 500;
    color: var(--_te-text);
  }

  thead th.sticky-label {
    z-index: 4;
    font-weight: 700;
    color: var(--_te-text-muted);
    background: var(--_te-bg-subtle);
  }

  th.sticky-total,
  td.sticky-total {
    position: sticky;
    inset-inline-end: 0;
    z-index: 1;
    border-inline-start: 1px solid var(--_te-border);
    font-weight: 600;
    background: var(--_te-bg-surface);
  }

  thead th.sticky-total {
    z-index: 3;
    background: var(--_te-bg-subtle);
  }

  tr.section-banner th {
    font-size: 11px;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--_te-text-muted);
    background: var(--_te-bg-subtle);
    padding-top: 8px;
    padding-bottom: 6px;
  }

  tr.group-header-row th.row-label {
    font-weight: 700;
  }

  tr.subtotal-row th,
  tr.subtotal-row td {
    font-weight: 600;
    background: color-mix(in srgb, var(--_te-bg-subtle) 55%, var(--_te-bg-surface));
  }

  tr.section-total-row th,
  tr.section-total-row td {
    font-weight: 700;
    background: var(--_te-bg-subtle);
    border-top: 1px solid var(--_te-border-strong);
  }

  tr.grand-total-row th,
  tr.grand-total-row td {
    font-weight: 800;
    background: var(--_te-bg-subtle);
    border-top: 2px solid var(--_te-border-strong);
    border-bottom: none;
  }

  tbody:last-of-type tr:last-child th,
  tbody:last-of-type tr:last-child td {
    border-bottom: none;
  }

  .clickable {
    cursor: pointer;
  }

  tbody th.clickable:hover,
  td.clickable:hover {
    background: var(--_te-bg-hover);
  }

  .clickable:focus-visible {
    outline: 2px solid var(--_te-accent);
    outline-offset: -2px;
  }

  .muted-zero {
    color: var(--_te-text-muted);
  }

  .empty-state {
    padding: 24px 16px;
    text-align: center;
    color: var(--_te-text-muted);
    font-size: 12px;
  }

  @media print {
    .pivot-scroll {
      overflow: visible !important;
    }
    th.sticky-label,
    tbody th.row-label,
    th.sticky-total,
    td.sticky-total {
      position: static !important;
    }
  }
`;
