// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/** Side-effect custom element registration module for `<te-institution-picker>`. */

import { TeInstitutionPicker } from '../te-institution-picker.js';

/** Idempotently registers the `<te-institution-picker>` custom element in the global registry. */
export function defineTeInstitutionPicker(): void {
  if (typeof customElements !== 'undefined' && !customElements.get('te-institution-picker')) {
    customElements.define('te-institution-picker', TeInstitutionPicker);
  }
}

defineTeInstitutionPicker();
