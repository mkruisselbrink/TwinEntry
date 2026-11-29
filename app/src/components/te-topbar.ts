// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * 40px application topbar (`<te-topbar>`) supporting `window-controls-overlay` insets,
 * `.kmy` Open/Save controls, open account tab strip with close buttons, 2-pane split
 * toggle, Quick Switcher, Undo/Redo, Theme toggle, and Service Worker update prompt.
 */

import type { Account } from '@twinentry/core';
import type { BookDurabilityStatus } from '@twinentry/state';
import { teTokensCss, type ThemePreference } from '@twinentry/ui';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';

@customElement('te-topbar')
export class TeTopbar extends LitElement {
  static styles = [
    teTokensCss,
    css`
      :host {
        display: block;
      }

      header.topbar {
        display: flex;
        align-items: center;
        gap: 8px;
        height: 40px;
        min-height: 40px;
        padding: 0 12px;
        background: var(--_te-bg-subtle);
        border-bottom: 1px solid var(--_te-border-strong);
        user-select: none;
        -webkit-app-region: drag;
      }

      header.topbar button,
      header.topbar input {
        -webkit-app-region: no-drag;
        flex-shrink: 0;
        white-space: nowrap;
      }

      .brand {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        flex-shrink: 0;
        font-size: 13px;
        font-weight: 800;
        letter-spacing: -0.01em;
      }

      .book-pill {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        flex-shrink: 0;
        padding: 2px 8px;
        border-radius: var(--_te-radius-sm);
        background: var(--_te-bg-surface);
        border: 1px solid var(--_te-border);
        font-size: 12px;
        white-space: nowrap;
      }

      .tab-strip {
        display: flex;
        align-items: center;
        gap: 4px;
        overflow-x: auto;
        flex: 1;
        min-width: 0;
      }

      .tab-pill {
        display: inline-flex;
        align-items: center;
        border-radius: var(--_te-radius-sm);
        border: 1px solid transparent;
      }

      .tab-pill:hover {
        background: var(--_te-bg-hover);
      }

      .tab-pill.active {
        background: var(--_te-bg-surface);
        border-color: var(--_te-border-strong);
      }

      .acct-tab {
        display: inline-flex;
        align-items: center;
        height: 24px;
        padding: 0 8px;
        border: none;
        background: transparent;
        font-size: 12px;
        color: var(--_te-text-muted);
        cursor: pointer;
        white-space: nowrap;
      }

      .tab-pill.active .acct-tab {
        color: var(--_te-text);
        font-weight: 600;
      }

      .tab-close {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 18px;
        height: 20px;
        padding: 0;
        margin-inline-end: 2px;
        border: none;
        border-radius: 3px;
        background: transparent;
        color: var(--_te-text-muted);
        font-size: 11px;
        cursor: pointer;
      }

      .tab-close:hover {
        background: var(--_te-bg-subtle);
        color: var(--_te-text);
      }
    `,
  ];

  @property({ type: Number })
  public wcoInsetLeft = 0;

  @property({ type: String })
  public bookName = 'Maple Household.kmy';

  @property({ type: Boolean })
  public hasUnsavedChanges = false;

  @property({ type: Boolean })
  public supportsDirectSave = false;

  @property({ type: Boolean })
  public isMemoryFallback = false;

  @property({ attribute: false })
  public durabilityStatus?: BookDurabilityStatus;

  @property({ attribute: false })
  public accounts: Readonly<Record<string, Account>> = {};

  @property({ attribute: false })
  public openAccountTabs: readonly string[] = [];

  @property({ type: String })
  public activeAccountId = '';

  @property({ type: Boolean })
  public isLedgerViewActive = false;

  @property({ type: Boolean })
  public splitActive = false;

  @property({ type: Boolean })
  public canUndo = false;

  @property({ type: Boolean })
  public canRedo = false;

  @property({ type: String })
  public themePref: ThemePreference = 'system';

  @property({ type: Boolean })
  public hasActiveBook = true;

  @property({ type: Boolean })
  public swUpdateReady = false;

  private emit(name: string, detail?: unknown): void {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }

  public clickFallbackFileInput(): void {
    const input = this.renderRoot.querySelector<HTMLInputElement>('#hidden-kmy-input');
    input?.click();
  }

  private renderDurabilityBadge() {
    if (this.durabilityStatus) {
      const s = this.durabilityStatus;
      const toneClass = s.tone === 'ok' ? 'te-badge-ok' : s.tone === 'warn' ? 'te-badge-warn' : '';
      return html`<span
        class="te-badge ${toneClass}"
        data-testid=${s.isUnsavedBadge ? 'unsaved-badge' : 'durability-badge'}
        title=${s.tooltip}
      >
        ${s.label}
      </span>`;
    }
    return this.hasUnsavedChanges
      ? html`<span class="te-badge te-badge-warn" data-testid="unsaved-badge">
          ${this.supportsDirectSave ? 'Unsaved' : 'Unexported'}
        </span>`
      : html`<span class="te-badge te-badge-ok" data-testid="durability-badge">Synced</span>`;
  }

  protected render() {
    const canCloseTabs = this.openAccountTabs.length > 1;

    return html`
      <header
        class="topbar"
        data-doc-region="topbar"
        style="padding-inline-start:${Math.max(12, this.wcoInsetLeft + 12)}px"
      >
        <button
          type="button"
          class="te-btn te-btn-sm"
          aria-label="Toggle navigation sidebar"
          title="Toggle navigation sidebar"
          @click=${() => this.emit('toggle-nav')}
        >
          ☰
        </button>

        <span class="brand">TwinEntry</span>

        ${
          this.hasActiveBook
            ? html`
                <span class="book-pill" data-testid="book-pill">
                  <strong>${this.bookName}</strong>
                  ${this.renderDurabilityBadge()}
                  ${
                    this.isMemoryFallback
                      ? html`<span
                          class="te-badge te-badge-warn"
                          data-testid="memory-fallback-badge"
                          title="Browser storage unavailable; changes live in memory until exported"
                        >
                          Memory only
                        </span>`
                      : nothing
                  }
                </span>
              `
            : nothing
        }

        <input
          id="hidden-kmy-input"
          type="file"
          accept=".kmy,.xml"
          hidden
          @change=${(e: Event) => {
            const input = e.currentTarget as HTMLInputElement;
            const file = input.files?.[0];
            input.value = '';
            if (file) this.emit('import-kmy-file', { file });
          }}
        />

        <button
          type="button"
          class="te-btn te-btn-sm"
          data-testid="open-kmy-btn"
          @click=${() => this.emit('open-kmy')}
        >
          Open .kmy
        </button>

        <button
          type="button"
          class="te-btn te-btn-primary te-btn-sm"
          data-testid="save-kmy-btn"
          ?disabled=${!this.hasActiveBook}
          @click=${() => this.emit('save-kmy')}
        >
          ${this.supportsDirectSave ? 'Save' : 'Export .kmy'}
        </button>

        <div class="tab-strip" role="tablist" aria-label="Open ledger accounts">
          ${this.openAccountTabs.map((tabId) => {
            const acct = this.accounts[tabId];
            if (!acct) return nothing;
            const active = this.isLedgerViewActive && this.activeAccountId === tabId;
            return html`
              <div class="tab-pill ${active ? 'active' : ''}">
                <button
                  type="button"
                  role="tab"
                  aria-selected=${active ? 'true' : 'false'}
                  class="acct-tab"
                  @click=${() => this.emit('select-account-tab', { accountId: tabId })}
                >
                  <span>${acct.name}</span>
                </button>
                ${
                  canCloseTabs
                    ? html`<button
                        type="button"
                        class="tab-close"
                        aria-label="Close ${acct.name} tab"
                        title="Close tab"
                        @click=${(e: Event) => {
                          e.stopPropagation();
                          this.emit('close-account-tab', { accountId: tabId });
                        }}
                      >
                        ×
                      </button>`
                    : nothing
                }
              </div>
            `;
          })}
        </div>

        ${
          this.swUpdateReady
            ? html`<button
                type="button"
                class="te-btn te-btn-primary te-btn-sm"
                data-testid="sw-update-btn"
                @click=${() => this.emit('apply-sw-update')}
              >
                Update ready — Reload
              </button>`
            : nothing
        }

        <button
          type="button"
          class="te-btn te-btn-sm"
          title="Toggle side-by-side 2-pane ledger view"
          data-testid="split-pane-btn"
          ?disabled=${!this.hasActiveBook}
          @click=${() => this.emit('toggle-split-pane')}
        >
          ${this.splitActive ? '1-Pane' : '2-Pane'}
        </button>

        <button
          type="button"
          class="te-btn te-btn-sm"
          title="Find Transactions (Cmd/Ctrl+Shift+F)"
          data-testid="find-transactions-btn"
          ?disabled=${!this.hasActiveBook}
          @click=${() => this.emit('open-find-transactions')}
        >
          Find
        </button>

        <button
          type="button"
          class="te-btn te-btn-sm"
          title="Check Book Consistency"
          data-testid="check-consistency-btn"
          ?disabled=${!this.hasActiveBook}
          @click=${() => this.emit('open-consistency-check')}
        >
          Check
        </button>

        <button
          type="button"
          class="te-btn te-btn-sm"
          title="Quick Switcher (Cmd/Ctrl+K)"
          ?disabled=${!this.hasActiveBook}
          data-testid="quick-switch-btn"
          @click=${() => this.emit('open-quick-switch')}
        >
          Jump ⌘K
        </button>

        <button
          type="button"
          class="te-btn te-btn-sm"
          title="Undo (Cmd/Ctrl+Z)"
          ?disabled=${!this.canUndo}
          @click=${() => this.emit('undo')}
        >
          Undo
        </button>
        <button
          type="button"
          class="te-btn te-btn-sm"
          title="Redo (Cmd/Ctrl+Shift+Z)"
          ?disabled=${!this.canRedo}
          @click=${() => this.emit('redo')}
        >
          Redo
        </button>

        <button
          type="button"
          class="te-btn te-btn-sm"
          title="Cycle theme (System / Light / Dark)"
          data-testid="theme-toggle-btn"
          @click=${() => this.emit('cycle-theme')}
        >
          Theme: ${this.themePref}
        </button>
      </header>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-topbar': TeTopbar;
  }
}
