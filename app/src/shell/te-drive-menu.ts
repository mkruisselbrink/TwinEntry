// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Topbar Google Drive action trigger and anchored popover menu (`<te-drive-menu>`).
 * Opens `Settings -> Cloud / Google Drive` directly when unconfigured, opens Drive Picker
 * directly when no book is open, and presents Open / Save to My Drive / Save to Folder
 * actions with WAI-ARIA Menu Button keyboard navigation when a book is open and configured.
 */

import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { syncAnchoredPopoverToggle, toggleAnchoredPopover } from 'stagebus/ui/popover';

/**
 * Google Drive topbar menu (`<te-drive-menu>`).
 *
 * @fires open-from-drive - Emitted to open a `.kmy` / `.xml` file from Google Drive (or open Cloud Settings when unconfigured).
 * @fires save-to-drive - Emitted with `{ chooseFolder: boolean }` to upload and bind the active ledger to Google Drive.
 * @fires open-drive-settings - Emitted to open `Settings -> Cloud / Google Drive`.
 */
@customElement('te-drive-menu')
export class TeDriveMenu extends LitElement {
  static styles = [
    teTokensCss,
    css`
      :host {
        display: inline-flex;
        flex-shrink: 0;
        -webkit-app-region: no-drag;
        app-region: no-drag;
      }

      .drive-trigger {
        anchor-name: --te-drive-menu-btn;
      }

      .drive-popover {
        background: var(--_te-bg-surface);
        color: var(--_te-text);
        border: 1px solid var(--_te-border-strong);
        border-radius: var(--_te-radius-md);
        box-shadow: 0 12px 28px rgb(0 0 0 / 0.22);
        padding: 6px;
        min-width: 240px;
        white-space: nowrap;
        font-size: 12.5px;
        -webkit-app-region: no-drag;
        app-region: no-drag;
      }

      @supports (position-area: block-end) {
        .drive-popover {
          inset: auto;
          margin: 0;
          margin-block: 5px;
          position-anchor: --te-drive-menu-btn;
          position-area: block-end span-inline-end;
          position-try-fallbacks:
            flip-block,
            flip-inline,
            flip-block flip-inline;
        }
      }

      @supports not (position-area: block-end) {
        .drive-popover {
          position: fixed;
          inset: auto;
          margin: 0;
        }
      }

      .menu-list {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .menu-item {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 1px;
        width: 100%;
        padding: 7px 10px;
        border: none;
        border-radius: var(--_te-radius-sm);
        background: transparent;
        color: inherit;
        font: inherit;
        text-align: left;
        cursor: pointer;
      }

      .menu-item:hover,
      .menu-item:focus-visible {
        background: var(--_te-bg-hover);
      }

      .menu-title {
        font-weight: 600;
        color: var(--_te-text);
      }

      .menu-hint {
        font-size: 11px;
        color: var(--_te-text-muted);
      }

      .menu-sep {
        height: 1px;
        margin: 4px 2px;
        background: var(--_te-border);
      }
    `,
  ];

  @property({ type: Boolean })
  public hasActiveBook = false;

  @property({ type: Boolean })
  public driveConfigured = false;

  @property({ type: Boolean })
  public isDriveBacked = false;

  @property({ type: Boolean })
  public readOnly = false;

  private get showMenu(): boolean {
    return this.hasActiveBook && this.driveConfigured;
  }

  private emit(name: string, detail?: unknown): void {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }

  private getPopoverEl(): HTMLElement | null {
    return this.renderRoot.querySelector<HTMLElement>('#drive-menu-popover');
  }

  private getTriggerEl(): HTMLElement | null {
    return this.renderRoot.querySelector<HTMLElement>('.drive-trigger');
  }

  private getMenuItems(): HTMLButtonElement[] {
    return Array.from(
      this.renderRoot.querySelectorAll<HTMLButtonElement>('#drive-menu-popover [role="menuitem"]'),
    );
  }

  private toggleDriveMenu(forceOpen?: boolean): void {
    toggleAnchoredPopover(this.getTriggerEl(), this.getPopoverEl(), forceOpen);
  }

  private openAndFocusItem(position: 'first' | 'last'): void {
    this.toggleDriveMenu(true);
    const items = this.getMenuItems();
    const target = position === 'last' ? items[items.length - 1] : items[0];
    queueMicrotask(() => target?.focus());
  }

  private handleTriggerClick(): void {
    if (!this.showMenu) {
      this.emit('open-from-drive');
      return;
    }
    const popover = this.getPopoverEl();
    const isOpen = Boolean(popover?.matches?.(':popover-open'));
    if (isOpen) {
      this.toggleDriveMenu(false);
    } else {
      this.openAndFocusItem('first');
    }
  }

  private handleTriggerKeydown(e: KeyboardEvent): void {
    if (!this.showMenu) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      this.openAndFocusItem('first');
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      this.openAndFocusItem('last');
    }
  }

  private handleMenuKeydown(e: KeyboardEvent): void {
    const items = this.getMenuItems();
    if (items.length === 0) return;
    const active = (this.shadowRoot?.activeElement ?? null) as HTMLElement | null;
    const currentIndex = items.findIndex((item) => item === active);

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      items[(currentIndex + 1) % items.length]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      items[(currentIndex - 1 + items.length) % items.length]?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      items[0]?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      items[items.length - 1]?.focus();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      this.toggleDriveMenu(false);
      this.getTriggerEl()?.focus();
    }
  }

  private invokeAndClose(eventName: string, detail?: unknown): void {
    this.toggleDriveMenu(false);
    this.emit(eventName, detail);
  }

  protected override updated(changed: PropertyValues): void {
    if ((changed.has('hasActiveBook') || changed.has('driveConfigured')) && !this.showMenu) {
      this.toggleDriveMenu(false);
    }
  }

  protected override render() {
    const showMenu = this.showMenu;
    const savePrefix = this.readOnly || this.isDriveBacked ? 'Save Copy' : 'Save Book';
    const saveRootHint = this.readOnly
      ? 'Upload a standalone copy to My Drive root'
      : 'Upload current ledger to My Drive root and sync';
    return html`
      <button
        type="button"
        class="te-btn te-btn-sm drive-trigger"
        data-testid="open-drive-btn"
        data-popover-trigger="drive-menu-popover"
        aria-haspopup=${showMenu ? 'menu' : nothing}
        aria-expanded=${showMenu ? 'false' : nothing}
        aria-controls=${showMenu ? 'drive-menu-popover' : nothing}
        title="Google Drive — open or upload a .kmy ledger"
        aria-label="Google Drive"
        @click=${() => this.handleTriggerClick()}
        @keydown=${(e: KeyboardEvent) => this.handleTriggerKeydown(e)}
      >
        ${showMenu ? 'Drive ▾' : 'Drive…'}
      </button>

      <div
        id="drive-menu-popover"
        class="drive-popover"
        popover="auto"
        role="menu"
        aria-label="Google Drive actions"
        data-testid="drive-menu-popover"
        @toggle=${(e: Event) => syncAnchoredPopoverToggle(e, this.renderRoot)}
        @keydown=${(e: KeyboardEvent) => this.handleMenuKeydown(e)}
      >
        <div class="menu-list" role="none">
          <button
            type="button"
            class="menu-item"
            role="menuitem"
            data-testid="drive-menu-open-btn"
            @click=${() => this.invokeAndClose('open-from-drive')}
          >
            <span class="menu-title">Open from Google Drive…</span>
            <span class="menu-hint">Pick an existing .kmy or .xml ledger</span>
          </button>

          <button
            type="button"
            class="menu-item"
            role="menuitem"
            data-testid="drive-menu-save-root-btn"
            @click=${() => this.invokeAndClose('save-to-drive', { chooseFolder: false })}
          >
            <span class="menu-title">${savePrefix} to My Drive</span>
            <span class="menu-hint">${saveRootHint}</span>
          </button>

          <button
            type="button"
            class="menu-item"
            role="menuitem"
            data-testid="drive-menu-save-folder-btn"
            @click=${() => this.invokeAndClose('save-to-drive', { chooseFolder: true })}
          >
            <span class="menu-title">${savePrefix} to Drive Folder…</span>
            <span class="menu-hint">Choose a folder in My Drive or a Shared Drive</span>
          </button>

          <div class="menu-sep" role="separator"></div>

          <button
            type="button"
            class="menu-item"
            role="menuitem"
            data-testid="drive-menu-settings-btn"
            @click=${() => this.invokeAndClose('open-drive-settings')}
          >
            <span class="menu-title">Google Drive Settings…</span>
            <span class="menu-hint">Configure OAuth Client ID and Picker API Key</span>
          </button>
        </div>
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-drive-menu': TeDriveMenu;
  }
}
