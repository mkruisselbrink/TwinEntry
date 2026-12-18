// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/** Side-effect custom element registration module for `<te-splits-editor>` and `<te-account-picker>`. */

import { TeSplitsEditor } from '../te-splits-editor.js';
import { defineTeAccountPicker } from './te-account-picker.js';

/** Idempotently registers `<te-account-picker>` and `<te-splits-editor>` in the global registry. */
export function defineTeSplitsEditor(): void {
  defineTeAccountPicker();
  if (typeof customElements !== 'undefined' && !customElements.get('te-splits-editor')) {
    customElements.define('te-splits-editor', TeSplitsEditor);
  }
}

defineTeSplitsEditor();
