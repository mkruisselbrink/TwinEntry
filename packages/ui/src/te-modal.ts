// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/** Accessible top-layer modal dialog primitive (`<te-modal>`) built on native `<dialog>`. */

import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { teTokensCss } from './tokens.css.js';

let nextModalInstanceId = 0;

function isPointerOutsideDialogBox(ev: PointerEvent, dialog: HTMLDialogElement): boolean {
  const rect = dialog.getBoundingClientRect();
  return (
    ev.clientX < rect.left ||
    ev.clientX > rect.right ||
    ev.clientY < rect.top ||
    ev.clientY > rect.bottom
  );
}

/**
 * Native `<dialog>` modal promoted to the Top Layer via `.showModal()`.
 *
 * Uses native focus management, background `inert`, `Esc` dismissal, `closedby="any"`
 * with a coordinate-bounds light-dismiss fallback, and `overscroll-behavior: contain`
 * on both `dialog:modal` and `dialog::backdrop`.
 */
@customElement('te-modal')
export class TeModal extends LitElement {
  static styles = [
    teTokensCss,
    css`
      dialog {
        width: min(var(--te-modal-max-width, 580px), 95vw);
        max-height: 88vh;
        max-height: 88dvh;
        margin: auto;
        padding: 0;
        background: var(--_te-bg-surface);
        border: 1px solid var(--_te-border-strong);
        border-radius: var(--_te-radius-lg);
        overflow: hidden;
        color: var(--_te-text);
        box-shadow: 0 22px 54px rgba(15, 23, 42, 0.35);
        font-size: 13px;
      }

      dialog[open] {
        display: flex;
        flex-direction: column;
      }

      dialog:modal {
        overscroll-behavior: contain;
      }

      dialog::backdrop {
        overflow: hidden;
        overscroll-behavior: contain;
        background: rgba(15, 23, 42, 0.52);
      }

      .head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 10px 14px;
        background: var(--_te-bg-subtle);
        border-bottom: 1px solid var(--_te-border);
      }

      .head-title {
        margin: 0;
        font-weight: 700;
        font-size: 14px;
      }

      .body {
        padding: 14px;
        overflow-y: auto;
        flex: 1;
      }
    `,
  ];

  @property({ type: Boolean })
  public open = false;

  @property({ type: String })
  public modalTitle = '';

  @property({ type: String })
  public maxWidth = '580px';

  @property({ type: String })
  public dialogTestId = '';

  @property({ type: String })
  public docRegion = '';

  @property({ type: String })
  public closedBy: 'any' | 'closerequest' | 'none' = 'closerequest';

  private readonly titleId = `te-modal-title-${++nextModalInstanceId}`;
  private pressedOutside = false;

  private get dialogEl(): HTMLDialogElement | null {
    return this.renderRoot.querySelector('dialog');
  }

  protected updated(changed: PropertyValues<this>): void {
    super.updated(changed);
    if (!changed.has('open')) return;
    const dialog = this.dialogEl;
    if (!dialog) return;

    if (this.open) {
      if (!dialog.open && typeof dialog.showModal === 'function') {
        dialog.showModal();
        // If showModal focused the header Close button because slotted content had no autofocus,
        // move focus to the first focusable field inside the slotted body when available.
        const closeBtn = this.renderRoot.querySelector<HTMLButtonElement>('.head button');
        if (this.shadowRoot?.activeElement === closeBtn) {
          const slot = this.renderRoot.querySelector<HTMLSlotElement>('slot');
          const assigned = slot?.assignedElements({ flatten: true }) ?? [];
          for (const el of assigned) {
            const candidate = el.matches(
              'input:not([disabled]), select:not([disabled]), textarea:not([disabled])',
            )
              ? (el as HTMLElement)
              : el.querySelector<HTMLElement>(
                  '[autofocus], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled])',
                );
            if (candidate && typeof candidate.focus === 'function') {
              candidate.focus();
              break;
            }
          }
        }
      }
    } else if (dialog.open && typeof dialog.close === 'function') {
      dialog.close();
    }
  }

  private emitClose(): void {
    this.dispatchEvent(new CustomEvent('close-modal', { bubbles: true, composed: false }));
  }

  private requestModalClose(): void {
    const dialog = this.dialogEl;
    if (dialog?.open && typeof dialog.close === 'function') {
      dialog.close();
    } else {
      this.emitClose();
    }
  }

  private handleNativeClose = (ev: Event): void => {
    const dialog = ev.currentTarget as HTMLDialogElement;
    dialog.returnValue = '';
    if (this.open) {
      this.emitClose();
    }
  };

  private handlePointerDown = (ev: PointerEvent): void => {
    if (this.closedBy !== 'any') return;
    if (typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype) {
      return;
    }
    const dialog = ev.currentTarget as HTMLDialogElement;
    this.pressedOutside = ev.target === dialog && isPointerOutsideDialogBox(ev, dialog);
  };

  private handlePointerUp = (ev: PointerEvent): void => {
    if (this.closedBy !== 'any') return;
    if (typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype) {
      return;
    }
    const dialog = ev.currentTarget as HTMLDialogElement;
    if (this.pressedOutside && ev.target === dialog && isPointerOutsideDialogBox(ev, dialog)) {
      dialog.close();
    }
    this.pressedOutside = false;
  };

  protected render() {
    return html`
      <dialog
        closedby=${this.closedBy}
        aria-labelledby=${this.titleId}
        data-testid=${this.dialogTestId || nothing}
        data-doc-region=${this.docRegion || nothing}
        style="--te-modal-max-width:${this.maxWidth}"
        @close=${this.handleNativeClose}
        @pointerdown=${this.handlePointerDown}
        @pointerup=${this.handlePointerUp}
      >
        ${
          this.open
            ? html`
                <div class="head">
                  <h2 id=${this.titleId} class="head-title">${this.modalTitle}</h2>
                  <button
                    type="button"
                    class="te-btn te-btn-sm"
                    @click=${() => this.requestModalClose()}
                  >
                    Close
                  </button>
                </div>
                <div class="body">
                  <slot></slot>
                </div>
              `
            : nothing
        }
      </dialog>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-modal': TeModal;
  }
}
