// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { dispatchKeyboardShortcut, isEditableShortcutTarget } from './shortcut-router.js';
import {
  TOPBAR_THEME_COLOR_DARK,
  TOPBAR_THEME_COLOR_LIGHT,
  applyThemePreferenceToDocument,
  readThemePreference,
} from './theme.js';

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

  it('synchronizes color-scheme and media-scoped theme-color meta tags for WCO titlebar chrome', () => {
    const colorSchemeMeta = { content: 'light dark' };
    const lightThemeMeta = {
      content: TOPBAR_THEME_COLOR_LIGHT,
      getAttribute: (attr: string) => (attr === 'media' ? '(prefers-color-scheme: light)' : null),
    };
    const darkThemeMeta = {
      content: TOPBAR_THEME_COLOR_DARK,
      getAttribute: (attr: string) => (attr === 'media' ? '(prefers-color-scheme: dark)' : null),
    };
    const fakeDoc = {
      documentElement: { style: { colorScheme: '' } },
      querySelector: (sel: string) =>
        sel === 'meta[name="color-scheme"]' ? colorSchemeMeta : null,
      querySelectorAll: (sel: string) =>
        sel === 'meta[name="theme-color"]' ? [lightThemeMeta, darkThemeMeta] : [],
    } as unknown as Document;

    const stored = new Map<string, string>();
    const fakeStorage = {
      setItem: (k: string, v: string) => {
        stored.set(k, v);
      },
      removeItem: (k: string) => {
        stored.delete(k);
      },
    };

    applyThemePreferenceToDocument('dark', fakeDoc, fakeStorage);
    expect(colorSchemeMeta.content).toBe('dark');
    expect(lightThemeMeta.content).toBe(TOPBAR_THEME_COLOR_DARK);
    expect(darkThemeMeta.content).toBe(TOPBAR_THEME_COLOR_DARK);
    expect(stored.get('te:color-scheme')).toBe('dark');

    applyThemePreferenceToDocument('light', fakeDoc, fakeStorage);
    expect(colorSchemeMeta.content).toBe('light');
    expect(lightThemeMeta.content).toBe(TOPBAR_THEME_COLOR_LIGHT);
    expect(darkThemeMeta.content).toBe(TOPBAR_THEME_COLOR_LIGHT);
    expect(stored.get('te:color-scheme')).toBe('light');

    applyThemePreferenceToDocument('system', fakeDoc, fakeStorage);
    expect(colorSchemeMeta.content).toBe('light dark');
    expect(lightThemeMeta.content).toBe(TOPBAR_THEME_COLOR_LIGHT);
    expect(darkThemeMeta.content).toBe(TOPBAR_THEME_COLOR_DARK);
    expect(stored.has('te:color-scheme')).toBe(false);
  });
});
