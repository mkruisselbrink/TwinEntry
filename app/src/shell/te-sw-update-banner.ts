// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Dismissible Service Worker update & offline preload status banner (`<te-sw-update-banner>`)
 * wrapping `<sbus-status-banner>` for `ShellWindowController`.
 */

import 'stagebus/define/sbus-status-banner';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, html, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';

/** Full-width dismissible PWA update / offline chunk preload banner (`<te-sw-update-banner>`). */
@customElement('te-sw-update-banner')
export class TeSwUpdateBanner extends LitElement {
  static styles = [teTokensCss];

  @property({ type: String })
  public message = '';

  @property({ type: Boolean })
  public showUpdateActions = false;

  @property({ type: Boolean })
  public offline = false;

  private emit(name: string): void {
    this.dispatchEvent(new CustomEvent(name, { bubbles: true, composed: true }));
  }

  protected render() {
    if (!this.message) return nothing;
    return html`
      <sbus-status-banner
        data-testid="sw-update-banner"
        .open=${true}
        .tone=${this.offline ? 'warning' : 'info'}
        .message=${this.message}
      >
        ${
          this.showUpdateActions
            ? html`
                <button
                  slot="actions"
                  type="button"
                  class="te-btn te-btn-primary te-btn-sm"
                  data-testid="sw-update-btn"
                  @click=${() => this.emit('apply-sw-update')}
                >
                  Reload to Update
                </button>
                <button
                  slot="actions"
                  type="button"
                  class="te-btn te-btn-sm"
                  data-testid="sw-update-dismiss-btn"
                  @click=${() => this.emit('dismiss-sw-update')}
                >
                  Dismiss
                </button>
              `
            : html`
                <button
                  slot="actions"
                  type="button"
                  class="te-btn te-btn-sm"
                  data-testid="sw-offline-reload-btn"
                  @click=${() => this.emit('apply-sw-update')}
                >
                  Retry
                </button>
              `
        }
      </sbus-status-banner>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-sw-update-banner': TeSwUpdateBanner;
  }
}
