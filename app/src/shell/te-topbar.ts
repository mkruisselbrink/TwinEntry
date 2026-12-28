// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Application topbar (`<te-topbar>`) supporting `window-controls-overlay` left/right/height
 * insets, `.kmy` Open/Save controls, open account tab strip with close buttons, 2-pane split
 * toggle, Quick Switcher, Undo/Redo, Theme toggle, and Service Worker update prompt.
 */

import type { Account } from '@twinentry/core';
import type { BookDurabilityStatus } from '@twinentry/state';
import { teTokensCss, type ThemePreference } from '@twinentry/ui';
import { LitElement, html, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import type { WcoSafeInsets } from 'stagebus/ui/controllers';
import { handleTablistKeydown } from 'stagebus/ui/keyboard';
import type { MilestoneBackupPrompt } from './milestone-backup.js';
import './te-drive-menu.js';
import { teTopbarCss } from './te-topbar.css.js';

/**
 * Application header bar (`<te-topbar>`) with file actions, durability status badge, account tabs, and theme toggle.
 *
 * @fires open-from-drive - Bubbled from `<te-drive-menu>` to open a ledger from Google Drive (or Cloud Settings when unconfigured).
 * @fires save-to-drive - Bubbled from `<te-drive-menu>` with `{ chooseFolder }` to upload the active ledger to Google Drive.
 * @fires open-drive-settings - Bubbled from `<te-drive-menu>` to open `Settings -> Cloud / Google Drive`.
 */
@customElement('te-topbar')
export class TeTopbar extends LitElement {
  static styles = [teTokensCss, teTopbarCss];

  @property({ type: Boolean })
  public wcoVisible = false;

  @property({ attribute: false })
  public wcoInsets?: WcoSafeInsets;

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

  @property({ type: Boolean })
  public readOnly = false;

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
  public driveConfigured = false;

  @property({ type: Boolean })
  public isDriveBacked = false;

  @property({ attribute: false })
  public milestoneBackupPrompt: MilestoneBackupPrompt | null = null;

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
    const visibleTabIds = this.openAccountTabs.filter((tabId) => Boolean(this.accounts[tabId]));
    const focusableTabId = visibleTabIds.includes(this.activeAccountId)
      ? this.activeAccountId
      : (visibleTabIds[0] ?? '');
    const wcoActive = Boolean(this.wcoVisible || this.wcoInsetLeft > 0);
    const wcoLeft = this.wcoVisible ? (this.wcoInsets?.left ?? 0) : this.wcoInsetLeft;
    const wcoRight = this.wcoVisible ? (this.wcoInsets?.right ?? 0) : 0;
    const wcoHeight = this.wcoVisible ? (this.wcoInsets?.height ?? 0) : 0;
    const wcoStyle = `--_wco-left:${wcoLeft}px;--_wco-right:${wcoRight}px;--_wco-height:${wcoHeight}px`;

    return html`
      <header
        class="topbar"
        data-doc-region="topbar"
        ?data-wco-active=${wcoActive}
        style=${wcoStyle}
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

        <span class="brand" aria-hidden="true">TwinEntry</span>

        ${
          this.hasActiveBook
            ? html`
                <button
                  type="button"
                  class="book-pill"
                  data-testid="book-pill"
                  title="Switch ledger or view recent ledgers"
                  @click=${() => this.emit('open-start-picker')}
                >
                  <strong class="book-name" title=${this.bookName}>${this.bookName}</strong>
                  ${this.renderDurabilityBadge()}
                  ${
                    this.readOnly
                      ? html`<span
                          class="te-badge te-badge-warn"
                          data-testid="read-only-badge"
                          title="Read-only mode — open in another tab"
                        >
                          Read-only
                        </span>`
                      : nothing
                  }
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
                </button>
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

        <te-drive-menu
          .hasActiveBook=${this.hasActiveBook}
          .driveConfigured=${this.driveConfigured}
          .isDriveBacked=${this.isDriveBacked}
          .readOnly=${this.readOnly}
        ></te-drive-menu>

        <button
          type="button"
          class="te-btn te-btn-primary te-btn-sm"
          data-testid="save-kmy-btn"
          ?disabled=${!this.hasActiveBook}
          @click=${() => this.emit('save-kmy')}
        >
          ${this.readOnly ? 'Save Copy' : this.supportsDirectSave ? 'Save' : 'Export .kmy'}
        </button>

        ${
          this.hasActiveBook && this.milestoneBackupPrompt
            ? html`<button
                type="button"
                class="te-btn te-btn-sm"
                data-testid="download-milestone-backup-btn"
                title=${`Download milestone backup ${this.milestoneBackupPrompt.fileName}`}
                @click=${() => this.emit('download-milestone-backup')}
              >
                Download Milestone Backup
              </button>`
            : nothing
        }

        <div
          class="tab-strip"
          role="tablist"
          aria-label="Open ledger accounts"
          @keydown=${(e: KeyboardEvent) => {
            handleTablistKeydown(e, {
              tabs: visibleTabIds,
              activeTab: focusableTabId,
              onSelect: (tabId) => this.emit('select-account-tab', { accountId: tabId }),
              focusTab: (_tabId, index) => {
                this.renderRoot
                  .querySelectorAll<HTMLButtonElement>('.tab-strip button[role="tab"]')
                  [index]?.focus();
              },
            });
          }}
        >
          ${visibleTabIds.map((tabId) => {
            const acct = this.accounts[tabId];
            if (!acct) return nothing;
            const active = this.isLedgerViewActive && this.activeAccountId === tabId;
            return html`
              <div class="tab-pill ${active ? 'active' : ''}">
                <button
                  type="button"
                  role="tab"
                  aria-selected=${active ? 'true' : 'false'}
                  tabindex=${tabId === focusableTabId ? '0' : '-1'}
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
          title="Settings & Preferences"
          data-testid="open-settings-btn"
          @click=${() => this.emit('open-settings')}
        >
          Settings
        </button>

        <button
          type="button"
          class="te-btn te-btn-sm"
          title="Cycle theme (System / Light / Dark)"
          data-testid="theme-toggle-btn"
          @click=${() => this.emit('cycle-theme')}
        >
          <span class="theme-label-long">Theme: ${this.themePref}</span>
          <span class="theme-label-short" aria-hidden="true">◐ ${this.themePref}</span>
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
