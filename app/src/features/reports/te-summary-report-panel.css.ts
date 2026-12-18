// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Shared Shadow-DOM styles for `<te-summary-report-panel>` and `<te-entity-report-panel>`.
 */

import { teDataTableCss, teSurfaceCss } from '@twinentry/ui';
import { css } from 'lit';

/** Shared table, drill-row, and pivot/timeline mode bar styles for report panels. */
export const teSummaryReportPanelCss = [
  teSurfaceCss,
  teDataTableCss,
  css`
    :host {
      display: flex;
      flex-direction: column;
      gap: 12px;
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

    .period-range-hint {
      color: var(--_te-text-muted);
      font-size: 11px;
    }

    .summary-num-strong {
      font-weight: 600;
    }

    .summary-num-bold {
      font-weight: 700;
    }

    @media print {
      .pivot-mode-bar {
        display: none !important;
      }
    }
  `,
];
