// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Non-blocking Read-Only / Takeover banner (`<te-read-only-banner>`) shown when the
 * active ledger is held by another browser tab or was taken over by a peer tab.
 */

import type { ReadOnlyReason } from '@twinentry/state';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html } from 'lit';
import { customElement, property } from 'lit/decorators.js';

/** Status banner (`<te-read-only-banner>`) offering Take Over, Open as Copy, and All Ledgers actions. */
@customElement('te-read-only-banner')
export class TeReadOnlyBanner extends LitElement {
  static styles = [
    teTokensCss,
    css`
      :host {
        display: block;
      }

      .read-only-banner {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 8px 14px;
        background: var(
          --_te-bg-warn-subtle,
          color-mix(in srgb, orange 14%, var(--_te-bg-surface))
        );
        border-bottom: 1px solid var(--_te-border-strong);
        font-size: 12.5px;
        flex-wrap: wrap;
      }

      .read-only-banner-actions {
        display: inline-flex;
        align-items: center;
        gap: 8px;
      }
    `,
  ];

  @property({ attribute: false })
  public reason: ReadOnlyReason = null;

  private emit(name: string): void {
    this.dispatchEvent(new CustomEvent(name, { bubbles: true, composed: true }));
  }

  protected render() {
    return html`
      <div class="read-only-banner" role="status" data-testid="read-only-banner">
        <span>
          ${
            this.reason === 'taken_over'
              ? 'Another browser tab took over editing this ledger. This tab is now read-only.'
              : 'Viewing in Read-Only mode because this ledger is open in another tab.'
          }
        </span>
        <div class="read-only-banner-actions">
          <button
            type="button"
            class="te-btn te-btn-primary te-btn-sm"
            data-testid="read-only-take-over-btn"
            @click=${() => this.emit('take-over-ledger')}
          >
            Take Over Editing
          </button>
          <button
            type="button"
            class="te-btn te-btn-sm"
            data-testid="read-only-open-copy-btn"
            @click=${() => this.emit('open-as-copy')}
          >
            Open as Copy
          </button>
          <button
            type="button"
            class="te-btn te-btn-sm"
            @click=${() => this.emit('open-start-picker')}
          >
            All Ledgers
          </button>
        </div>
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-read-only-banner': TeReadOnlyBanner;
  }
}
