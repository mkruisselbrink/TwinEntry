// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure filtering and keyboard transition helpers for `TeComboboxBase`.
 */

export interface ComboboxOption {
  readonly id: string;
  readonly label: string;
  readonly group?: string;
  readonly searchText?: string;
}

export interface ResolveComboboxKeyParams {
  readonly key: string;
  readonly isComposing?: boolean;
  readonly keyCode?: number;
  readonly disabled: boolean;
  readonly isOpen: boolean;
  readonly allowFreeText: boolean;
  readonly query: string;
  readonly activeIndex: number;
  readonly hasTypedInSession: boolean;
  readonly userNavigatedList: boolean;
  readonly allOptions: readonly ComboboxOption[];
  readonly filteredOptions: readonly ComboboxOption[];
}

export type ComboboxKeyAction =
  | { readonly type: 'none' }
  | { readonly type: 'open'; readonly preventDefault: boolean }
  | { readonly type: 'move'; readonly nextIndex: number; readonly preventDefault: boolean }
  | {
      readonly type: 'commit-option';
      readonly option: ComboboxOption;
      readonly preventDefault: boolean;
    }
  | { readonly type: 'commit-free-text'; readonly text: string; readonly preventDefault: boolean }
  | { readonly type: 'escape-close' }
  | { readonly type: 'tab-close' };

export function hasExactComboboxMatch(options: readonly ComboboxOption[], query: string): boolean {
  const trimmed = query.trim().toLowerCase();
  return trimmed.length > 0 && options.some((o) => o.label.toLowerCase() === trimmed);
}

export function resolveComboboxKeyAction(p: ResolveComboboxKeyParams): ComboboxKeyAction {
  if (p.disabled || p.isComposing || p.keyCode === 229) {
    return { type: 'none' };
  }

  const trimmed = p.query.trim();
  const showCreate =
    p.allowFreeText && trimmed.length > 0 && !hasExactComboboxMatch(p.allOptions, trimmed);
  const totalCount = p.filteredOptions.length + (showCreate ? 1 : 0);

  if (p.key === 'ArrowDown') {
    if (!p.isOpen) return { type: 'open', preventDefault: true };
    if (totalCount === 0) return { type: 'none' };
    return {
      type: 'move',
      nextIndex: (p.activeIndex + 1) % totalCount,
      preventDefault: true,
    };
  }

  if (p.key === 'ArrowUp') {
    if (!p.isOpen) return { type: 'open', preventDefault: true };
    if (totalCount === 0) return { type: 'none' };
    return {
      type: 'move',
      nextIndex: (p.activeIndex - 1 + totalCount) % totalCount,
      preventDefault: true,
    };
  }

  if (p.key === 'Enter' && p.isOpen) {
    if (trimmed.length === 0 && p.hasTypedInSession && !p.userNavigatedList) {
      if (!p.allowFreeText && p.allOptions[0]?.id === '') {
        return { type: 'commit-option', option: p.allOptions[0], preventDefault: true };
      }
      if (p.allowFreeText) {
        return { type: 'commit-free-text', text: '', preventDefault: true };
      }
      return { type: 'escape-close' };
    }
    if (p.activeIndex >= 0 && p.activeIndex < p.filteredOptions.length) {
      return {
        type: 'commit-option',
        option: p.filteredOptions[p.activeIndex],
        preventDefault: true,
      };
    }
    if (showCreate && p.activeIndex === p.filteredOptions.length) {
      return { type: 'commit-free-text', text: trimmed, preventDefault: true };
    }
    return { type: 'escape-close' };
  }

  if (p.key === 'Escape' && p.isOpen) {
    return { type: 'escape-close' };
  }

  if (p.key === 'Tab' && p.isOpen) {
    if (!p.hasTypedInSession && !p.userNavigatedList) {
      return { type: 'tab-close' };
    }
    if (trimmed.length === 0 && p.hasTypedInSession && !p.userNavigatedList) {
      if (!p.allowFreeText && p.allOptions[0]?.id === '') {
        return { type: 'commit-option', option: p.allOptions[0], preventDefault: false };
      }
      return { type: 'tab-close' };
    }
    if (p.activeIndex >= 0 && p.activeIndex < p.filteredOptions.length) {
      return {
        type: 'commit-option',
        option: p.filteredOptions[p.activeIndex],
        preventDefault: false,
      };
    }
    if (showCreate && p.activeIndex === p.filteredOptions.length) {
      return { type: 'commit-free-text', text: trimmed, preventDefault: false };
    }
    return { type: 'tab-close' };
  }

  return { type: 'none' };
}

/**
 * Filters `options` by space-separated case-insensitive substring tokens,
 * ranking leaf/prefix matches ahead of mid-path matches.
 */
export function filterComboboxOptions(
  options: readonly ComboboxOption[],
  query: string,
): ComboboxOption[] {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) return [...options];
  const tokens = trimmed.split(/\s+/).filter(Boolean);

  const scored: Array<{ opt: ComboboxOption; rank: number }> = [];
  for (const opt of options) {
    const hay = opt.searchText ?? opt.label.toLowerCase();
    if (!tokens.every((t) => hay.includes(t))) continue;

    const lowerLabel = opt.label.toLowerCase();
    const leaf = lowerLabel.split(':').pop() ?? lowerLabel;
    let rank = 2;
    if (leaf.startsWith(trimmed) || lowerLabel.startsWith(trimmed)) {
      rank = 0;
    } else if (leaf.includes(trimmed)) {
      rank = 1;
    }
    scored.push({ opt, rank });
  }

  scored.sort((a, b) => a.rank - b.rank || a.opt.label.localeCompare(b.opt.label));
  return scored.map((s) => s.opt);
}
