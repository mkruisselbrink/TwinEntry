// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Modal dialog (`<te-new-budget-dialog>`) for creating a new 12-month budget
 * from scratch, cloning an existing budget, or seeding from prior-year actuals.
 */

import {
  addMonthsIso,
  buildSeededBudgetFromActuals,
  cloneBudgetForNewPeriod,
  parseIsoDateParts,
  type Budget,
  type IsoDate,
  type LedgerState,
} from '@twinentry/core';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { emitLedgerCommand } from '../../state/command-event.js';

type InitMode = 'blank' | 'clone' | 'seed-monthly' | 'seed-seasonal';

const MONTHS = [
  { value: 1, label: 'January' },
  { value: 2, label: 'February' },
  { value: 3, label: 'March' },
  { value: 4, label: 'April' },
  { value: 5, label: 'May' },
  { value: 6, label: 'June' },
  { value: 7, label: 'July' },
  { value: 8, label: 'August' },
  { value: 9, label: 'September' },
  { value: 10, label: 'October' },
  { value: 11, label: 'November' },
  { value: 12, label: 'December' },
] as const;

@customElement('te-new-budget-dialog')
export class TeNewBudgetDialog extends LitElement {
  static styles = [
    teTokensCss,
    css`
      dialog {
        width: min(480px, calc(100vw - 32px));
        padding: 0;
        border: 1px solid var(--_te-border-strong);
        border-radius: var(--_te-radius-lg);
        background: var(--_te-bg-surface);
        color: var(--_te-text);
        box-shadow: 0 20px 50px color-mix(in srgb, black 28%, transparent);
      }

      dialog::backdrop {
        background: color-mix(in srgb, black 45%, transparent);
      }

      .head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 14px 18px;
        border-bottom: 1px solid var(--_te-border);
      }

      .head h2 {
        margin: 0;
        font-size: 15px;
        font-weight: 700;
      }

      .body {
        padding: 16px 18px;
        display: flex;
        flex-direction: column;
        gap: 12px;
        font-size: 12px;
      }

      .field {
        display: flex;
        flex-direction: column;
        gap: 4px;
      }

      .field label {
        font-weight: 600;
        color: var(--_te-text-muted);
      }

      .row-2 {
        display: grid;
        grid-template-columns: 1fr 120px;
        gap: 10px;
      }

      .hint {
        font-size: 11px;
        color: var(--_te-text-muted);
        line-height: 1.4;
      }

      .foot {
        display: flex;
        justify-content: flex-end;
        gap: 8px;
        padding: 12px 18px;
        border-top: 1px solid var(--_te-border);
        background: var(--_te-bg-subtle);
      }
    `,
  ];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ type: String })
  public referenceDate: IsoDate = '2026-01-01';

  @state() private budgetName = '';
  @state() private startMonth = 1;
  @state() private startYear = 2026;
  @state() private initMode: InitMode = 'blank';
  @state() private cloneSourceId = '';
  @state() private errorMessage = '';

  public open(): void {
    const parts = parseIsoDateParts(this.referenceDate);
    this.startYear = parts?.year ?? 2026;
    this.startMonth = 1;
    this.budgetName = `${this.startYear} Budget`;
    const existing = Object.values(this.ledgerState.budgets);
    this.cloneSourceId = existing[0]?.id ?? '';
    this.initMode = 'blank';
    this.errorMessage = '';

    const dlg = this.renderRoot.querySelector('dialog');
    if (dlg && !dlg.open) {
      dlg.showModal();
    }
  }

  public close(): void {
    const dlg = this.renderRoot.querySelector('dialog');
    if (dlg?.open) dlg.close();
  }

  private get startDateIso(): IsoDate {
    return `${String(this.startYear).padStart(4, '0')}-${String(this.startMonth).padStart(2, '0')}-01`;
  }

  private handleSubmit(ev: Event): void {
    ev.preventDefault();
    const trimmed = this.budgetName.trim();
    if (!trimmed) {
      this.errorMessage = 'Please enter a budget name.';
      return;
    }

    const startDate = this.startDateIso;
    let draft: Omit<Budget, 'id' | 'uuid'>;

    if (this.initMode === 'clone' && this.cloneSourceId && this.ledgerState.budgets[this.cloneSourceId]) {
      draft = cloneBudgetForNewPeriod(
        this.ledgerState.budgets[this.cloneSourceId],
        trimmed,
        startDate
      );
    } else if (this.initMode === 'seed-monthly' || this.initMode === 'seed-seasonal') {
      const priorStart = addMonthsIso(startDate, -12, 1);
      draft = buildSeededBudgetFromActuals(
        this.ledgerState,
        trimmed,
        startDate,
        priorStart,
        this.initMode === 'seed-seasonal' ? 'month-by-month' : 'monthly'
      );
    } else {
      draft = {
        name: trimmed,
        startDate,
        version: 2,
        allocations: {},
      };
    }

    const outcome = emitLedgerCommand(this, {
      type: 'upsert-budget',
      budget: draft,
    });

    if (outcome.ok) {
      const newId = outcome.result.createdIds.budgetId;
      this.close();
      this.dispatchEvent(
        new CustomEvent('budget-created', {
          detail: { budgetId: newId },
          bubbles: true,
          composed: true,
        })
      );
    } else {
      this.errorMessage = outcome.error;
    }
  }

  protected render() {
    const existingBudgets = Object.values(this.ledgerState?.budgets ?? {});

    return html`
      <dialog closedby="any" aria-labelledby="new-budget-title">
        <form @submit=${(e: Event) => this.handleSubmit(e)}>
          <div class="head">
            <h2 id="new-budget-title">New Budget</h2>
            <button type="button" class="te-btn" @click=${() => this.close()}>✕</button>
          </div>

          <div class="body">
            <div class="field">
              <label for="nb-name">Budget Name</label>
              <input
                id="nb-name"
                class="te-input"
                type="text"
                required
                placeholder="e.g. 2026 Household Budget or FY 2026–27 PTA"
                .value=${this.budgetName}
                @input=${(e: Event) => {
                  this.budgetName = (e.target as HTMLInputElement).value;
                }}
              />
            </div>

            <div class="row-2">
              <div class="field">
                <label for="nb-month">Start Month (12-Month Period)</label>
                <select
                  id="nb-month"
                  class="te-select"
                  .value=${String(this.startMonth)}
                  @change=${(e: Event) => {
                    this.startMonth = Number((e.target as HTMLSelectElement).value) || 1;
                  }}
                >
                  ${MONTHS.map(
                    (m) => html`<option value=${String(m.value)}>${m.label}</option>`
                  )}
                </select>
              </div>
              <div class="field">
                <label for="nb-year">Start Year</label>
                <input
                  id="nb-year"
                  class="te-input te-num"
                  type="number"
                  min="1990"
                  max="2100"
                  .value=${String(this.startYear)}
                  @input=${(e: Event) => {
                    this.startYear = Number((e.target as HTMLInputElement).value) || 2026;
                  }}
                />
              </div>
            </div>
            <div class="hint">
              Tip: Choose January for a standard calendar year, or July / September for a PTA or
              nonprofit fiscal year.
            </div>

            <div class="field">
              <label for="nb-mode">Initial Allocations</label>
              <select
                id="nb-mode"
                class="te-select"
                .value=${this.initMode}
                @change=${(e: Event) => {
                  this.initMode = (e.target as HTMLSelectElement).value as InitMode;
                }}
              >
                <option value="blank">Start blank (assign categories manually)</option>
                ${existingBudgets.length > 0
                  ? html`<option value="clone">Copy from an existing budget</option>`
                  : nothing}
                <option value="seed-monthly">
                  Seed monthly averages from prior 12 months' actuals
                </option>
                <option value="seed-seasonal">
                  Seed month-by-month seasonality from prior 12 months' actuals
                </option>
              </select>
            </div>

            ${this.initMode === 'clone' && existingBudgets.length > 0
              ? html`
                  <div class="field">
                    <label for="nb-source">Source Budget</label>
                    <select
                      id="nb-source"
                      class="te-select"
                      .value=${this.cloneSourceId}
                      @change=${(e: Event) => {
                        this.cloneSourceId = (e.target as HTMLSelectElement).value;
                      }}
                    >
                      ${existingBudgets.map(
                        (b) => html`<option value=${b.id}>${b.name} (${b.startDate})</option>`
                      )}
                    </select>
                  </div>
                `
              : nothing}
            ${this.errorMessage
              ? html`<div class="te-neg" role="alert">${this.errorMessage}</div>`
              : nothing}
          </div>

          <div class="foot">
            <button type="button" class="te-btn" @click=${() => this.close()}>Cancel</button>
            <button type="submit" class="te-btn te-btn-primary" data-testid="new-budget-submit">
              Create Budget
            </button>
          </div>
        </form>
      </dialog>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-new-budget-dialog': TeNewBudgetDialog;
  }
}
