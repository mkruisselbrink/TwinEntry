// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { css } from 'lit';

export const teTransactionFilterPanelCss = css`
  :host {
    display: block;
  }

  .tabs {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    border-bottom: 1px solid var(--_te-border);
    padding-bottom: 8px;
    margin-bottom: 12px;
  }

  .tab-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 5px 10px;
    border-radius: var(--_te-radius-sm);
    border: 1px solid var(--_te-border);
    background: var(--_te-bg-surface);
    color: var(--_te-text-muted);
    font: inherit;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
  }

  .tab-btn:hover {
    background: var(--_te-bg-hover);
    color: var(--_te-text);
  }

  .tab-btn.active {
    background: var(--_te-accent-strong);
    border-color: var(--_te-accent-strong);
    color: var(--_te-accent-fg);
  }

  .tab-badge {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 16px;
    height: 16px;
    padding: 0 4px;
    border-radius: 999px;
    font-size: 10px;
    font-weight: 700;
    background: color-mix(in srgb, currentColor 18%, transparent);
  }

  .grid-2 {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px 14px;
  }

  @media (max-width: 640px) {
    .grid-2 {
      grid-template-columns: 1fr;
    }
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .field label {
    font-size: 11px;
    font-weight: 600;
    color: var(--_te-text-muted);
  }

  .checks-row {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    align-items: center;
    margin-top: 6px;
  }

  .check-item {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    cursor: pointer;
    user-select: none;
  }

  .preset-row {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: center;
    margin-top: 6px;
  }

  .checklist-box {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .checklist-toolbar {
    display: flex;
    gap: 6px;
    align-items: center;
  }

  .checklist-toolbar input {
    flex: 1;
    min-width: 0;
  }

  .checklist-scroll {
    max-height: 190px;
    overflow-y: auto;
    border: 1px solid var(--_te-border);
    border-radius: var(--_te-radius-sm);
    padding: 6px 8px;
    display: flex;
    flex-direction: column;
    gap: 4px;
    background: var(--_te-bg-subtle);
  }

  .checklist-empty {
    font-size: 12px;
    color: var(--_te-text-muted);
    padding: 8px 4px;
  }

  .summary-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-top: 10px;
    padding-top: 8px;
    border-top: 1px dashed var(--_te-border);
    font-size: 11px;
    color: var(--_te-text-muted);
  }

  .section-title {
    font-size: 12px;
    font-weight: 700;
    margin: 0 0 6px;
    color: var(--_te-text);
  }

  .input-error {
    font-size: 11px;
    color: var(--_te-negative);
  }
`;
