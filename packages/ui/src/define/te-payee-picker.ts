// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/** Side-effect custom element registration module for `<te-payee-picker>`. */

import { TePayeePicker } from '../te-payee-picker.js';

/** Idempotently registers the `<te-payee-picker>` custom element in the global registry. */
export function defineTePayeePicker(): void {
  if (typeof customElements !== 'undefined' && !customElements.get('te-payee-picker')) {
    customElements.define('te-payee-picker', TePayeePicker);
  }
}

defineTePayeePicker();
