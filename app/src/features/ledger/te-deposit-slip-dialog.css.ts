// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/** Shadow DOM stylesheet for `<te-deposit-slip-dialog>`. */

import { css } from 'lit';

export const teDepositSlipDialogCss = css`
  .lines-box {
    border: 1px solid var(--_te-border);
    border-radius: var(--_te-radius-md);
    padding: 10px 12px;
    background: var(--_te-bg-subtle);
    display: flex;
    flex-direction: column;
    gap: 8px;
    font-size: 12px;
  }

  .lines-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .lines-title {
    font-weight: 700;
    color: var(--_te-text);
  }

  .lines-col-headers {
    display: grid;
    grid-template-columns:
      minmax(130px, 1.3fr) 74px minmax(140px, 1.4fr) minmax(96px, 1fr)
      102px 28px;
    gap: 6px;
    padding: 0 2px 4px;
    font-size: 11px;
    font-weight: 600;
    color: var(--_te-text-muted);
    border-bottom: 1px solid var(--_te-border);
  }

  .lines-col-headers .num-hdr {
    text-align: right;
  }

  .deposit-line-row {
    display: grid;
    grid-template-columns:
      minmax(130px, 1.3fr) 74px minmax(140px, 1.4fr) minmax(96px, 1fr)
      102px 28px;
    gap: 6px;
    align-items: center;
  }

  .deposit-line-row > * {
    min-width: 0;
  }

  .remove-line-btn {
    width: 28px;
    padding: 0;
    justify-content: center;
  }

  .deposit-summary {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 12px;
    border-radius: var(--_te-radius-sm);
    background: var(--_te-bg-subtle);
    border: 1px solid var(--_te-border);
    font-size: 12px;
  }

  .deposit-total-val {
    font-size: 13.5px;
    font-weight: 700;
    color: var(--_te-positive);
  }

  @media (max-width: 720px) {
    .lines-col-headers {
      display: none;
    }

    .deposit-line-row {
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      padding-bottom: 8px;
      border-bottom: 1px solid var(--_te-border);
    }

    .deposit-line-row:last-child {
      padding-bottom: 0;
      border-bottom: none;
    }
  }
`;
