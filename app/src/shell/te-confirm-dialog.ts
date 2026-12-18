// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Accessible native `<dialog>` confirmation prompt (`<te-confirm-dialog>`).
 */

import '@twinentry/ui/define/te-modal';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, html } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { teModalFormCss } from '../shared/styles/modal-form.css.js';

/** Reusable confirmation modal (`<te-confirm-dialog>`) for destructive or reconciled-split actions. */
@customElement('te-confirm-dialog')
export class TeConfirmDialog extends LitElement {
  static styles = [teTokensCss, teModalFormCss];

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
        <p class="modal-lead">${this.message}</p>
        <div class="modal-actions-end">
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
    'te-confirm-dialog': TeConfirmDialog;
  }
}
