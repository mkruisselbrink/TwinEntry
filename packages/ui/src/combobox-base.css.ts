// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Shared Shadow DOM stylesheet for `TeComboboxBase` subclasses (`<te-account-picker>`,
 * `<te-payee-picker>`, `<te-payee-input>`, `<te-institution-picker>`, `<te-commodity-picker>`).
 */

import { css } from 'lit';

export const teComboboxBaseCss = css`
  :host {
    display: block;
    min-width: 0;
    width: 100%;
  }

  .combo-wrap {
    position: relative;
    display: flex;
    align-items: center;
    min-width: 0;
    width: 100%;
  }

  .combo-input {
    width: 100%;
    min-width: 0;
    box-sizing: border-box;
    height: 29px;
    padding: 4px 24px 4px 8px;
    border: 1px solid var(--_te-border-strong);
    border-radius: var(--_te-radius-sm);
    background: var(--_te-bg-surface);
    color: var(--_te-text);
    font: inherit;
    font-size: 12px;
    text-overflow: ellipsis;
  }

  .combo-input:focus-visible {
    outline: 2px solid var(--_te-accent);
    outline-offset: -1px;
    border-color: var(--_te-accent);
  }

  .combo-input:disabled {
    opacity: 0.65;
    cursor: not-allowed;
    background: var(--_te-bg-subtle);
  }

  .chevron-btn {
    position: absolute;
    inset-inline-end: 2px;
    top: 50%;
    transform: translateY(-50%);
    width: 20px;
    height: 22px;
    padding: 0;
    border: none;
    background: transparent;
    color: var(--_te-text-muted);
    font-size: 11px;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  .chevron-btn:disabled {
    cursor: not-allowed;
    opacity: 0.5;
  }

  .dropdown {
    margin: 0;
    padding: 4px;
    border: 1px solid var(--_te-border-strong);
    border-radius: var(--_te-radius-md);
    background: var(--_te-bg-surface);
    color: var(--_te-text);
    box-shadow: 0 10px 28px rgba(15, 23, 42, 0.24);
    max-height: 260px;
    overflow-y: auto;
    overscroll-behavior: contain;
    box-sizing: border-box;
    font-size: 12px;
  }

  .dropdown:not(:popover-open) {
    display: none;
  }

  .group-lbl {
    padding: 5px 8px 3px;
    font-size: 10px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.03em;
    color: var(--_te-text-muted);
  }

  .opt {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 5px 8px;
    border-radius: var(--_te-radius-sm);
    cursor: pointer;
    user-select: none;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .opt:hover,
  .opt.active {
    background: var(--_te-bg-hover);
  }

  .opt.selected {
    background: var(--_te-bg-selected);
    color: var(--_te-accent);
    font-weight: 600;
  }

  .opt.create-hint {
    color: var(--_te-accent);
    font-style: italic;
    border-top: 1px solid var(--_te-border);
    margin-top: 2px;
  }

  .opt.create-hint:hover,
  .opt.create-hint.active {
    background: var(--_te-bg-hover);
    font-weight: 600;
  }

  .empty-msg {
    padding: 8px 10px;
    color: var(--_te-text-muted);
    font-size: 11.5px;
  }
`;
