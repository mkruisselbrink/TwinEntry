// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Shared styles for `<te-loan-dialog>`.
 */

import { css } from 'lit';

export const teLoanDialogCss = css`
  .tab-bar {
    display: flex;
    gap: 6px;
    border-bottom: 1px solid var(--_te-border);
    padding-bottom: 8px;
  }

  .tab-btn {
    padding: 5px 12px;
    border: 1px solid var(--_te-border-strong);
    border-radius: var(--_te-radius-sm);
    background: var(--_te-bg-subtle);
    color: var(--_te-text-muted);
    font: inherit;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
  }

  .tab-btn[aria-selected='true'] {
    background: var(--_te-accent-strong);
    border-color: var(--_te-accent-strong);
    color: var(--_te-accent-fg);
  }

  .section-box {
    border: 1px solid var(--_te-border);
    border-radius: var(--_te-radius-sm);
    padding: 10px 12px;
    background: var(--_te-bg-subtle);
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .section-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-size: 12px;
    font-weight: 700;
  }

  .sub-row {
    display: grid;
    grid-template-columns: minmax(0, 1.4fr) minmax(0, 0.8fr) minmax(0, 1.2fr) auto;
    gap: 6px;
    align-items: center;
  }

  .sub-row > * {
    min-width: 0;
  }

  .rate-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 0.8fr) auto;
    gap: 8px;
    align-items: center;
    font-size: 12px;
  }

  .hint-note {
    font-size: 11px;
    color: var(--_te-text-muted);
    line-height: 1.4;
  }

  .calc-btn {
    padding: 1px 6px;
    font-size: 10px;
  }

  .form-error {
    font-size: 12px;
  }

  .modal-footer-spaced {
    margin-top: 12px;
  }
`;
