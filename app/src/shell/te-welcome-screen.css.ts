// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/** Shadow DOM stylesheet for the Start / Recent Ledgers picker (`<te-welcome-screen>`). */

import { css } from 'lit';

export const teWelcomeScreenCss = css`
  :host {
    display: flex;
    align-items: center;
    justify-content: center;
    height: 100%;
    padding: 24px;
    box-sizing: border-box;
    background: var(--_te-bg-app);
    overflow-y: auto;
  }

  .card {
    width: min(640px, 100%);
    padding: 28px 30px;
    background: var(--_te-bg-surface);
    border: 1px solid var(--_te-border);
    border-radius: var(--_te-radius-lg);
    box-shadow: 0 12px 32px color-mix(in srgb, black 10%, transparent);
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .brand {
    font-size: 20px;
    font-weight: 800;
    letter-spacing: -0.02em;
    margin: 0;
  }

  .lead {
    margin: 0;
    font-size: 13.5px;
    line-height: 1.5;
    color: var(--_te-text-muted);
  }

  .actions {
    display: flex;
    flex-direction: column;
    gap: 10px;
    margin-top: 2px;
  }

  .actions .te-btn {
    justify-content: center;
    padding: 10px 14px;
    font-size: 13px;
  }

  .secondary-row {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
  }

  .recent-section {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding-top: 12px;
    border-top: 1px solid var(--_te-border);
  }

  .recent-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .recent-title {
    margin: 0;
    font-size: 12.5px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--_te-text-muted);
  }

  .recent-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
    max-height: 280px;
    overflow-y: auto;
  }

  .recent-card {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 12px;
    border-radius: var(--_te-radius-md);
    border: 1px solid var(--_te-border);
    background: var(--_te-bg-subtle);
  }

  .recent-main {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
    flex: 1;
  }

  .recent-name-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
  }

  .recent-name {
    font-size: 13.5px;
    font-weight: 700;
    color: var(--_te-text);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .recent-meta {
    font-size: 11.5px;
    color: var(--_te-text-muted);
    font-variant-numeric: tabular-nums;
  }

  .recent-actions {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
  }

  .recent-link {
    text-decoration: none;
  }

  .privacy-note {
    margin: 2px 0 0;
    padding-top: 12px;
    border-top: 1px solid var(--_te-border);
    font-size: 11.5px;
    color: var(--_te-text-muted);
    line-height: 1.45;
  }

  @media (max-width: 560px) {
    .secondary-row {
      grid-template-columns: 1fr;
    }

    .recent-card {
      flex-direction: column;
      align-items: flex-start;
    }

    .recent-actions {
      width: 100%;
      justify-content: flex-end;
    }
  }
`;
