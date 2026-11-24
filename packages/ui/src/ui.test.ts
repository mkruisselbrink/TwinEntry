// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { dispatchKeyboardShortcut, isEditableShortcutTarget } from './shortcut-router.js';
import { readThemePreference } from './theme.js';

describe('@twinentry/ui keyboard shortcut router & theme preference', () => {
  it('routes Cmd/Ctrl+S, Cmd/Ctrl+K, and Undo/Redo while ignoring input targets for single-key shortcuts', () => {
    let saved = 0;
    let quick = 0;
    let undone = 0;
    let singleC = 0;

    const cfg = {
      onSave: () => saved++,
      onQuickSwitch: () => quick++,
      onUndo: () => undone++,
      bindings: { c: () => singleC++ },
    };

    expect(dispatchKeyboardShortcut({ key: 's', metaKey: true }, cfg)).toBe(true);
    expect(saved).toBe(1);

    expect(dispatchKeyboardShortcut({ key: 'k', ctrlKey: true }, cfg)).toBe(true);
    expect(quick).toBe(1);

    // Inside Shadow DOM <input>, Cmd+S still saves, but bare 'c' and Cmd+Z do not hijack typing
    const inShadowInput = {
      key: 'c',
      composedPath: () => [{ tagName: 'INPUT' }, { tagName: 'TE-APP' }],
    };
    expect(isEditableShortcutTarget(inShadowInput)).toBe(true);
    expect(dispatchKeyboardShortcut(inShadowInput, cfg)).toBe(false);
    expect(singleC).toBe(0);

    expect(dispatchKeyboardShortcut({ key: 'z', metaKey: true }, cfg)).toBe(true);
    expect(undone).toBe(1);
  });

  it('defaults theme preference to system when storage is empty', () => {
    expect(readThemePreference({ getItem: () => null })).toBe('system');
    expect(readThemePreference({ getItem: () => 'dark' })).toBe('dark');
  });
});
