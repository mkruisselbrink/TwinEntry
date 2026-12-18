// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/** Side-effect custom element registration module for `<te-transaction-filter-panel>` and `<te-searchable-checklist>`. */

import { TeTransactionFilterPanel } from '../te-transaction-filter-panel.js';
import { defineTeSearchableChecklist } from './te-searchable-checklist.js';

/** Idempotently registers `<te-searchable-checklist>` and `<te-transaction-filter-panel>` in the global registry. */
export function defineTeTransactionFilterPanel(): void {
  defineTeSearchableChecklist();
  if (typeof customElements !== 'undefined' && !customElements.get('te-transaction-filter-panel')) {
    customElements.define('te-transaction-filter-panel', TeTransactionFilterPanel);
  }
}

defineTeTransactionFilterPanel();
