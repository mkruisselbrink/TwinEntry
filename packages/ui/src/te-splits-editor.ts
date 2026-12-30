// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Unified Multi-Line Splits Editor (`<te-splits-editor>`) shared across
 * Ledger transaction splits, Scheduled Transaction templates, Enter Schedule
 * adjustments, and Loan Escrow/Fee splits.
 */

import { LitElement, css, html, nothing } from 'lit';
import { property } from 'lit/decorators.js';
import type { AccountPickerOption } from './te-account-picker.js';
import type { MemoSuggestionOption } from './te-memo-input.js';
import { teTokensCss } from './tokens.css.js';

export interface EditableSplitRow {
  readonly id?: string;
  readonly key?: string;
  readonly accountId: string;
  readonly payeeId?: string;
  readonly tagIds?: readonly string[];
  readonly amountInput: string;
  readonly direction: 'out' | 'in';
  readonly directionTouched?: boolean;
  readonly memo: string;
  readonly memoSuggestions?: readonly MemoSuggestionOption[];
  readonly fxTargetSharesInput?: string;
  readonly fxTargetCurrencyId?: string;
}

/**
 * Multi-line transaction split editor (`<te-splits-editor>`) with exact `Rational` balancing.
 *
 * @fires rows-change - Dispatched with `{ rows }` when split lines are added, removed, or edited.
 * @fires fill-split-remainder - Dispatched with `{ index }` when the Remainder action is clicked.
 * @fires memo-submit - Bubbled from nested `<te-memo-input>` when `Enter` is pressed without an active suggestion.
 */
export class TeSplitsEditor extends LitElement {
  static styles = [
    teTokensCss,
    css`
      :host {
        display: block;
      }

      .box {
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-md);
        padding: 10px 12px;
        background: var(--_te-bg-subtle);
        display: flex;
        flex-direction: column;
        gap: 8px;
        font-size: 12px;
      }

      .head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        font-size: 12px;
        font-weight: 700;
      }

      .head-actions {
        display: flex;
        align-items: center;
        gap: 8px;
      }

      .col-labels {
        display: grid;
        grid-template-columns: minmax(0, 1.5fr) 86px minmax(0, 0.85fr) minmax(0, 1fr) auto;
        gap: 6px;
        padding: 0 2px 4px;
        font-size: 11px;
        font-weight: 600;
        color: var(--_te-text-muted);
        border-bottom: 1px solid var(--_te-border);
      }

      .col-labels.with-remainder {
        grid-template-columns: minmax(0, 1.5fr) 86px 114px minmax(0, 1fr) 108px;
      }

      .col-labels .num-lbl {
        text-align: right;
      }

      .row {
        display: grid;
        grid-template-columns: minmax(0, 1.5fr) 86px minmax(0, 0.85fr) minmax(0, 1fr) auto;
        gap: 6px;
        align-items: center;
      }

      .row.with-remainder {
        grid-template-columns: minmax(0, 1.5fr) 86px 114px minmax(0, 1fr) 108px;
      }

      .row.no-dir {
        grid-template-columns: minmax(0, 1.5fr) minmax(0, 0.85fr) minmax(0, 1fr) auto;
      }

      .row > * {
        min-width: 0;
      }

      .dir-fieldset {
        border: 0;
        padding: 0;
        margin: 0;
        min-width: 0;
      }

      .sr-only {
        position: absolute;
        width: 1px;
        height: 1px;
        padding: 0;
        margin: -1px;
        overflow: hidden;
        clip: rect(0, 0, 0, 0);
        white-space: nowrap;
        border: 0;
      }

      .seg-group {
        display: inline-flex;
        width: 100%;
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-sm);
        overflow: hidden;
        background: var(--_te-bg-surface);
      }

      .seg-opt {
        flex: 1;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        padding: 4px 6px;
        font-size: 11px;
        font-weight: 600;
        cursor: pointer;
        color: var(--_te-text-muted);
        user-select: none;
      }

      .seg-opt input {
        position: absolute;
        opacity: 0;
        pointer-events: none;
      }

      .seg-opt:has(input:checked) {
        background: var(--_te-accent-strong);
        color: var(--_te-accent-fg);
      }

      .seg-opt:has(input:focus-visible) {
        outline: 2px solid var(--_te-accent);
        outline-offset: -2px;
      }

      .row-actions {
        display: flex;
        gap: 4px;
        justify-content: flex-end;
      }

      .fx-inline {
        grid-column: 1 / -1;
        display: flex;
        align-items: center;
        gap: 8px;
        padding-inline-start: 8px;
        font-size: 11px;
        color: var(--_te-text-muted);
      }

      .fx-target-input {
        width: 100px;
      }

      .hint-note {
        font-size: 12px;
        color: var(--_te-text-muted);
      }

      @media (max-width: 680px) {
        .col-labels {
          display: none;
        }
        .row,
        .row.no-dir,
        .row.with-remainder {
          grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
        }
      }
    `,
  ];

  @property({ attribute: false })
  public rows: readonly EditableSplitRow[] = [];

  @property({ attribute: false })
  public options: readonly AccountPickerOption[] = [];

  @property({ type: Boolean })
  public showDirection = true;

  @property({ type: String })
  public directionStyle: 'select' | 'segmented' = 'select';

  @property({ type: Boolean })
  public showRemainderButton = false;

  @property({ type: Boolean })
  public showColumnHeaders = false;

  @property({ type: String })
  public amountCurrencyLabel = '';

  @property({ type: String })
  public docRegion = '';

  @property({ type: Boolean })
  public allowEmpty = false;

  @property({ type: String })
  public addButtonLabel = '+ Add Split';

  @property({ type: String })
  public addButtonTestId = '';

  @property({ type: String })
  public accountTestIdPrefix = '';

  @property({ type: String })
  public amountTestIdPrefix = '';

  @property({ type: String })
  public memoPlaceholder = 'Split memo';

  @property({ type: String })
  public emptyMessage = '';

  @property({ type: String })
  public defaultDirection: 'out' | 'in' = 'out';

  @property({ type: String })
  public defaultAccountId = '';

  private emitRows(next: readonly EditableSplitRow[]): void {
    this.dispatchEvent(
      new CustomEvent<{ rows: readonly EditableSplitRow[] }>('rows-change', {
        detail: { rows: next },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private emitFillRemainder(index: number): void {
    this.dispatchEvent(
      new CustomEvent<{ index: number }>('fill-split-remainder', {
        detail: { index },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private updateRow(index: number, patch: Partial<EditableSplitRow>): void {
    const next = [...this.rows];
    next[index] = { ...next[index], ...patch };
    this.emitRows(next);
  }

  private handleAddRow(): void {
    this.emitRows([
      ...this.rows,
      {
        key: `sp-${this.rows.length + 1}-${Math.random().toString(36).slice(2, 6)}`,
        accountId: this.defaultAccountId,
        tagIds: [],
        amountInput: '',
        direction: this.defaultDirection,
        memo: '',
        fxTargetSharesInput: '',
      },
    ]);
  }

  private handleRemoveRow(index: number): void {
    if (!this.allowEmpty && this.rows.length <= 1) return;
    this.emitRows(this.rows.filter((_, i) => i !== index));
  }

  protected render() {
    const rowClass = !this.showDirection
      ? 'row no-dir'
      : this.showRemainderButton
        ? 'row with-remainder'
        : 'row';

    return html`
      <div class="box" data-doc-region=${this.docRegion || nothing}>
        <div class="head">
          <span><slot name="header"></slot></span>
          <div class="head-actions">
            <slot name="header-status"></slot>
            <button
              type="button"
              class="te-btn te-btn-sm"
              data-testid=${this.addButtonTestId || 'add-split-btn'}
              @click=${() => this.handleAddRow()}
            >
              ${this.addButtonLabel}
            </button>
          </div>
        </div>

        ${
          this.showColumnHeaders
            ? html`
                <div
                  class="col-labels ${this.showRemainderButton ? 'with-remainder' : ''}"
                  aria-hidden="true"
                >
                  <span>Category / Transfer Account</span>
                  <span>Flow</span>
                  <span class="num-lbl">
                    ${this.amountCurrencyLabel ? `Amount (${this.amountCurrencyLabel})` : 'Amount'}
                  </span>
                  <span>Split Memo</span>
                  <span>Actions</span>
                </div>
              `
            : nothing
        }
        ${
          this.rows.length === 0 && this.emptyMessage
            ? html`<div class="hint-note">${this.emptyMessage}</div>`
            : this.rows.map(
                (row, idx) => html`
                  <div class=${rowClass}>
                    <te-account-picker
                      .options=${this.options}
                      .value=${row.accountId}
                      placeholder="Search category or account…"
                      ariaLabel="Split ${idx + 1} category"
                      inputTestId=${
                        this.accountTestIdPrefix ? `${this.accountTestIdPrefix}${idx}` : ''
                      }
                      @account-pick=${(e: CustomEvent<{ value: string }>) => {
                        this.updateRow(idx, { accountId: e.detail.value });
                      }}
                    ></te-account-picker>

                    ${
                      this.showDirection
                        ? this.directionStyle === 'segmented'
                          ? html`
                              <fieldset class="dir-fieldset">
                                <legend class="sr-only">Split ${idx + 1} flow direction</legend>
                                <div class="seg-group">
                                  <label class="seg-opt" data-testid="split-direction-out-${idx}">
                                    <input
                                      type="radio"
                                      name="split-dir-${row.key ?? idx}"
                                      value="out"
                                      .checked=${row.direction === 'out'}
                                      @change=${() =>
                                        this.updateRow(idx, {
                                          direction: 'out',
                                          directionTouched: true,
                                        })}
                                    />
                                    Out
                                  </label>
                                  <label class="seg-opt" data-testid="split-direction-in-${idx}">
                                    <input
                                      type="radio"
                                      name="split-dir-${row.key ?? idx}"
                                      value="in"
                                      .checked=${row.direction === 'in'}
                                      @change=${() =>
                                        this.updateRow(idx, {
                                          direction: 'in',
                                          directionTouched: true,
                                        })}
                                    />
                                    In
                                  </label>
                                </div>
                              </fieldset>
                            `
                          : html`
                              <select
                                class="te-select"
                                aria-label="Split direction"
                                .value=${row.direction}
                                @change=${(e: Event) => {
                                  this.updateRow(idx, {
                                    direction: (e.currentTarget as HTMLSelectElement).value as
                                      'out' | 'in',
                                    directionTouched: true,
                                  });
                                }}
                              >
                                <option value="out" ?selected=${row.direction === 'out'}>
                                  Out
                                </option>
                                <option value="in" ?selected=${row.direction === 'in'}>In</option>
                              </select>
                            `
                        : nothing
                    }

                    <input
                      class="te-input te-num"
                      placeholder="0.00"
                      aria-label="Split ${idx + 1} amount"
                      data-testid=${
                        this.amountTestIdPrefix ? `${this.amountTestIdPrefix}${idx}` : ''
                      }
                      .value=${row.amountInput}
                      @input=${(e: Event) => {
                        this.updateRow(idx, {
                          amountInput: (e.currentTarget as HTMLInputElement).value,
                        });
                      }}
                    />

                    <te-memo-input
                      placeholder=${this.memoPlaceholder}
                      ariaLabel="Split ${idx + 1} memo"
                      .value=${row.memo}
                      .suggestions=${row.memoSuggestions ?? []}
                      @memo-input=${(e: CustomEvent<{ value: string }>) => {
                        e.stopPropagation();
                        this.updateRow(idx, { memo: e.detail.value });
                      }}
                    ></te-memo-input>

                    <div class="row-actions">
                      ${
                        this.showRemainderButton
                          ? html`
                              <button
                                type="button"
                                class="te-btn te-btn-sm"
                                data-testid="split-remainder-${idx}"
                                title="Assign remaining unassigned balance to this split"
                                @click=${() => this.emitFillRemainder(idx)}
                              >
                                Remainder
                              </button>
                            `
                          : nothing
                      }
                      <button
                        type="button"
                        class="te-btn te-btn-sm"
                        aria-label="Remove split ${idx + 1}"
                        ?disabled=${!this.allowEmpty && this.rows.length <= 1}
                        @click=${() => this.handleRemoveRow(idx)}
                      >
                        ×
                      </button>
                    </div>

                    ${
                      row.fxTargetCurrencyId
                        ? html`
                            <div class="fx-inline">
                              <label>
                                Target amount in ${row.fxTargetCurrencyId} (optional override):
                                <input
                                  type="text"
                                  class="te-input te-num fx-target-input"
                                  placeholder=${row.fxTargetCurrencyId}
                                  .value=${row.fxTargetSharesInput ?? ''}
                                  @input=${(e: Event) =>
                                    this.updateRow(idx, {
                                      fxTargetSharesInput: (e.currentTarget as HTMLInputElement)
                                        .value,
                                    })}
                                />
                              </label>
                            </div>
                          `
                        : nothing
                    }
                  </div>
                `,
              )
        }
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-splits-editor': TeSplitsEditor;
  }
}
