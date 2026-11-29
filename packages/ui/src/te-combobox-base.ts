// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Shared accessible searchable combobox base class (`TeComboboxBase`) powering
 * `<te-account-picker>` and `<te-payee-picker>`.
 *
 * Provides:
 * - Multi-token substring filtering (`filterComboboxOptions`) with leaf/prefix ranking,
 * - Full ARIA combobox keyboard navigation (`ArrowDown`, `ArrowUp`, `Enter`, `Escape`, `Tab`),
 * - Top-layer Popover API (`popover="manual"`) with automatic viewport flip so dropdowns
 *   never clip inside `<dialog>` modals or scrollable containers,
 * - Strict `min-width: 0; width: 100%` containment to prevent CSS Grid overflow.
 */

import { LitElement, css, html, nothing } from 'lit';
import { property, state } from 'lit/decorators.js';
import { teTokensCss } from './tokens.css.js';

export interface ComboboxOption {
  readonly id: string;
  readonly label: string;
  readonly group?: string;
  readonly searchText?: string;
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

let nextComboboxId = 0;

export abstract class TeComboboxBase extends LitElement {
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

      .opt.create-hint {
        color: var(--_te-accent);
        font-style: italic;
        border-top: 1px solid var(--_te-border);
        margin-top: 2px;
      }

      .empty-msg {
        padding: 8px 10px;
        color: var(--_te-text-muted);
        font-size: 11.5px;
      }
    `,
  ];

  @property({ attribute: false })
  public options: readonly ComboboxOption[] = [];

  @property({ type: String })
  public value = '';

  @property({ type: String })
  public placeholder = 'Type to search…';

  @property({ type: String })
  public ariaLabel = 'Search options';

  @property({ type: Boolean })
  public disabled = false;

  @property({ type: String })
  public inputTestId = '';

  @state()
  protected isOpen = false;

  @state()
  protected query = '';

  @state()
  protected activeIndex = 0;

  protected readonly listboxId = `te-combo-list-${++nextComboboxId}`;
  private suppressOpenOnNextFocus = false;

  /** Subclasses override to enable free-text typing (e.g. creating new payees). */
  protected get allowFreeText(): boolean {
    return false;
  }

  protected get emptyMessage(): string {
    return 'No matching items';
  }

  protected get optionTestIdPrefix(): string {
    return 'picker-opt-';
  }

  protected get inputEl(): HTMLInputElement | null {
    return this.renderRoot.querySelector<HTMLInputElement>('.combo-input');
  }

  public focusInput(): void {
    this.suppressOpenOnNextFocus = true;
    this.inputEl?.focus();
  }

  protected get dropdownEl(): HTMLDivElement | null {
    return this.renderRoot.querySelector<HTMLDivElement>('.dropdown');
  }

  protected get selectedOption(): ComboboxOption | undefined {
    return this.options.find((o) => o.id === this.value);
  }

  protected get filteredOptions(): ComboboxOption[] {
    return filterComboboxOptions(this.options, this.query);
  }

  protected get closedDisplayValue(): string {
    return this.selectedOption?.label ?? (this.allowFreeText ? this.value : '');
  }

  protected abstract onCommitOption(option: ComboboxOption): void;

  protected onFreeTextChange(_text: string): void {
    // Optional hook for free-text subclasses
  }

  protected onInputBlur(_ev: FocusEvent): void {
    // Optional hook invoked when the combobox input loses focus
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
    this.closeDropdown();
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

  protected positionDropdown(): void {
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

  private userNavigatedList = false;

  protected openDropdown(): void {
    if (this.disabled || this.isOpen) return;
    this.isOpen = true;
    this.userNavigatedList = false;
    this.query = this.allowFreeText ? this.closedDisplayValue : '';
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

  protected closeDropdown(): void {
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

  protected scrollActiveIntoView(): void {
    const dd = this.dropdownEl;
    if (!dd) return;
    const activeEl = dd.querySelector<HTMLElement>('.opt.active');
    activeEl?.scrollIntoView({ block: 'nearest' });
  }

  protected handleInput(ev: Event): void {
    const text = (ev.currentTarget as HTMLInputElement).value;
    if (!this.isOpen) {
      this.openDropdown();
    }
    this.query = text;
    this.activeIndex = 0;
    this.userNavigatedList = false;
    if (this.allowFreeText) {
      this.onFreeTextChange(text);
    }
    void this.updateComplete.then(() => this.positionDropdown());
  }

  protected handleKeyDown(ev: KeyboardEvent): void {
    if (this.disabled || ev.isComposing || ev.keyCode === 229) return;
    const list = this.filteredOptions;

    if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      if (!this.isOpen) {
        this.openDropdown();
      } else if (list.length > 0) {
        this.userNavigatedList = true;
        this.activeIndex = (this.activeIndex + 1) % list.length;
        void this.updateComplete.then(() => this.scrollActiveIntoView());
      }
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      if (!this.isOpen) {
        this.openDropdown();
      } else if (list.length > 0) {
        this.userNavigatedList = true;
        this.activeIndex = (this.activeIndex - 1 + list.length) % list.length;
        void this.updateComplete.then(() => this.scrollActiveIntoView());
      }
    } else if (ev.key === 'Enter' && this.isOpen) {
      ev.preventDefault();
      if (this.allowFreeText && !this.userNavigatedList) {
        const trimmed = this.query.trim().toLowerCase();
        const exact = trimmed
          ? this.options.find((o) => o.label.toLowerCase() === trimmed)
          : undefined;
        if (exact) {
          this.onCommitOption(exact);
        } else {
          this.closeDropdown();
        }
      } else {
        const target = list[this.activeIndex];
        if (target) {
          this.onCommitOption(target);
        } else {
          this.closeDropdown();
        }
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
    const displayValue = this.isOpen ? this.query : this.closedDisplayValue;
    const activeOpt = list[this.activeIndex];
    const trimmedQuery = this.query.trim();
    const hasExactMatch =
      trimmedQuery.length > 0 &&
      this.options.some((o) => o.label.toLowerCase() === trimmedQuery.toLowerCase());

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
          aria-activedescendant=${
            this.isOpen && activeOpt ? `${this.listboxId}-opt-${activeOpt.id}` : nothing
          }
          data-testid=${this.inputTestId || nothing}
          data-selected-id=${this.selectedOption?.id ?? this.value}
          placeholder=${this.isOpen ? 'Type to filter…' : this.placeholder}
          title=${this.closedDisplayValue || this.placeholder}
          ?disabled=${this.disabled}
          .value=${displayValue}
          @focus=${(e: FocusEvent) => {
            if (this.suppressOpenOnNextFocus) {
              this.suppressOpenOnNextFocus = false;
            } else {
              this.openDropdown();
            }
            (e.currentTarget as HTMLInputElement).select();
          }}
          @blur=${(e: FocusEvent) => {
            this.closeDropdown();
            this.onInputBlur(e);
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
          @mousedown=${(e: MouseEvent) => e.preventDefault()}
        >
          ${
            list.length === 0 && (!this.allowFreeText || !trimmedQuery)
              ? html`<div class="empty-msg">${this.emptyMessage}</div>`
              : list.map((opt, idx) => {
                  const showGroup = opt.group && opt.group !== lastGroup;
                  lastGroup = opt.group;
                  const isActive = idx === this.activeIndex;
                  const isSelected = opt.id === this.value;
                  return html`
                    ${
                      showGroup
                        ? html`<div class="group-lbl" role="presentation">${opt.group}</div>`
                        : nothing
                    }
                    <div
                      id="${this.listboxId}-opt-${opt.id}"
                      class="opt ${isActive ? 'active' : ''} ${isSelected ? 'selected' : ''}"
                      role="option"
                      aria-selected=${isSelected ? 'true' : 'false'}
                      data-testid="${this.optionTestIdPrefix}${opt.id}"
                      title=${opt.label}
                      @mouseenter=${() => {
                        this.userNavigatedList = true;
                        this.activeIndex = idx;
                      }}
                      @mousedown=${(e: MouseEvent) => {
                        e.preventDefault();
                        this.onCommitOption(opt);
                      }}
                    >
                      ${opt.label}
                    </div>
                  `;
                })
          }
          ${
            this.allowFreeText && trimmedQuery && !hasExactMatch
              ? html`
                  <div
                    class="opt create-hint"
                    role="option"
                    aria-selected="false"
                    @mousedown=${(e: MouseEvent) => {
                      e.preventDefault();
                      this.onFreeTextChange(trimmedQuery);
                      this.closeDropdown();
                    }}
                  >
                    + Use new payee “${trimmedQuery}”
                  </div>
                `
              : nothing
          }
        </div>
      </div>
    `;
  }
}
