// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Modal configuration dialog (`<te-finnhub-settings-dialog>`) for managing a personal
 * Finnhub API key stored strictly in `localStorage` (`'twin-entry:finnhub-api-key'`).
 */

import '@twinentry/ui';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import {
  loadFinnhubApiKey,
  saveFinnhubApiKey,
} from '../state/quote-provider.js';
import { teModalFormCss } from '../styles/modal-form.css.js';

export interface FinnhubKeySavedDetail {
  readonly apiKey: string;
  readonly fetchNow: boolean;
}

@customElement('te-finnhub-settings-dialog')
export class TeFinnhubSettingsDialog extends LitElement {
  static styles = [
    teTokensCss,
    teModalFormCss,
    css`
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
    `,
  ];

  @state()
  private open = false;

  @state()
  private apiKeyInput = '';

  @state()
  private hadSavedKey = false;

  @state()
  private revealKey = false;

  public openModal(): void {
    const current = loadFinnhubApiKey();
    this.apiKeyInput = current;
    this.hadSavedKey = Boolean(current);
    this.revealKey = false;
    this.open = true;
    queueMicrotask(() => {
      void this.updateComplete.then(() => {
        this.renderRoot
          .querySelector<HTMLInputElement>('[data-testid="finnhub-api-key-input"]')
          ?.focus();
      });
    });
  }

  public closeModal(): void {
    this.open = false;
    this.revealKey = false;
  }

  private saveAndEmit(fetchNow: boolean): void {
    const trimmed = this.apiKeyInput.trim();
    saveFinnhubApiKey(trimmed);
    this.closeModal();
    this.dispatchEvent(
      new CustomEvent<FinnhubKeySavedDetail>('finnhub-key-saved', {
        detail: { apiKey: trimmed, fetchNow: Boolean(trimmed && fetchNow) },
        bubbles: true,
        composed: true,
      })
    );
  }

  protected render() {
    if (!this.open) {
      return html`<te-modal
        .open=${false}
        modalTitle="Finnhub Quote API Key"
        maxWidth="520px"
        dialogTestId="finnhub-settings-modal"
      ></te-modal>`;
    }

    return html`
      <te-modal
        .open=${this.open}
        modalTitle="Online Security Quotes (Finnhub)"
        maxWidth="520px"
        dialogTestId="finnhub-settings-modal"
        @close-modal=${() => this.closeModal()}
      >
        <form
          class="dlg-form"
          @submit=${(e: Event) => {
            e.preventDefault();
            this.saveAndEmit(true);
          }}
        >
          <p class="privacy-note">
            Enter a free personal API key from
            <a href="https://finnhub.io" target="_blank" rel="noopener noreferrer">
              finnhub.io
            </a>
            (60 requests/min for US stocks &amp; ETFs). Your key is stored only in this
            browser's <code>localStorage</code> — never inside <code>.kmy</code> files —
            and requests send only ticker symbols directly from your browser.
          </p>

          <div class="field">
            <div class="field-head">
              <label class="field-label" for="finnhub-key-field">
                Finnhub API Key
              </label>
              <button
                type="button"
                class="te-btn te-btn-sm"
                aria-pressed=${this.revealKey ? 'true' : 'false'}
                @click=${() => {
                  this.revealKey = !this.revealKey;
                }}
              >
                ${this.revealKey ? 'Hide Key' : 'Show Key'}
              </button>
            </div>
            <div class="key-input-row">
              <input
                id="finnhub-key-field"
                type=${this.revealKey ? 'text' : 'password'}
                class="te-input"
                autofocus
                autocomplete="off"
                autocorrect="off"
                autocapitalize="none"
                spellcheck="false"
                placeholder="Paste Finnhub API key…"
                data-testid="finnhub-api-key-input"
                .value=${this.apiKeyInput}
                @input=${(e: Event) => {
                  this.apiKeyInput = (e.currentTarget as HTMLInputElement).value;
                }}
              />
            </div>
          </div>

          <div class="modal-footer">
            <div class="footer-group">
              ${this.hadSavedKey
                ? html`
                    <button
                      type="button"
                      class="te-btn te-btn-danger"
                      data-testid="finnhub-clear-btn"
                      @click=${() => {
                        this.apiKeyInput = '';
                        this.saveAndEmit(false);
                      }}
                    >
                      Remove Saved Key
                    </button>
                  `
                : html`<span></span>`}
            </div>

            <div class="footer-group">
              <button
                type="button"
                class="te-btn"
                data-testid="finnhub-cancel-btn"
                @click=${() => this.closeModal()}
              >
                Cancel
              </button>
              <button
                type="button"
                class="te-btn"
                ?disabled=${!this.apiKeyInput.trim()}
                @click=${() => this.saveAndEmit(false)}
              >
                Save Only
              </button>
              <button
                type="submit"
                class="te-btn te-btn-primary"
                data-testid="finnhub-save-btn"
                ?disabled=${!this.apiKeyInput.trim()}
              >
                Save &amp; Fetch Quotes
              </button>
            </div>
          </div>
        </form>
      </te-modal>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-finnhub-settings-dialog': TeFinnhubSettingsDialog;
  }
}
