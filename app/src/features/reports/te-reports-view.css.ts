// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Styles for the Master-Detail Categorized Reports Hub (`<te-reports-view>`).
 */

import { css } from 'lit';
import { teDataTableCss, teSurfaceCss } from '@twinentry/ui';

export const teReportsViewCss = [
  teSurfaceCss,
  teDataTableCss,
  css`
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

    .pivot-mode-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px 12px;
      padding: 7px 12px;
      border-bottom: 1px solid var(--_te-border);
      background: var(--_te-bg-subtle);
      font-size: 11px;
    }

    .pivot-mode-hint {
      color: var(--_te-text-muted);
      font-weight: 600;
    }

    .pivot-mode-btns {
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }

    @media print {
      .pivot-mode-bar {
        display: none !important;
      }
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
      .report-actions,
      .catalog-toggle-btn {
        display: none !important;
      }
    }
  `,
];
