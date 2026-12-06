// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * First-class multi-select searchable checklist (`<te-searchable-checklist>`) sharing
 * `ComboboxOption` and `filterComboboxOptions` with `TeComboboxBase`.
 */

import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { filterComboboxOptions, type ComboboxOption } from './te-combobox-base.js';
import { teTokensCss } from './tokens.css.js';

/** Searchable multi-select checkbox list (`<te-searchable-checklist>`) for report and filter pickers. */
@customElement('te-searchable-checklist')
export class TeSearchableChecklist extends LitElement {
  static styles = [
    teTokensCss,
    css`
      :host {
        display: flex;
        flex-direction: column;
        gap: 8px;
      }

      .bar {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
      }

      .search {
        flex: 1;
        min-width: 140px;
      }

      .list {
        max-height: 220px;
        overflow-y: auto;
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-sm);
        background: var(--_te-bg-surface);
        padding: 4px;
      }

      .row {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 4px 6px;
        border-radius: var(--_te-radius-sm);
        font-size: 12px;
        cursor: pointer;
      }

      .row:hover {
        background: var(--_te-bg-hover);
      }

      .empty {
        padding: 12px;
        text-align: center;
        color: var(--_te-text-muted);
        font-size: 12px;
      }
    `,
  ];

  @property({ attribute: false })
  public options: readonly ComboboxOption[] = [];

  @property({ attribute: false })
  public selectedIds: readonly string[] = [];

  @property({ type: String })
  public placeholder = 'Filter options…';

  @property({ type: String })
  public emptyMessage = 'No matching items';

  @property({ type: String })
  public selectAllLabel = 'All';

  @property({ type: String })
  public clearLabel = 'Clear';

  @property({ type: Boolean })
  public showSelectAll = true;

  @property({ type: String })
  public listTestId = '';

  @property({ type: String })
  public listKey = '';

  @state()
  private query = '';

  protected override willUpdate(changed: PropertyValues): void {
    if (changed.has('listKey')) {
      this.query = '';
    }
  }

  private emitSelection(nextIds: readonly string[], cleared = false): void {
    this.dispatchEvent(
      new CustomEvent<{ selectedIds: readonly string[]; cleared: boolean }>('selection-change', {
        detail: { selectedIds: nextIds, cleared },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private toggleId(id: string): void {
    const set = new Set(this.selectedIds);
    if (set.has(id)) set.delete(id);
    else set.add(id);
    this.emitSelection(Array.from(set));
  }

  protected render() {
    const filtered = filterComboboxOptions(this.options, this.query);
    const selectedSet = new Set(this.selectedIds);

    return html`
      <div class="bar">
        <input
          type="search"
          class="te-input search"
          placeholder=${this.placeholder}
          .value=${this.query}
          @input=${(e: Event) => {
            this.query = (e.currentTarget as HTMLInputElement).value;
          }}
        />
        ${
          this.showSelectAll
            ? html`<button
                type="button"
                class="te-btn te-btn-sm"
                @click=${() =>
                  this.emitSelection(
                    Array.from(new Set([...this.selectedIds, ...filtered.map((o) => o.id)])),
                  )}
              >
                ${this.selectAllLabel}
              </button>`
            : nothing
        }
        <button type="button" class="te-btn te-btn-sm" @click=${() => this.emitSelection([], true)}>
          ${this.clearLabel}
        </button>
      </div>
      <slot name="header-extra"></slot>
      <div class="list" role="group" data-testid=${this.listTestId || undefined}>
        ${
          filtered.length === 0
            ? html`<div class="empty">${this.emptyMessage}</div>`
            : filtered.map(
                (opt) => html`
                  <label class="row">
                    <input
                      type="checkbox"
                      .checked=${selectedSet.has(opt.id)}
                      @change=${() => this.toggleId(opt.id)}
                    />
                    <span>${opt.label}</span>
                    ${
                      opt.group
                        ? html`<span
                            style="margin-left:auto;font-size:11px;color:var(--_te-text-muted)"
                            >${opt.group}</span
                          >`
                        : nothing
                    }
                  </label>
                `,
              )
        }
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-searchable-checklist': TeSearchableChecklist;
  }
}
