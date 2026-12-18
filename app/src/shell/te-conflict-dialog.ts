// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * External `.kmy` disk conflict resolution modal (`<te-conflict-dialog>`).
 */

import '@twinentry/ui/define/te-modal';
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

declare global {
  interface HTMLElementTagNameMap {
    'te-conflict-dialog': TeConflictDialog;
  }
}
