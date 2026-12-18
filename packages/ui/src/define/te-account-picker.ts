// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/** Side-effect custom element registration module for `<te-account-picker>`. */

import { TeAccountPicker } from '../te-account-picker.js';

/** Idempotently registers the `<te-account-picker>` custom element in the global registry. */
export function defineTeAccountPicker(): void {
  if (typeof customElements !== 'undefined' && !customElements.get('te-account-picker')) {
    customElements.define('te-account-picker', TeAccountPicker);
  }
}

defineTeAccountPicker();
