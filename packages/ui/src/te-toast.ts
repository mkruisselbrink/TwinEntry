// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/** Floating live-region toast notification component (`<te-toast>`) backed by `stagebus/define/sbus-toast`'s `<sbus-toast>`. */

import { LitElement, html } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import 'stagebus/define/sbus-toast';

/**
 * Transient status/action toast banner delegating top-layer popover and live announcements to `<sbus-toast>`.
 *
 * @fires dismiss-toast - Bubbled from `<sbus-toast>` when the notification is dismissed.
 */
@customElement('te-toast')
export class TeToast extends LitElement {
  @property({ type: String })
  public message = '';

  @property({ type: String })
  public tone: 'info' | 'error' = 'info';

  @property({ type: Number })
  public seq = 0;

  protected render() {
    return html`<sbus-toast
      .message=${this.message}
      .variant=${this.tone}
      .seq=${this.seq}
    ></sbus-toast>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-toast': TeToast;
  }
}
