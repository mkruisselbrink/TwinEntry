// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/** Side-effect custom element registration module for `<te-date-input>`. */

import { TeDateInput } from '../te-date-input.js';

/** Idempotently registers the `<te-date-input>` custom element in the global registry. */
export function defineTeDateInput(): void {
  if (typeof customElements !== 'undefined' && !customElements.get('te-date-input')) {
    customElements.define('te-date-input', TeDateInput);
  }
}

defineTeDateInput();
