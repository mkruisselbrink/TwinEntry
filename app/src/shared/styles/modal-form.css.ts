// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/** Shared Shadow-DOM stylesheet for labeled modal dialog forms. */

import { css } from 'lit';

/**
 * Shared Shadow-DOM styles for labeled modal dialog forms (`<te-account-dialog>`,
 * `<te-institution-dialog>`, and `<te-transaction-entry-form>`).
 */
export const teModalFormCss = css`
  :host {
    display: contents;
  }

  .dlg-form {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .grid-2 {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 10px;
    align-items: end;
  }

  .grid-3 {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr);
    gap: 10px;
    align-items: end;
  }

  @media (max-width: 620px) {
    .grid-2,
    .grid-3 {
      grid-template-columns: 1fr;
    }
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }

  .field-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }

  .field-label {
    font-size: 11px;
    font-weight: 600;
    color: var(--_te-text-muted);
  }

  .field-hint {
    font-size: 10px;
    color: var(--_te-text-muted);
  }

  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
    border: 0;
  }

  .dir-fieldset {
    margin: 0;
    padding: 0;
    border: none;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .dir-fieldset > legend {
    padding: 0;
    margin: 0 0 4px;
  }

  .dir-fieldset > legend.sr-only {
    margin: -1px;
  }

  .seg-group {
    box-sizing: border-box;
    display: grid;
    grid-template-columns: 1fr 1fr;
    height: 28px;
    padding: 2px;
    gap: 2px;
    border-radius: var(--_te-radius-sm);
    border: 1px solid var(--_te-border-strong);
    background: var(--_te-bg-subtle);
  }

  .seg-group:has(input:focus-visible) {
    outline: 2px solid var(--_te-accent);
    outline-offset: 1px;
  }

  .seg-opt {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 2px 8px;
    border-radius: calc(var(--_te-radius-sm) - 2px);
    font-size: 11.5px;
    font-weight: 600;
    color: var(--_te-text-muted);
    cursor: pointer;
    user-select: none;
    white-space: nowrap;
  }

  .seg-opt:hover {
    color: var(--_te-text);
  }

  .seg-opt:has(> input:checked) {
    background: var(--_te-accent-strong);
    color: var(--_te-accent-fg);
  }

  .seg-opt > input[type='radio'] {
    position: absolute;
    inset: 0;
    margin: 0;
    opacity: 0;
    cursor: pointer;
  }

  .checks-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 16px;
    padding: 8px 10px;
    border-radius: var(--_te-radius-sm);
    background: var(--_te-bg-subtle);
    border: 1px solid var(--_te-border);
    font-size: 12px;
  }

  .checks-row label {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    cursor: pointer;
  }

  .checks-row-strong {
    font-weight: 600;
  }

  .modal-lead {
    margin-top: 0;
  }

  .modal-actions-end {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 14px;
  }

  .error-msg {
    padding: 8px 10px;
    border-radius: var(--_te-radius-sm);
    background: color-mix(in srgb, var(--_te-negative) 12%, var(--_te-bg-surface));
    border: 1px solid var(--_te-negative);
    font-size: 12px;
    color: var(--_te-negative);
    font-weight: 500;
  }

  .modal-footer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding-top: 10px;
    border-top: 1px solid var(--_te-border);
  }

  .footer-group {
    display: flex;
    align-items: center;
    gap: 8px;
  }
`;
