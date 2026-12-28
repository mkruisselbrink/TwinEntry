// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Compatibility wrapper modal (`<te-finnhub-settings-dialog>`) delegating to the
 * unified `<te-settings-dialog>` opened on the `Quotes` tab (`finnhub-settings-modal`).
 */

import { LitElement, css, html } from 'lit';
import { customElement } from 'lit/decorators.js';
import './te-settings-dialog.js';
import type { TeSettingsDialog } from './te-settings-dialog.js';

export interface FinnhubKeySavedDetail {
  readonly apiKey: string;
  readonly fetchNow: boolean;
}

/**
 * Quotes settings wrapper (`<te-finnhub-settings-dialog>`) delegating to `<te-settings-dialog>`
 * on the `Quotes` tab for callers using the `'finnhub-settings'` lazy dialog slot.
 *
 * @fires finnhub-key-saved - Bubbled from `<te-settings-dialog>` with `{ apiKey, fetchNow }`.
 * @fires settings-saved - Bubbled from `<te-settings-dialog>` with `{ settings, fetchQuotesNow }`.
 */
@customElement('te-finnhub-settings-dialog')
export class TeFinnhubSettingsDialog extends LitElement {
  static styles = css`
    :host {
      display: contents;
    }
  `;

  private pendingOpen = false;

  private get settingsDialog(): TeSettingsDialog | null {
    return this.renderRoot.querySelector<TeSettingsDialog>('te-settings-dialog');
  }

  protected override firstUpdated(): void {
    if (this.pendingOpen) {
      this.pendingOpen = false;
      this.settingsDialog?.openModal('quotes', { showFetchQuotesAction: true });
    }
  }

  /** Opens the unified Settings dialog directly on the `Quotes` tab. */
  public openModal(): void {
    const dlg = this.settingsDialog;
    if (!dlg) {
      this.pendingOpen = true;
      return;
    }
    this.pendingOpen = false;
    dlg.openModal('quotes', { showFetchQuotesAction: true });
  }

  /** Closes the underlying Settings modal if open. */
  public closeModal(): void {
    this.pendingOpen = false;
    this.settingsDialog?.closeModal();
  }

  protected override render() {
    return html`
      <te-settings-dialog
        dialogTestId="finnhub-settings-modal"
        modalTitle="Online Security Quotes (Finnhub & Custom)"
      ></te-settings-dialog>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-finnhub-settings-dialog': TeFinnhubSettingsDialog;
  }
}
