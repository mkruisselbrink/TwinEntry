// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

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
    grid-template-columns: 1fr 1fr;
    gap: 10px;
    align-items: end;
  }

  .grid-3 {
    display: grid;
    grid-template-columns: 1fr 1fr 1fr;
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
