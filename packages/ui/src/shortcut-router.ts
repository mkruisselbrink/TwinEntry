// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Shadow-DOM-aware global keyboard shortcut router supporting Escape, Undo/Redo,
 * Save (`Cmd/Ctrl+S`), Quick Switcher (`Cmd/Ctrl+K`), and single-key bindings while
 * ignoring active form controls and yielding `Escape` to native `<dialog>` modals
 * whenever `onEscape` returns `false` or `undefined`.
 */

export interface ShortcutEventLike {
  readonly key?: string;
  readonly code?: string;
  readonly metaKey?: boolean;
  readonly ctrlKey?: boolean;
  readonly shiftKey?: boolean;
  readonly altKey?: boolean;
  readonly defaultPrevented?: boolean;
  readonly target?: unknown;
  readonly composedPath?: () => unknown[];
  readonly preventDefault?: () => void;
}

export interface ShortcutRouterConfig {
  /** Return `true` only when an application overlay actually consumed `Escape`. */
  readonly onEscape?: () => boolean | void;
  readonly onUndo?: () => void;
  readonly onRedo?: () => void;
  readonly onSave?: () => void;
  readonly onQuickSwitch?: () => void;
  readonly onFindTransactions?: () => void;
  readonly bindings?: Readonly<Record<string, (() => void) | undefined>>;
}

const EDITABLE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

export function isEditableShortcutTarget(ev: ShortcutEventLike): boolean {
  const path = typeof ev.composedPath === 'function' ? ev.composedPath() : [];
  const candidates = path.length > 0 ? path : ev.target ? [ev.target] : [];

  for (const node of candidates) {
    if (node && typeof node === 'object') {
      const el = node as { tagName?: string; isContentEditable?: boolean };
      const tag = (el.tagName ?? '').toUpperCase();
      if (EDITABLE_TAGS.has(tag) || el.isContentEditable) {
        return true;
      }
      if (tag === 'BUTTON' && (ev.code === 'Space' || ev.key === ' ')) {
        return true;
      }
    }
  }
  return false;
}

export function isOpenModalDialogTarget(ev: ShortcutEventLike): boolean {
  const path = typeof ev.composedPath === 'function' ? ev.composedPath() : [];
  const candidates = path.length > 0 ? path : ev.target ? [ev.target] : [];
  for (const node of candidates) {
    if (node && typeof node === 'object') {
      const el = node as { tagName?: string; open?: boolean };
      if ((el.tagName ?? '').toUpperCase() === 'DIALOG' && el.open) {
        return true;
      }
    }
  }
  return false;
}

export function dispatchKeyboardShortcut(
  ev: ShortcutEventLike,
  config: ShortcutRouterConfig,
): boolean {
  if (ev.defaultPrevented) {
    return false;
  }

  const key = ev.key ?? '';
  const lower = key.toLowerCase();
  const mod = Boolean(ev.metaKey || ev.ctrlKey);
  const alt = Boolean(ev.altKey);
  const shift = Boolean(ev.shiftKey);

  const inModalDialog = isOpenModalDialogTarget(ev);

  if (mod && !alt && !shift && lower === 's' && config.onSave) {
    ev.preventDefault?.();
    config.onSave();
    return true;
  }

  if (!inModalDialog && mod && !alt && !shift && lower === 'k' && config.onQuickSwitch) {
    ev.preventDefault?.();
    config.onQuickSwitch();
    return true;
  }

  if (!inModalDialog && mod && !alt && shift && lower === 'f' && config.onFindTransactions) {
    ev.preventDefault?.();
    config.onFindTransactions();
    return true;
  }

  if (key === 'Escape') {
    // Yield Escape to native <dialog> cancel/close handling when a modal dialog is in the event path
    if (inModalDialog) {
      return false;
    }
    if (config.onEscape && config.onEscape() === true) {
      ev.preventDefault?.();
      return true;
    }
    return false;
  }

  const inInput = isEditableShortcutTarget(ev);

  if (!inModalDialog && mod && !alt && !inInput) {
    if (lower === 'z' && shift && config.onRedo) {
      ev.preventDefault?.();
      config.onRedo();
      return true;
    }
    if (lower === 'z' && !shift && config.onUndo) {
      ev.preventDefault?.();
      config.onUndo();
      return true;
    }
    if (lower === 'y' && !shift && config.onRedo) {
      ev.preventDefault?.();
      config.onRedo();
      return true;
    }
  }

  if (mod || alt || inInput || isOpenModalDialogTarget(ev) || !config.bindings) {
    return false;
  }

  if ((ev.code === 'Space' || key === ' ') && config.bindings.space) {
    ev.preventDefault?.();
    config.bindings.space();
    return true;
  }

  const handler = config.bindings[lower];
  if (handler) {
    ev.preventDefault?.();
    handler();
    return true;
  }

  return false;
}
