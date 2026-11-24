// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Three-state color-scheme controller (`system` | `light` | `dark`) synchronized with
 * `<meta name="color-scheme">` and `localStorage` (`te:color-scheme`).
 */

export type ThemePreference = 'system' | 'light' | 'dark';

export const COLOR_SCHEME_STORAGE_KEY = 'te:color-scheme';
const LEGACY_STORAGE_KEY = 'color-scheme';

export function readThemePreference(
  storage: Pick<Storage, 'getItem'> | null = typeof localStorage !== 'undefined'
    ? localStorage
    : null
): ThemePreference {
  try {
    const raw =
      storage?.getItem(COLOR_SCHEME_STORAGE_KEY) ??
      storage?.getItem(LEGACY_STORAGE_KEY);
    if (raw === 'light' || raw === 'dark') return raw;
  } catch {
    // Ignore storage read restrictions
  }
  return 'system';
}

export function applyThemePreferenceToDocument(
  pref: ThemePreference,
  doc: Document | undefined = typeof document !== 'undefined' ? document : undefined,
  storage: Pick<Storage, 'setItem' | 'removeItem'> | null = typeof localStorage !== 'undefined'
    ? localStorage
    : null
): void {
  const metaContent = pref === 'system' ? 'light dark' : pref;
  if (doc) {
    let meta = doc.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
    if (!meta && doc.head) {
      meta = doc.createElement('meta');
      meta.name = 'color-scheme';
      doc.head.prepend(meta);
    }
    if (meta) {
      meta.content = metaContent;
    }
    doc.documentElement.style.colorScheme = metaContent;
  }

  try {
    storage?.removeItem(LEGACY_STORAGE_KEY);
    if (pref === 'system') {
      storage?.removeItem(COLOR_SCHEME_STORAGE_KEY);
    } else {
      storage?.setItem(COLOR_SCHEME_STORAGE_KEY, pref);
    }
  } catch {
    // Ignore storage write errors
  }
}

export function resolveEffectiveColorScheme(
  pref: ThemePreference,
  win: Pick<Window, 'matchMedia'> | undefined = typeof window !== 'undefined' ? window : undefined
): 'light' | 'dark' {
  if (pref === 'light' || pref === 'dark') return pref;
  return win?.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}
