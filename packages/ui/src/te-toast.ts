// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/** Floating live-region toast notification component (`<te-toast>`). */

import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { teTokensCss } from './tokens.css.js';

/** Transient status/action toast banner anchored at the bottom of the viewport. */
@customElement('te-toast')
export class TeToast extends LitElement {
  static styles = [
    teTokensCss,
    css`
      :host {
        position: fixed;
        inset-block-end: 16px;
        inset-inline-end: 16px;
        z-index: 900;
        pointer-events: none;
      }

      .toast-layer {
        position: fixed;
        inset: auto 16px 16px auto;
        margin: 0;
        padding: 0;
        border: none;
        background: transparent;
        overflow: visible;
        pointer-events: none;
      }

      .toast {
        pointer-events: auto;
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 8px 14px;
        border-radius: var(--_te-radius-md);
        background: var(--_te-bg-surface);
        border: 1px solid var(--_te-border-strong);
        box-shadow: 0 10px 26px rgba(15, 23, 42, 0.25);
        font-size: 12px;
        font-weight: 500;
      }

      .toast.error {
        border-color: var(--_te-negative);
        background: var(--_te-negative-bg);
        color: var(--_te-negative);
      }
    `,
  ];

  @property({ type: String })
  public message = '';

  @property({ type: String })
  public tone: 'info' | 'error' = 'info';

  protected updated(changed: PropertyValues<this>): void {
    super.updated(changed);
    if (!changed.has('message')) return;
    const layer = this.renderRoot.querySelector<HTMLElement>('.toast-layer');
    if (!layer || typeof layer.showPopover !== 'function') return;
    try {
      if (this.message) {
        if (!layer.matches(':popover-open')) layer.showPopover();
      } else if (layer.matches(':popover-open')) {
        layer.hidePopover();
      }
    } catch {
      // Ignore popover state errors in non-supporting environments
    }
  }

  protected render() {
    return html`
      <div class="toast-layer" popover="manual">
        ${
          this.message
            ? html`
                <div
                  class="toast ${this.tone === 'error' ? 'error' : ''}"
                  role="status"
                  aria-live="polite"
                >
                  <span>${this.message}</span>
                </div>
              `
            : nothing
        }
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-toast': TeToast;
  }
}
