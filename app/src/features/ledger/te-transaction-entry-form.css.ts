// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Stylesheet for `<te-transaction-entry-form>`.
 */

import { css } from 'lit';

export const teTransactionEntryFormCss = css`
  .row-grid-top {
    display: grid;
    grid-template-columns: 145px 110px minmax(200px, 1fr);
    gap: 10px;
    align-items: end;
  }

  .row-grid-mid {
    display: grid;
    grid-template-columns: minmax(220px, 1.5fr) 156px 156px;
    gap: 10px;
    align-items: end;
  }

  .row-grid-bot {
    display: grid;
    grid-template-columns: 180px minmax(220px, 1fr);
    gap: 10px;
    align-items: end;
  }

  @media (max-width: 660px) {
    .row-grid-top,
    .row-grid-mid,
    .row-grid-bot {
      grid-template-columns: 1fr;
    }
  }

  .fx-bar {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
    gap: 10px;
    align-items: end;
    padding: 10px 12px;
    border-radius: var(--_te-radius-sm);
    background: var(--_te-bg-subtle);
    border: 1px solid var(--_te-border);
    font-size: 12px;
  }

  .fx-title {
    grid-column: 1 / -1;
    font-weight: 700;
    font-size: 12px;
  }

  .voided-notice {
    padding: 8px 10px;
    border-radius: var(--_te-radius-sm);
    background: var(--_te-warning-bg);
    border: 1px solid color-mix(in srgb, var(--_te-warning) 50%, var(--_te-border));
    font-size: 12px;
    color: var(--_te-text);
  }
`;
