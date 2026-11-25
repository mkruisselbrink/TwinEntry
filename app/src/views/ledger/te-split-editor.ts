// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Multi-line Split Editor panel (`<te-split-editor>`) preserving existing `splitId`s
 * on edits and supporting cross-currency `fxTargetSharesInput` when a split targets
 * an account denominated in a foreign currency.
 */

import {
  currencySpecForCommodity,
  formatAccountPath,
  formatMoney,
  quantizeRational,
  type Account,
  type LedgerState,
  type Rational,
} from '@twinentry/core';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';

export interface DraftSplitRow {
  readonly key: string;
  readonly splitId?: string;
  readonly accountId: string;
  readonly memo: string;
  readonly decreaseInput: string;
  readonly increaseInput: string;
  readonly fxTargetSharesInput: string;
}

@customElement('te-split-editor')
export class TeSplitEditor extends LitElement {
  static styles = [
    teTokensCss,
    css`
      :host {
        display: block;
      }

      .split-panel {
        padding: 8px 10px;
        border-radius: var(--_te-radius-sm);
        background: var(--_te-bg-subtle);
        border: 1px solid var(--_te-border);
        font-size: 12px;
      }

      .split-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        margin-bottom: 8px;
      }

      .split-col-labels {
        display: grid;
        grid-template-columns: minmax(180px, 1.6fr) minmax(120px, 1.1fr) 105px 105px 108px;
        gap: 6px;
        padding: 0 2px 4px;
        font-size: 11px;
        font-weight: 600;
        color: var(--_te-text-muted);
        border-bottom: 1px solid var(--_te-border);
      }

      .split-col-labels .num-lbl {
        text-align: right;
      }

      .split-row {
        display: grid;
        grid-template-columns: minmax(180px, 1.6fr) minmax(120px, 1.1fr) 105px 105px 108px;
        gap: 6px;
        align-items: center;
        margin-top: 6px;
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
    `,
  ];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ type: String })
  public primaryCurrencyId = 'USD';

  @property({ type: Number })
  public smallestFraction = 100;

  @property({ attribute: false })
  public selectableAccounts: readonly Account[] = [];

  @property({ attribute: false })
  public rows: readonly DraftSplitRow[] = [];

  @property({ attribute: false })
  public unassigned!: Rational;

  private emitRowsChange(nextRows: readonly DraftSplitRow[]): void {
    this.dispatchEvent(
      new CustomEvent('splits-change', {
        detail: { rows: nextRows },
        bubbles: true,
        composed: true,
      })
    );
  }

  private emitFillRemainder(index: number): void {
    this.dispatchEvent(
      new CustomEvent('fill-split-remainder', {
        detail: { index },
        bubbles: true,
        composed: true,
      })
    );
  }

  private patchRow(index: number, patch: Partial<DraftSplitRow>): void {
    const next = [...this.rows];
    next[index] = { ...next[index], ...patch };
    this.emitRowsChange(next);
  }

  protected render() {
    if (!this.ledgerState) return nothing;
    const ccySpec = currencySpecForCommodity(this.ledgerState, this.primaryCurrencyId);
    const isBalanced = quantizeRational(this.unassigned, this.smallestFraction).num === 0n;

    return html`
      <div class="split-panel" data-doc-region="split-editor">
        <div class="split-head">
          <strong>Split Lines (in ${this.primaryCurrencyId})</strong>
          <div style="display:flex;align-items:center;gap:8px">
            <span class="te-badge ${isBalanced ? 'te-badge-ok' : 'te-badge-warn'}">
              Unassigned:
              ${formatMoney(this.unassigned, ccySpec, this.smallestFraction)}
            </span>
            <button
              type="button"
              class="te-btn te-btn-sm"
              @click=${() =>
                this.emitRowsChange([
                  ...this.rows,
                  {
                    key: `sp-${this.rows.length + 1}-${Math.random().toString(36).slice(2, 6)}`,
                    accountId: '',
                    memo: '',
                    decreaseInput: '',
                    increaseInput: '',
                    fxTargetSharesInput: '',
                  },
                ])}
            >
              + Add Split Line
            </button>
          </div>
        </div>

        <div class="split-col-labels" aria-hidden="true">
          <span>Category / Transfer Account</span>
          <span>Split Memo</span>
          <span class="num-lbl">Expense / Out</span>
          <span class="num-lbl">Income / In</span>
          <span>Actions</span>
        </div>

        ${this.rows.map((sp, idx) => {
          const targetAcct = sp.accountId
            ? this.ledgerState.accounts[sp.accountId]
            : undefined;
          const isForeign = Boolean(
            targetAcct && targetAcct.currencyId !== this.primaryCurrencyId
          );

          return html`
            <div class="split-row">
              <select
                class="te-select"
                aria-label="Split ${idx + 1} category"
                data-testid="split-account-${idx}"
                .value=${sp.accountId}
                @change=${(e: Event) =>
                  this.patchRow(idx, {
                    accountId: (e.currentTarget as HTMLSelectElement).value,
                  })}
              >
                <option value="" ?selected=${!sp.accountId}>
                  Select category / account…
                </option>
                ${this.selectableAccounts.map(
                  (c) =>
                    html`<option value=${c.id} ?selected=${c.id === sp.accountId}>
                      ${formatAccountPath(this.ledgerState.accounts, c.id)}
                      ${c.currencyId !== this.primaryCurrencyId
                        ? ` (${c.currencyId})`
                        : ''}
                    </option>`
                )}
              </select>

              <input
                type="text"
                class="te-input"
                aria-label="Split ${idx + 1} memo"
                placeholder="Split memo"
                .value=${sp.memo}
                @input=${(e: Event) =>
                  this.patchRow(idx, {
                    memo: (e.currentTarget as HTMLInputElement).value,
                  })}
              />

              <input
                type="text"
                class="te-input te-num"
                aria-label="Split ${idx + 1} expense or outflow"
                placeholder="Expense / Out"
                data-testid="split-expense-${idx}"
                .value=${sp.decreaseInput}
                @input=${(e: Event) => {
                  const v = (e.currentTarget as HTMLInputElement).value;
                  this.patchRow(idx, {
                    decreaseInput: v,
                    increaseInput: v.trim() ? '' : sp.increaseInput,
                  });
                }}
              />

              <input
                type="text"
                class="te-input te-num"
                aria-label="Split ${idx + 1} income or inflow"
                placeholder="Income / In"
                .value=${sp.increaseInput}
                @input=${(e: Event) => {
                  const v = (e.currentTarget as HTMLInputElement).value;
                  this.patchRow(idx, {
                    increaseInput: v,
                    decreaseInput: v.trim() ? '' : sp.decreaseInput,
                  });
                }}
              />

              <div style="display:flex;gap:4px">
                <button
                  type="button"
                  class="te-btn te-btn-sm"
                  title="Assign remaining unassigned balance to this split"
                  @click=${() => this.emitFillRemainder(idx)}
                >
                  Remainder
                </button>
                <button
                  type="button"
                  class="te-btn te-btn-sm"
                  aria-label="Remove split ${idx + 1}"
                  @click=${() =>
                    this.emitRowsChange(this.rows.filter((_, i) => i !== idx))}
                >
                  ×
                </button>
              </div>

              ${isForeign && targetAcct
                ? html`
                    <div class="fx-inline">
                      <label>
                        Target amount in ${targetAcct.currencyId} (optional override):
                        <input
                          type="text"
                          class="te-input te-num"
                          style="width:100px"
                          placeholder=${targetAcct.currencyId}
                          .value=${sp.fxTargetSharesInput}
                          @input=${(e: Event) =>
                            this.patchRow(idx, {
                              fxTargetSharesInput: (e.currentTarget as HTMLInputElement)
                                .value,
                            })}
                        />
                      </label>
                    </div>
                  `
                : nothing}
            </div>
          `;
        })}
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-split-editor': TeSplitEditor;
  }
}
