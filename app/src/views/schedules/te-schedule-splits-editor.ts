// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Shared Schedule Counter-Splits Editor (`<te-schedule-splits-editor>`).
 *
 * Reused by both `<te-schedule-editor-dialog>` (recurring template splits) and
 * `<te-enter-schedule-dialog>` (occurrence adjustments) so account picking, direction
 * (`Out`/`In`), amount, memo, and add/remove row mechanics stay identical.
 */

import '@twinentry/ui';
import { teTokensCss, type AccountPickerOption } from '@twinentry/ui';
import { LitElement, css, html } from 'lit';
import { customElement, property } from 'lit/decorators.js';

export interface ScheduleSplitRow {
  readonly id?: string;
  readonly accountId: string;
  readonly payeeId?: string;
  readonly tagIds?: readonly string[];
  readonly amountInput: string;
  readonly direction: 'out' | 'in';
  readonly memo: string;
}

@customElement('te-schedule-splits-editor')
export class TeScheduleSplitsEditor extends LitElement {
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
      }

      .head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        font-size: 12px;
        font-weight: 700;
      }

      .row {
        display: grid;
        grid-template-columns: minmax(0, 1.5fr) 74px minmax(0, 0.85fr) minmax(0, 1fr) auto;
        gap: 6px;
        align-items: center;
      }

      .row > * {
        min-width: 0;
      }

      @media (max-width: 680px) {
        .row {
          grid-template-columns: minmax(0, 1fr) 74px minmax(0, 1fr);
        }
      }
    `,
  ];

  @property({ attribute: false })
  public rows: readonly ScheduleSplitRow[] = [];

  @property({ attribute: false })
  public options: readonly AccountPickerOption[] = [];

  @property({ type: String })
  public addButtonTestId = '';

  @property({ type: String })
  public accountTestIdPrefix = '';

  @property({ type: String })
  public amountTestIdPrefix = '';

  @property({ type: String })
  public memoPlaceholder = 'Split memo';

  @property({ type: String })
  public defaultDirection: 'out' | 'in' = 'out';

  @property({ type: String })
  public defaultAccountId = '';

  private emitRows(next: readonly ScheduleSplitRow[]): void {
    this.dispatchEvent(
      new CustomEvent<{ rows: readonly ScheduleSplitRow[] }>('rows-change', {
        detail: { rows: next },
        bubbles: true,
        composed: true,
      })
    );
  }

  private updateRow(index: number, patch: Partial<ScheduleSplitRow>): void {
    const next = [...this.rows];
    next[index] = { ...next[index], ...patch };
    this.emitRows(next);
  }

  private handleAddRow(): void {
    this.emitRows([
      ...this.rows,
      {
        accountId: this.defaultAccountId,
        tagIds: [],
        amountInput: '',
        direction: this.defaultDirection,
        memo: '',
      },
    ]);
  }

  private handleRemoveRow(index: number): void {
    if (this.rows.length <= 1) return;
    this.emitRows(this.rows.filter((_, i) => i !== index));
  }

  protected render() {
    return html`
      <div class="box">
        <div class="head">
          <span><slot name="header"></slot></span>
          <button
            type="button"
            class="te-btn te-btn-sm"
            data-testid=${this.addButtonTestId || 'add-split-btn'}
            @click=${() => this.handleAddRow()}
          >
            + Add Split
          </button>
        </div>

        ${this.rows.map(
          (row, idx) => html`
            <div class="row">
              <te-account-picker
                .options=${this.options}
                .value=${row.accountId}
                placeholder="Search category or account…"
                ariaLabel="Split category or account"
                inputTestId=${this.accountTestIdPrefix
                  ? `${this.accountTestIdPrefix}${idx}`
                  : ''}
                @account-pick=${(e: CustomEvent<{ value: string }>) => {
                  this.updateRow(idx, { accountId: e.detail.value });
                }}
              ></te-account-picker>

              <select
                class="te-select"
                aria-label="Split direction"
                .value=${row.direction}
                @change=${(e: Event) => {
                  this.updateRow(idx, {
                    direction: (e.currentTarget as HTMLSelectElement).value as
                      | 'out'
                      | 'in',
                  });
                }}
              >
                <option value="out" ?selected=${row.direction === 'out'}>Out</option>
                <option value="in" ?selected=${row.direction === 'in'}>In</option>
              </select>

              <input
                class="te-input te-num"
                placeholder="Amount"
                aria-label="Split amount"
                data-testid=${this.amountTestIdPrefix
                  ? `${this.amountTestIdPrefix}${idx}`
                  : ''}
                .value=${row.amountInput}
                @input=${(e: Event) => {
                  this.updateRow(idx, {
                    amountInput: (e.currentTarget as HTMLInputElement).value,
                  });
                }}
              />

              <input
                class="te-input"
                placeholder=${this.memoPlaceholder}
                aria-label="Split memo"
                .value=${row.memo}
                @input=${(e: Event) => {
                  this.updateRow(idx, {
                    memo: (e.currentTarget as HTMLInputElement).value,
                  });
                }}
              />

              <button
                type="button"
                class="te-btn te-btn-sm"
                aria-label="Remove split"
                ?disabled=${this.rows.length <= 1}
                @click=${() => this.handleRemoveRow(idx)}
              >
                ×
              </button>
            </div>
          `
        )}
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-schedule-splits-editor': TeScheduleSplitsEditor;
  }
}
