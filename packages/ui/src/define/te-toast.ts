// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/** Side-effect custom element registration module for `<te-toast>` and `<sbus-toast>`. */

import { defineSbusToast } from 'stagebus/define/sbus-toast';
import { TeToast } from '../te-toast.js';

/** Idempotently registers `<sbus-toast>` and `<te-toast>` in the global registry. */
export function defineTeToast(): void {
  defineSbusToast();
  if (typeof customElements !== 'undefined' && !customElements.get('te-toast')) {
    customElements.define('te-toast', TeToast);
  }
}

defineTeToast();
