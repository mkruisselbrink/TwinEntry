// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Stylesheet for the root TwinEntry shell (`<te-app>`).
 */

import { css } from 'lit';

export const teAppCss = css`
  :host {
    display: flex;
    flex-direction: column;
    width: 100vw;
    height: 100vh;
    height: 100dvh;
    background: var(--_te-bg-app);
    overflow: hidden;
  }

  .body-shell {
    display: flex;
    flex: 1;
    min-height: 0;
  }

  main.workspace {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
  }

  .workspace-content {
    flex: 1;
    min-height: 0;
    overflow: hidden;
  }

  .auto-enter-banner {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 7px 14px;
    background: color-mix(in srgb, var(--_te-accent) 12%, var(--_te-bg-surface));
    border-bottom: 1px solid color-mix(in srgb, var(--_te-accent) 35%, var(--_te-border));
    font-size: 12px;
    flex-shrink: 0;
  }

  .auto-enter-actions {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  .split-ledgers {
    display: grid;
    grid-template-columns: 1fr 1fr;
    height: 100%;
    gap: 0;
  }

  .split-ledgers > *:first-child {
    border-inline-end: 1px solid var(--_te-border-strong);
  }

  @media print {
    :host {
      display: block !important;
      width: auto !important;
      height: auto !important;
      overflow: visible !important;
      background: #ffffff !important;
    }
    te-topbar,
    te-nav-rail,
    te-toast,
    .auto-enter-banner {
      display: none !important;
    }
    .body-shell,
    main.workspace,
    .workspace-content {
      display: block !important;
      height: auto !important;
      overflow: visible !important;
    }
  }
`;
