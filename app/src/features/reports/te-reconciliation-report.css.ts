// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Stylesheet for `<te-reconciliation-report>` (screen + `@media print`).
 */

import { css } from 'lit';

export const teReconciliationReportCss = css`
  :host {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .rec-report-toolbar {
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

  .toolbar-group {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .toolbar-group label {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    color: var(--_te-text-muted);
    font-weight: 600;
  }

  .statement-sheet {
    background: var(--_te-bg-surface);
    border: 1px solid var(--_te-border);
    border-radius: var(--_te-radius-md);
    padding: 20px 24px 24px;
    display: flex;
    flex-direction: column;
    gap: 18px;
  }

  .sheet-header {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    padding-bottom: 12px;
    border-bottom: 2px solid var(--_te-border-strong);
  }

  .inst-name {
    font-size: 12px;
    font-weight: 600;
    color: var(--_te-text-muted);
    margin-bottom: 2px;
  }

  .acct-title {
    margin: 0;
    font-size: 18px;
    font-weight: 700;
  }

  .doc-meta {
    text-align: right;
  }

  .doc-title {
    font-size: 16px;
    font-weight: 700;
  }

  .doc-sub {
    font-size: 12px;
    color: var(--_te-text-muted);
    margin-top: 2px;
  }

  .summary-box {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 18px 28px;
    padding: 14px 18px;
    border: 1px solid var(--_te-border-strong);
    border-radius: var(--_te-radius-sm);
    background: color-mix(in srgb, var(--_te-bg-subtle) 45%, var(--_te-bg-surface));
    break-inside: avoid;
  }

  @media (max-width: 760px) {
    .summary-box {
      grid-template-columns: 1fr;
    }
  }

  .summary-col {
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-size: 12.5px;
  }

  .sum-row {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
  }

  .sum-row.indent {
    padding-inline-start: 14px;
    color: var(--_te-text-muted);
    font-size: 12px;
  }

  .sum-row.section-lbl {
    margin-top: 6px;
    font-weight: 700;
  }

  .sum-row.subtotal {
    padding-top: 4px;
    border-top: 1px solid var(--_te-border);
    font-weight: 600;
  }

  .sum-row.grand {
    margin-top: 4px;
    padding-top: 6px;
    padding-bottom: 3px;
    border-top: 1px solid var(--_te-border-strong);
    border-bottom: 3px double var(--_te-border-strong);
    font-weight: 700;
    font-size: 13px;
  }

  .section-block {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .section-heading {
    margin: 0;
    font-size: 13px;
    font-weight: 700;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .table-wrap {
    overflow-x: auto;
    border: 1px solid var(--_te-border);
    border-radius: var(--_te-radius-sm);
  }

  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 12px;
  }

  thead th {
    padding: 6px 10px;
    text-align: left;
    font-weight: 600;
    color: var(--_te-text-muted);
    background: var(--_te-bg-subtle);
    border-bottom: 1px solid var(--_te-border-strong);
    white-space: nowrap;
  }

  thead th.te-num,
  tbody td.te-num,
  tfoot td.te-num {
    text-align: right;
  }

  tbody td {
    padding: 6px 10px;
    border-bottom: 1px solid var(--_te-border);
    vertical-align: middle;
  }

  tbody tr.drill-row {
    cursor: pointer;
  }

  tbody tr.drill-row:hover td {
    background: var(--_te-bg-hover);
  }

  tbody tr.drill-row:focus-visible {
    outline: 2px solid var(--_te-accent);
    outline-offset: -2px;
  }

  tfoot td {
    padding: 7px 10px;
    font-weight: 700;
    background: color-mix(in srgb, var(--_te-bg-subtle) 50%, var(--_te-bg-surface));
    border-top: 1px solid var(--_te-border-strong);
  }

  .empty-sec {
    padding: 8px 12px;
    border: 1px solid var(--_te-border);
    border-radius: var(--_te-radius-sm);
    font-size: 12px;
    color: var(--_te-text-muted);
    display: flex;
    justify-content: space-between;
  }

  .empty-card {
    padding: 28px 18px;
    text-align: center;
    color: var(--_te-text-muted);
    background: var(--_te-bg-surface);
    border: 1px solid var(--_te-border);
    border-radius: var(--_te-radius-md);
    font-size: 13px;
  }

  .acct-picker {
    min-width: 220px;
  }

  .sum-row-strong {
    font-weight: 700;
  }

  .col-date {
    width: 105px;
  }

  .col-number {
    width: 80px;
  }

  .col-payee {
    width: 26%;
  }

  .col-amount {
    width: 125px;
  }

  .item-memo {
    color: var(--_te-text-muted);
  }

  .later-cleared-badge {
    margin-inline-start: 6px;
  }

  @media print {
    :host,
    .statement-sheet,
    .section-block {
      display: block !important;
      color-scheme: light;
      color: #0f172a;
      background: #ffffff;
    }
    .rec-report-toolbar {
      display: none !important;
    }
    .statement-sheet {
      border: none;
      padding: 0;
    }
    .sheet-header,
    .summary-box,
    .section-block,
    .empty-sec {
      margin-bottom: 14px;
    }
    .section-heading {
      break-after: avoid;
      margin-bottom: 6px;
    }
    .table-wrap {
      overflow: visible !important;
    }
    thead {
      display: table-header-group;
    }
    tfoot {
      display: table-row-group;
    }
    tr {
      break-inside: avoid;
    }
  }
`;
