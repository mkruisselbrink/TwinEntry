// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/** Side-effect custom element registration module for `<te-memo-input>`. */

import { TeMemoInput } from '../te-memo-input.js';

/** Idempotently registers the `<te-memo-input>` custom element in the global registry. */
export function defineTeMemoInput(): void {
  if (typeof customElements !== 'undefined' && !customElements.get('te-memo-input')) {
    customElements.define('te-memo-input', TeMemoInput);
  }
}

defineTeMemoInput();
