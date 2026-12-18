// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Layout and print styles for the Master-Detail Categorized Reports Hub (`<te-reports-view>`).
 */

import { css } from 'lit';

/** Shadow-DOM shell layout and print styles for `<te-reports-view>`. */
export const teReportsViewCss = css`
  :host {
    display: block;
    height: 100%;
    overflow: hidden;
  }

  .hub-shell {
    display: flex;
    height: 100%;
    min-height: 0;
  }

  .canvas {
    flex: 1;
    min-width: 0;
    height: 100%;
    overflow-y: auto;
    padding: 14px 20px 28px;
  }

  .wrap {
    max-width: 1240px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  @media print {
    :host,
    .hub-shell,
    .canvas,
    .wrap {
      display: block !important;
      max-width: none !important;
      height: auto !important;
      overflow: visible !important;
      padding: 0 !important;
    }
  }
`;
