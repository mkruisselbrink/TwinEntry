// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Styles for the Master-Detail Categorized Reports Hub (`<te-reports-view>`).
 */

import { css } from 'lit';

export const teReportsViewCss = css`
  :host {
    display: block;
    height: 100%;
    overflow: hidden;
  }

  .hub-shell {
    display: flex;
    height: 100%;
    min-height: 0;
  }

  .catalog {
    width: 248px;
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    background: var(--_te-bg-subtle);
    border-right: 1px solid var(--_te-border);
    overflow: hidden;
  }

  .catalog.collapsed {
    display: none;
  }

  .catalog-head {
    padding: 10px 10px 8px;
    border-bottom: 1px solid var(--_te-border);
  }

  .catalog-head input {
    width: 100%;
  }

  .catalog-scroll {
    flex: 1;
    overflow-y: auto;
    padding: 8px 8px 18px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .cat-group-title {
    font-size: 10px;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--_te-text-muted);
    padding: 0 6px 4px;
  }

  .cat-list {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .cat-item-row {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .cat-item {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding: 6px 8px;
    border: 1px solid transparent;
    border-radius: var(--_te-radius-sm);
    background: transparent;
    color: var(--_te-text);
    font: inherit;
    font-size: 12px;
    text-align: left;
    cursor: pointer;
  }

  .cat-item:hover {
    background: var(--_te-bg-hover);
  }

  .cat-item.active {
    background: var(--_te-bg-selected);
    border-color: var(--_te-accent);
    font-weight: 600;
    color: var(--_te-text);
  }

  .cat-item-label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .cat-saved-pill {
    flex-shrink: 0;
    font-size: 10px;
    padding: 1px 5px;
    border-radius: 999px;
    background: var(--_te-bg-surface);
    border: 1px solid var(--_te-border);
    color: var(--_te-text-muted);
  }

  .cat-del-btn {
    padding: 2px 6px;
    border: none;
    border-radius: var(--_te-radius-sm);
    background: transparent;
    color: var(--_te-text-muted);
    font: inherit;
    font-size: 12px;
    cursor: pointer;
  }

  .cat-del-btn:hover {
    background: var(--_te-bg-hover);
    color: var(--_te-negative);
  }

  .cat-empty {
    font-size: 11px;
    color: var(--_te-text-muted);
    padding: 4px 8px;
    line-height: 1.4;
  }

  .canvas {
    flex: 1;
    min-width: 0;
    height: 100%;
    overflow-y: auto;
    padding: 14px 20px 28px;
  }

  .wrap {
    max-width: 1240px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .report-header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px 14px;
    padding-bottom: 10px;
    border-bottom: 1px solid var(--_te-border);
  }

  .report-title-group {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }

  .report-title-text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .report-title-text h2 {
    margin: 0;
    font-size: 17px;
    font-weight: 800;
    letter-spacing: -0.01em;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .report-subtitle {
    font-size: 12px;
    color: var(--_te-text-muted);
  }

  .report-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }

  .filter-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 2px 8px;
    border-radius: 999px;
    background: var(--_te-bg-selected);
    border: 1px solid var(--_te-accent);
    font-size: 11px;
    font-weight: 600;
  }

  .filter-pill button {
    border: none;
    background: transparent;
    color: inherit;
    font: inherit;
    cursor: pointer;
    padding: 0 2px;
  }

  .period-panel {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px 12px;
    background: var(--_te-bg-surface);
    border: 1px solid var(--_te-border);
    border-radius: var(--_te-radius-md);
    font-size: 12px;
  }

  .period-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 12px;
  }

  .quick-pills {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px;
  }

  .year-stepper {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }

  .custom-dates {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
    color: var(--_te-text-muted);
  }

  .custom-dates label {
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }

  .divider {
    width: 1px;
    height: 20px;
    background: var(--_te-border);
  }

  .card {
    background: var(--_te-bg-surface);
    border: 1px solid var(--_te-border);
    border-radius: var(--_te-radius-md);
    overflow: hidden;
  }

  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 12px;
  }

  th {
    padding: 7px 12px;
    text-align: left;
    color: var(--_te-text-muted);
    border-bottom: 1px solid var(--_te-border-strong);
    background: var(--_te-bg-subtle);
  }

  th.te-num {
    text-align: right;
  }

  td {
    padding: 7px 12px;
    border-bottom: 1px solid var(--_te-border);
  }

  tr.drill-row {
    cursor: pointer;
  }

  tr.drill-row:hover td {
    background: var(--_te-bg-hover);
  }

  tr.drill-row:focus-visible {
    outline: 2px solid var(--_te-accent);
    outline-offset: -2px;
  }

  tr:last-child td {
    border-bottom: none;
  }

  @media (max-width: 900px) {
    .catalog {
      width: 210px;
    }
  }

  @media print {
    :host,
    .hub-shell,
    .canvas,
    .wrap {
      display: block !important;
      max-width: none !important;
      height: auto !important;
      overflow: visible !important;
      padding: 0 !important;
    }
    .catalog,
    .report-actions,
    .period-panel,
    .catalog-toggle-btn {
      display: none !important;
    }
  }
`;
