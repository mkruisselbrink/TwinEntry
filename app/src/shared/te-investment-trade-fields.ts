// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Form-field child custom element (`<te-investment-trade-fields>`) for
 * `<te-investment-transaction-dialog>`.
 */

import {
  INVESTMENT_ACTIVITY_OPTIONS,
  STANDARD_ACCOUNT_IDS,
  buildAccountHierarchyRows,
  findExchangeRate,
  formatDecimal,
  parseAmountExpression,
  type InvestmentTradeAction,
  type IsoDate,
  type LedgerState,
} from '@twinentry/core';
import '@twinentry/ui/define/te-account-picker';
import '@twinentry/ui/define/te-commodity-picker';
import '@twinentry/ui/define/te-date-input';
import '@twinentry/ui/define/te-tag-picker';
import { buildAccountPickerOptions, buildTagPickerOptions, teTokensCss } from '@twinentry/ui';
import { LitElement, html, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { teModalFormCss } from './styles/modal-form.css.js';

/** Discriminated payload emitted by `<te-investment-trade-fields>` on `trade-field-change`. */
export type InvestmentTradeFieldChangeDetail =
  | { readonly field: 'tradeDate'; readonly value: IsoDate }
  | { readonly field: 'tradeAction'; readonly value: InvestmentTradeAction }
  | { readonly field: 'investmentAccountId'; readonly value: string }
  | { readonly field: 'tradeSecurityId'; readonly value: string }
  | { readonly field: 'tradeBrokerageAccountId'; readonly value: string }
  | { readonly field: 'tradeIncomeCategoryId'; readonly value: string }
  | { readonly field: 'tradeFeeCategoryId'; readonly value: string }
  | { readonly field: 'tradeSharesInput'; readonly value: string }
  | { readonly field: 'tradePriceInput'; readonly value: string }
  | { readonly field: 'tradeFeeInput'; readonly value: string }
  | { readonly field: 'tradeDividendCashInput'; readonly value: string }
  | { readonly field: 'tradeNumber'; readonly value: string }
  | { readonly field: 'tradeTagIds'; readonly value: readonly string[] }
  | { readonly field: 'tradeMemo'; readonly value: string };

/**
 * Interactive trade/dividend form fields (`<te-investment-trade-fields>`) for investment transactions.
 *
 * @fires trade-field-change - Fired when any investment trade field value changes.
 */
@customElement('te-investment-trade-fields')
export class TeInvestmentTradeFields extends LitElement {
  static styles = [teTokensCss, teModalFormCss];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ type: String })
  public referenceDate: IsoDate = '';

  @property({ type: String })
  public tradeDate: IsoDate = '';

  @property({ type: String })
  public tradeAction: InvestmentTradeAction = 'buy';

  @property({ type: String })
  public investmentAccountId = '';

  @property({ type: String })
  public tradeSecurityId = '';

  @property({ type: String })
  public tradeBrokerageAccountId = '';

  @property({ type: String })
  public tradeIncomeCategoryId = '';

  @property({ type: String })
  public tradeFeeCategoryId = '';

  @property({ type: String })
  public tradeSharesInput = '';

  @property({ type: String })
  public tradePriceInput = '';

  @property({ type: String })
  public tradeFeeInput = '';

  @property({ type: String })
  public tradeDividendCashInput = '';

  @property({ type: String })
  public tradeNumber = '';

  @property({ attribute: false })
  public tradeTagIds: readonly string[] = [];

  @property({ type: String })
  public tradeMemo = '';

  /** Focuses the primary numeric or activity control inside the trade form. */
  public focusPrimaryControl(): void {
    void this.updateComplete.then(() => {
      const target =
        this.renderRoot.querySelector<HTMLElement>('[data-testid="inv-shares-input"]') ??
        this.renderRoot.querySelector<HTMLElement>('[data-testid="inv-dividend-amount-input"]') ??
        this.renderRoot.querySelector<HTMLElement>('[data-testid="inv-action-select"]');
      target?.focus();
    });
  }

  private emitFieldChange(detail: InvestmentTradeFieldChangeDetail): void {
    this.dispatchEvent(
      new CustomEvent<InvestmentTradeFieldChangeDetail>('trade-field-change', {
        detail,
        bubbles: true,
        composed: true,
      }),
    );
  }

  protected render() {
    if (!this.ledgerState) return nothing;

    const invAccounts = Object.values(this.ledgerState.accounts).filter(
      (a) => a.type === 'investment' && (!a.closed || a.id === this.investmentAccountId),
    );
    const activeSec = this.ledgerState.securities[this.tradeSecurityId];
    const tradingCurrency = activeSec?.tradingCurrency || this.ledgerState.fileMeta.baseCurrencyId;
    const latestKnownRate = activeSec
      ? findExchangeRate(
          this.ledgerState,
          activeSec.id,
          tradingCurrency,
          this.tradeDate || this.referenceDate,
        )
      : null;
    const cashAccounts = buildAccountHierarchyRows(this.ledgerState, {
      rootIds: [STANDARD_ACCOUNT_IDS.asset, STANDARD_ACCOUNT_IDS.liability],
      includeRootNodes: false,
      includeClosed: false,
      filterAccount: (a) => a.type !== 'stock' && a.type !== 'investment',
    }).map((n) => n.account);
    const parsedFee = this.tradeFeeInput.trim() ? parseAmountExpression(this.tradeFeeInput) : null;
    const isCashDiv =
      this.tradeAction === 'dividend' ||
      this.tradeAction === 'yield' ||
      this.tradeAction === 'interest-income' ||
      this.tradeAction === 'return-of-capital';
    const isBuySell = this.tradeAction === 'buy' || this.tradeAction === 'sell';
    const needsBrokerage = isBuySell || isCashDiv;
    const needsIncomeCat =
      (isCashDiv && this.tradeAction !== 'return-of-capital') || this.tradeAction === 'reinvest';
    const needsPrice = isBuySell || this.tradeAction === 'reinvest';

    return html`
      <div class="dlg-form">
        <div class="grid-3">
          <div class="field">
            <span class="field-head">
              <span class="field-label">Date</span>
              <span class="field-hint">+ / − / T</span>
            </span>
            <te-date-input
              ariaLabel="Trade date"
              testId="inv-date-input"
              .value=${this.tradeDate}
              .referenceDate=${this.referenceDate}
              @date-change=${(e: CustomEvent<{ date: IsoDate }>) =>
                this.emitFieldChange({ field: 'tradeDate', value: e.detail.date })}
            ></te-date-input>
          </div>

          <label class="field">
            <span class="field-label">Activity</span>
            <select
              class="te-select"
              data-testid="inv-action-select"
              .value=${this.tradeAction}
              @change=${(e: Event) =>
                this.emitFieldChange({
                  field: 'tradeAction',
                  value: (e.currentTarget as HTMLSelectElement).value as InvestmentTradeAction,
                })}
            >
              ${INVESTMENT_ACTIVITY_OPTIONS.map(
                ([val, label]) =>
                  html`<option value=${val} ?selected=${this.tradeAction === val}>
                    ${label}
                  </option>`,
              )}
            </select>
          </label>

          <div class="field">
            <span class="field-label">Investment Account</span>
            <te-account-picker
              ariaLabel="Investment account"
              inputTestId="inv-portfolio-select"
              .options=${invAccounts.map((a) => ({
                id: a.id,
                label: a.name,
                searchText: `${a.name} ${a.id}`.toLowerCase(),
              }))}
              .value=${this.investmentAccountId}
              @account-pick=${(e: CustomEvent<{ value: string }>) =>
                this.emitFieldChange({ field: 'investmentAccountId', value: e.detail.value })}
            ></te-account-picker>
          </div>
        </div>

        <div class="grid-2">
          <div class="field">
            <span class="field-label">Security</span>
            <te-commodity-picker
              ariaLabel="Security"
              inputTestId="inv-security-select"
              .options=${Object.values(this.ledgerState.securities).map((s) => ({
                id: s.id,
                label: `${s.symbol} — ${s.name} (${s.tradingCurrency})`,
                searchText: `${s.symbol} ${s.name} ${s.tradingCurrency} ${s.id}`.toLowerCase(),
              }))}
              .value=${this.tradeSecurityId}
              @commodity-pick=${(e: CustomEvent<{ commodityId: string }>) =>
                this.emitFieldChange({ field: 'tradeSecurityId', value: e.detail.commodityId })}
            ></te-commodity-picker>
          </div>

          ${
            needsBrokerage
              ? html`
                  <div class="field">
                    <span class="field-label">Brokerage / Settlement Account</span>
                    <te-account-picker
                      .options=${buildAccountPickerOptions(this.ledgerState, {
                        mode: 'payment-accounts',
                        accounts: cashAccounts,
                        selectedAccountId: this.tradeBrokerageAccountId,
                        primaryCurrencyId: tradingCurrency,
                      })}
                      .value=${this.tradeBrokerageAccountId}
                      ariaLabel="Brokerage or settlement account"
                      inputTestId="inv-brokerage-select"
                      placeholder="Type to search settlement account…"
                      @account-pick=${(e: CustomEvent<{ value: string }>) =>
                        this.emitFieldChange({
                          field: 'tradeBrokerageAccountId',
                          value: e.detail.value,
                        })}
                    ></te-account-picker>
                  </div>
                `
              : needsIncomeCat
                ? html`
                    <div class="field">
                      <span class="field-label">Dividend / Income Category</span>
                      <te-account-picker
                        .options=${buildAccountPickerOptions(this.ledgerState, {
                          mode: 'income-categories',
                          selectedAccountId: this.tradeIncomeCategoryId,
                        })}
                        .value=${this.tradeIncomeCategoryId}
                        ariaLabel="Dividend or income category"
                        inputTestId="inv-income-category-select"
                        placeholder="Type to search income category…"
                        @account-pick=${(e: CustomEvent<{ value: string }>) =>
                          this.emitFieldChange({
                            field: 'tradeIncomeCategoryId',
                            value: e.detail.value,
                          })}
                      ></te-account-picker>
                    </div>
                  `
                : html`
                    <label class="field">
                      <span class="field-label">Number / Reference</span>
                      <input
                        type="text"
                        class="te-input"
                        placeholder="Optional #"
                        .value=${this.tradeNumber}
                        @input=${(e: Event) =>
                          this.emitFieldChange({
                            field: 'tradeNumber',
                            value: (e.currentTarget as HTMLInputElement).value,
                          })}
                      />
                    </label>
                  `
          }
        </div>

        ${
          isCashDiv
            ? html`
                <div class=${this.tradeAction === 'return-of-capital' ? 'field' : 'grid-2'}>
                  ${
                    this.tradeAction !== 'return-of-capital'
                      ? html`
                          <div class="field">
                            <span class="field-label">
                              ${
                                this.tradeAction === 'yield'
                                  ? 'Yield Category'
                                  : this.tradeAction === 'interest-income'
                                    ? 'Interest Income Category'
                                    : 'Dividend Category'
                              }
                            </span>
                            <te-account-picker
                              .options=${buildAccountPickerOptions(this.ledgerState, {
                                mode: 'income-categories',
                                selectedAccountId: this.tradeIncomeCategoryId,
                              })}
                              .value=${this.tradeIncomeCategoryId}
                              ariaLabel="Income category"
                              inputTestId="inv-income-category-select"
                              placeholder="Type to search income category…"
                              @account-pick=${(e: CustomEvent<{ value: string }>) =>
                                this.emitFieldChange({
                                  field: 'tradeIncomeCategoryId',
                                  value: e.detail.value,
                                })}
                            ></te-account-picker>
                          </div>
                        `
                      : nothing
                  }

                  <label class="field">
                    <span class="field-label">
                      ${
                        this.tradeAction === 'yield'
                          ? 'Yield'
                          : this.tradeAction === 'interest-income'
                            ? 'Interest Income'
                            : this.tradeAction === 'return-of-capital'
                              ? 'Return of Capital'
                              : 'Dividend'
                      }
                      Amount (${tradingCurrency})
                    </span>
                    <input
                      type="text"
                      class="te-input te-num"
                      autofocus
                      placeholder="0.00"
                      data-testid="inv-dividend-amount-input"
                      .value=${this.tradeDividendCashInput}
                      @input=${(e: Event) =>
                        this.emitFieldChange({
                          field: 'tradeDividendCashInput',
                          value: (e.currentTarget as HTMLInputElement).value,
                        })}
                    />
                  </label>
                </div>
              `
            : needsPrice
              ? html`
                  <div class=${isBuySell ? 'grid-3' : 'grid-2'}>
                    <label class="field">
                      <span class="field-label">Shares</span>
                      <input
                        type="text"
                        class="te-input te-num"
                        autofocus
                        placeholder="10"
                        data-testid="inv-shares-input"
                        .value=${this.tradeSharesInput}
                        @input=${(e: Event) =>
                          this.emitFieldChange({
                            field: 'tradeSharesInput',
                            value: (e.currentTarget as HTMLInputElement).value,
                          })}
                      />
                    </label>

                    <label class="field">
                      <span class="field-head">
                        <span class="field-label"> Price per Share (${tradingCurrency}) </span>
                        ${
                          latestKnownRate
                            ? html`<span class="field-hint">
                                Last: ${formatDecimal(latestKnownRate, 2)}
                              </span>`
                            : nothing
                        }
                      </span>
                      <input
                        type="text"
                        class="te-input te-num"
                        placeholder=${
                          latestKnownRate
                            ? formatDecimal(latestKnownRate, 2, { groupThousands: false })
                            : '0.00'
                        }
                        data-testid="inv-price-input"
                        .value=${this.tradePriceInput}
                        @input=${(e: Event) =>
                          this.emitFieldChange({
                            field: 'tradePriceInput',
                            value: (e.currentTarget as HTMLInputElement).value,
                          })}
                      />
                    </label>

                    ${
                      isBuySell
                        ? html`
                            <label class="field">
                              <span class="field-label">
                                Commission / Fee (${tradingCurrency})
                              </span>
                              <input
                                type="text"
                                class="te-input te-num"
                                placeholder="0.00"
                                data-testid="inv-fee-input"
                                .value=${this.tradeFeeInput}
                                @input=${(e: Event) =>
                                  this.emitFieldChange({
                                    field: 'tradeFeeInput',
                                    value: (e.currentTarget as HTMLInputElement).value,
                                  })}
                              />
                            </label>
                          `
                        : nothing
                    }
                  </div>

                  ${
                    isBuySell && parsedFee && parsedFee.num > 0n
                      ? html`
                          <div class="field">
                            <span class="field-label">Fee / Commission Category</span>
                            <te-account-picker
                              .options=${buildAccountPickerOptions(this.ledgerState, {
                                mode: 'expense-categories',
                                selectedAccountId: this.tradeFeeCategoryId,
                              })}
                              .value=${this.tradeFeeCategoryId}
                              ariaLabel="Fee or commission category"
                              inputTestId="inv-fee-category-select"
                              placeholder="Type to search expense category…"
                              @account-pick=${(e: CustomEvent<{ value: string }>) =>
                                this.emitFieldChange({
                                  field: 'tradeFeeCategoryId',
                                  value: e.detail.value,
                                })}
                            ></te-account-picker>
                          </div>
                        `
                      : nothing
                  }
                `
              : html`
                  <label class="field">
                    <span class="field-label">
                      ${
                        this.tradeAction === 'stock-split'
                          ? 'Split Ratio (e.g. 2/1 for 2-for-1 split)'
                          : 'Shares'
                      }
                    </span>
                    <input
                      type="text"
                      class="te-input te-num"
                      autofocus
                      placeholder=${this.tradeAction === 'stock-split' ? '2/1' : '10'}
                      data-testid="inv-shares-input"
                      .value=${this.tradeSharesInput}
                      @input=${(e: Event) =>
                        this.emitFieldChange({
                          field: 'tradeSharesInput',
                          value: (e.currentTarget as HTMLInputElement).value,
                        })}
                    />
                  </label>
                `
        }

        <div class="grid-2">
          <div class="field">
            <span class="field-label">Tags</span>
            <te-tag-picker
              ariaLabel="Tags"
              placeholder="Add tag…"
              .multiple=${true}
              .options=${buildTagPickerOptions(this.ledgerState)}
              .selectedIds=${this.tradeTagIds}
              @tags-change=${(e: CustomEvent<{ tagIds: readonly string[] }>) =>
                this.emitFieldChange({ field: 'tradeTagIds', value: e.detail.tagIds })}
            ></te-tag-picker>
          </div>

          <label class="field">
            <span class="field-label">Memo</span>
            <input
              type="text"
              class="te-input"
              placeholder="Optional trade or dividend note…"
              data-testid="inv-memo-input"
              .value=${this.tradeMemo}
              @input=${(e: Event) =>
                this.emitFieldChange({
                  field: 'tradeMemo',
                  value: (e.currentTarget as HTMLInputElement).value,
                })}
            />
          </label>
        </div>
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-investment-trade-fields': TeInvestmentTradeFields;
  }
}
