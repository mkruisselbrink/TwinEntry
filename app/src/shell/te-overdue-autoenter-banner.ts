// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Workspace banner (`<te-overdue-autoenter-banner>`) prompting the user to post
 * overdue auto-enter scheduled transactions in one batch.
 */

import type { IsoDate } from '@twinentry/core';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html } from 'lit';
import { customElement, property } from 'lit/decorators.js';

/** Top-of-app banner (`<te-overdue-autoenter-banner>`) for reviewing and posting overdue `autoEnter` schedules. */
@customElement('te-overdue-autoenter-banner')
export class TeOverdueAutoenterBanner extends LitElement {
  static styles = [
    teTokensCss,
    css`
      :host {
        display: block;
      }

      .auto-enter-banner {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        flex-wrap: wrap;
        padding: 10px 14px;
        margin: 10px 16px 0;
        border-radius: var(--_te-radius-md);
        border: 1px solid var(--_te-warning);
        background: var(--_te-warning-bg);
        font-size: 13px;
      }

      .auto-enter-actions {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
      }
    `,
  ];

  @property({ type: Number })
  public count = 0;

  @property({ type: String })
  public referenceDate: IsoDate = '';

  protected render() {
    return html`
      <div class="auto-enter-banner" data-testid="overdue-autoenter-banner">
        <span>
          <strong>${this.count}</strong>
          overdue auto-enter ${this.count === 1 ? 'schedule is' : 'schedules are'} ready to post as
          of ${this.referenceDate}.
        </span>
        <div class="auto-enter-actions">
          <button
            type="button"
            class="te-btn te-btn-primary te-btn-sm"
            data-testid="enter-overdue-autoenter-btn"
            @click=${() =>
              this.dispatchEvent(new CustomEvent('enter-all', { bubbles: true, composed: true }))}
          >
            Enter ${this.count} Overdue
          </button>
          <button
            type="button"
            class="te-btn te-btn-sm"
            @click=${() =>
              this.dispatchEvent(
                new CustomEvent('review-schedules', { bubbles: true, composed: true }),
              )}
          >
            Review in Scheduled
          </button>
          <button
            type="button"
            class="te-btn te-btn-sm"
            @click=${() =>
              this.dispatchEvent(
                new CustomEvent('dismiss-banner', { bubbles: true, composed: true }),
              )}
          >
            Dismiss
          </button>
        </div>
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-overdue-autoenter-banner': TeOverdueAutoenterBanner;
  }
}
