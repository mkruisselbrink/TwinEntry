// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Stylesheet for `<te-prices-view>`.
 */

import { css } from 'lit';

export const tePricesViewCss = css`
  :host {
    display: block;
    height: 100%;
    overflow-y: auto;
    padding: 16px 20px 28px;
  }

  .wrap {
    max-width: 1180px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .head-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  .head-title {
    margin: 0;
    font-size: 16px;
    font-weight: 700;
  }

  .form-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    gap: 8px;
    padding: 12px 14px;
    background: var(--_te-bg-subtle);
    border-bottom: 1px solid var(--_te-border);
  }

  .field-lbl {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 11px;
    font-weight: 600;
    color: var(--_te-text-muted);
  }
`;
