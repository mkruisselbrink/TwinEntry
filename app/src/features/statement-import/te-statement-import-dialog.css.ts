// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Shared Shadow DOM styles for `<te-statement-import-dialog>`.
 */

import { css } from 'lit';

export const teStatementImportDialogCss = css`
  .top-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(195px, 1fr));
    gap: 10px;
    align-items: end;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }

  .field label,
  .field-label {
    font-size: 11px;
    font-weight: 600;
    color: var(--_te-text-muted);
  }

  input[type='file'] {
    font: inherit;
    font-size: 12px;
    color: inherit;
  }

  details.paste-box {
    margin-block-start: 10px;
    padding: 8px 10px;
    border-radius: var(--_te-radius-sm);
    border: 1px solid var(--_te-border);
    background: var(--_te-bg-subtle);
    font-size: 12px;
  }

  details.paste-box summary {
    cursor: pointer;
    font-weight: 600;
    color: var(--_te-text-muted);
  }

  .paste-controls {
    margin-block-start: 8px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .paste-controls textarea {
    font: inherit;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 11px;
    min-height: 76px;
    resize: vertical;
  }

  .summary-strip {
    margin-block-start: 12px;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 12px;
    border-radius: var(--_te-radius-sm);
    border: 1px solid var(--_te-border);
    background: var(--_te-bg-subtle);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }

  .summary-badges {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }

  .alert-box {
    margin-block-start: 10px;
    padding: 8px 12px;
    border-radius: var(--_te-radius-sm);
    border: 1px solid var(--_te-negative);
    background: var(--_te-negative-bg);
    color: var(--_te-negative);
    font-size: 12px;
  }

  .warn-box {
    margin-block-start: 10px;
    padding: 8px 12px;
    border-radius: var(--_te-radius-sm);
    border: 1px solid var(--_te-border-strong);
    background: var(--_te-bg-subtle);
    color: var(--_te-text-muted);
    font-size: 11px;
  }

  .table-wrap {
    margin-block-start: 10px;
    max-block-size: min(360px, 52vh);
    overflow: auto;
    border: 1px solid var(--_te-border);
    border-radius: var(--_te-radius-sm);
    container-type: inline-size;
  }

  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 12px;
  }

  th {
    position: sticky;
    inset-block-start: 0;
    z-index: 1;
    background: var(--_te-bg-subtle);
    white-space: nowrap;
  }

  td {
    vertical-align: middle;
  }

  tr.row-muted {
    opacity: 0.58;
  }

  .num-col {
    text-align: right;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }

  .date-col {
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }

  .payee-primary {
    font-weight: 600;
    color: var(--_te-text);
  }

  .payee-sub {
    margin-block-start: 2px;
    font-size: 11px;
    color: var(--_te-text-muted);
  }

  .footer-bar {
    margin-block-start: 14px;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
  }

  .empty-box {
    margin-block-start: 12px;
    padding: 18px;
    text-align: center;
    border: 1px dashed var(--_te-border-strong);
    border-radius: var(--_te-radius-md);
    color: var(--_te-text-muted);
    font-size: 12px;
  }

  .sr-only {
    position: absolute;
    clip-path: inset(50%);
    overflow: hidden;
    width: 1px;
    height: 1px;
    margin: -1px;
    padding: 0;
    border: 0;
    white-space: nowrap;
  }

  .match-window-field {
    max-width: 130px;
  }

  .paste-actions {
    display: flex;
    justify-content: flex-end;
  }

  .disposition-col {
    width: 170px;
  }

  .counter-col {
    min-width: 210px;
  }
`;
