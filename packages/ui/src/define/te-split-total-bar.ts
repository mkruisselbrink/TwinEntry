// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/** Side-effect custom element registration module for `<te-split-total-bar>`. */

import { TeSplitTotalBar } from '../te-split-total-bar.js';

/** Idempotently registers the `<te-split-total-bar>` custom element in the global registry. */
export function defineTeSplitTotalBar(): void {
  if (typeof customElements !== 'undefined' && !customElements.get('te-split-total-bar')) {
    customElements.define('te-split-total-bar', TeSplitTotalBar);
  }
}

defineTeSplitTotalBar();
