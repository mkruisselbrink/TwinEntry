// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/** Shadow DOM stylesheet for `<te-ledger-pane>`. */

import { css } from 'lit';

export const teLedgerPaneCss = css`
  :host {
    display: flex;
    flex-direction: column;
    container-type: inline-size;
    height: 100%;
    min-width: 0;
    gap: 8px;
    padding: 10px 12px;
  }

  .ledger-wrap {
    flex: 1;
    min-height: 180px;
  }

  .empty-ledger {
    padding: 20px;
    color: var(--_te-text-muted);
  }
`;
