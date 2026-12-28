// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/** Shadow DOM stylesheet for `<te-topbar>`. */

import { css } from 'lit';

export const teTopbarCss = css`
  :host {
    display: block;
  }

  header.topbar {
    container: topbar / inline-size;
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    min-block-size: calc(max(39px, var(--_wco-height, 0px), env(titlebar-area-height, 0px)) + 1px);
    padding-inline-start: max(
      12px,
      calc(max(var(--_wco-left, 0px), env(titlebar-area-x, 0px)) + 8px)
    );
    padding-inline-end: max(
      12px,
      calc(
        max(
            var(--_wco-right, 0px),
            100% - env(titlebar-area-x, 0px) - env(titlebar-area-width, 100%)
          ) +
          8px
      )
    );
    background: var(--_te-bg-subtle);
    border-bottom: 1px solid var(--_te-border-strong);
    user-select: none;
    -webkit-app-region: drag;
    app-region: drag;
  }

  header.topbar[data-wco-active] {
    gap: 6px;
  }

  header.topbar button,
  header.topbar input,
  header.topbar te-drive-menu {
    -webkit-app-region: no-drag;
    app-region: no-drag;
    flex-shrink: 0;
    white-space: nowrap;
  }

  .brand {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    flex-shrink: 0;
    font-size: 13px;
    font-weight: 800;
    letter-spacing: -0.01em;
  }

  .book-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 1;
    min-inline-size: 0;
    padding: 2px 8px;
    border-radius: var(--_te-radius-sm);
    background: var(--_te-bg-surface);
    border: 1px solid var(--_te-border);
    font: inherit;
    font-size: 12px;
    color: inherit;
    white-space: nowrap;
    cursor: pointer;
  }

  .book-pill:hover {
    background: var(--_te-bg-hover);
    border-color: var(--_te-border-strong);
  }

  .book-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-inline-size: 180px;
  }

  .tab-strip {
    display: flex;
    align-items: center;
    gap: 4px;
    overflow-x: auto;
    scrollbar-width: none;
    flex: 1 1 64px;
    min-inline-size: 32px;
  }

  .tab-strip button:focus-visible {
    outline-offset: -2px;
  }

  .tab-pill {
    display: inline-flex;
    align-items: center;
    border-radius: var(--_te-radius-sm);
    border: 1px solid transparent;
  }

  .tab-pill:hover {
    background: var(--_te-bg-hover);
  }

  .tab-pill.active {
    background: var(--_te-bg-surface);
    border-color: var(--_te-border-strong);
  }

  .acct-tab {
    display: inline-flex;
    align-items: center;
    min-block-size: 24px;
    padding: 0 8px;
    border: none;
    background: transparent;
    font-size: 12px;
    color: var(--_te-text-muted);
    cursor: pointer;
    white-space: nowrap;
  }

  .tab-pill.active .acct-tab {
    color: var(--_te-text);
    font-weight: 600;
  }

  .tab-close {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 18px;
    height: 20px;
    padding: 0;
    margin-inline-end: 2px;
    border: none;
    border-radius: 3px;
    background: transparent;
    color: var(--_te-text-muted);
    font-size: 11px;
    cursor: pointer;
  }

  .tab-close:hover {
    background: var(--_te-bg-subtle);
    color: var(--_te-text);
  }

  .theme-label-short {
    display: none;
    user-select: none;
  }

  @container topbar (inline-size < 1220px) {
    .brand {
      display: none;
    }

    .te-btn-sm {
      padding-inline: 7px;
    }

    .theme-label-long {
      position: absolute;
      inline-size: 1px;
      block-size: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }

    .theme-label-short {
      display: inline;
    }
  }
`;
