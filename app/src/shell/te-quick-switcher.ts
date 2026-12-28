// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Keyboard-driven Quick Switcher modal (`Cmd/Ctrl+K`) supporting `ArrowDown`, `ArrowUp`,
 * and `Enter` to jump directly to any Account, Category, or Investment portfolio.
 */

import { formatAccountPath, isStandardRootAccountId, type Account } from '@twinentry/core';
import '@twinentry/ui/define/te-modal';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';

/** Command palette and account/view quick switcher (`<te-quick-switcher>`, `Jump ⌘K`). */
@customElement('te-quick-switcher')
export class TeQuickSwitcher extends LitElement {
  static styles = [
    teTokensCss,
    css`
      .quick-actions {
        display: flex;
        flex-direction: column;
        gap: 4px;
        margin-top: 10px;
      }

      .quick-list {
        display: flex;
        flex-direction: column;
        gap: 4px;
        margin-top: 6px;
        max-height: 280px;
        overflow-y: auto;
      }

      .quick-item {
        display: flex;
        justify-content: space-between;
        align-items: center;
        padding: 7px 10px;
        border-radius: var(--_te-radius-sm);
        border: 1px solid var(--_te-border);
        background: var(--_te-bg-surface);
        cursor: pointer;
        text-align: left;
      }

      .quick-item:hover,
      .quick-item.active {
        background: var(--_te-bg-selected);
        border-color: var(--_te-accent);
      }

      .quick-search {
        width: 100%;
      }
    `,
  ];

  @property({ type: Boolean })
  public open = false;

  @property({ attribute: false })
  public accounts: Readonly<Record<string, Account>> = {};

  @state()
  private query = '';

  @state()
  private activeIndex = 0;

  protected updated(changed: PropertyValues<this>): void {
    super.updated(changed);
    if (changed.has('open') && this.open) {
      this.query = '';
      this.activeIndex = 0;
      queueMicrotask(() => {
        this.renderRoot.querySelector<HTMLInputElement>('input[type="search"]')?.focus();
      });
    }
  }

  private getMatches(): Account[] {
    const needle = this.query.trim().toLowerCase();
    return Object.values(this.accounts)
      .filter((a) => !isStandardRootAccountId(a.id) && !a.closed)
      .filter((a) =>
        !needle ? true : formatAccountPath(this.accounts, a.id).toLowerCase().includes(needle),
      )
      .slice(0, 14);
  }

  private chooseAccount(account: Account): void {
    this.dispatchEvent(
      new CustomEvent('quick-select-account', {
        detail: { account },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private handleKeyDown(ev: KeyboardEvent, matches: readonly Account[]): void {
    if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      this.activeIndex = matches.length === 0 ? 0 : (this.activeIndex + 1) % matches.length;
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      this.activeIndex =
        matches.length === 0 ? 0 : (this.activeIndex - 1 + matches.length) % matches.length;
    } else if (ev.key === 'Enter' && matches[this.activeIndex]) {
      ev.preventDefault();
      this.chooseAccount(matches[this.activeIndex]);
    }
  }

  protected render() {
    if (!this.open) {
      return html`<te-modal
        .open=${false}
        modalTitle="Jump to Account or Category"
        dialogTestId="quick-switch-modal"
      ></te-modal>`;
    }
    const matches = this.getMatches();
    const clampedIdx = Math.min(this.activeIndex, Math.max(0, matches.length - 1));

    return html`
      <te-modal
        .open=${this.open}
        modalTitle="Jump to Account or Category"
        dialogTestId="quick-switch-modal"
        closedBy="any"
        @close-modal=${() =>
          this.dispatchEvent(
            new CustomEvent('close-quick-switch', { bubbles: true, composed: true }),
          )}
      >
        <input
          type="search"
          class="te-input quick-search"
          autofocus
          aria-label="Search accounts and categories"
          placeholder="Type account or category name…"
          .value=${this.query}
          @keydown=${(e: KeyboardEvent) => this.handleKeyDown(e, matches)}
          @input=${(e: Event) => {
            this.query = (e.currentTarget as HTMLInputElement).value;
            this.activeIndex = 0;
          }}
        />
        <div class="quick-actions" role="group" aria-label="Quick actions">
          <button
            type="button"
            class="quick-item"
            data-testid="quick-switch-ledger-btn"
            @click=${() =>
              this.dispatchEvent(
                new CustomEvent('open-start-picker', { bubbles: true, composed: true }),
              )}
          >
            <strong>Switch Ledger / Recent Ledgers…</strong>
            <span class="te-badge">Ledgers</span>
          </button>
          <button
            type="button"
            class="quick-item"
            data-testid="quick-find-transactions-btn"
            @click=${() =>
              this.dispatchEvent(
                new CustomEvent('open-find-transactions', { bubbles: true, composed: true }),
              )}
          >
            <strong>Find Transactions…</strong>
            <span class="te-badge">⇧⌘F</span>
          </button>
          <button
            type="button"
            class="quick-item"
            data-testid="quick-check-consistency-btn"
            @click=${() =>
              this.dispatchEvent(
                new CustomEvent('open-consistency-check', { bubbles: true, composed: true }),
              )}
          >
            <strong>Check Book Consistency…</strong>
            <span class="te-badge">Audit</span>
          </button>
          <button
            type="button"
            class="quick-item"
            data-testid="quick-import-statement-btn"
            @click=${() =>
              this.dispatchEvent(
                new CustomEvent('open-statement-import', { bubbles: true, composed: true }),
              )}
          >
            <strong>Import Bank Statement (OFX / QFX / CSV)…</strong>
            <span class="te-badge">Import</span>
          </button>
          <button
            type="button"
            class="quick-item"
            data-testid="quick-open-settings-btn"
            @click=${() =>
              this.dispatchEvent(
                new CustomEvent('open-settings', { bubbles: true, composed: true }),
              )}
          >
            <strong>Open Settings…</strong>
            <span class="te-badge">Preferences</span>
          </button>
        </div>
        <div class="quick-list" role="listbox" aria-label="Matching accounts">
          ${matches.map(
            (a, idx) => html`
              <button
                type="button"
                role="option"
                aria-selected=${idx === clampedIdx ? 'true' : 'false'}
                class="quick-item ${idx === clampedIdx ? 'active' : ''}"
                @mouseenter=${() => {
                  this.activeIndex = idx;
                }}
                @click=${() => this.chooseAccount(a)}
              >
                <strong>${formatAccountPath(this.accounts, a.id)}</strong>
                <span class="te-badge">${a.type} · ${a.currencyId}</span>
              </button>
            `,
          )}
        </div>
      </te-modal>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-quick-switcher': TeQuickSwitcher;
  }
}
