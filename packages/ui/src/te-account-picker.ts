// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Unified searchable Account & Category Combobox (`<te-account-picker>`).
 *
 * Replaces fragmented native `<select>` elements across transaction entry,
 * multi-line split editors, and scheduled transaction dialogs:
 * - Type any part of a category or account path (multi-token substring match),
 * - Full keyboard navigation (`ArrowDown`, `ArrowUp`, `Enter`, `Escape`, `Tab`),
 * - Top-layer Popover API (`popover="manual"`) with automatic viewport flip so
 *   dropdowns never clip inside `<dialog>` modals or scrollable containers,
 * - Strict `min-width: 0; width: 100%` containment so deep category paths
 *   (e.g. `Recreation:Hobbies:Music`) never blow out CSS Grid layouts.
 */

import {
  formatAccountPath,
  isCategoryAccountType,
  isStandardRootAccountId,
  type Account,
  type LedgerState,
} from '@twinentry/core';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { teTokensCss } from './tokens.css.js';

export interface AccountPickerOption {
  readonly id: string;
  readonly label: string;
  readonly group?: string;
  readonly searchText?: string;
}

export interface BuildAccountPickerOptionsParams {
  /** Which accounts to include. */
  readonly mode: 'categories-and-transfers' | 'payment-accounts' | 'all-non-root';
  /** Account ID to exclude (e.g. the primary register account in transfer lists). */
  readonly excludeAccountId?: string;
  /** Currently selected account ID (kept visible even if closed). */
  readonly selectedAccountId?: string;
  /** Primary currency ID; accounts in a different currency get a ` (CCY)` suffix. */
  readonly primaryCurrencyId?: string;
  /** Optional explicit subset of accounts instead of scanning `state.accounts`. */
  readonly accounts?: readonly Account[];
}

/**
 * Builds consistently formatted, grouped `AccountPickerOption` lists from `LedgerState`.
 */
export function buildAccountPickerOptions(
  state: LedgerState,
  params: BuildAccountPickerOptionsParams
): AccountPickerOption[] {
  const source = params.accounts ?? Object.values(state.accounts);
  const categories: AccountPickerOption[] = [];
  const transfers: AccountPickerOption[] = [];

  for (const a of source) {
    if (isStandardRootAccountId(a.id)) continue;
    if (params.excludeAccountId && a.id === params.excludeAccountId) continue;
    if (a.closed && a.id !== params.selectedAccountId) continue;
    if (a.type === 'stock') continue;

    const isCat = isCategoryAccountType(a.type);
    if (params.mode === 'payment-accounts' && isCat) continue;

    const path = formatAccountPath(state.accounts, a.id);
    const ccySuffix =
      params.primaryCurrencyId && a.currencyId !== params.primaryCurrencyId
        ? ` (${a.currencyId})`
        : '';
    const label = `${path}${ccySuffix}`;

    const opt: AccountPickerOption = {
      id: a.id,
      label,
      group:
        params.mode === 'payment-accounts'
          ? undefined
          : isCat
            ? a.type === 'income'
              ? 'Income Categories'
              : 'Expense Categories'
            : 'Accounts & Transfers',
      searchText: `${path} ${a.name} ${a.currencyId}`.toLowerCase(),
    };

    if (isCat) {
      categories.push(opt);
    } else {
      transfers.push(opt);
    }
  }

  categories.sort((a, b) => a.label.localeCompare(b.label));
  transfers.sort((a, b) => a.label.localeCompare(b.label));

  if (params.mode === 'payment-accounts') {
    return transfers;
  }
  return [...categories, ...transfers];
}

/**
 * Filters `options` by space-separated case-insensitive substring tokens,
 * ranking leaf/prefix matches ahead of mid-path matches.
 */
export function filterAccountPickerOptions(
  options: readonly AccountPickerOption[],
  query: string
): AccountPickerOption[] {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) return [...options];
  const tokens = trimmed.split(/\s+/).filter(Boolean);

  const scored: Array<{ opt: AccountPickerOption; rank: number }> = [];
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

let nextPickerId = 0;

@customElement('te-account-picker')
export class TeAccountPicker extends LitElement {
  static styles = [
    teTokensCss,
    css`
      :host {
        display: block;
        min-width: 0;
        width: 100%;
      }

      .combo-wrap {
        position: relative;
        display: flex;
        align-items: center;
        min-width: 0;
        width: 100%;
      }

      .combo-input {
        width: 100%;
        min-width: 0;
        box-sizing: border-box;
        height: 29px;
        padding: 4px 24px 4px 8px;
        border: 1px solid var(--_te-border-strong);
        border-radius: var(--_te-radius-sm);
        background: var(--_te-bg-surface);
        color: var(--_te-text);
        font: inherit;
        font-size: 12px;
        text-overflow: ellipsis;
      }

      .combo-input:focus {
        outline: 2px solid var(--_te-accent);
        outline-offset: -1px;
        border-color: var(--_te-accent);
      }

      .combo-input:disabled {
        opacity: 0.65;
        cursor: not-allowed;
        background: var(--_te-bg-subtle);
      }

      .chevron-btn {
        position: absolute;
        inset-inline-end: 2px;
        top: 50%;
        transform: translateY(-50%);
        width: 20px;
        height: 22px;
        padding: 0;
        border: none;
        background: transparent;
        color: var(--_te-text-muted);
        font-size: 11px;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }

      .chevron-btn:disabled {
        cursor: not-allowed;
        opacity: 0.5;
      }

      .dropdown {
        margin: 0;
        padding: 4px;
        border: 1px solid var(--_te-border-strong);
        border-radius: var(--_te-radius-md);
        background: var(--_te-bg-surface);
        color: var(--_te-text);
        box-shadow: 0 10px 28px rgba(15, 23, 42, 0.24);
        max-height: 260px;
        overflow-y: auto;
        overscroll-behavior: contain;
        box-sizing: border-box;
        font-size: 12px;
      }

      .dropdown:not(:popover-open) {
        display: none;
      }

      .group-lbl {
        padding: 5px 8px 3px;
        font-size: 10px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.03em;
        color: var(--_te-text-muted);
      }

      .opt {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 5px 8px;
        border-radius: var(--_te-radius-sm);
        cursor: pointer;
        user-select: none;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .opt.active {
        background: var(--_te-bg-hover);
      }

      .opt.selected {
        background: var(--_te-bg-selected);
        color: var(--_te-accent);
        font-weight: 600;
      }

      .empty-msg {
        padding: 8px 10px;
        color: var(--_te-text-muted);
        font-size: 11.5px;
      }
    `,
  ];

  @property({ attribute: false })
  public options: readonly AccountPickerOption[] = [];

  @property({ type: String })
  public value = '';

  @property({ type: String })
  public placeholder = 'Search category or account…';

  @property({ type: String })
  public ariaLabel = 'Category or account';

  @property({ type: Boolean })
  public disabled = false;

  @property({ type: String })
  public inputTestId = '';

  @state()
  private isOpen = false;

  @state()
  private query = '';

  @state()
  private activeIndex = 0;

  private readonly listboxId = `te-picker-list-${++nextPickerId}`;

  private get inputEl(): HTMLInputElement | null {
    return this.renderRoot.querySelector<HTMLInputElement>('.combo-input');
  }

  private get dropdownEl(): HTMLDivElement | null {
    return this.renderRoot.querySelector<HTMLDivElement>('.dropdown');
  }

  private get selectedOption(): AccountPickerOption | undefined {
    return this.options.find((o) => o.id === this.value);
  }

  private get filteredOptions(): AccountPickerOption[] {
    return filterAccountPickerOptions(this.options, this.query);
  }

  private handleDocPointerDown = (ev: PointerEvent): void => {
    if (!this.isOpen) return;
    const path = ev.composedPath();
    if (!path.includes(this) && (!this.dropdownEl || !path.includes(this.dropdownEl))) {
      this.closeDropdown();
    }
  };

  private handleViewportChange = (): void => {
    if (this.isOpen) {
      this.positionDropdown();
    }
  };

  public disconnectedCallback(): void {
    super.disconnectedCallback();
    this.removeGlobalListeners();
  }

  private addGlobalListeners(): void {
    document.addEventListener('pointerdown', this.handleDocPointerDown, true);
    window.addEventListener('resize', this.handleViewportChange);
    window.addEventListener('scroll', this.handleViewportChange, true);
  }

  private removeGlobalListeners(): void {
    document.removeEventListener('pointerdown', this.handleDocPointerDown, true);
    window.removeEventListener('resize', this.handleViewportChange);
    window.removeEventListener('scroll', this.handleViewportChange, true);
  }

  private positionDropdown(): void {
    const input = this.inputEl;
    const dd = this.dropdownEl;
    if (!input || !dd) return;

    const rect = input.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const desiredWidth = Math.min(Math.max(rect.width, 280), vw - 16);
    const left = Math.max(8, Math.min(rect.left, vw - desiredWidth - 8));
    const spaceBelow = vh - rect.bottom - 8;
    const spaceAbove = rect.top - 8;
    const maxH = 260;

    dd.style.position = 'fixed';
    dd.style.width = `${Math.round(desiredWidth)}px`;
    dd.style.left = `${Math.round(left)}px`;

    if (spaceBelow < 180 && spaceAbove > spaceBelow) {
      const avail = Math.min(maxH, Math.max(120, spaceAbove));
      dd.style.maxHeight = `${Math.round(avail)}px`;
      dd.style.top = 'auto';
      dd.style.bottom = `${Math.round(vh - rect.top + 3)}px`;
    } else {
      const avail = Math.min(maxH, Math.max(120, spaceBelow));
      dd.style.maxHeight = `${Math.round(avail)}px`;
      dd.style.bottom = 'auto';
      dd.style.top = `${Math.round(rect.bottom + 3)}px`;
    }
  }

  private openDropdown(): void {
    if (this.disabled || this.isOpen) return;
    this.isOpen = true;
    this.query = '';
    const idx = this.options.findIndex((o) => o.id === this.value);
    this.activeIndex = idx >= 0 ? idx : 0;
    this.addGlobalListeners();

    void this.updateComplete.then(() => {
      const dd = this.dropdownEl;
      if (dd && typeof dd.showPopover === 'function') {
        try {
          if (!dd.matches(':popover-open')) {
            dd.showPopover();
          }
        } catch {
          // Ignore if already open
        }
      }
      this.positionDropdown();
      this.scrollActiveIntoView();
    });
  }

  private closeDropdown(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.query = '';
    this.removeGlobalListeners();
    const dd = this.dropdownEl;
    if (dd && typeof dd.hidePopover === 'function') {
      try {
        if (dd.matches(':popover-open')) {
          dd.hidePopover();
        }
      } catch {
        // Ignore if already closed
      }
    }
  }

  private scrollActiveIntoView(): void {
    const dd = this.dropdownEl;
    if (!dd) return;
    const activeEl = dd.querySelector<HTMLElement>('.opt.active');
    activeEl?.scrollIntoView({ block: 'nearest' });
  }

  private commitSelection(option: AccountPickerOption): void {
    const changed = option.id !== this.value;
    this.value = option.id;
    this.closeDropdown();
    if (changed) {
      this.dispatchEvent(
        new CustomEvent<{ value: string }>('account-pick', {
          detail: { value: option.id },
          bubbles: true,
          composed: true,
        })
      );
      this.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
    }
  }

  private handleInput(ev: Event): void {
    const text = (ev.currentTarget as HTMLInputElement).value;
    if (!this.isOpen) {
      this.openDropdown();
    }
    this.query = text;
    this.activeIndex = 0;
    void this.updateComplete.then(() => this.positionDropdown());
  }

  private handleKeyDown(ev: KeyboardEvent): void {
    if (this.disabled) return;
    const list = this.filteredOptions;

    if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      if (!this.isOpen) {
        this.openDropdown();
      } else if (list.length > 0) {
        this.activeIndex = (this.activeIndex + 1) % list.length;
        void this.updateComplete.then(() => this.scrollActiveIntoView());
      }
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      if (!this.isOpen) {
        this.openDropdown();
      } else if (list.length > 0) {
        this.activeIndex = (this.activeIndex - 1 + list.length) % list.length;
        void this.updateComplete.then(() => this.scrollActiveIntoView());
      }
    } else if (ev.key === 'Enter' && this.isOpen) {
      ev.preventDefault();
      const target = list[this.activeIndex];
      if (target) {
        this.commitSelection(target);
      } else {
        this.closeDropdown();
      }
    } else if (ev.key === 'Escape' && this.isOpen) {
      ev.preventDefault();
      ev.stopPropagation();
      this.closeDropdown();
    } else if (ev.key === 'Tab' && this.isOpen) {
      this.closeDropdown();
    }
  }

  protected render() {
    const list = this.isOpen ? this.filteredOptions : [];
    const displayValue = this.isOpen
      ? this.query
      : (this.selectedOption?.label ?? '');
    const activeOpt = list[this.activeIndex];

    let lastGroup: string | undefined = undefined;

    return html`
      <div class="combo-wrap">
        <input
          type="text"
          class="combo-input"
          role="combobox"
          autocomplete="off"
          spellcheck="false"
          aria-label=${this.ariaLabel}
          aria-autocomplete="list"
          aria-expanded=${this.isOpen ? 'true' : 'false'}
          aria-controls=${this.listboxId}
          aria-activedescendant=${this.isOpen && activeOpt
            ? `${this.listboxId}-opt-${activeOpt.id}`
            : nothing}
          data-testid=${this.inputTestId || nothing}
          data-selected-id=${this.value}
          placeholder=${this.isOpen
            ? 'Type to filter…'
            : this.placeholder}
          title=${this.selectedOption?.label ?? this.placeholder}
          ?disabled=${this.disabled}
          .value=${displayValue}
          @focus=${(e: FocusEvent) => {
            this.openDropdown();
            (e.currentTarget as HTMLInputElement).select();
          }}
          @click=${() => {
            if (!this.isOpen) this.openDropdown();
          }}
          @input=${(e: Event) => this.handleInput(e)}
          @keydown=${(e: KeyboardEvent) => this.handleKeyDown(e)}
        />
        <button
          type="button"
          class="chevron-btn"
          tabindex="-1"
          aria-label="Toggle options"
          ?disabled=${this.disabled}
          @mousedown=${(e: MouseEvent) => e.preventDefault()}
          @click=${() => {
            if (this.isOpen) {
              this.closeDropdown();
            } else {
              this.inputEl?.focus();
              this.openDropdown();
            }
          }}
        >
          ▾
        </button>

        <div
          id=${this.listboxId}
          class="dropdown"
          role="listbox"
          popover="manual"
          aria-label=${this.ariaLabel}
        >
          ${list.length === 0
            ? html`<div class="empty-msg">No matching categories or accounts</div>`
            : list.map((opt, idx) => {
                const showGroup = opt.group && opt.group !== lastGroup;
                lastGroup = opt.group;
                const isActive = idx === this.activeIndex;
                const isSelected = opt.id === this.value;
                return html`
                  ${showGroup
                    ? html`<div class="group-lbl" role="presentation">${opt.group}</div>`
                    : nothing}
                  <div
                    id="${this.listboxId}-opt-${opt.id}"
                    class="opt ${isActive ? 'active' : ''} ${isSelected ? 'selected' : ''}"
                    role="option"
                    aria-selected=${isSelected ? 'true' : 'false'}
                    data-testid="picker-opt-${opt.id}"
                    title=${opt.label}
                    @mouseenter=${() => {
                      this.activeIndex = idx;
                    }}
                    @mousedown=${(e: MouseEvent) => {
                      e.preventDefault();
                      this.commitSelection(opt);
                    }}
                  >
                    ${opt.label}
                  </div>
                `;
              })}
        </div>
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-account-picker': TeAccountPicker;
  }
}
