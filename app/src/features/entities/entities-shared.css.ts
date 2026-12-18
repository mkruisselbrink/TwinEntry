// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/** Shared Shadow-DOM styles and ledger-navigation event helper for entity directory views. */

import { css } from 'lit';
import { teDataTableCss, teSurfaceCss } from '@twinentry/ui';

/**
 * Dispatches a composed `open-account-ledger` event up to `<te-app>` to open an
 * account or category register (optionally focused on a specific transaction/split).
 */
export function emitOpenAccountLedger(
  host: EventTarget,
  accountId: string,
  transactionId?: string,
  splitId?: string,
): void {
  host.dispatchEvent(
    new CustomEvent('open-account-ledger', {
      detail: { accountId, transactionId, splitId },
      bubbles: true,
      composed: true,
    }),
  );
}

/**
 * Shared Shadow-DOM styles for Accounts, Categories, Institutions, Payees, and Tags
 * workspace views and entity transaction tables.
 */
export const teEntitiesSharedCss = [
  teSurfaceCss,
  teDataTableCss,
  css`
    :host {
      display: flex;
      flex-direction: column;
      height: 100%;
      overflow-y: auto;
      padding: 16px 20px;
    }

    .wrap {
      width: 100%;
      max-width: 1240px;
      margin: 0 auto;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }

    .wrap.wrap-fill {
      flex: 1;
      min-height: 0;
      overflow: hidden;
    }

    .head-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }

    .head-title {
      margin: 0;
      font-size: 16px;
      font-weight: 700;
    }

    .card {
      overflow-x: auto;
      overflow-y: hidden;
    }

    .form-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      padding: 10px 12px;
      background: var(--_te-bg-subtle);
      border-bottom: 1px solid var(--_te-border);
    }

    th {
      padding: 8px 12px;
    }

    tr.selectable-row {
      cursor: pointer;
    }

    tr.selectable-row:hover td {
      background: var(--_te-bg-hover);
    }

    tr.selected td {
      background: var(--_te-bg-selected);
    }

    tr.selectable-row:focus-visible {
      outline: 2px solid var(--_te-accent);
      outline-offset: -2px;
    }

    .split-master {
      flex: 1;
      min-height: 0;
      display: grid;
      grid-template-columns: minmax(300px, 380px) 1fr;
      grid-template-rows: minmax(0, 1fr);
      gap: 14px;
    }

    .split-pane-card {
      display: flex;
      flex-direction: column;
      min-height: 0;
      height: 100%;
      overflow: hidden;
    }

    .pane-scroll {
      flex: 1;
      min-height: 0;
      overflow-y: auto;
      overscroll-behavior: contain;
    }

    .pane-scroll thead th {
      position: sticky;
      inset-block-start: 0;
      z-index: 1;
    }

    @media (max-width: 900px) {
      .wrap.wrap-fill {
        overflow: visible;
      }

      .split-master {
        grid-template-columns: 1fr;
        grid-template-rows: auto auto;
      }

      .split-pane-card {
        height: auto;
        max-height: 60vh;
      }
    }

    .swatch {
      display: inline-block;
      width: 11px;
      height: 11px;
      border-radius: 999px;
      margin-right: 6px;
      vertical-align: middle;
    }

    .ledger-link {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      padding: 1px 5px;
      margin: -1px -5px;
      border: none;
      border-radius: var(--_te-radius-sm);
      background: transparent;
      color: var(--_te-accent);
      font: inherit;
      font-weight: 500;
      text-align: left;
      cursor: pointer;
      text-decoration: underline;
      text-decoration-color: transparent;
      text-underline-offset: 2px;
    }

    .ledger-link:hover {
      background: var(--_te-bg-hover);
      text-decoration-color: currentColor;
    }

    .ledger-link:focus-visible {
      outline: 2px solid var(--_te-accent);
      outline-offset: 1px;
    }

    .link-stack {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 8px;
    }

    .transfer-prefix {
      color: var(--_te-text-muted);
      font-size: 11px;
    }

    tr.tree-root-row td {
      background: color-mix(in srgb, var(--_te-bg-subtle) 78%, var(--_te-bg-surface));
      font-weight: 700;
      border-bottom: 1px solid var(--_te-border-strong);
    }

    .tree-cell {
      display: inline-flex;
      align-items: center;
      gap: 5px;
    }

    .tree-toggle {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 18px;
      height: 18px;
      padding: 0;
      border: 1px solid transparent;
      border-radius: 3px;
      background: transparent;
      color: var(--_te-text-muted);
      font-size: 11px;
      cursor: pointer;
      flex-shrink: 0;
    }

    .tree-toggle:hover {
      background: var(--_te-bg-hover);
      border-color: var(--_te-border);
      color: var(--_te-text);
    }

    .tree-spacer {
      display: inline-block;
      width: 18px;
      flex-shrink: 0;
    }

    .tree-branch {
      color: var(--_te-text-muted);
      font-size: 11px;
    }

    .head-actions {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }

    .head-meta {
      font-size: 12px;
      color: var(--_te-text-muted);
    }

    .show-closed-label {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-size: 12px;
      color: var(--_te-text-muted);
      cursor: pointer;
    }

    .form-bar-compact {
      padding-bottom: 8px;
    }

    .input-full {
      width: 100%;
    }

    .input-flex {
      flex: 1;
    }

    .muted-cell {
      color: var(--_te-text-muted);
    }

    .muted-right {
      color: var(--_te-text-muted);
      text-align: right;
    }

    .nowrap {
      white-space: nowrap;
    }

    .total-strong {
      font-weight: 600;
    }

    .ledger-link.tree-link {
      color: var(--_te-text);
      font-weight: 600;
    }

    .ledger-link.tree-link-parent {
      color: var(--_te-text);
      font-weight: 700;
    }

    .reconcile-cell {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }

    .match-badge {
      margin-inline-start: 6px;
    }

    .inline-field {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }

    .picker-cat {
      width: 220px;
    }

    .picker-payee {
      width: 200px;
    }

    .empty-pane {
      padding: 18px;
    }
  `,
];
