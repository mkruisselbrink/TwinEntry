// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Single-Screen Investment Transaction Editor (`<te-trade-form>`) dispatching atomic
 * `record-investment-trade` commands with full commission/fee support.
 */

import {
  STANDARD_ACCOUNT_IDS,
  parseAmountExpression,
  type InvestmentTradeAction,
  type IsoDate,
  type LedgerState,
} from '@twinentry/core';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { emitLedgerCommand } from '../../state/command-event.js';

@customElement('te-trade-form')
export class TeTradeForm extends LitElement {
  static styles = [
    teTokensCss,
    css`
      :host {
        display: block;
      }

      .card {
        background: var(--_te-bg-surface);
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-md);
        overflow: hidden;
      }

      .card-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 10px 14px;
        background: var(--_te-bg-subtle);
        border-bottom: 1px solid var(--_te-border);
      }

      .card-title {
        margin: 0;
        font-size: 13px;
        font-weight: 700;
      }

      .trade-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
        gap: 8px;
        padding: 12px 14px;
        align-items: end;
      }

      .field-lbl {
        display: flex;
        flex-direction: column;
        gap: 4px;
        font-size: 11px;
        font-weight: 600;
        color: var(--_te-text-muted);
      }
    `,
  ];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ type: String })
  public investmentAccountId = '';

  @property({ type: String })
  public preferredSecurityId = '';

  @property({ type: String })
  public referenceDate: IsoDate = '';

  @state()
  private tradeDate: IsoDate = '';

  @state()
  private tradeAction: InvestmentTradeAction = 'buy';

  @state()
  private tradeSecurityId = '';

  @state()
  private tradeBrokerageAccountId = '';

  @state()
  private tradeIncomeCategoryId = '';

  @state()
  private tradeFeeCategoryId = '';

  @state()
  private tradeSharesInput = '';

  @state()
  private tradePriceInput = '';

  @state()
  private tradeFeeInput = '';

  @state()
  private tradeDividendCashInput = '';

  @state()
  private tradeMemo = '';

  @state()
  private formError = '';

  protected willUpdate(changed: PropertyValues<this>): void {
    if (!this.ledgerState) return;
    if (!this.tradeDate && this.referenceDate) {
      this.tradeDate = this.referenceDate;
    }
    if (changed.has('preferredSecurityId') && this.preferredSecurityId) {
      this.tradeSecurityId = this.preferredSecurityId;
    }
    if (!this.tradeSecurityId) {
      const firstSec = Object.keys(this.ledgerState.securities)[0];
      if (firstSec) this.tradeSecurityId = firstSec;
    }
    if (changed.has('investmentAccountId') || !this.tradeBrokerageAccountId) {
      const invAcct = this.ledgerState.accounts[this.investmentAccountId];
      if (invAcct?.brokerageAccountId) {
        this.tradeBrokerageAccountId = invAcct.brokerageAccountId;
      } else if (!this.tradeBrokerageAccountId) {
        const cash = Object.values(this.ledgerState.accounts).find(
          (a) => a.type === 'checking' || a.type === 'savings' || a.type === 'cash'
        );
        if (cash) this.tradeBrokerageAccountId = cash.id;
      }
    }
    if (!this.tradeIncomeCategoryId) {
      const divCat = Object.values(this.ledgerState.accounts).find(
        (a) => a.type === 'income' && a.name.toLowerCase().includes('dividend')
      );
      this.tradeIncomeCategoryId =
        divCat?.id ??
        Object.values(this.ledgerState.accounts).find((a) => a.type === 'income')?.id ??
        STANDARD_ACCOUNT_IDS.income;
    }
    if (!this.tradeFeeCategoryId) {
      const feeCat = Object.values(this.ledgerState.accounts).find(
        (a) => a.type === 'expense' && /fee|commission/i.test(a.name)
      );
      this.tradeFeeCategoryId =
        feeCat?.id ??
        Object.values(this.ledgerState.accounts).find((a) => a.type === 'expense')?.id ??
        STANDARD_ACCOUNT_IDS.expense;
    }
  }

  private handleSubmit(ev: Event): void {
    ev.preventDefault();
    this.formError = '';

    const shares = this.tradeSharesInput.trim()
      ? (parseAmountExpression(this.tradeSharesInput) ?? undefined)
      : undefined;
    const pricePerShare = this.tradePriceInput.trim()
      ? (parseAmountExpression(this.tradePriceInput) ?? undefined)
      : undefined;
    const feeAmount = this.tradeFeeInput.trim()
      ? (parseAmountExpression(this.tradeFeeInput) ?? undefined)
      : undefined;
    const dividendCashAmount = this.tradeDividendCashInput.trim()
      ? (parseAmountExpression(this.tradeDividendCashInput) ?? undefined)
      : undefined;

    const outcome = emitLedgerCommand(this, {
      type: 'record-investment-trade',
      spec: {
        investmentAccountId: this.investmentAccountId,
        securityId: this.tradeSecurityId,
        postDate: this.tradeDate,
        action: this.tradeAction,
        brokerageAccountId: this.tradeBrokerageAccountId || undefined,
        incomeCategoryId: this.tradeIncomeCategoryId || undefined,
        feeCategoryId: this.tradeFeeCategoryId || undefined,
        shares,
        pricePerShare,
        feeAmount,
        dividendCashAmount,
        memo: this.tradeMemo,
      },
    });

    if (!outcome.ok) {
      this.formError = outcome.error;
      return;
    }

    this.tradeSharesInput = '';
    this.tradePriceInput = '';
    this.tradeFeeInput = '';
    this.tradeDividendCashInput = '';
    this.tradeMemo = '';
  }

  protected render() {
    if (!this.ledgerState) return nothing;
    const cashAccounts = Object.values(this.ledgerState.accounts).filter(
      (a) =>
        !a.closed &&
        (a.type === 'checking' || a.type === 'savings' || a.type === 'cash')
    );
    const incomeCategories = Object.values(this.ledgerState.accounts).filter(
      (a) => !a.closed && a.type === 'income'
    );
    const expenseCategories = Object.values(this.ledgerState.accounts).filter(
      (a) => !a.closed && a.type === 'expense'
    );

    return html`
      <section class="card" data-doc-region="investment-trade-form">
        <div class="card-head">
          <h2 class="card-title">Record Investment Activity</h2>
        </div>
        <form class="trade-grid" @submit=${(e: Event) => this.handleSubmit(e)}>
          <label class="field-lbl">
            Date
            <input
              type="date"
              class="te-input"
              .value=${this.tradeDate}
              @input=${(e: Event) => {
                this.tradeDate = (e.currentTarget as HTMLInputElement).value;
              }}
            />
          </label>

          <label class="field-lbl">
            Action
            <select
              class="te-select"
              data-testid="inv-action-select"
              .value=${this.tradeAction}
              @change=${(e: Event) => {
                this.tradeAction = (e.currentTarget as HTMLSelectElement)
                  .value as InvestmentTradeAction;
              }}
            >
              <option value="buy" ?selected=${this.tradeAction === 'buy'}>
                Buy Shares
              </option>
              <option value="sell" ?selected=${this.tradeAction === 'sell'}>
                Sell Shares
              </option>
              <option value="dividend" ?selected=${this.tradeAction === 'dividend'}>
                Cash Dividend
              </option>
              <option value="reinvest" ?selected=${this.tradeAction === 'reinvest'}>
                Reinvest Dividend
              </option>
              <option value="add-shares" ?selected=${this.tradeAction === 'add-shares'}>
                Add Shares
              </option>
              <option
                value="remove-shares"
                ?selected=${this.tradeAction === 'remove-shares'}
              >
                Remove Shares
              </option>
              <option value="stock-split" ?selected=${this.tradeAction === 'stock-split'}>
                Stock Split (Ratio)
              </option>
            </select>
          </label>

          <label class="field-lbl">
            Security
            <select
              class="te-select"
              data-testid="inv-security-select"
              .value=${this.tradeSecurityId}
              @change=${(e: Event) => {
                this.tradeSecurityId = (e.currentTarget as HTMLSelectElement).value;
              }}
            >
              ${Object.values(this.ledgerState.securities).map(
                (s) =>
                  html`<option
                    value=${s.id}
                    ?selected=${s.id === this.tradeSecurityId}
                  >
                    ${s.symbol} — ${s.name}
                  </option>`
              )}
            </select>
          </label>

          ${this.tradeAction === 'buy' ||
          this.tradeAction === 'sell' ||
          this.tradeAction === 'dividend'
            ? html`
                <label class="field-lbl">
                  Brokerage Cash Account
                  <select
                    class="te-select"
                    .value=${this.tradeBrokerageAccountId}
                    @change=${(e: Event) => {
                      this.tradeBrokerageAccountId = (
                        e.currentTarget as HTMLSelectElement
                      ).value;
                    }}
                  >
                    ${cashAccounts.map(
                      (a) =>
                        html`<option
                          value=${a.id}
                          ?selected=${a.id === this.tradeBrokerageAccountId}
                        >
                          ${a.name}
                        </option>`
                    )}
                  </select>
                </label>
              `
            : nothing}

          ${this.tradeAction === 'dividend' || this.tradeAction === 'reinvest'
            ? html`
                <label class="field-lbl">
                  Dividend Category
                  <select
                    class="te-select"
                    .value=${this.tradeIncomeCategoryId}
                    @change=${(e: Event) => {
                      this.tradeIncomeCategoryId = (
                        e.currentTarget as HTMLSelectElement
                      ).value;
                    }}
                  >
                    ${incomeCategories.map(
                      (c) =>
                        html`<option
                          value=${c.id}
                          ?selected=${c.id === this.tradeIncomeCategoryId}
                        >
                          ${c.name}
                        </option>`
                    )}
                  </select>
                </label>
              `
            : nothing}

          ${this.tradeAction === 'dividend'
            ? html`
                <label class="field-lbl">
                  Dividend Amount
                  <input
                    type="text"
                    class="te-input te-num"
                    placeholder="125.00"
                    .value=${this.tradeDividendCashInput}
                    @input=${(e: Event) => {
                      this.tradeDividendCashInput = (
                        e.currentTarget as HTMLInputElement
                      ).value;
                    }}
                  />
                </label>
              `
            : html`
                <label class="field-lbl">
                  ${this.tradeAction === 'stock-split'
                    ? 'Split Factor (e.g. 2/1)'
                    : 'Shares'}
                  <input
                    type="text"
                    class="te-input te-num"
                    placeholder=${this.tradeAction === 'stock-split' ? '2/1' : '10'}
                    data-testid="inv-shares-input"
                    .value=${this.tradeSharesInput}
                    @input=${(e: Event) => {
                      this.tradeSharesInput = (
                        e.currentTarget as HTMLInputElement
                      ).value;
                    }}
                  />
                </label>
              `}

          ${this.tradeAction === 'buy' ||
          this.tradeAction === 'sell' ||
          this.tradeAction === 'reinvest'
            ? html`
                <label class="field-lbl">
                  Price per Share
                  <input
                    type="text"
                    class="te-input te-num"
                    placeholder="285.00"
                    data-testid="inv-price-input"
                    .value=${this.tradePriceInput}
                    @input=${(e: Event) => {
                      this.tradePriceInput = (e.currentTarget as HTMLInputElement).value;
                    }}
                  />
                </label>
              `
            : nothing}

          ${this.tradeAction === 'buy' || this.tradeAction === 'sell'
            ? html`
                <label class="field-lbl">
                  Commission / Fee
                  <input
                    type="text"
                    class="te-input te-num"
                    placeholder="0.00"
                    .value=${this.tradeFeeInput}
                    @input=${(e: Event) => {
                      this.tradeFeeInput = (e.currentTarget as HTMLInputElement).value;
                    }}
                  />
                </label>
                ${this.tradeFeeInput.trim()
                  ? html`
                      <label class="field-lbl">
                        Fee Category
                        <select
                          class="te-select"
                          .value=${this.tradeFeeCategoryId}
                          @change=${(e: Event) => {
                            this.tradeFeeCategoryId = (
                              e.currentTarget as HTMLSelectElement
                            ).value;
                          }}
                        >
                          ${expenseCategories.map(
                            (c) =>
                              html`<option
                                value=${c.id}
                                ?selected=${c.id === this.tradeFeeCategoryId}
                              >
                                ${c.name}
                              </option>`
                          )}
                        </select>
                      </label>
                    `
                  : nothing}
              `
            : nothing}

          <label class="field-lbl">
            Memo
            <input
              type="text"
              class="te-input"
              placeholder="Optional note"
              .value=${this.tradeMemo}
              @input=${(e: Event) => {
                this.tradeMemo = (e.currentTarget as HTMLInputElement).value;
              }}
            />
          </label>

          <button
            type="submit"
            class="te-btn te-btn-primary"
            data-testid="inv-submit-btn"
          >
            Record Activity
          </button>
        </form>
        ${this.formError
          ? html`<div
              role="alert"
              style="padding:0 14px 12px;color:var(--_te-negative);font-size:12px"
            >
              ${this.formError}
            </div>`
          : nothing}
      </section>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-trade-form': TeTradeForm;
  }
}
