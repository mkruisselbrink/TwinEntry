// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Shared Shadow-DOM styles for M4.2 query/analytical report views
 * (`<te-tax-transactions-report>`, `<te-cash-flow-report>`, and
 * `<te-investment-performance-report>`).
 */

import { teDataTableCss, teSurfaceCss } from '@twinentry/ui';
import { css } from 'lit';

/** Shared stylesheet array for M4.2 report panel custom elements. */
export const teQueryReportCss = [
  teSurfaceCss,
  teDataTableCss,
  css`
    :host {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    .toolbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px 12px;
      padding: 8px 12px;
      background: var(--_te-bg-surface);
      border: 1px solid var(--_te-border);
      border-radius: var(--_te-radius-md);
      font-size: 12px;
    }

    .toolbar-group {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 10px;
    }

    .toggle-group {
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }

    .muted-label {
      color: var(--_te-text-muted);
    }

    .section-heading {
      margin: 4px 0 0;
      font-size: 13px;
      font-weight: 700;
      color: var(--_te-text);
    }

    .group-card {
      background: var(--_te-bg-surface);
      border: 1px solid var(--_te-border);
      border-radius: var(--_te-radius-md);
      overflow: hidden;
    }

    .group-head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 8px 12px;
      background: var(--_te-bg-subtle);
      border-bottom: 1px solid var(--_te-border-strong);
      font-size: 12px;
    }

    .group-title {
      font-weight: 700;
      color: var(--_te-text);
    }

    .group-count {
      font-weight: 400;
      color: var(--_te-text-muted);
    }

    .group-sub {
      font-variant-numeric: tabular-nums;
    }

    .table-scroll {
      overflow-x: auto;
      max-inline-size: 100%;
    }

    .table-scroll:focus-visible {
      outline: 2px solid var(--_te-accent);
      outline-offset: -2px;
    }

    th,
    td {
      white-space: nowrap;
    }

    td.ellipsis-col {
      max-width: 210px;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    tbody tr.drill-row:focus-visible {
      outline: 2px solid var(--_te-accent);
      outline-offset: -2px;
    }

    tr.group-banner-row th {
      background: var(--_te-bg-subtle);
      color: var(--_te-text);
      font-size: 12px;
      font-weight: 700;
      padding: 8px 12px;
      border-top: 1px solid var(--_te-border);
      border-bottom: 1px solid var(--_te-border-strong);
    }

    tr.subtotal-row td,
    tr.subtotal-row th {
      background: var(--_te-bg-subtle);
      font-weight: 600;
      border-top: 1px solid var(--_te-border);
      border-bottom: 1px solid var(--_te-border-strong);
    }

    tr.total-row td,
    tr.total-row th {
      background: var(--_te-bg-subtle);
      font-weight: 700;
      border-top: 2px solid var(--_te-border-strong);
      border-bottom: none;
    }

    .grand-total-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px 16px;
      padding: 10px 14px;
      background: var(--_te-bg-subtle);
      border: 1px solid var(--_te-border-strong);
      border-radius: var(--_te-radius-md);
      font-size: 13px;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
    }

    .grand-total-metrics {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 14px;
    }

    .empty-card {
      padding: 28px 18px;
      text-align: center;
      color: var(--_te-text-muted);
      background: var(--_te-bg-surface);
      border: 1px solid var(--_te-border);
      border-radius: var(--_te-radius-md);
      font-size: 13px;
      line-height: 1.5;
    }

    .empty-card p {
      margin: 6px 0 0;
      font-size: 12px;
    }

    .sec-name {
      display: block;
      font-size: 11px;
      color: var(--_te-text-muted);
      font-weight: 400;
    }

    .footnote {
      font-size: 11px;
      color: var(--_te-text-muted);
    }

    @media print {
      .toolbar {
        display: none !important;
      }
      .group-card {
        break-inside: avoid;
      }
      .table-scroll {
        overflow: visible !important;
      }
    }
  `,
];
