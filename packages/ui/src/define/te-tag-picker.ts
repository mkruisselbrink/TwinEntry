// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/** Side-effect custom element registration module for `<te-tag-picker>`. */

import { TeTagPicker } from '../te-tag-picker.js';

/** Idempotently registers the `<te-tag-picker>` custom element in the global registry. */
export function defineTeTagPicker(): void {
  if (typeof customElements !== 'undefined' && !customElements.get('te-tag-picker')) {
    customElements.define('te-tag-picker', TeTagPicker);
  }
}

defineTeTagPicker();
