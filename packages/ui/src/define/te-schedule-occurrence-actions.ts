// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/** Side-effect custom element registration module for `<te-schedule-occurrence-actions>`. */

import { TeScheduleOccurrenceActions } from '../te-schedule-occurrence-actions.js';

/** Idempotently registers the `<te-schedule-occurrence-actions>` custom element in the global registry. */
export function defineTeScheduleOccurrenceActions(): void {
  if (
    typeof customElements !== 'undefined' &&
    !customElements.get('te-schedule-occurrence-actions')
  ) {
    customElements.define('te-schedule-occurrence-actions', TeScheduleOccurrenceActions);
  }
}

defineTeScheduleOccurrenceActions();
