// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * External `.kmy` disk conflict resolution modal (`<te-conflict-dialog>`) and accessible
 * native `<dialog>` confirmation prompt (`<te-confirm-dialog>`).
 */

import '@twinentry/ui';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, html } from 'lit';
import { customElement, property } from 'lit/decorators.js';

/** Modal dialog (`<te-conflict-dialog>`) for resolving concurrent external `.kmy` file modification conflicts. */
@customElement('te-conflict-dialog')
export class TeConflictDialog extends LitElement {
  static styles = [teTokensCss];

  @property({ type: Boolean })
  public open = false;

  @property({ type: String })
  public message = '';

  private emit(name: string): void {
    this.dispatchEvent(new CustomEvent(name, { bubbles: true, composed: true }));
  }

  protected render() {
    return html`
      <te-modal
        .open=${this.open}
        modalTitle="External File Change Detected"
        dialogTestId="conflict-modal"
        @close-modal=${() => this.emit('close-conflict')}
      >
        <p style="margin-top:0">${this.message}</p>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:14px">
          <button
            type="button"
            class="te-btn te-btn-primary"
            data-testid="conflict-merge-btn"
            @click=${() => this.emit('merge-conflict')}
          >
            Merge Local Edits onto Disk File
          </button>
          <button
            type="button"
            class="te-btn te-btn-danger"
            data-testid="conflict-overwrite-btn"
            @click=${() => this.emit('overwrite-conflict')}
          >
            Overwrite Disk File
          </button>
        </div>
      </te-modal>
    `;
  }
}

/** Reusable confirmation modal (`<te-confirm-dialog>`) for destructive or reconciled-split actions. */
@customElement('te-confirm-dialog')
export class TeConfirmDialog extends LitElement {
  static styles = [teTokensCss];

  @property({ type: Boolean })
  public open = false;

  @property({ type: String })
  public modalTitle = 'Confirm Action';

  @property({ type: String })
  public message = '';

  @property({ type: String })
  public confirmLabel = 'Delete';

  private emit(name: string): void {
    this.dispatchEvent(new CustomEvent(name, { bubbles: true, composed: true }));
  }

  protected render() {
    if (!this.open) {
      return html`<te-modal
        .open=${false}
        modalTitle=${this.modalTitle}
        maxWidth="440px"
        dialogTestId="confirm-modal"
      ></te-modal>`;
    }
    return html`
      <te-modal
        .open=${this.open}
        .modalTitle=${this.modalTitle}
        maxWidth="440px"
        dialogTestId="confirm-modal"
        @close-modal=${() => this.emit('cancel-confirm')}
      >
        <p style="margin-top:0">${this.message}</p>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:14px">
          <button
            type="button"
            class="te-btn"
            data-testid="confirm-cancel-btn"
            @click=${() => this.emit('cancel-confirm')}
          >
            Cancel
          </button>
          <button
            type="button"
            class="te-btn te-btn-danger"
            data-testid="confirm-accept-btn"
            @click=${() => this.emit('accept-confirm')}
          >
            ${this.confirmLabel}
          </button>
        </div>
      </te-modal>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-conflict-dialog': TeConflictDialog;
    'te-confirm-dialog': TeConfirmDialog;
  }
}
