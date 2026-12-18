// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Shadow-DOM-aware global keyboard shortcut router backed by `stagebus/ui/keyboard`,
 * adding TwinEntry's `onQuickSwitch` (`Cmd/Ctrl+K`) and `onFindTransactions`
 * (`Cmd/Ctrl+Shift+F`) convenience handlers.
 */

import {
  dispatchKeyboardShortcut as sbusDispatchKeyboardShortcut,
  isEditableShortcutTarget,
  isOpenModalDialogTarget,
  type ShortcutEventLike,
  type ShortcutRouterConfig as SbusShortcutRouterConfig,
} from 'stagebus/ui/keyboard';

export { isEditableShortcutTarget, isOpenModalDialogTarget, type ShortcutEventLike };

/** Configuration extending `stagebus/ui/keyboard`'s shortcut router with TwinEntry Quick Switch and Find handlers. */
export interface ShortcutRouterConfig extends SbusShortcutRouterConfig {
  readonly onQuickSwitch?: () => void;
  readonly onFindTransactions?: () => void;
}

/** Dispatches a Shadow-DOM keyboard shortcut against `config` and returns `true` when handled. */
export function dispatchKeyboardShortcut(
  ev: ShortcutEventLike,
  config: ShortcutRouterConfig,
): boolean {
  if (ev.defaultPrevented) {
    return false;
  }

  const mod = Boolean(ev.metaKey || ev.ctrlKey);
  const alt = Boolean(ev.altKey);
  const shift = Boolean(ev.shiftKey);
  const lower = (ev.key ?? '').toLowerCase();
  const inModalDialog = isOpenModalDialogTarget(ev);

  // Allow Quick Switcher (Cmd/Ctrl+K) and Find Transactions (Cmd/Ctrl+Shift+F)
  // even while an input is focused outside modal dialogs.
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

  return sbusDispatchKeyboardShortcut(ev, config);
}
