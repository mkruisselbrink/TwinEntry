// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Child custom element (`<te-settings-sort-editor>`) for editing the global default
 * multi-key register sort criteria inside `<te-settings-dialog>`.
 */

import {
  DEFAULT_REGISTER_SORT,
  isDefaultRegisterSort,
  type RegisterSortCriterion,
  type RegisterSortKey,
} from '@twinentry/core';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, html } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { REGISTER_SORT_KEY_OPTIONS, appendDefaultSortCriterion } from '../state/app-settings.js';
import { teModalFormCss } from './styles/modal-form.css.js';
import { teSettingsDialogCss } from './te-settings-dialog.css.js';

/**
 * Multi-key default register sort editor (`<te-settings-sort-editor>`).
 *
 * @fires sort-change - Emitted with `{ criteria }` when the user updates, adds, removes, or resets sort keys.
 */
@customElement('te-settings-sort-editor')
export class TeSettingsSortEditor extends LitElement {
  static styles = [teTokensCss, teModalFormCss, teSettingsDialogCss];

  @property({ attribute: false })
  public criteria: readonly RegisterSortCriterion[] = DEFAULT_REGISTER_SORT;

  private emitCriteria(criteria: readonly RegisterSortCriterion[]): void {
    this.dispatchEvent(
      new CustomEvent('sort-change', {
        detail: { criteria },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private renderCriterionRow(crit: RegisterSortCriterion, idx: number) {
    return html`
      <div class="criterion-row" data-testid="settings-sort-row-${idx}">
        <span class="criterion-idx">${idx === 0 ? 'By' : 'Then'}</span>
        <select
          class="te-select"
          aria-label="Default sort field ${idx + 1}"
          data-testid="settings-sort-key-${idx}"
          .value=${crit.key}
          @change=${(e: Event) => {
            const key = (e.currentTarget as HTMLSelectElement).value as RegisterSortKey;
            this.emitCriteria(this.criteria.map((c, i) => (i === idx ? { ...c, key } : c)));
          }}
        >
          ${REGISTER_SORT_KEY_OPTIONS.map(
            (opt) =>
              html`<option value=${opt.key} ?selected=${opt.key === crit.key}>
                ${opt.label}
              </option>`,
          )}
        </select>
        <select
          class="te-select"
          aria-label="Default sort direction ${idx + 1}"
          data-testid="settings-sort-dir-${idx}"
          .value=${crit.direction}
          @change=${(e: Event) => {
            const direction = (e.currentTarget as HTMLSelectElement).value as 'asc' | 'desc';
            this.emitCriteria(this.criteria.map((c, i) => (i === idx ? { ...c, direction } : c)));
          }}
        >
          <option value="asc" ?selected=${crit.direction === 'asc'}>Ascending</option>
          <option value="desc" ?selected=${crit.direction === 'desc'}>Descending</option>
        </select>
        <button
          type="button"
          class="te-btn te-btn-sm"
          aria-label="Remove default sort criterion ${idx + 1}"
          data-testid="settings-sort-remove-${idx}"
          ?disabled=${this.criteria.length <= 1}
          @click=${() => {
            if (this.criteria.length > 1) {
              this.emitCriteria(this.criteria.filter((_, i) => i !== idx));
            }
          }}
        >
          ×
        </button>
      </div>
    `;
  }

  protected override render() {
    const isDefault = isDefaultRegisterSort(this.criteria);
    return html`
      <div class="section-box">
        <div class="section-head">
          <span class="section-title">Default Register Sort</span>
          <button
            type="button"
            class="te-btn te-btn-sm"
            data-testid="settings-sort-reset-btn"
            ?disabled=${isDefault}
            @click=${() => this.emitCriteria([...DEFAULT_REGISTER_SORT])}
          >
            Reset
          </button>
        </div>
        <div class="criteria-list">
          ${this.criteria.map((crit, idx) => this.renderCriterionRow(crit, idx))}
        </div>
        <div class="sort-actions">
          <button
            type="button"
            class="te-btn te-btn-sm"
            data-testid="settings-sort-add-btn"
            ?disabled=${this.criteria.length >= REGISTER_SORT_KEY_OPTIONS.length}
            @click=${() => this.emitCriteria(appendDefaultSortCriterion(this.criteria))}
          >
            + Add Sort Key
          </button>
          <span class="field-hint">Used when an account has no custom per-account sort.</span>
        </div>
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-settings-sort-editor': TeSettingsSortEditor;
  }
}
