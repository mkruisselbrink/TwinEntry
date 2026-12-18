// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/** Side-effect custom element registration module for `<te-searchable-checklist>`. */

import { TeSearchableChecklist } from '../te-searchable-checklist.js';

/** Idempotently registers the `<te-searchable-checklist>` custom element in the global registry. */
export function defineTeSearchableChecklist(): void {
  if (typeof customElements !== 'undefined' && !customElements.get('te-searchable-checklist')) {
    customElements.define('te-searchable-checklist', TeSearchableChecklist);
  }
}

defineTeSearchableChecklist();
