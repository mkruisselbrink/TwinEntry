// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/** Side-effect custom element registration module for `<te-virtual-ledger>`. */

import { TeVirtualLedger } from '../te-virtual-ledger.js';

/** Idempotently registers the `<te-virtual-ledger>` custom element in the global registry. */
export function defineTeVirtualLedger(): void {
  if (typeof customElements !== 'undefined' && !customElements.get('te-virtual-ledger')) {
    customElements.define('te-virtual-ledger', TeVirtualLedger);
  }
}

defineTeVirtualLedger();
