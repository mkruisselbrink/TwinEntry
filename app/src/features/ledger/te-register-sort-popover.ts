// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Multi-key Register Sort Popover (`<te-register-sort-popover>`) allowing per-account
 * sorting by `postDate`, `entryDate`, `number`, `payee`, `amount`, and `reconcileState`.
 */

import {
  DEFAULT_REGISTER_SORT,
  isDefaultRegisterSort,
  type RegisterSortCriterion,
  type RegisterSortKey,
} from '@twinentry/core';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { syncAnchoredPopoverToggle, toggleAnchoredPopover } from 'stagebus/ui/popover';

const SORT_KEY_OPTIONS: ReadonlyArray<{
  readonly key: RegisterSortKey;
  readonly label: string;
}> = [
  { key: 'postDate', label: 'Post Date' },
  { key: 'entryDate', label: 'Entry Date' },
  { key: 'number', label: 'Number / Ref' },
  { key: 'payee', label: 'Payee' },
  { key: 'amount', label: 'Amount' },
  { key: 'reconcileState', label: 'Reconcile Status' },
];

/**
 * Toolbar Sort button and anchored Top-Layer popover (`<te-register-sort-popover>`)
 * for configuring per-account multi-key register sort criteria.
 *
 * @fires register-sort-change - Emitted with `{ criteria }` whenever sort criteria change or reset.
 */
@customElement('te-register-sort-popover')
export class TeRegisterSortPopover extends LitElement {
  static styles = [
    teTokensCss,
    css`
      :host {
        display: inline-flex;
        flex-shrink: 0;
      }

      .sort-trigger {
        anchor-name: --te-register-sort-btn;
      }

      .sort-trigger.sort-active {
        border-color: var(--_te-accent);
        background: var(--_te-bg-selected);
        color: var(--_te-accent);
      }

      .sort-count-badge {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-width: 16px;
        height: 16px;
        padding: 0 4px;
        border-radius: 999px;
        background: var(--_te-accent-strong);
        color: var(--_te-accent-fg);
        font-size: 10px;
        font-weight: 700;
      }

      .sort-popover {
        background: var(--_te-bg-surface);
        color: var(--_te-text);
        border: 1px solid var(--_te-border-strong);
        border-radius: var(--_te-radius-md);
        box-shadow: 0 12px 28px rgb(0 0 0 / 0.22);
        padding: 10px 12px;
        min-width: 310px;
        max-width: min(400px, 94vw);
        white-space: normal;
        font-size: 12px;
      }

      @supports (position-area: block-end) {
        .sort-popover {
          inset: auto;
          margin: 0;
          margin-block: 5px;
          position-anchor: --te-register-sort-btn;
          position-area: block-end span-inline-end;
          position-try-fallbacks:
            flip-block,
            flip-inline,
            flip-block flip-inline;
        }
      }

      @supports not (position-area: block-end) {
        .sort-popover {
          position: fixed;
          inset: auto;
          margin: 0;
        }
      }

      .pop-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin-bottom: 8px;
      }

      .pop-title {
        font-size: 12px;
        font-weight: 700;
      }

      .criteria-list {
        display: flex;
        flex-direction: column;
        gap: 6px;
      }

      .criterion-row {
        display: grid;
        grid-template-columns: 20px minmax(110px, 1fr) 104px auto;
        gap: 6px;
        align-items: center;
      }

      .criterion-idx {
        font-size: 11px;
        font-weight: 600;
        color: var(--_te-text-muted);
        text-align: center;
      }

      .pop-footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin-top: 10px;
        padding-top: 8px;
        border-top: 1px solid var(--_te-border);
      }
    `,
  ];

  @property({ attribute: false })
  public criteria: readonly RegisterSortCriterion[] = DEFAULT_REGISTER_SORT;

  private get triggerEl(): HTMLButtonElement | null {
    return this.renderRoot.querySelector<HTMLButtonElement>('[data-testid="ledger-sort-btn"]');
  }

  private get popoverEl(): HTMLDivElement | null {
    return this.renderRoot.querySelector<HTMLDivElement>('#register-sort-popover');
  }

  private get activeCriteria(): readonly RegisterSortCriterion[] {
    return this.criteria && this.criteria.length > 0 ? this.criteria : DEFAULT_REGISTER_SORT;
  }

  private emitCriteria(next: readonly RegisterSortCriterion[]): void {
    this.dispatchEvent(
      new CustomEvent<{ criteria: readonly RegisterSortCriterion[] }>('register-sort-change', {
        detail: { criteria: next },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private toggleSortPopover(forceOpen?: boolean): void {
    toggleAnchoredPopover(this.triggerEl, this.popoverEl, forceOpen);
  }

  private updateCriterion(index: number, patch: Partial<RegisterSortCriterion>): void {
    const next = this.activeCriteria.map((c, i) => (i === index ? { ...c, ...patch } : c));
    this.emitCriteria(next);
  }

  private removeCriterion(index: number): void {
    const list = this.activeCriteria;
    if (list.length <= 1) return;
    this.emitCriteria(list.filter((_, i) => i !== index));
  }

  private addCriterion(): void {
    const list = this.activeCriteria;
    if (list.length >= SORT_KEY_OPTIONS.length) return;
    const used = new Set(list.map((c) => c.key));
    const nextKey = SORT_KEY_OPTIONS.find((opt) => !used.has(opt.key))?.key ?? 'payee';
    this.emitCriteria([...list, { key: nextKey, direction: 'asc' }]);
  }

  protected override render() {
    const list = this.activeCriteria;
    const isCustom = !isDefaultRegisterSort(list);

    return html`
      <button
        type="button"
        class="te-btn toolbar-btn sort-trigger ${isCustom ? 'sort-active' : ''}"
        data-testid="ledger-sort-btn"
        data-popover-trigger="register-sort-popover"
        data-active=${isCustom ? 'true' : 'false'}
        aria-haspopup="dialog"
        aria-expanded="false"
        title=${isCustom ? `Custom sort (${list.length} key${list.length === 1 ? '' : 's'})` : 'Sort register rows'}
        @click=${() => this.toggleSortPopover()}
      >
        <span>Sort</span>
        ${
          isCustom
            ? html`<span class="sort-count-badge" data-testid="ledger-sort-active-badge"
                >${list.length}</span
              >`
            : nothing
        }
      </button>

      <div
        id="register-sort-popover"
        class="sort-popover"
        popover="auto"
        role="dialog"
        aria-label="Sort register rows"
        data-testid="register-sort-popover"
        @toggle=${(e: Event) => syncAnchoredPopoverToggle(e, this.renderRoot)}
      >
        <div class="pop-head">
          <span class="pop-title">Sort Register Rows</span>
          <button
            type="button"
            class="te-btn te-btn-sm"
            data-testid="sort-reset-btn"
            ?disabled=${!isCustom}
            @click=${() => this.emitCriteria(DEFAULT_REGISTER_SORT)}
          >
            Reset
          </button>
        </div>

        <div class="criteria-list">
          ${list.map(
            (crit, idx) => html`
              <div class="criterion-row" data-testid="sort-criterion-row-${idx}">
                <span class="criterion-idx">${idx === 0 ? 'By' : 'Then'}</span>
                <select
                  class="te-select"
                  aria-label="Sort field ${idx + 1}"
                  data-testid="sort-key-select-${idx}"
                  .value=${crit.key}
                  @change=${(e: Event) =>
                    this.updateCriterion(idx, {
                      key: (e.currentTarget as HTMLSelectElement).value as RegisterSortKey,
                    })}
                >
                  ${SORT_KEY_OPTIONS.map(
                    (opt) =>
                      html`<option value=${opt.key} ?selected=${opt.key === crit.key}>
                        ${opt.label}
                      </option>`,
                  )}
                </select>
                <select
                  class="te-select"
                  aria-label="Sort direction ${idx + 1}"
                  data-testid="sort-dir-select-${idx}"
                  .value=${crit.direction}
                  @change=${(e: Event) =>
                    this.updateCriterion(idx, {
                      direction: (e.currentTarget as HTMLSelectElement).value as 'asc' | 'desc',
                    })}
                >
                  <option value="asc" ?selected=${crit.direction === 'asc'}>Ascending</option>
                  <option value="desc" ?selected=${crit.direction === 'desc'}>Descending</option>
                </select>
                <button
                  type="button"
                  class="te-btn te-btn-sm"
                  aria-label="Remove sort criterion ${idx + 1}"
                  data-testid="sort-remove-btn-${idx}"
                  ?disabled=${list.length <= 1}
                  @click=${() => this.removeCriterion(idx)}
                >
                  ×
                </button>
              </div>
            `,
          )}
        </div>

        <div class="pop-footer">
          <button
            type="button"
            class="te-btn te-btn-sm"
            data-testid="sort-add-btn"
            ?disabled=${list.length >= SORT_KEY_OPTIONS.length}
            @click=${() => this.addCriterion()}
          >
            + Add Sort Key
          </button>
          <button
            type="button"
            class="te-btn te-btn-primary te-btn-sm"
            data-testid="sort-done-btn"
            @click=${() => this.toggleSortPopover(false)}
          >
            Done
          </button>
        </div>
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-register-sort-popover': TeRegisterSortPopover;
  }
}
