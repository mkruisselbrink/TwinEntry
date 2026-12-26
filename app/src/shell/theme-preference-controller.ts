// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Lit `ReactiveController` managing the active `ThemePreference` (`'system' | 'light' | 'dark'`),
 * DOM `color-scheme` synchronization, and cross-tab `storage` event updates for `<te-app>`.
 */

import {
  COLOR_SCHEME_STORAGE_KEY,
  applyThemePreferenceToDocument,
  readThemePreference,
  type ThemePreference,
} from '@twinentry/ui';
import type { ReactiveController, ReactiveControllerHost } from 'lit';

/** Reactive controller synchronizing TwinEntry's light/dark/system theme across tabs. */
export class ThemePreferenceController implements ReactiveController {
  private readonly host: ReactiveControllerHost;
  public current: ThemePreference;

  constructor(host: ReactiveControllerHost) {
    this.host = host;
    this.current = readThemePreference();
    this.host.addController(this);
  }

  public hostConnected(): void {
    applyThemePreferenceToDocument(this.current);
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', this.handleStorage);
    }
  }

  public hostDisconnected(): void {
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', this.handleStorage);
    }
  }

  /** Cycles theme preference `system → light → dark → system` and updates the document. */
  public cycle(): void {
    this.current =
      this.current === 'system' ? 'light' : this.current === 'light' ? 'dark' : 'system';
    applyThemePreferenceToDocument(this.current);
    this.host.requestUpdate();
  }

  private handleStorage = (ev: StorageEvent): void => {
    if (ev.key === COLOR_SCHEME_STORAGE_KEY || ev.key === 'color-scheme') {
      this.current = readThemePreference();
      applyThemePreferenceToDocument(this.current);
      this.host.requestUpdate();
    }
  };
}
