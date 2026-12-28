// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Stylesheet for `<te-virtual-ledger>`.
 */

import { css } from 'lit';

export const teVirtualLedgerCss = css`
  :host {
    display: block;
    container-type: inline-size;
    height: 100%;
    min-height: 220px;
  }

  .viewport {
    height: 100%;
    overflow: auto;
    overflow-anchor: none;
    overscroll-behavior: contain;
    background: var(--_te-bg-surface);
    border: 1px solid var(--_te-border);
    border-radius: var(--_te-radius-md);
  }

  .viewport:focus-visible {
    outline: 2px solid var(--_te-accent);
    outline-offset: -2px;
  }

  table {
    width: 100%;
    border-collapse: separate;
    border-spacing: 0;
    font-size: 12px;
    table-layout: fixed;
  }

  th,
  td {
    box-sizing: border-box;
  }

  thead {
    position: sticky;
    inset-block-start: 0;
    z-index: 2;
  }

  thead th {
    height: 30px;
    line-height: 28px;
    padding: 0 8px;
    background: var(--_te-bg-subtle);
    border-bottom: 1px solid var(--_te-border-strong);
    color: var(--_te-text-muted);
    font-weight: 600;
    text-align: left;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  thead th.te-num {
    text-align: right;
  }

  tbody tr.data-row {
    height: 31px;
    cursor: pointer;
  }

  tbody tr.data-row.even td {
    background: color-mix(in srgb, var(--_te-bg-subtle) 42%, var(--_te-bg-surface));
  }

  tbody tr.data-row.voided-row td {
    color: var(--_te-text-muted);
    background: light-dark(
      color-mix(in srgb, #f1f5f9 75%, #ffffff),
      color-mix(in srgb, #162033 72%, #0f172a)
    );
  }

  tbody tr.data-row.voided-row td.col-payee .cell-link,
  tbody tr.data-row.voided-row td.col-payee .payee-text,
  tbody tr.data-row.voided-row td.col-cat,
  tbody tr.data-row.voided-row td.col-memo,
  tbody tr.data-row.voided-row td.col-amt {
    text-decoration: line-through;
    color: var(--_te-text-muted);
  }

  tbody tr.data-row.void-reversal-row td {
    color: var(--_te-text-muted);
  }

  tbody tr.data-row.reconcile-included td {
    background: color-mix(in srgb, var(--_te-positive-bg) 48%, var(--_te-bg-surface));
  }

  tbody tr.data-row.reconcile-included td:first-child {
    box-shadow: inset 3px 0 0 var(--_te-positive);
  }

  tbody tr.data-row:hover td {
    background: var(--_te-bg-hover);
  }

  tbody tr.data-row.selected td {
    background: var(--_te-bg-selected);
  }

  tbody tr.data-row.bulk-selected td {
    background: color-mix(in srgb, var(--_te-accent) 14%, var(--_te-bg-surface));
  }

  tbody tr.data-row.bulk-selected:hover td {
    background: color-mix(in srgb, var(--_te-accent) 22%, var(--_te-bg-surface));
  }

  td {
    height: 31px;
    max-height: 31px;
    line-height: 28px;
    padding: 0 8px;
    border-bottom: 1px solid var(--_te-border);
    background: var(--_te-bg-surface);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    vertical-align: middle;
  }

  .col-sel {
    width: 32px;
    text-align: center;
    padding: 0 4px;
  }
  .sel-checkbox {
    width: 14px;
    height: 14px;
    margin: 0;
    vertical-align: middle;
    accent-color: var(--_te-accent);
    cursor: pointer;
  }
  .col-date {
    width: 96px;
    font-variant-numeric: tabular-nums;
  }
  .col-num {
    width: 64px;
  }
  .col-payee {
    width: 21%;
  }
  .col-cat {
    width: 21%;
  }
  .col-memo {
    width: 18%;
    color: var(--_te-text-muted);
  }
  .memo-link {
    color: light-dark(#1d4ed8, #60a5fa);
    text-decoration: underline;
    text-underline-offset: 2px;
  }
  .memo-link:hover {
    color: light-dark(#1e40af, #93c5fd);
  }
  .memo-link:focus-visible {
    outline: 2px solid var(--_te-accent);
    outline-offset: 1px;
    border-radius: 2px;
  }
  .col-rec {
    width: 44px;
    text-align: center;
  }
  .col-amt {
    width: 104px;
  }
  .col-bal {
    width: 112px;
    font-weight: 600;
  }

  .rec-pill {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 20px;
    padding: 0;
    border-radius: 4px;
    border: 1px solid var(--_te-border-strong);
    background: var(--_te-bg-subtle);
    font-size: 11px;
    font-weight: 700;
    cursor: pointer;
  }

  .rec-pill:disabled {
    opacity: 0.7;
    cursor: not-allowed;
  }

  .rec-pill.cleared {
    background: var(--_te-warning-bg);
    color: var(--_te-warning);
    border-color: var(--_te-warning);
  }

  .rec-pill.reconciled,
  .rec-pill.frozen {
    background: var(--_te-positive-bg);
    color: var(--_te-positive);
    border-color: var(--_te-positive);
  }

  .rec-pill.scheduled {
    font-style: normal;
    line-height: 1;
    cursor: default;
    background: var(--_te-bg-surface);
    color: var(--_te-text-muted);
    border-style: dashed;
  }

  .tag-chip {
    display: inline-block;
    margin-left: 4px;
    padding: 0 5px;
    border-radius: 999px;
    font-size: 10px;
    background: var(--_te-bg-subtle);
    border: 1px solid var(--_te-border);
    color: var(--_te-text-muted);
  }

  .cell-link {
    display: inline-block;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    vertical-align: middle;
    line-height: 24px;
    padding: 0;
    margin: 0;
    border: none;
    background: transparent;
    font: inherit;
    color: inherit;
    cursor: pointer;
    text-align: left;
  }

  .cell-link:hover {
    color: var(--_te-accent);
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  .cell-link:focus-visible {
    color: var(--_te-accent);
    outline: 2px solid var(--_te-accent);
    outline-offset: 1px;
    border-radius: 2px;
  }

  .payee-cell-inner {
    display: flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
    width: 100%;
  }

  .payee-text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .payee-cell-inner .cell-link {
    flex: 0 1 auto;
    min-width: 0;
  }

  .import-pill,
  .matched-pill,
  .unmatch-pill,
  .void-pill,
  .void-reversal-pill {
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    height: 17px;
    line-height: 1;
    padding: 0 5px;
    border-radius: 999px;
    font-size: 10px;
    font-weight: 600;
    white-space: nowrap;
    text-decoration: none;
  }

  .void-pill {
    font-weight: 700;
    letter-spacing: 0.03em;
    border: 1px solid light-dark(#fca5a5, #7f1d1d);
    background: light-dark(#fee2e2, #450a0a);
    color: light-dark(#991b1b, #fca5a5);
  }

  .void-reversal-pill {
    border: 1px solid light-dark(#fcd34d, #92400e);
    background: light-dark(#fef3c7, #451a03);
    color: light-dark(#92400e, #fde68a);
  }

  .import-pill {
    border: 1px solid color-mix(in srgb, var(--_te-accent) 55%, transparent);
    background: var(--_te-bg-selected);
    color: var(--_te-accent);
    cursor: pointer;
  }

  .import-pill:hover {
    background: var(--_te-accent-strong);
    border-color: var(--_te-accent-strong);
    color: var(--_te-accent-fg);
  }

  .matched-pill {
    border: 1px solid color-mix(in srgb, var(--_te-positive) 45%, transparent);
    background: var(--_te-positive-bg);
    color: var(--_te-positive);
  }

  .unmatch-pill {
    border: 1px solid var(--_te-border-strong);
    background: var(--_te-bg-surface);
    color: var(--_te-text-muted);
    cursor: pointer;
  }

  .unmatch-pill:hover {
    border-color: var(--_te-negative);
    color: var(--_te-negative);
  }

  .split-sep {
    color: var(--_te-text-muted);
  }

  .empty-row td {
    height: 84px;
    text-align: center;
    color: var(--_te-text-muted);
  }

  td.spacer-cell {
    padding: 0;
    border: none;
  }

  tbody tr.rec-divider-row td.rec-divider-cell {
    height: 31px;
    max-height: 31px;
    line-height: 28px;
    padding: 0 10px;
    background: color-mix(in srgb, var(--_te-positive-bg) 55%, var(--_te-bg-subtle));
    border-bottom: 1px solid color-mix(in srgb, var(--_te-positive) 45%, var(--_te-border));
    color: var(--_te-text);
    font-size: 11.5px;
  }

  tbody tr.rec-divider-row.in-progress td.rec-divider-cell {
    background: color-mix(in srgb, var(--_te-warning-bg) 65%, var(--_te-bg-subtle));
    border-top: 1px dashed color-mix(in srgb, var(--_te-warning) 55%, var(--_te-border));
    border-bottom: 1px solid color-mix(in srgb, var(--_te-warning) 60%, var(--_te-border));
  }

  tbody tr.rec-divider-row.in-progress.balanced td.rec-divider-cell {
    background: color-mix(in srgb, var(--_te-positive-bg) 72%, var(--_te-bg-subtle));
    border-top: 1px dashed color-mix(in srgb, var(--_te-positive) 55%, var(--_te-border));
    border-bottom: 1px solid color-mix(in srgb, var(--_te-positive) 60%, var(--_te-border));
  }

  .rec-divider-inner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  .rec-divider-badge {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    font-weight: 700;
    color: var(--_te-positive);
  }

  tbody tr.rec-divider-row.in-progress:not(.balanced) .rec-divider-badge {
    color: var(--_te-warning);
  }

  .rec-divider-sub {
    font-weight: 500;
    color: var(--_te-text-muted);
    margin-inline-start: 4px;
  }

  .rec-divider-right {
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    gap: 10px;
  }

  .rec-divider-link {
    padding: 0;
    border: none;
    background: transparent;
    font: inherit;
    font-weight: 600;
    color: var(--_te-accent);
    cursor: pointer;
  }

  .rec-divider-link:hover {
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  tbody tr.sched-due-row td {
    height: 31px;
    max-height: 31px;
    background: color-mix(in srgb, var(--_te-warning-bg) 35%, var(--_te-bg-subtle));
    color: var(--_te-text-muted);
    font-style: italic;
    border-bottom: 1px dashed var(--_te-border-strong);
  }

  tbody tr.sched-due-row td.te-neg {
    color: var(--_te-negative);
  }

  tbody tr.sched-due-row td.te-pos {
    color: var(--_te-positive);
  }

  tbody tr.sched-due-row.overdue td {
    background: color-mix(in srgb, var(--_te-negative-bg, #fee2e2) 28%, var(--_te-bg-subtle));
  }

  tbody tr.sched-due-row:hover td {
    background: var(--_te-bg-hover);
  }

  .sched-pill {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: 18px;
    line-height: 1;
    padding: 0 6px;
    border-radius: 999px;
    font-style: normal;
    font-size: 10px;
    font-weight: 700;
    vertical-align: middle;
    border: 1px solid var(--_te-border-strong);
    background: var(--_te-bg-surface);
    color: var(--_te-text-muted);
  }

  .sched-pill.overdue {
    color: var(--_te-negative);
    border-color: color-mix(in srgb, var(--_te-negative) 45%, transparent);
    background: color-mix(in srgb, var(--_te-negative) 12%, transparent);
  }

  .sched-pill.today {
    color: var(--_te-warning);
    border-color: color-mix(in srgb, var(--_te-warning) 45%, transparent);
    background: var(--_te-warning-bg);
  }

  .sched-inline-actions {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 22px;
    line-height: 1;
    vertical-align: middle;
    font-style: normal;
  }

  .sched-act-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: 21px;
    line-height: 1;
    padding: 0 7px;
    border-radius: 4px;
    border: 1px solid var(--_te-border-strong);
    background: var(--_te-bg-surface);
    color: var(--_te-text);
    font-family: inherit;
    font-size: 11px;
    font-weight: 600;
    white-space: nowrap;
    cursor: pointer;
  }

  .sched-act-btn:hover {
    background: var(--_te-bg-hover);
  }

  .sched-act-btn.primary {
    background: var(--_te-accent-strong);
    border-color: var(--_te-accent-strong);
    color: var(--_te-accent-fg);
  }

  .sched-narrow-only {
    display: none;
  }

  @container (width < 760px) {
    .col-num,
    .col-memo,
    .sched-wide-only,
    .rec-divider-sub {
      display: none;
    }

    .sched-narrow-only {
      display: inline-flex;
      align-items: center;
      gap: 2px;
    }

    .sched-narrow-only .sched-act-btn {
      padding: 0 5px;
      font-size: 10.5px;
    }

    tr.sched-due-row td.col-cat {
      overflow: visible;
      text-overflow: clip;
    }

    tr.sched-due-row td.col-rec .rec-pill {
      visibility: hidden;
    }
  }
`;
