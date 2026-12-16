// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Shared accessible searchable combobox base class (`TeComboboxBase`) powering
 * `<te-account-picker>`, `<te-payee-picker>`, `<te-payee-input>`,
 * `<te-institution-picker>`, and `<te-commodity-picker>`.
 *
 * Provides:
 * - Multi-token substring filtering (`filterComboboxOptions`) with leaf/prefix ranking,
 * - Full ARIA combobox keyboard navigation (`ArrowDown`, `ArrowUp`, `Enter`, `Tab`, `Escape`),
 * - IME-safe `Enter` handling (`isComposing` + `keyCode === 229`),
 * - Navigable `+ Use new payee "…"` free-text option + `Escape` dismissal for literal shorter names,
 * - Top-layer Popover API (`popover="manual"`) with automatic viewport flip.
 */

import { LitElement, html, nothing } from 'lit';
import { property, state } from 'lit/decorators.js';
import { teComboboxBaseCss } from './te-combobox-base.css.js';
import {
  filterComboboxOptions,
  hasExactComboboxMatch,
  resolveComboboxKeyAction,
  type ComboboxKeyAction,
  type ComboboxOption,
  type ResolveComboboxKeyParams,
} from './te-combobox-helpers.js';
import { teTokensCss } from './tokens.css.js';

export {
  filterComboboxOptions,
  hasExactComboboxMatch,
  resolveComboboxKeyAction,
  type ComboboxKeyAction,
  type ComboboxOption,
  type ResolveComboboxKeyParams,
};

let nextComboboxId = 0;

/** Abstract WAI-ARIA combobox base class with filtering, keyboard completion, and listbox navigation. */
export abstract class TeComboboxBase extends LitElement {
  static styles = [teTokensCss, teComboboxBaseCss];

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
  private userNavigatedList = false;
  private hasTypedInSession = false;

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

  protected get filteredOptions(): readonly ComboboxOption[] {
    return filterComboboxOptions(this.options, this.query);
  }

  protected get closedDisplayValue(): string {
    return this.selectedOption?.label ?? (this.allowFreeText ? this.value : '');
  }

  protected abstract onCommitOption(
    option: ComboboxOption,
    relatedTarget?: EventTarget | null,
  ): void;

  protected onFreeTextChange(_text: string): void {
    // Optional hook for free-text subclasses
  }

  protected onInputBlur(_ev: FocusEvent): void {
    // Optional hook invoked when the combobox input loses focus
  }

  private commitPendingOnDismissIfTyped(relatedTarget: EventTarget | null = null): void {
    if (!this.isOpen || (!this.hasTypedInSession && !this.userNavigatedList)) return;
    const trimmed = this.query.trim();
    if (trimmed.length === 0) {
      if (!this.allowFreeText && this.hasTypedInSession && this.options[0]?.id === '') {
        this.onCommitOption(this.options[0], relatedTarget);
      }
      return;
    }
    const list = this.filteredOptions;
    if (this.activeIndex >= 0 && this.activeIndex < list.length) {
      this.onCommitOption(list[this.activeIndex], relatedTarget);
    } else if (this.allowFreeText) {
      this.onFreeTextChange(trimmed);
    }
  }

  private handleDocPointerDown = (ev: PointerEvent): void => {
    if (!this.isOpen) return;
    const path = ev.composedPath();
    if (!path.includes(this) && (!this.dropdownEl || !path.includes(this.dropdownEl))) {
      this.commitPendingOnDismissIfTyped(path[0] ?? null);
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

  protected openDropdown(): void {
    if (this.disabled || this.isOpen) return;
    this.isOpen = true;
    this.userNavigatedList = false;
    this.hasTypedInSession = false;
    this.query = this.allowFreeText ? this.closedDisplayValue : '';
    const list = this.filteredOptions;
    const selId = this.selectedOption?.id;
    const idx = selId !== undefined ? list.findIndex((o) => o.id === selId) : -1;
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
    this.hasTypedInSession = false;
    this.userNavigatedList = false;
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
    this.hasTypedInSession = true;
    if (this.allowFreeText) {
      this.onFreeTextChange(text);
    }
    void this.updateComplete.then(() => this.positionDropdown());
  }

  protected handleKeyDown(ev: KeyboardEvent): void {
    const list = this.filteredOptions;
    const action = resolveComboboxKeyAction({
      key: ev.key,
      isComposing: ev.isComposing,
      keyCode: ev.keyCode,
      disabled: this.disabled,
      isOpen: this.isOpen,
      allowFreeText: this.allowFreeText,
      query: this.query,
      activeIndex: this.activeIndex,
      hasTypedInSession: this.hasTypedInSession,
      userNavigatedList: this.userNavigatedList,
      allOptions: this.options,
      filteredOptions: list,
    });

    if (action.type === 'none') return;
    if (action.type === 'escape-close') {
      ev.preventDefault();
      ev.stopPropagation();
      this.hasTypedInSession = false;
      this.userNavigatedList = false;
      this.closeDropdown();
      return;
    }
    if (action.type === 'tab-close') {
      this.closeDropdown();
      return;
    }
    if (action.preventDefault) {
      ev.preventDefault();
    }
    if (action.type === 'open') {
      this.openDropdown();
    } else if (action.type === 'move') {
      this.userNavigatedList = true;
      this.activeIndex = action.nextIndex;
      void this.updateComplete.then(() => this.scrollActiveIntoView());
    } else if (action.type === 'commit-option') {
      this.onCommitOption(action.option);
    } else if (action.type === 'commit-free-text') {
      this.onFreeTextChange(action.text);
      this.closeDropdown();
    }
  }

  protected render() {
    const list = this.isOpen ? this.filteredOptions : [];
    const displayValue = this.isOpen ? this.query : this.closedDisplayValue;
    const trimmedQuery = this.query.trim();
    const showCreateOption =
      this.allowFreeText &&
      trimmedQuery.length > 0 &&
      !hasExactComboboxMatch(this.options, trimmedQuery);
    const activeOpt = this.activeIndex < list.length ? list[this.activeIndex] : undefined;
    const selectedId = this.selectedOption?.id;
    const createOptDomId = `${this.listboxId}-opt-__create__`;
    const activeDescendantId = this.isOpen
      ? activeOpt
        ? `${this.listboxId}-opt-${activeOpt.id}`
        : showCreateOption && this.activeIndex === list.length
          ? createOptDomId
          : nothing
      : nothing;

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
          aria-activedescendant=${activeDescendantId}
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
            this.commitPendingOnDismissIfTyped(e.relatedTarget);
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
            list.length === 0 && !showCreateOption
              ? html`<div class="empty-msg">${this.emptyMessage}</div>`
              : list.map((opt, idx) => {
                  const showGroup = opt.group && opt.group !== lastGroup;
                  lastGroup = opt.group;
                  const isActive = idx === this.activeIndex;
                  const isSelected = selectedId !== undefined && opt.id === selectedId;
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
            showCreateOption
              ? html`
                  <div
                    id=${createOptDomId}
                    class="opt create-hint ${this.activeIndex === list.length ? 'active' : ''}"
                    role="option"
                    aria-selected="false"
                    data-testid="${this.optionTestIdPrefix}__create__"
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
