// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/** Shadow DOM stylesheet for `<te-financial-chart>`. */

import { css } from 'lit';

export const teFinancialChartCss = css`
  :host {
    display: block;
    container-type: inline-size;
  }

  .chart-card {
    position: relative;
    background: var(--_te-bg-surface);
    border: 1px solid var(--_te-border);
    border-radius: var(--_te-radius-md);
    padding: 12px 14px;
  }

  .chart-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 6px 12px;
    min-height: 28px;
    margin-bottom: 6px;
  }

  .chart-title {
    font-size: 13px;
    font-weight: 700;
  }

  .legend {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 12px;
    font-size: 11px;
    color: var(--_te-text-muted);
  }

  .legend-dot {
    display: inline-block;
    width: 9px;
    height: 9px;
    border-radius: 2px;
    margin-right: 4px;
    vertical-align: middle;
  }

  .legend-dot-positive {
    background: var(--_te-positive);
  }

  .legend-dot-negative {
    background: var(--_te-negative);
  }

  .legend-dot-accent {
    background: var(--_te-accent-strong);
  }

  .chart-empty {
    padding: 32px;
    text-align: center;
    color: var(--_te-text-muted);
  }

  .svg-no-pointer {
    pointer-events: none;
  }

  svg {
    display: block;
    width: 100%;
    height: 230px;
    overflow: visible;
  }

  .hit-target {
    cursor: pointer;
    transition: opacity 120ms ease;
  }

  .hit-target:hover,
  .hit-target:focus-visible {
    opacity: 0.84;
    outline: 2px solid var(--_te-accent);
    outline-offset: 2px;
  }

  .hud-pill {
    font-size: 11px;
    font-variant-numeric: tabular-nums;
    color: var(--_te-text-muted);
  }

  .cat-list {
    display: flex;
    flex-direction: column;
    gap: 7px;
  }

  .cat-row {
    display: grid;
    grid-template-columns: minmax(140px, 220px) 1fr 110px;
    align-items: center;
    gap: 10px;
    padding: 4px 6px;
    border-radius: var(--_te-radius-sm);
    border: none;
    background: transparent;
    text-align: left;
    cursor: pointer;
    font-size: 12px;
  }

  .cat-row:hover {
    background: var(--_te-bg-hover);
  }

  .cat-track {
    height: 12px;
    border-radius: 999px;
    background: var(--_te-bg-subtle);
    overflow: hidden;
  }

  .cat-fill {
    display: block;
    height: 100%;
    border-radius: 999px;
    background: var(--_te-accent-strong);
  }

  .cat-label,
  .pie-label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .pie-empty {
    padding: 20px;
    text-align: center;
    color: var(--_te-text-muted);
    font-size: 12px;
  }

  .pie-wrap {
    display: grid;
    grid-template-columns: minmax(200px, 240px) minmax(0, 1fr);
    gap: 16px;
    align-items: center;
  }

  @media (max-width: 600px) {
    .pie-wrap {
      grid-template-columns: 1fr;
    }
  }

  .pie-svg {
    width: 220px;
    height: 220px;
    margin: 0 auto;
    display: block;
  }

  .pie-slice {
    cursor: pointer;
    transition: opacity 0.12s ease;
  }

  .pie-slice:hover {
    opacity: 0.85;
  }

  .pie-legend {
    display: flex;
    flex-direction: column;
    gap: 4px;
    max-height: 220px;
    overflow-y: auto;
  }

  .pie-legend-row {
    display: grid;
    grid-template-columns: 10px minmax(0, 1fr) 52px 92px;
    align-items: center;
    gap: 8px;
    padding: 4px 6px;
    border: none;
    border-radius: var(--_te-radius-sm);
    background: transparent;
    color: var(--_te-text);
    font: inherit;
    font-size: 12px;
    text-align: left;
    cursor: pointer;
  }

  .pie-legend-row:hover,
  .pie-legend-row.hovered {
    background: var(--_te-bg-hover);
  }

  .pie-swatch {
    width: 10px;
    height: 10px;
    border-radius: 2px;
  }

  .pie-pct {
    text-align: right;
    color: var(--_te-text-muted);
  }

  .pie-amt {
    text-align: right;
    font-weight: 600;
  }
`;
