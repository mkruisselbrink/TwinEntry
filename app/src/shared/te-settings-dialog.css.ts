// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/** Shadow DOM stylesheet for `<te-settings-dialog>`. */

import { css } from 'lit';

export const teSettingsDialogCss = css`
  .tabs-bar {
    display: flex;
    align-items: center;
    gap: 4px;
    border-bottom: 1px solid var(--_te-border);
    margin-bottom: 4px;
  }

  .tab-btn {
    position: relative;
    padding: 8px 12px;
    border: none;
    background: transparent;
    color: var(--_te-text-muted);
    font: inherit;
    font-size: 12.5px;
    font-weight: 600;
    cursor: pointer;
    white-space: nowrap;
  }

  .tab-btn:hover {
    color: var(--_te-text);
  }

  .tab-btn[aria-selected='true'] {
    color: var(--_te-accent);
  }

  .tab-btn[aria-selected='true']::after {
    content: '';
    position: absolute;
    inset: auto 4px -1px;
    border-block-end: 2px solid var(--_te-accent);
  }

  .tab-panel {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .tab-panel[hidden] {
    display: none;
  }

  .section-box {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px 12px;
    border-radius: var(--_te-radius-sm);
    background: var(--_te-bg-subtle);
    border: 1px solid var(--_te-border);
  }

  .section-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .section-title {
    font-size: 12px;
    font-weight: 700;
    color: var(--_te-text);
  }

  .criteria-list {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .criterion-row {
    display: grid;
    grid-template-columns: 36px minmax(120px, 1fr) 115px auto;
    gap: 6px;
    align-items: center;
  }

  .criterion-idx {
    font-size: 11px;
    font-weight: 600;
    color: var(--_te-text-muted);
  }

  .sort-actions {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .key-input-row {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .key-input-row input {
    flex: 1;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  }

  .privacy-note {
    margin: 0;
    padding: 8px 10px;
    border-radius: var(--_te-radius-sm);
    background: var(--_te-bg-subtle);
    border: 1px solid var(--_te-border);
    font-size: 12px;
    line-height: 1.45;
    color: var(--_te-text-muted);
  }

  .privacy-note a {
    color: var(--_te-accent);
  }
`;
