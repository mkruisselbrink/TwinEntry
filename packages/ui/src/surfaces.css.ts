// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/** Shared Shadow-DOM surface, card, KPI summary grid, data-table, and empty-state stylesheets. */

import { css } from 'lit';

/**
 * Shared Shadow-DOM surface, card, KPI summary grid, and empty-state primitives.
 */
export const teSurfaceCss = css`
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
    gap: 10px;
    padding: 10px 14px;
    background: var(--_te-bg-subtle);
    border-bottom: 1px solid var(--_te-border);
  }

  .card-title {
    margin: 0;
    font-size: 13px;
    font-weight: 700;
  }

  .kpi-row {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
    gap: 10px;
  }

  .kpi-card {
    padding: 12px 14px;
    background: var(--_te-bg-surface);
    border: 1px solid var(--_te-border);
    border-radius: var(--_te-radius-md);
  }

  .kpi-label {
    font-size: 11px;
    color: var(--_te-text-muted);
    margin-bottom: 4px;
  }

  .kpi-value {
    font-size: 18px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .empty {
    padding: 28px 18px;
    text-align: center;
    color: var(--_te-text-muted);
    font-size: 12px;
  }
`;

/**
 * Shared Shadow-DOM high-density financial data table styles.
 */
export const teDataTableCss = css`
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
    background: var(--_te-bg-subtle);
    border-bottom: 1px solid var(--_te-border-strong);
  }

  th.te-num {
    text-align: right;
  }

  td {
    padding: 7px 12px;
    border-bottom: 1px solid var(--_te-border);
    vertical-align: middle;
  }

  tr:last-child td {
    border-bottom: none;
  }

  tbody tr.clickable-row,
  tbody tr.drill-row {
    cursor: pointer;
  }

  tbody tr.clickable-row:hover td,
  tbody tr.drill-row:hover td {
    background: var(--_te-bg-hover);
  }
`;
