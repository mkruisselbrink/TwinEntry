// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/** Side-effect custom element registration module for `<te-splits-editor>`, `<te-account-picker>`, and `<te-memo-input>`. */

import { TeSplitsEditor } from '../te-splits-editor.js';
import { defineTeAccountPicker } from './te-account-picker.js';
import { defineTeMemoInput } from './te-memo-input.js';

/** Idempotently registers `<te-account-picker>`, `<te-memo-input>`, and `<te-splits-editor>` in the global registry. */
export function defineTeSplitsEditor(): void {
  defineTeAccountPicker();
  defineTeMemoInput();
  if (typeof customElements !== 'undefined' && !customElements.get('te-splits-editor')) {
    customElements.define('te-splits-editor', TeSplitsEditor);
  }
}

defineTeSplitsEditor();
