// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/** Side-effect custom element registration module for `<te-payee-input>`. */

import { TePayeeInput } from '../te-payee-input.js';

/** Idempotently registers the `<te-payee-input>` custom element in the global registry. */
export function defineTePayeeInput(): void {
  if (typeof customElements !== 'undefined' && !customElements.get('te-payee-input')) {
    customElements.define('te-payee-input', TePayeeInput);
  }
}

defineTePayeeInput();
