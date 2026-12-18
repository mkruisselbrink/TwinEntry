// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/** Side-effect custom element registration module for `<te-commodity-picker>`. */

import { TeCommodityPicker } from '../te-commodity-picker.js';

/** Idempotently registers the `<te-commodity-picker>` custom element in the global registry. */
export function defineTeCommodityPicker(): void {
  if (typeof customElements !== 'undefined' && !customElements.get('te-commodity-picker')) {
    customElements.define('te-commodity-picker', TeCommodityPicker);
  }
}

defineTeCommodityPicker();
