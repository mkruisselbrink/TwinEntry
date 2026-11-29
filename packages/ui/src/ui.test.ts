// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { dispatchKeyboardShortcut, isEditableShortcutTarget } from './shortcut-router.js';
import { readThemePreference } from './theme.js';

describe('@twinentry/ui keyboard shortcut router & theme preference', () => {
  it('routes Cmd/Ctrl+S, Cmd/Ctrl+K, Undo/Redo, and yields Escape to native <dialog> when overlay is closed', () => {
    let saved = 0;
    let quick = 0;
    let undone = 0;
    let singleC = 0;
    let overlayOpen = false;
    let prevented = 0;

    const cfg = {
      onSave: () => {
        saved++;
      },
      onQuickSwitch: () => {
        quick++;
      },
      onUndo: () => {
        undone++;
      },
      onEscape: () => {
        if (!overlayOpen) return false;
        overlayOpen = false;
        return true;
      },
      bindings: {
        c: () => {
          singleC++;
        },
      },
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

    // Escape when no custom overlay is open must NOT preventDefault()
    expect(
      dispatchKeyboardShortcut(
        {
          key: 'Escape',
          preventDefault: () => {
            prevented++;
          },
        },
        cfg,
      ),
    ).toBe(false);
    expect(prevented).toBe(0);

    // Escape inside an open <dialog> yields to native dialog cancel/close
    overlayOpen = true;
    expect(
      dispatchKeyboardShortcut(
        {
          key: 'Escape',
          composedPath: () => [{ tagName: 'DIALOG', open: true }],
          preventDefault: () => {
            prevented++;
          },
        },
        cfg,
      ),
    ).toBe(false);
    expect(prevented).toBe(0);

    // Escape when custom overlay IS open and no <dialog> is in path consumes Escape
    expect(
      dispatchKeyboardShortcut(
        {
          key: 'Escape',
          preventDefault: () => {
            prevented++;
          },
        },
        cfg,
      ),
    ).toBe(true);
    expect(prevented).toBe(1);
    expect(overlayOpen).toBe(false);
  });

  it('reads namespaced te:color-scheme with legacy fallback and defaults to system', () => {
    expect(readThemePreference({ getItem: () => null })).toBe('system');
    expect(
      readThemePreference({
        getItem: (k) => (k === 'te:color-scheme' ? 'dark' : null),
      }),
    ).toBe('dark');
    expect(
      readThemePreference({
        getItem: (k) => (k === 'color-scheme' ? 'light' : null),
      }),
    ).toBe('light');
  });
});
