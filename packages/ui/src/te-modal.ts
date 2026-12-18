// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/** Accessible top-layer modal dialog primitive (`<te-modal>`) extending `stagebus/ui/modal`'s `SbusModal`. */

import { customElement } from 'lit/decorators.js';
import { SbusModal } from 'stagebus/ui/modal';

/**
 * TwinEntry modal dialog subclassing `SbusModal` with TwinEntry's default
 * `closedBy = 'closerequest'` and `focusFirstField = true` semantics.
 */
@customElement('te-modal')
export class TeModal extends SbusModal {
  constructor() {
    super();
    this.closedBy = 'closerequest';
    this.focusFirstField = true;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-modal': TeModal;
  }
}
