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
    te-global-dialogs,
    te-overdue-autoenter-banner,
    te-read-only-banner {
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
