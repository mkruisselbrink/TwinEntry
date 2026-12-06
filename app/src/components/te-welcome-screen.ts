// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * First-run Welcome / Get Started screen (`<te-welcome-screen>`).
 *
 * Shown on normal startup when no working book is stored in IndexedDB yet, so
 * sample demo data is never flashed or loaded without explicit user opt-in.
 */

import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html } from 'lit';
import { customElement } from 'lit/decorators.js';

/** Initial landing screen (`<te-welcome-screen>`) for opening `.kmy` files, creating a new book, or launching the demo. */
@customElement('te-welcome-screen')
export class TeWelcomeScreen extends LitElement {
  static styles = [
    teTokensCss,
    css`
      :host {
        display: flex;
        align-items: center;
        justify-content: center;
        height: 100%;
        padding: 24px;
        box-sizing: border-box;
        background: var(--_te-bg-app);
      }

      .card {
        width: min(520px, 100%);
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
        margin-top: 4px;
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

      .privacy-note {
        margin: 4px 0 0;
        padding-top: 12px;
        border-top: 1px solid var(--_te-border);
        font-size: 11.5px;
        color: var(--_te-text-muted);
        line-height: 1.45;
      }

      @media (max-width: 520px) {
        .secondary-row {
          grid-template-columns: 1fr;
        }
      }
    `,
  ];

  private emit(name: string): void {
    this.dispatchEvent(new CustomEvent(name, { bubbles: true, composed: true }));
  }

  protected render() {
    return html`
      <section class="card" data-testid="welcome-screen" aria-labelledby="welcome-title">
        <div>
          <h1 id="welcome-title" class="brand">Welcome to TwinEntry</h1>
        </div>
        <p class="lead">
          Open an existing KMyMoney (<code>.kmy</code> / <code>.xml</code>) file, start a blank
          double-entry ledger, or explore the sample household book.
        </p>

        <div class="actions">
          <button
            type="button"
            class="te-btn te-btn-primary"
            data-testid="welcome-open-kmy-btn"
            @click=${() => this.emit('open-kmy')}
          >
            Open .kmy / .xml File…
          </button>

          <div class="secondary-row">
            <button
              type="button"
              class="te-btn"
              data-testid="welcome-new-book-btn"
              @click=${() => this.emit('create-new-book')}
            >
              Create Blank Book
            </button>
            <button
              type="button"
              class="te-btn"
              data-testid="welcome-load-demo-btn"
              @click=${() => this.emit('load-demo-book')}
            >
              Explore Demo Book
            </button>
          </div>
        </div>

        <p class="privacy-note">
          100% local-first &amp; offline-capable: your financial files stay on your device and are
          never uploaded to a server.
        </p>
      </section>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-welcome-screen': TeWelcomeScreen;
  }
}
