// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Free-text Memo Input with opt-in historical type-ahead suggestions (`<te-memo-input>`).
 *
 * Unlike forced-selection comboboxes (`TeComboboxBase`), `<te-memo-input>` treats the field
 * as freeform text (`activeIndex` starts at `-1`): typing and pressing `Enter` or `Tab`
 * never overwrites the user's literal text unless they explicitly highlight a suggestion via
 * `ArrowDown`/`ArrowUp` or click an option.
 */

import type { MemoSuggestion, MemoSuggestionMatchKind } from '@twinentry/core';
import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { property } from 'lit/decorators.js';
import { ComboboxListboxController } from 'stagebus/ui/combobox';
import { teTokensCss } from './tokens.css.js';

/** Single selectable suggestion row rendered by `<te-memo-input>`. */
export interface MemoSuggestionOption {
  readonly memo: string;
  readonly hint?: string;
}

const MATCH_KIND_HINT: Readonly<Record<MemoSuggestionMatchKind, string>> = {
  'payee-category': 'Payee & Category',
  payee: 'Payee',
  category: 'Category',
};

/** Maps `@twinentry/core` `MemoSuggestion[]` into display-ready `MemoSuggestionOption[]`. */
export function buildMemoSuggestionOptions(
  suggestions: readonly MemoSuggestion[],
): MemoSuggestionOption[] {
  return suggestions.map((s) => ({
    memo: s.memo,
    hint: MATCH_KIND_HINT[s.matchKind],
  }));
}

/**
 * Filters `suggestions` by multi-token case-insensitive substring match against `query`,
 * hiding any option that already exactly matches the user's trimmed text.
 */
export function filterMemoSuggestions(
  suggestions: readonly MemoSuggestionOption[],
  query: string,
): readonly MemoSuggestionOption[] {
  if (suggestions.length === 0) return [];
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) return suggestions;
  const tokens = trimmed.split(/\s+/).filter(Boolean);
  return suggestions.filter((opt) => {
    const norm = opt.memo.toLowerCase();
    if (norm === trimmed) return false;
    return tokens.every((tok) => norm.includes(tok));
  });
}

/** Input parameters for {@link resolveMemoInputKeyAction}. */
export interface ResolveMemoInputKeyParams {
  readonly key: string;
  readonly isComposing?: boolean;
  readonly keyCode?: number;
  readonly disabled: boolean;
  readonly isOpen: boolean;
  readonly activeIndex: number;
  readonly filtered: readonly MemoSuggestionOption[];
}

/** Pure keyboard action produced by {@link resolveMemoInputKeyAction}. */
export type MemoInputKeyAction =
  | { readonly type: 'none' }
  | { readonly type: 'open-select'; readonly nextIndex: number }
  | { readonly type: 'move'; readonly nextIndex: number }
  | {
      readonly type: 'accept';
      readonly option: MemoSuggestionOption;
      readonly preventDefault: boolean;
    }
  | { readonly type: 'submit'; readonly closeIfOpen: boolean }
  | { readonly type: 'escape-close' }
  | { readonly type: 'close' };

/**
 * Pure keyboard transition function for `<te-memo-input>`:
 * - `ArrowDown` / `ArrowUp` open or navigate suggestions (`-1` means raw user text).
 * - `Enter` accepts ONLY an explicitly highlighted option; otherwise emits `submit`.
 * - `Tab` accepts ONLY an explicitly highlighted option; otherwise closes without altering text.
 * - `Escape` closes an open popover without dismissing a parent `<dialog>`.
 */
export function resolveMemoInputKeyAction(p: ResolveMemoInputKeyParams): MemoInputKeyAction {
  if (p.disabled || p.isComposing || p.keyCode === 229) {
    return { type: 'none' };
  }

  const count = p.filtered.length;

  if (p.key === 'ArrowDown') {
    if (count === 0) return { type: 'none' };
    if (!p.isOpen) return { type: 'open-select', nextIndex: 0 };
    return { type: 'move', nextIndex: p.activeIndex < 0 ? 0 : (p.activeIndex + 1) % count };
  }

  if (p.key === 'ArrowUp') {
    if (count === 0) return { type: 'none' };
    if (!p.isOpen) return { type: 'open-select', nextIndex: count - 1 };
    if (p.activeIndex === 0) return { type: 'move', nextIndex: -1 };
    return {
      type: 'move',
      nextIndex: p.activeIndex < 0 ? count - 1 : (p.activeIndex - 1 + count) % count,
    };
  }

  if (p.key === 'Enter') {
    if (p.isOpen && p.activeIndex >= 0 && p.activeIndex < count) {
      return { type: 'accept', option: p.filtered[p.activeIndex], preventDefault: true };
    }
    return { type: 'submit', closeIfOpen: p.isOpen };
  }

  if (p.key === 'Escape' && p.isOpen) {
    return { type: 'escape-close' };
  }

  if (p.key === 'Tab' && p.isOpen) {
    if (p.activeIndex >= 0 && p.activeIndex < count) {
      return { type: 'accept', option: p.filtered[p.activeIndex], preventDefault: false };
    }
    return { type: 'close' };
  }

  return { type: 'none' };
}

let nextMemoInputId = 0;

/**
 * Accessible free-text memo input (`<te-memo-input>`) with non-intrusive top-layer Popover
 * suggestions ranked from historical payee/category transactions.
 *
 * @fires memo-input - Dispatched with `{ value }` whenever the memo text changes.
 * @fires memo-pick - Dispatched with `{ value }` when the user accepts a suggestion.
 * @fires memo-submit - Dispatched with `{ value }` when the user presses `Enter` without an active suggestion.
 */
export class TeMemoInput extends LitElement {
  static styles = [
    teTokensCss,
    css`
      :host {
        display: block;
        min-width: 0;
        width: 100%;
      }

      .memo-input {
        width: 100%;
        min-width: 0;
        box-sizing: border-box;
        height: 29px;
        padding: 4px 8px;
        border: 1px solid var(--_te-border-strong);
        border-radius: var(--_te-radius-sm);
        background: var(--_te-bg-surface);
        color: var(--_te-text);
        font: inherit;
        font-size: 12px;
      }

      .memo-input:focus-visible {
        outline: 2px solid var(--_te-accent);
        outline-offset: -1px;
        border-color: var(--_te-accent);
      }

      .memo-input:disabled {
        opacity: 0.65;
        cursor: not-allowed;
        background: var(--_te-bg-subtle);
      }

      .dropdown {
        margin: 0;
        padding: 4px;
        border: 1px solid var(--_te-border-strong);
        border-radius: var(--_te-radius-md);
        background: var(--_te-bg-surface);
        color: var(--_te-text);
        box-shadow: 0 10px 28px rgba(15, 23, 42, 0.24);
        max-height: 240px;
        overflow-y: auto;
        overscroll-behavior: contain;
        box-sizing: border-box;
        font-size: 12px;
      }

      .dropdown:not(:popover-open) {
        display: none;
      }

      .opt {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 5px 8px;
        border-radius: var(--_te-radius-sm);
        cursor: pointer;
        user-select: none;
      }

      .opt:hover,
      .opt.active {
        background: var(--_te-bg-hover);
      }

      .opt-text {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .opt-hint {
        flex-shrink: 0;
        font-size: 10px;
        color: var(--_te-text-muted);
      }
    `,
  ];

  @property({ type: String })
  public value = '';

  @property({ attribute: false })
  public suggestions: readonly MemoSuggestionOption[] = [];

  @property({ type: String })
  public placeholder = 'Notes or description…';

  @property({ type: String })
  public ariaLabel = 'Memo';

  @property({ type: Boolean })
  public disabled = false;

  @property({ type: String })
  public inputTestId = '';

  @property({ type: String })
  public inputId = '';

  private readonly listboxId = `te-memo-list-${++nextMemoInputId}`;
  private readonly listbox = new ComboboxListboxController(this, {
    getAnchorSelector: () => '.memo-input',
    getListboxSelector: () => '.dropdown',
    getOptionIdPrefix: () => `${this.listboxId}-opt-`,
    getMinWidth: (rect) => Math.max(rect.width, 240),
    onOutsidePointerDown: () => this.closeDropdown(),
  });

  private get inputEl(): HTMLInputElement | null {
    return this.renderRoot.querySelector<HTMLInputElement>('.memo-input');
  }

  private get dropdownEl(): HTMLDivElement | null {
    return this.renderRoot.querySelector<HTMLDivElement>('.dropdown');
  }

  private get filteredSuggestions(): readonly MemoSuggestionOption[] {
    return filterMemoSuggestions(this.suggestions, this.value);
  }

  /** Moves keyboard focus into the underlying text input. */
  public focusInput(): void {
    this.inputEl?.focus();
  }

  public override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.closeDropdown();
  }

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed);
    if (!this.listbox.open) return;
    if (changed.has('disabled') || changed.has('suggestions') || changed.has('value')) {
      const filtered = this.filteredSuggestions;
      if (this.disabled || filtered.length === 0) {
        this.closeDropdown();
      } else if (this.listbox.activeIndex >= filtered.length) {
        this.listbox.setActiveIndex(-1);
      }
    }
  }

  private openDropdown(initialIndex = -1): void {
    if (this.disabled) return;
    if (this.filteredSuggestions.length === 0) {
      this.closeDropdown();
      return;
    }
    if (!this.listbox.open) {
      this.listbox.openDropdown();
    }
    this.listbox.setActiveIndex(initialIndex);
    this.listbox.scheduleReposition();
    if (initialIndex >= 0) {
      void this.updateComplete.then(() => this.scrollActiveIntoView());
    }
  }

  private closeDropdown(): void {
    if (!this.listbox.open) return;
    this.listbox.setActiveIndex(-1);
    this.listbox.closeDropdown();
  }

  private scrollActiveIntoView(): void {
    this.dropdownEl?.querySelector<HTMLElement>('.opt.active')?.scrollIntoView({
      block: 'nearest',
    });
  }

  private emitValue(name: 'memo-input' | 'memo-pick' | 'memo-submit', value: string): void {
    this.dispatchEvent(
      new CustomEvent<{ value: string }>(name, {
        detail: { value },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private acceptSuggestion(option: MemoSuggestionOption): void {
    this.value = option.memo;
    this.closeDropdown();
    this.emitValue('memo-input', option.memo);
    this.emitValue('memo-pick', option.memo);
  }

  private handleInput(ev: Event): void {
    const next = (ev.currentTarget as HTMLInputElement).value;
    this.value = next;
    this.emitValue('memo-input', next);
    const matches = filterMemoSuggestions(this.suggestions, next);
    if (matches.length > 0) {
      this.openDropdown(-1);
    } else {
      this.closeDropdown();
    }
  }

  private handleKeyDown(ev: KeyboardEvent): void {
    const filtered = this.filteredSuggestions;
    const isOpen = this.listbox.open && filtered.length > 0;
    const action = resolveMemoInputKeyAction({
      key: ev.key,
      isComposing: ev.isComposing,
      keyCode: ev.keyCode,
      disabled: this.disabled,
      isOpen,
      activeIndex: this.listbox.activeIndex,
      filtered,
    });

    switch (action.type) {
      case 'none':
        return;
      case 'open-select':
        ev.preventDefault();
        this.openDropdown(action.nextIndex);
        return;
      case 'move':
        ev.preventDefault();
        this.listbox.setActiveIndex(action.nextIndex);
        if (action.nextIndex >= 0) {
          void this.updateComplete.then(() => this.scrollActiveIntoView());
        }
        return;
      case 'accept':
        if (action.preventDefault) ev.preventDefault();
        this.acceptSuggestion(action.option);
        return;
      case 'submit':
        ev.preventDefault();
        if (action.closeIfOpen) this.closeDropdown();
        this.emitValue('memo-submit', this.value);
        return;
      case 'escape-close':
        ev.preventDefault();
        ev.stopPropagation();
        this.closeDropdown();
        return;
      case 'close':
        this.closeDropdown();
        return;
    }
  }

  protected override render() {
    const filtered = this.listbox.open ? this.filteredSuggestions : [];
    const activeIdx = this.listbox.activeIndex;
    const isExpanded = this.listbox.open && filtered.length > 0;
    const activeDescendant =
      isExpanded && activeIdx >= 0 && activeIdx < filtered.length
        ? `${this.listboxId}-opt-${activeIdx}`
        : nothing;

    return html`
      <input
        id=${this.inputId || nothing}
        type="text"
        class="memo-input"
        role="combobox"
        autocomplete="off"
        aria-label=${this.ariaLabel}
        aria-autocomplete="list"
        aria-expanded=${isExpanded ? 'true' : 'false'}
        aria-controls=${this.listboxId}
        aria-activedescendant=${activeDescendant}
        data-testid=${this.inputTestId || nothing}
        placeholder=${this.placeholder}
        ?disabled=${this.disabled}
        .value=${this.value}
        @focus=${() => {
          if (this.filteredSuggestions.length > 0) {
            this.openDropdown(-1);
          }
        }}
        @click=${() => {
          if (!this.listbox.open && this.filteredSuggestions.length > 0) {
            this.openDropdown(-1);
          }
        }}
        @blur=${() => this.closeDropdown()}
        @input=${(e: Event) => this.handleInput(e)}
        @keydown=${(e: KeyboardEvent) => this.handleKeyDown(e)}
      />

      <div
        id=${this.listboxId}
        class="dropdown"
        role="listbox"
        popover="manual"
        ?hidden=${!isExpanded}
        aria-label="${this.ariaLabel} suggestions"
        @mousedown=${(e: MouseEvent) => e.preventDefault()}
      >
        ${filtered.map(
          (opt, idx) => html`
            <div
              id="${this.listboxId}-opt-${idx}"
              class="opt ${idx === activeIdx ? 'active' : ''}"
              role="option"
              aria-selected=${idx === activeIdx ? 'true' : 'false'}
              data-testid="memo-suggestion-${idx}"
              title=${opt.memo}
              @mousedown=${(e: MouseEvent) => {
                e.preventDefault();
                this.acceptSuggestion(opt);
              }}
            >
              <span class="opt-text">${opt.memo}</span>
              ${opt.hint ? html`<span class="opt-hint">${opt.hint}</span>` : nothing}
            </div>
          `,
        )}
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-memo-input': TeMemoInput;
  }
}
