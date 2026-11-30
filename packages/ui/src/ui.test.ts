// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { rational, type RegisterDisplayItem, type RegisterRow } from '@twinentry/core';
import { describe, expect, it } from 'vitest';
import { dispatchKeyboardShortcut, isEditableShortcutTarget } from './shortcut-router.js';
import {
  captureVirtualScrollAnchor,
  resolveAnchoredScrollTop,
} from './te-virtual-ledger-scroll.js';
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

  it('preserves viewport scroll position when finishing reconciliation un-hides historical reconciled rows', () => {
    const makeRow = (id: string, postDate: string): RegisterRow => ({
      transactionId: id,
      splitId: 'S0001',
      accountId: 'A000001',
      postDate,
      number: '',
      payeeId: '',
      payeeName: 'Payee',
      counterAccountId: 'A000005',
      counterAccountLabel: 'Groceries',
      counterSplits: [],
      isMultiSplit: false,
      memo: '',
      tagIds: [],
      reconcileState: 'cleared',
      action: '',
      amount: rational(-25, 1),
      valueInTxCurrency: rational(-25, 1),
      runningBalance: rational(-25, 1),
    });

    const ROW_H = 31;
    const HDR_H = 30;
    const VP_H = 520;

    // Active reconciliation with Hide Reconciled: 20 unreconciled rows + in-progress bar + 15 post-statement rows
    const unreconciledRows = Array.from({ length: 20 }, (_, i) =>
      makeRow(`T-APR-${i}`, '2026-04-15'),
    );
    const inProgressBar: RegisterDisplayItem = {
      kind: 'reconcile-divider',
      key: 'rec-div:in-progress',
      status: 'in-progress',
      statementDate: '2026-04-30',
      endingBalance: rational(-500, 1),
      clearedBalance: rational(-500, 1),
    };
    const postStmtRows = Array.from({ length: 15 }, (_, i) => makeRow(`T-MAY-${i}`, '2026-05-05'));
    const prevRows: RegisterDisplayItem[] = [...unreconciledRows, inProgressBar, ...postStmtRows];

    // User scrolled to pixel 320 (viewing row index 10 = T-APR-10 at -10px offset)
    const anchor = captureVirtualScrollAnchor({
      prevRows,
      prevScrollTop: 320,
      viewportClientHeight: VP_H,
      prevPinnedToBottom: false,
      rowHeightPx: ROW_H,
      headerHeightPx: HDR_H,
    });

    // Finish Reconciliation prepends 500 historical R rows and replaces rec-div:in-progress with rec-div:2026-04-30
    const historicalRows = Array.from({ length: 500 }, (_, i) =>
      makeRow(`T-HIST-${i}`, '2025-06-01'),
    );
    const completedBar: RegisterDisplayItem = {
      kind: 'reconcile-divider',
      key: 'rec-div:2026-04-30',
      status: 'reconciled',
      statementDate: '2026-04-30',
      endingBalance: rational(-500, 1),
    };
    const newRows: RegisterDisplayItem[] = [
      ...historicalRows,
      ...unreconciledRows,
      completedBar,
      ...postStmtRows,
    ];

    const resolved = resolveAnchoredScrollTop({
      anchor,
      newRows,
      viewportClientHeight: VP_H,
      currentPinnedToBottom: false,
      rowHeightPx: ROW_H,
      headerHeightPx: HDR_H,
    });

    // T-APR-10 moved from index 10 to index 510 -> scrollTop shifts by +500 * 31 = +15500 -> 15820!
    expect(resolved).toEqual({
      mode: 'scroll-top',
      scrollTop: 320 + 500 * ROW_H,
      pinnedToBottom: false,
    });

    // Normal bottom append when pinnedToBottom === true and prefix unchanged stays mode: 'pin-bottom'
    const bottomAnchor = captureVirtualScrollAnchor({
      prevRows: unreconciledRows,
      prevScrollTop: Math.max(0, unreconciledRows.length * ROW_H - (VP_H - HDR_H)),
      viewportClientHeight: VP_H,
      prevPinnedToBottom: true,
      rowHeightPx: ROW_H,
      headerHeightPx: HDR_H,
    });
    expect(
      resolveAnchoredScrollTop({
        anchor: bottomAnchor,
        newRows: [...unreconciledRows, makeRow('T-NEW', '2026-04-20')],
        viewportClientHeight: VP_H,
        currentPinnedToBottom: true,
        rowHeightPx: ROW_H,
        headerHeightPx: HDR_H,
      }),
    ).toEqual({ mode: 'pin-bottom' });

    // Fallback from rec-div:in-progress -> rec-div:2026-04-30 when only the divider survives
    const divOnlyAnchor = captureVirtualScrollAnchor({
      prevRows: [inProgressBar],
      prevScrollTop: 0,
      viewportClientHeight: VP_H,
      prevPinnedToBottom: true,
      rowHeightPx: ROW_H,
      headerHeightPx: HDR_H,
    });
    const divResolved = resolveAnchoredScrollTop({
      anchor: divOnlyAnchor,
      newRows: [...historicalRows, completedBar],
      viewportClientHeight: VP_H,
      currentPinnedToBottom: true,
      rowHeightPx: ROW_H,
      headerHeightPx: HDR_H,
    });
    expect(divResolved.mode).toBe('scroll-top');

    // When filtering removes all visible anchor candidates while scrolled deep in history, clamp prevScrollTop safely
    const unmatchedAnchor = captureVirtualScrollAnchor({
      prevRows: historicalRows,
      prevScrollTop: 9000,
      viewportClientHeight: VP_H,
      prevPinnedToBottom: false,
      rowHeightPx: ROW_H,
      headerHeightPx: HDR_H,
    });
    expect(
      resolveAnchoredScrollTop({
        anchor: unmatchedAnchor,
        newRows: unreconciledRows, // 20 rows -> maxScrollTop = 20*31 - 490 = 130
        viewportClientHeight: VP_H,
        currentPinnedToBottom: false,
        rowHeightPx: ROW_H,
        headerHeightPx: HDR_H,
      }),
    ).toEqual({
      mode: 'scroll-top',
      scrollTop: 20 * ROW_H - (VP_H - HDR_H),
      pinnedToBottom: true,
    });
  });
});
