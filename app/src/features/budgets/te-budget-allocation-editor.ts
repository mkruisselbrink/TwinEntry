// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Category allocation editor (`<te-budget-allocation-editor>`) for editing
 * Monthly Fixed, Yearly Total, or Month-by-Month 12-month allocations and the
 * `Include Subaccounts` rollup flag on a single Income/Expense category.
 */

import {
  ZERO_RATIONAL,
  addRational,
  annualBudgetAmountForAllocation,
  budgetMonthStarts,
  currencySpecForCommodity,
  divRational,
  formatDecimal,
  formatMoney,
  mulRational,
  parseAmountExpression,
  parseIsoDateParts,
  rational,
  tryParseRational,
  type Account,
  type Budget,
  type BudgetAccountAllocation,
  type BudgetLevel,
  type IsoDate,
  type LedgerState,
  type Rational,
} from '@twinentry/core';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';

const MONTH_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const TWELVE = rational(12n, 1n);

/** Interactive monthly/yearly budget allocation grid (`<te-budget-allocation-editor>`) with subaccount rollups. */
@customElement('te-budget-allocation-editor')
export class TeBudgetAllocationEditor extends LitElement {
  static styles = [
    teTokensCss,
    css`
      :host {
        display: block;
      }

      .panel {
        background: var(--_te-bg-surface);
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-md);
        padding: 16px 18px;
        display: flex;
        flex-direction: column;
        gap: 14px;
        font-size: 12px;
      }

      .head {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 12px;
        border-bottom: 1px solid var(--_te-border);
        padding-bottom: 10px;
      }

      .title {
        font-size: 15px;
        font-weight: 700;
        margin: 0;
      }

      .sub {
        color: var(--_te-text-muted);
        font-size: 11px;
        margin-top: 2px;
      }

      .annual-pill {
        text-align: right;
        white-space: nowrap;
      }

      .annual-lbl {
        font-size: 10px;
        text-transform: uppercase;
        font-weight: 600;
        color: var(--_te-text-muted);
      }

      .annual-val {
        font-size: 16px;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
      }

      .mode-row {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }

      .check-row {
        display: flex;
        align-items: flex-start;
        gap: 8px;
        padding: 8px 10px;
        border-radius: var(--_te-radius-sm);
        background: var(--_te-bg-subtle);
      }

      .check-row input {
        margin-top: 2px;
      }

      .check-hint {
        color: var(--_te-text-muted);
        font-size: 11px;
        margin-top: 2px;
      }

      .single-field {
        display: flex;
        flex-direction: column;
        gap: 5px;
        max-width: 260px;
      }

      .single-field label {
        font-weight: 600;
        color: var(--_te-text-muted);
      }

      .derived {
        color: var(--_te-text-muted);
        font-size: 11px;
        font-variant-numeric: tabular-nums;
      }

      .month-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(128px, 1fr));
        gap: 8px;
      }

      .month-cell {
        display: flex;
        flex-direction: column;
        gap: 3px;
      }

      .month-cell label {
        font-size: 11px;
        font-weight: 600;
        color: var(--_te-text-muted);
      }

      .grid-tools {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 8px;
      }

      .actions {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding-top: 8px;
        border-top: 1px solid var(--_te-border);
      }

      .empty {
        padding: 28px 18px;
        text-align: center;
        color: var(--_te-text-muted);
        background: var(--_te-bg-surface);
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-md);
        font-size: 12px;
      }
    `,
  ];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ attribute: false })
  public budget: Budget | null = null;

  @property({ attribute: false })
  public account: Account | null = null;

  @property({ type: String })
  public accountPath = '';

  @state() private level: BudgetLevel = 'monthly';
  @state() private includeSubaccounts = false;
  @state() private singleAmountText = '';
  @state() private monthTexts: Record<IsoDate, string> = {};
  @state() private dirty = false;
  @state() private errorMessage = '';

  protected willUpdate(changed: PropertyValues): void {
    if (changed.has('budget') || changed.has('account')) {
      this.errorMessage = '';
      this.syncDraftFromProps();
    }
  }

  private syncDraftFromProps(): void {
    this.dirty = false;
    if (!this.budget || !this.account) return;
    const months = budgetMonthStarts(this.budget.startDate);
    const alloc = this.budget.allocations[this.account.id];

    this.level = alloc?.level ?? 'monthly';
    this.includeSubaccounts = alloc?.includeSubaccounts ?? false;

    if (!alloc) {
      this.singleAmountText = '';
      const map: Record<IsoDate, string> = {};
      for (const m of months) map[m] = '';
      this.monthTexts = map;
      return;
    }

    if (alloc.level === 'monthly' || alloc.level === 'yearly') {
      const val = alloc.periods[months[0]] ?? Object.values(alloc.periods)[0] ?? ZERO_RATIONAL;
      this.singleAmountText = formatDecimal(val, 2);
      const monthly = alloc.level === 'monthly' ? val : divRational(val, TWELVE);
      const map: Record<IsoDate, string> = {};
      for (const m of months) map[m] = formatDecimal(monthly, 2);
      this.monthTexts = map;
    } else {
      const map: Record<IsoDate, string> = {};
      for (const m of months) {
        const v = alloc.periods[m];
        map[m] = v ? formatDecimal(v, 2) : '0.00';
      }
      this.monthTexts = map;
      const annual = annualBudgetAmountForAllocation(alloc, this.budget.startDate);
      this.singleAmountText = formatDecimal(divRational(annual, TWELVE), 2);
    }
  }

  private switchLevel(next: BudgetLevel): void {
    if (next === this.level || !this.budget) return;
    const months = budgetMonthStarts(this.budget.startDate);
    const currentAnnual = this.computeDraftAnnualTotal();

    if (next === 'monthly') {
      this.singleAmountText = formatDecimal(divRational(currentAnnual, TWELVE), 2);
    } else if (next === 'yearly') {
      this.singleAmountText = formatDecimal(currentAnnual, 2);
    } else {
      const perMonth = formatDecimal(divRational(currentAnnual, TWELVE), 2);
      const map: Record<IsoDate, string> = {};
      for (const m of months) {
        map[m] =
          this.monthTexts[m] && this.level === 'month-by-month' ? this.monthTexts[m] : perMonth;
      }
      this.monthTexts = map;
    }
    this.level = next;
    this.dirty = true;
  }

  private computeDraftAnnualTotal(): Rational {
    if (!this.budget) return ZERO_RATIONAL;
    const months = budgetMonthStarts(this.budget.startDate);
    if (this.level === 'monthly') {
      const m = tryParseRational(this.singleAmountText.trim() || '0') ?? ZERO_RATIONAL;
      return mulRational(m, TWELVE);
    }
    if (this.level === 'yearly') {
      return tryParseRational(this.singleAmountText.trim() || '0') ?? ZERO_RATIONAL;
    }
    let total = ZERO_RATIONAL;
    for (const m of months) {
      const v = tryParseRational((this.monthTexts[m] ?? '').trim() || '0') ?? ZERO_RATIONAL;
      total = addRational(total, v);
    }
    return total;
  }

  private parseBudgetInput(raw: string): Rational | null {
    const cleaned = raw.trim().replace(/^[$€£¥]\s*/, '');
    if (!cleaned) return ZERO_RATIONAL;
    return parseAmountExpression(cleaned) ?? tryParseRational(cleaned);
  }

  private handleSave(ev: Event): void {
    ev.preventDefault();
    this.errorMessage = '';
    if (!this.budget || !this.account) return;
    const months = budgetMonthStarts(this.budget.startDate);
    const periods: Record<IsoDate, Rational> = {};

    if (this.level === 'monthly' || this.level === 'yearly') {
      const parsed = this.parseBudgetInput(this.singleAmountText);
      if (!parsed) {
        this.errorMessage = `Invalid budget amount: "${this.singleAmountText}".`;
        return;
      }
      periods[months[0]] = parsed;
    } else {
      for (const m of months) {
        const raw = this.monthTexts[m] ?? '';
        const parsed = this.parseBudgetInput(raw);
        if (!parsed) {
          this.errorMessage = `Invalid amount for ${this.formatMonthLabel(m)}: "${raw}".`;
          return;
        }
        periods[m] = parsed;
      }
    }

    const allocation: BudgetAccountAllocation = {
      accountId: this.account.id,
      level: this.level,
      includeSubaccounts: this.includeSubaccounts,
      periods,
    };

    this.dirty = false;
    this.dispatchEvent(
      new CustomEvent('save-allocation', {
        detail: { accountId: this.account.id, allocation },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private handleClear(): void {
    if (!this.account) return;
    this.dirty = false;
    this.dispatchEvent(
      new CustomEvent('clear-allocation', {
        detail: { accountId: this.account.id },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private fillMonthsFromFirst(): void {
    if (!this.budget) return;
    const months = budgetMonthStarts(this.budget.startDate);
    const firstVal = this.monthTexts[months[0]] ?? '0.00';
    const next: Record<IsoDate, string> = {};
    for (const m of months) next[m] = firstVal;
    this.monthTexts = next;
    this.dirty = true;
  }

  private formatMonthLabel(monthIso: IsoDate): string {
    const p = parseIsoDateParts(monthIso);
    if (!p) return monthIso;
    return `${MONTH_SHORT[p.month - 1]} ${p.year}`;
  }

  protected render() {
    if (!this.budget || !this.account) {
      return html`
        <div class="empty">
          Select an Income or Expense category on the left to assign or edit its budget allocation.
        </div>
      `;
    }

    const baseId = this.ledgerState.fileMeta.baseCurrencyId;
    const spec = currencySpecForCommodity(this.ledgerState, baseId);
    const months = budgetMonthStarts(this.budget.startDate);
    const draftAnnual = this.computeDraftAnnualTotal();
    const hasExisting = Boolean(this.budget.allocations[this.account.id]);

    return html`
      <form class="panel" @submit=${(e: Event) => this.handleSave(e)}>
        <div class="head">
          <div>
            <h3 class="title">${this.account.name}</h3>
            <div class="sub">
              ${this.accountPath} · ${this.account.type === 'income' ? 'Income' : 'Expense'}
            </div>
          </div>
          <div class="annual-pill">
            <div class="annual-lbl">Annual Total</div>
            <div class="annual-val">${formatMoney(draftAnnual, spec)}</div>
          </div>
        </div>

        <div>
          <div class="sub" style="margin-bottom: 6px; font-weight: 600;">Allocation Mode</div>
          <div class="mode-row" role="group" aria-label="Allocation mode">
            ${(
              [
                ['monthly', 'Monthly Fixed'],
                ['yearly', 'Yearly Total'],
                ['month-by-month', 'Month-by-Month'],
              ] as const
            ).map(
              ([id, label]) => html`
                <button
                  type="button"
                  class="te-btn ${this.level === id ? 'te-btn-primary' : ''}"
                  data-testid="budget-mode-${id}"
                  @click=${() => this.switchLevel(id)}
                >
                  ${label}
                </button>
              `,
            )}
          </div>
        </div>

        <label class="check-row">
          <input
            type="checkbox"
            .checked=${this.includeSubaccounts}
            @change=${(e: Event) => {
              this.includeSubaccounts = (e.target as HTMLInputElement).checked;
              this.dirty = true;
            }}
          />
          <div>
            <strong>Include Subaccounts</strong>
            <div class="check-hint">
              Rolls up actuals from child categories (unless a child has its own explicit budget
              allocation) so totals are never double-counted.
            </div>
          </div>
        </label>

        ${
          this.level === 'monthly'
            ? html`
                <div class="single-field">
                  <label for="alloc-monthly">Monthly Amount (${spec.symbol})</label>
                  <input
                    id="alloc-monthly"
                    class="te-input te-num"
                    type="text"
                    inputmode="decimal"
                    data-testid="budget-monthly-input"
                    placeholder="0.00"
                    .value=${this.singleAmountText}
                    @input=${(e: Event) => {
                      this.singleAmountText = (e.target as HTMLInputElement).value;
                      this.dirty = true;
                    }}
                  />
                  <div class="derived">× 12 months = ${formatMoney(draftAnnual, spec)} / year</div>
                </div>
              `
            : this.level === 'yearly'
              ? html`
                  <div class="single-field">
                    <label for="alloc-yearly">Yearly Amount (${spec.symbol})</label>
                    <input
                      id="alloc-yearly"
                      class="te-input te-num"
                      type="text"
                      inputmode="decimal"
                      data-testid="budget-yearly-input"
                      placeholder="0.00"
                      .value=${this.singleAmountText}
                      @input=${(e: Event) => {
                        this.singleAmountText = (e.target as HTMLInputElement).value;
                        this.dirty = true;
                      }}
                    />
                    <div class="derived">
                      ÷ 12 months = ${formatMoney(divRational(draftAnnual, TWELVE), spec)} / month
                    </div>
                  </div>
                `
              : html`
                  <div class="grid-tools">
                    <span class="sub">Enter exact amounts for each of the 12 budget months:</span>
                    <button type="button" class="te-btn" @click=${() => this.fillMonthsFromFirst()}>
                      Fill all from ${this.formatMonthLabel(months[0])}
                    </button>
                  </div>
                  <div class="month-grid">
                    ${months.map(
                      (m) => html`
                        <div class="month-cell">
                          <label for="m-${m}">${this.formatMonthLabel(m)}</label>
                          <input
                            id="m-${m}"
                            class="te-input te-num"
                            type="text"
                            inputmode="decimal"
                            .value=${this.monthTexts[m] ?? ''}
                            @input=${(e: Event) => {
                              this.monthTexts = {
                                ...this.monthTexts,
                                [m]: (e.target as HTMLInputElement).value,
                              };
                              this.dirty = true;
                            }}
                          />
                        </div>
                      `,
                    )}
                  </div>
                `
        }
        ${
          this.errorMessage
            ? html`<div
                role="alert"
                style="color:var(--_te-negative);font-size:12px;font-weight:600"
              >
                ${this.errorMessage}
              </div>`
            : nothing
        }

        <div class="actions">
          <div>
            ${
              hasExisting
                ? html`
                    <button
                      type="button"
                      class="te-btn te-btn-danger"
                      data-testid="budget-clear-allocation"
                      @click=${() => this.handleClear()}
                    >
                      Remove Allocation
                    </button>
                  `
                : nothing
            }
          </div>
          <button type="submit" class="te-btn te-btn-primary" data-testid="budget-save-allocation">
            ${this.dirty ? 'Save Allocation*' : 'Save Allocation'}
          </button>
        </div>
      </form>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-budget-allocation-editor': TeBudgetAllocationEditor;
  }
}
