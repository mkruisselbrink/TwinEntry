// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Start / Recent Ledgers picker (`<te-welcome-screen>`).
 *
 * Shown on startup when no ledger is bound to the tab (0 or 2+ recent drafts) or when the
 * user switches ledgers. Surfaces a "Reopen last ledger" shortcut, recent ledger cards with
 * `LedgerDocMeta` summaries and live `Open in another tab` presence badges, plus Open `.kmy`,
 * Create Blank Book, and Explore Demo Book actions.
 */

import type { DraftSummary, LedgerDocMeta } from '@twinentry/state';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, html, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { teWelcomeScreenCss } from './te-welcome-screen.css.js';

function formatUpdatedLabel(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(ts));
  } catch {
    return iso.slice(0, 16).replace('T', ' ');
  }
}

/** Start / Recent Ledgers picker (`<te-welcome-screen>`) for opening, resuming, or switching ledgers. */
@customElement('te-welcome-screen')
export class TeWelcomeScreen extends LitElement {
  static styles = [teTokensCss, teWelcomeScreenCss];

  @property({ attribute: false })
  public recentDrafts: readonly DraftSummary<LedgerDocMeta>[] = [];

  private emit<T>(name: string, detail?: T): void {
    this.dispatchEvent(new CustomEvent<T>(name, { detail, bubbles: true, composed: true }));
  }

  private renderRecentCard(draft: DraftSummary<LedgerDocMeta>) {
    const displayName = draft.fileName ?? draft.title;
    const meta = draft.metadata;
    const storageKind = meta?.storageKind ?? (draft.source === 'file' ? 'file' : 'local');
    const sourceLabel =
      storageKind === 'google-drive'
        ? 'Google Drive'
        : storageKind === 'file'
          ? 'Disk file'
          : 'Browser draft';
    const isBacked = storageKind === 'google-drive' || storageKind === 'file';
    const summaryParts: string[] = [];
    if (meta) {
      summaryParts.push(
        `${meta.accountCount} ${meta.accountCount === 1 ? 'account' : 'accounts'}`,
        `${meta.transactionCount} ${meta.transactionCount === 1 ? 'transaction' : 'transactions'}`,
        meta.baseCurrency,
      );
    }
    const updatedLabel = formatUpdatedLabel(draft.updatedAt);
    if (updatedLabel) {
      summaryParts.push(`Updated ${updatedLabel}`);
    }

    return html`
      <div class="recent-card" data-testid="recent-ledger-card" data-doc-id=${draft.docId}>
        <div class="recent-main">
          <div class="recent-name-row">
            <span class="recent-name" title=${displayName}>${displayName}</span>
            <span
              class="te-badge ${isBacked ? 'te-badge-ok' : ''}"
              data-testid="recent-source-badge"
            >
              ${sourceLabel}
            </span>
            ${draft.dirty ? html`<span class="te-badge te-badge-warn">Unsaved</span>` : nothing}
            ${
              draft.openInOtherTab
                ? html`<span
                    class="te-badge te-badge-warn"
                    data-testid="open-in-other-tab-badge"
                    title="This ledger is currently open for editing in another browser tab"
                  >
                    Open in another tab
                  </span>`
                : nothing
            }
          </div>
          ${
            summaryParts.length > 0
              ? html`<div class="recent-meta">${summaryParts.join(' · ')}</div>`
              : nothing
          }
        </div>
        <div class="recent-actions">
          <button
            type="button"
            class="te-btn te-btn-sm ${draft.openInOtherTab ? '' : 'te-btn-primary'}"
            aria-label=${draft.openInOtherTab ? `Open or take over ${displayName}` : `Open ${displayName}`}
            data-testid="recent-open-btn"
            @click=${() => this.emit('open-draft', { docId: draft.docId })}
          >
            ${draft.openInOtherTab ? 'Open / Take Over' : 'Open'}
          </button>
          <a
            class="te-btn te-btn-sm recent-link"
            href=${`?doc=${encodeURIComponent(draft.docId)}`}
            target="_blank"
            rel="noopener"
            aria-label=${`Open ${displayName} in a new browser tab`}
            title="Open ledger in a new browser tab"
            data-testid="recent-new-tab-link"
          >
            New Tab
          </a>
          <button
            type="button"
            class="te-btn te-btn-sm"
            aria-label=${`Remove ${displayName} from recent ledgers`}
            data-testid="recent-delete-btn"
            @click=${() => this.emit('delete-draft', { docId: draft.docId, title: displayName })}
          >
            Remove
          </button>
        </div>
      </div>
    `;
  }

  protected render() {
    const latest = this.recentDrafts[0];
    const hasRecents = this.recentDrafts.length > 0;

    return html`
      <section
        class="card"
        data-testid="welcome-screen"
        data-doc-region="welcome-screen"
        aria-labelledby="welcome-title"
      >
        <div>
          <h1 id="welcome-title" class="brand">Welcome to TwinEntry</h1>
        </div>
        <p class="lead">
          Open an existing KMyMoney (<code>.kmy</code> / <code>.xml</code>) file, resume a recent
          ledger, start a blank double-entry book, or explore the sample household book.
        </p>

        <div class="actions">
          ${
            latest
              ? html`<button
                  type="button"
                  class="te-btn te-btn-primary"
                  data-testid="welcome-reopen-last-btn"
                  @click=${() => this.emit('open-draft', { docId: latest.docId })}
                >
                  Reopen Last Ledger (${latest.fileName ?? latest.title})
                </button>`
              : nothing
          }

          <button
            type="button"
            class="te-btn ${hasRecents ? '' : 'te-btn-primary'}"
            data-testid="welcome-open-kmy-btn"
            @click=${() => this.emit('open-kmy')}
          >
            Open .kmy / .xml File…
          </button>

          <button
            type="button"
            class="te-btn"
            data-testid="welcome-open-drive-btn"
            @click=${() => this.emit('open-from-drive')}
          >
            Open from Google Drive…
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

        ${
          hasRecents
            ? html`
                <section class="recent-section" aria-labelledby="recent-ledgers-heading">
                  <div class="recent-header">
                    <h2 id="recent-ledgers-heading" class="recent-title">
                      Recent Ledgers (${this.recentDrafts.length})
                    </h2>
                  </div>
                  <div class="recent-list" data-testid="recent-ledgers-list">
                    ${this.recentDrafts.map((draft) => this.renderRecentCard(draft))}
                  </div>
                </section>
              `
            : nothing
        }

        <p class="privacy-note">
          Local-first &amp; offline-capable with zero TwinEntry backend: your financial files stay
          on your device—or sync directly with your own Google Drive only if you choose.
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
