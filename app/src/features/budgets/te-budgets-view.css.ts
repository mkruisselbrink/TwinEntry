// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Shadow-DOM stylesheet for `<te-budgets-view>`.
 */

import { css } from 'lit';

/** Stylesheet for `<te-budgets-view>`. */
export const teBudgetsViewCss = css`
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
    gap: 14px;
  }

  .toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 10px 14px;
    background: var(--_te-bg-surface);
    border: 1px solid var(--_te-border);
    border-radius: var(--_te-radius-md);
  }

  .tool-group {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .kpi-row {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
    gap: 10px;
  }

  .kpi-card {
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
    font-size: 17px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .kpi-val-compact {
    font-size: 14px;
  }

  .split {
    display: grid;
    grid-template-columns: minmax(320px, 1.15fr) minmax(340px, 1fr);
    gap: 14px;
    align-items: start;
  }

  @media (max-width: 900px) {
    .split {
      grid-template-columns: 1fr;
    }
  }

  .rename-inline {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .empty-state {
    padding: 40px 24px;
    text-align: center;
    background: var(--_te-bg-surface);
    border: 1px solid var(--_te-border);
    border-radius: var(--_te-radius-md);
  }

  .empty-state h2 {
    margin: 0 0 8px;
    font-size: 16px;
  }

  .empty-state p {
    margin: 0 0 16px;
    font-size: 13px;
    color: var(--_te-text-muted);
  }
`;
