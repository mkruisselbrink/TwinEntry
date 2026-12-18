// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/** Side-effect custom element registration module for `<te-modal>`. */

import { TeModal } from '../te-modal.js';

/** Idempotently registers the `<te-modal>` custom element in the global registry. */
export function defineTeModal(): void {
  if (typeof customElements !== 'undefined' && !customElements.get('te-modal')) {
    customElements.define('te-modal', TeModal);
  }
}

defineTeModal();
