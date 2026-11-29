// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Searchable Tag Picker (`<te-tag-picker>`) supporting both single-tag selection
 * and multi-tag chip editing (`multiple = true`).
 */

import type { LedgerState } from '@twinentry/core';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { filterComboboxOptions, type ComboboxOption } from './te-combobox-base.js';
import { teTokensCss } from './tokens.css.js';

export type TagPickerOption = ComboboxOption & { readonly color?: string };

export function buildTagPickerOptions(
  state: LedgerState,
  options?: {
    readonly includeClosed?: boolean;
    readonly allowEmpty?: boolean;
    readonly emptyLabel?: string;
  },
): TagPickerOption[] {
  const list: TagPickerOption[] = Object.values(state.tags)
    .filter((t) => options?.includeClosed || !t.closed)
    .map((t) => ({
      id: t.id,
      label: t.name,
      color: t.color,
      searchText: `${t.name} ${t.notes ?? ''}`.toLowerCase(),
    }))
    .sort((a, b) => a.label.localeCompare(b.label));

  if (options?.allowEmpty) {
    const emptyLabel = options.emptyLabel ?? '(No Tag)';
    return [
      { id: '', label: emptyLabel, searchText: `${emptyLabel} none clear`.toLowerCase() },
      ...list,
    ];
  }
  return list;
}

@customElement('te-tag-picker')
export class TeTagPicker extends LitElement {
  static styles = [
    teTokensCss,
    css`
      :host {
        display: block;
        position: relative;
      }

      .chip-box {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px;
        padding: 3px 6px;
        min-height: 30px;
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-sm);
        background: var(--_te-bg-surface);
      }

      .chip-box:focus-within {
        border-color: var(--_te-accent);
        outline: 2px solid color-mix(in srgb, var(--_te-accent) 25%, transparent);
        outline-offset: -1px;
      }

      .chip {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding: 1px 6px;
        border-radius: 999px;
        background: var(--_te-accent-soft);
        color: var(--_te-accent);
        font-size: 11px;
        font-weight: 600;
      }

      .chip-dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
      }

      .chip-rm {
        border: none;
        background: transparent;
        color: inherit;
        cursor: pointer;
        padding: 0 2px;
        font: inherit;
        line-height: 1;
      }

      .inline-input {
        flex: 1;
        min-width: 80px;
        border: none;
        background: transparent;
        color: inherit;
        font: inherit;
        font-size: 12px;
        outline: none;
        padding: 2px 4px;
      }

      .menu {
        position: absolute;
        left: 0;
        right: 0;
        top: calc(100% + 2px);
        z-index: 40;
        max-height: 200px;
        overflow-y: auto;
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-sm);
        background: var(--_te-bg-surface);
        box-shadow: var(--_te-shadow-md);
        padding: 4px;
      }

      .opt {
        display: flex;
        align-items: center;
        gap: 6px;
        width: 100%;
        border: none;
        background: transparent;
        color: inherit;
        font: inherit;
        font-size: 12px;
        text-align: left;
        padding: 5px 8px;
        border-radius: var(--_te-radius-sm);
        cursor: pointer;
      }

      .opt:hover,
      .opt.active {
        background: var(--_te-bg-hover);
      }

      .empty {
        padding: 8px;
        font-size: 12px;
        color: var(--_te-text-muted);
        text-align: center;
      }
    `,
  ];

  @property({ attribute: false })
  public options: readonly TagPickerOption[] = [];

  @property({ attribute: false })
  public selectedIds: readonly string[] = [];

  @property({ type: Boolean })
  public multiple = true;

  @property({ type: String })
  public placeholder = 'Add tag…';

  @property({ type: String })
  public ariaLabel = 'Tags';

  @property({ type: Boolean })
  public disabled = false;

  @state()
  private query = '';

  @state()
  private open = false;

  @state()
  private activeIdx = 0;

  private emitSelection(nextIds: readonly string[], picked?: TagPickerOption): void {
    this.dispatchEvent(
      new CustomEvent<{ tagIds: readonly string[] }>('tags-change', {
        detail: { tagIds: nextIds },
        bubbles: true,
        composed: true,
      }),
    );
    if (picked) {
      this.dispatchEvent(
        new CustomEvent<{ tagId: string; name: string }>('tag-pick', {
          detail: { tagId: picked.id, name: picked.id ? picked.label : '' },
          bubbles: true,
          composed: true,
        }),
      );
    }
  }

  private addOrToggle(opt: TagPickerOption): void {
    if (!this.multiple) {
      this.emitSelection(opt.id ? [opt.id] : [], opt);
      this.query = '';
      this.open = false;
      return;
    }
    if (!opt.id) {
      this.emitSelection([], opt);
      this.query = '';
      this.open = false;
      return;
    }
    const next = this.selectedIds.includes(opt.id)
      ? this.selectedIds.filter((id) => id !== opt.id)
      : [...this.selectedIds, opt.id];
    this.emitSelection(next, opt);
    this.query = '';
    this.activeIdx = 0;
  }

  private removeTag(id: string): void {
    this.emitSelection(this.selectedIds.filter((x) => x !== id));
  }

  protected render() {
    const byId = new Map(this.options.map((o) => [o.id, o]));
    const available = this.multiple
      ? this.options.filter((o) => !this.selectedIds.includes(o.id))
      : this.options;
    const filtered = filterComboboxOptions(available, this.query) as TagPickerOption[];
    const clampedIdx = Math.min(this.activeIdx, Math.max(0, filtered.length - 1));

    return html`
      <div class="chip-box">
        ${this.selectedIds.map((id) => {
          const opt = byId.get(id);
          return html`
            <span class="chip">
              ${
                opt?.color
                  ? html`<span class="chip-dot" style="background:${opt.color}"></span>`
                  : nothing
              }
              ${opt?.label ?? id}
              ${
                !this.disabled
                  ? html`<button
                      type="button"
                      class="chip-rm"
                      aria-label="Remove ${opt?.label ?? id}"
                      @click=${() => this.removeTag(id)}
                    >
                      ×
                    </button>`
                  : nothing
              }
            </span>
          `;
        })}
        <input
          type="text"
          class="inline-input"
          aria-label=${this.ariaLabel}
          placeholder=${this.selectedIds.length === 0 ? this.placeholder : ''}
          .value=${this.query}
          ?disabled=${this.disabled}
          @focus=${() => {
            this.open = true;
            this.activeIdx = 0;
          }}
          @blur=${() => {
            setTimeout(() => {
              this.open = false;
            }, 120);
          }}
          @input=${(e: Event) => {
            this.query = (e.currentTarget as HTMLInputElement).value;
            this.open = true;
            this.activeIdx = 0;
          }}
          @keydown=${(e: KeyboardEvent) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              this.open = true;
              this.activeIdx = Math.min(clampedIdx + 1, Math.max(0, filtered.length - 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              this.activeIdx = Math.max(0, clampedIdx - 1);
            } else if (e.key === 'Enter' && this.open && filtered[clampedIdx]) {
              e.preventDefault();
              this.addOrToggle(filtered[clampedIdx]);
            } else if (e.key === 'Escape') {
              this.open = false;
            } else if (
              e.key === 'Backspace' &&
              this.query === '' &&
              this.selectedIds.length > 0 &&
              !this.disabled
            ) {
              this.removeTag(this.selectedIds[this.selectedIds.length - 1]);
            }
          }}
        />
      </div>
      ${
        this.open && !this.disabled
          ? html`
              <div class="menu" role="listbox">
                ${
                  filtered.length === 0
                    ? html`<div class="empty">No matching tags</div>`
                    : filtered.map(
                        (opt, idx) => html`
                          <button
                            type="button"
                            class="opt ${idx === clampedIdx ? 'active' : ''}"
                            role="option"
                            @mousedown=${(e: MouseEvent) => {
                              e.preventDefault();
                              this.addOrToggle(opt);
                            }}
                          >
                            ${
                              opt.color
                                ? html`<span
                                    class="chip-dot"
                                    style="background:${opt.color}"
                                  ></span>`
                                : nothing
                            }
                            <span>${opt.label}</span>
                          </button>
                        `,
                      )
                }
              </div>
            `
          : nothing
      }
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-tag-picker': TeTagPicker;
  }
}
