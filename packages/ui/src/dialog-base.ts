// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Shared Lit base class (`TeDialogBase`) for modal dialogs built on `<te-modal>`.
 *
 * Centralizes `open` / `formError` reactive state, consistent `@close-modal` handling,
 * initial focus restoration, and accessible `role="alert"` error banners.
 */

import { LitElement, html, nothing, type TemplateResult } from 'lit';
import { state } from 'lit/decorators.js';
import './te-modal.js';

export interface RenderModalFrameOptions {
  readonly title: string;
  readonly maxWidth?: string;
  readonly closedBy?: 'any' | 'closerequest' | 'none';
  readonly dialogTestId?: string;
  readonly docRegion?: string;
  readonly body: TemplateResult;
  readonly footer?: TemplateResult;
}

/** Abstract base class for modal dialog components wrapping `<te-modal>`. */
export abstract class TeDialogBase extends LitElement {
  @state()
  protected open = false;

  @state()
  protected formError = '';

  public closeModal(): void {
    this.open = false;
    this.formError = '';
  }

  protected openWithFocus(selector?: string): void {
    this.formError = '';
    this.open = true;
    if (!selector) return;
    void this.updateComplete.then(() => {
      const target = this.renderRoot.querySelector<HTMLElement>(selector);
      target?.focus();
    });
  }

  protected renderFormError(): TemplateResult | typeof nothing {
    if (!this.formError) return nothing;
    return html`<div class="error-msg" role="alert">${this.formError}</div>`;
  }

  protected renderModalFrame(opts: RenderModalFrameOptions): TemplateResult {
    const closedBy = opts.closedBy ?? 'closerequest';
    if (!this.open) {
      return html`<te-modal
        .open=${false}
        .modalTitle=${opts.title}
        .maxWidth=${opts.maxWidth ?? '580px'}
        .closedBy=${closedBy}
        .dialogTestId=${opts.dialogTestId ?? ''}
        .docRegion=${opts.docRegion ?? ''}
      ></te-modal>`;
    }

    return html`
      <te-modal
        .open=${true}
        .modalTitle=${opts.title}
        .maxWidth=${opts.maxWidth ?? '580px'}
        .closedBy=${closedBy}
        .dialogTestId=${opts.dialogTestId ?? ''}
        .docRegion=${opts.docRegion ?? ''}
        @close-modal=${() => this.closeModal()}
      >
        ${opts.body} ${opts.footer ?? nothing}
      </te-modal>
    `;
  }
}
