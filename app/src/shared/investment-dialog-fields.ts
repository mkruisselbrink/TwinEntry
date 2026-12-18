// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure Lit form-field renderer for `<te-investment-transaction-dialog>`.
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
import { buildAccountPickerOptions, buildTagPickerOptions } from '@twinentry/ui';
import { html, nothing, type TemplateResult } from 'lit';

export interface InvestmentTradeFieldsParams {
  readonly ledgerState: LedgerState;
  readonly referenceDate: IsoDate;
  readonly tradeDate: IsoDate;
  readonly tradeAction: InvestmentTradeAction;
  readonly investmentAccountId: string;
  readonly tradeSecurityId: string;
  readonly tradeBrokerageAccountId: string;
  readonly tradeIncomeCategoryId: string;
  readonly tradeFeeCategoryId: string;
  readonly tradeSharesInput: string;
  readonly tradePriceInput: string;
  readonly tradeFeeInput: string;
  readonly tradeDividendCashInput: string;
  readonly tradeNumber: string;
  readonly tradeTagIds: readonly string[];
  readonly tradeMemo: string;
  readonly onDateChange: (date: IsoDate) => void;
  readonly onActionChange: (action: InvestmentTradeAction) => void;
  readonly onInvestmentAccountChange: (accountId: string) => void;
  readonly onSecurityChange: (securityId: string) => void;
  readonly onBrokerageChange: (accountId: string) => void;
  readonly onIncomeCategoryChange: (accountId: string) => void;
  readonly onFeeCategoryChange: (accountId: string) => void;
  readonly onSharesInput: (value: string) => void;
  readonly onPriceInput: (value: string) => void;
  readonly onFeeInput: (value: string) => void;
  readonly onDividendCashInput: (value: string) => void;
  readonly onNumberInput: (value: string) => void;
  readonly onTagsChange: (tagIds: readonly string[]) => void;
  readonly onMemoInput: (value: string) => void;
}

export function renderInvestmentTradeFields(p: InvestmentTradeFieldsParams): TemplateResult {
  const invAccounts = Object.values(p.ledgerState.accounts).filter(
    (a) => a.type === 'investment' && (!a.closed || a.id === p.investmentAccountId),
  );
  const activeSec = p.ledgerState.securities[p.tradeSecurityId];
  const tradingCurrency = activeSec?.tradingCurrency || p.ledgerState.fileMeta.baseCurrencyId;
  const latestKnownRate = activeSec
    ? findExchangeRate(p.ledgerState, activeSec.id, tradingCurrency, p.tradeDate || p.referenceDate)
    : null;
  const cashAccounts = buildAccountHierarchyRows(p.ledgerState, {
    rootIds: [STANDARD_ACCOUNT_IDS.asset, STANDARD_ACCOUNT_IDS.liability],
    includeRootNodes: false,
    includeClosed: false,
    filterAccount: (a) => a.type !== 'stock' && a.type !== 'investment',
  }).map((n) => n.account);
  const parsedFee = p.tradeFeeInput.trim() ? parseAmountExpression(p.tradeFeeInput) : null;
  const isCashDiv =
    p.tradeAction === 'dividend' ||
    p.tradeAction === 'yield' ||
    p.tradeAction === 'interest-income' ||
    p.tradeAction === 'return-of-capital';
  const isBuySell = p.tradeAction === 'buy' || p.tradeAction === 'sell';
  const needsBrokerage = isBuySell || isCashDiv;
  const needsIncomeCat =
    (isCashDiv && p.tradeAction !== 'return-of-capital') || p.tradeAction === 'reinvest';
  const needsPrice = isBuySell || p.tradeAction === 'reinvest';

  return html`
    <div class="grid-3">
      <div class="field">
        <span class="field-head">
          <span class="field-label">Date</span>
          <span class="field-hint">+ / − / T</span>
        </span>
        <te-date-input
          ariaLabel="Trade date"
          testId="inv-date-input"
          .value=${p.tradeDate}
          .referenceDate=${p.referenceDate}
          @date-change=${(e: CustomEvent<{ date: IsoDate }>) => p.onDateChange(e.detail.date)}
        ></te-date-input>
      </div>

      <label class="field">
        <span class="field-label">Activity</span>
        <select
          class="te-select"
          data-testid="inv-action-select"
          .value=${p.tradeAction}
          @change=${(e: Event) =>
            p.onActionChange((e.currentTarget as HTMLSelectElement).value as InvestmentTradeAction)}
        >
          ${INVESTMENT_ACTIVITY_OPTIONS.map(
            ([val, label]) =>
              html`<option value=${val} ?selected=${p.tradeAction === val}>${label}</option>`,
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
          .value=${p.investmentAccountId}
          @account-pick=${(e: CustomEvent<{ value: string }>) =>
            p.onInvestmentAccountChange(e.detail.value)}
        ></te-account-picker>
      </div>
    </div>

    <div class="grid-2">
      <div class="field">
        <span class="field-label">Security</span>
        <te-commodity-picker
          ariaLabel="Security"
          inputTestId="inv-security-select"
          .options=${Object.values(p.ledgerState.securities).map((s) => ({
            id: s.id,
            label: `${s.symbol} — ${s.name} (${s.tradingCurrency})`,
            searchText: `${s.symbol} ${s.name} ${s.tradingCurrency} ${s.id}`.toLowerCase(),
          }))}
          .value=${p.tradeSecurityId}
          @commodity-pick=${(e: CustomEvent<{ commodityId: string }>) =>
            p.onSecurityChange(e.detail.commodityId)}
        ></te-commodity-picker>
      </div>

      ${
        needsBrokerage
          ? html`
              <div class="field">
                <span class="field-label">Brokerage / Settlement Account</span>
                <te-account-picker
                  .options=${buildAccountPickerOptions(p.ledgerState, {
                    mode: 'payment-accounts',
                    accounts: cashAccounts,
                    selectedAccountId: p.tradeBrokerageAccountId,
                    primaryCurrencyId: tradingCurrency,
                  })}
                  .value=${p.tradeBrokerageAccountId}
                  ariaLabel="Brokerage or settlement account"
                  inputTestId="inv-brokerage-select"
                  placeholder="Type to search settlement account…"
                  @account-pick=${(e: CustomEvent<{ value: string }>) =>
                    p.onBrokerageChange(e.detail.value)}
                ></te-account-picker>
              </div>
            `
          : needsIncomeCat
            ? html`
                <div class="field">
                  <span class="field-label">Dividend / Income Category</span>
                  <te-account-picker
                    .options=${buildAccountPickerOptions(p.ledgerState, {
                      mode: 'income-categories',
                      selectedAccountId: p.tradeIncomeCategoryId,
                    })}
                    .value=${p.tradeIncomeCategoryId}
                    ariaLabel="Dividend or income category"
                    inputTestId="inv-income-category-select"
                    placeholder="Type to search income category…"
                    @account-pick=${(e: CustomEvent<{ value: string }>) =>
                      p.onIncomeCategoryChange(e.detail.value)}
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
                    .value=${p.tradeNumber}
                    @input=${(e: Event) => p.onNumberInput((e.currentTarget as HTMLInputElement).value)}
                  />
                </label>
              `
      }
    </div>

    ${
      isCashDiv
        ? html`
            <div class=${p.tradeAction === 'return-of-capital' ? 'field' : 'grid-2'}>
              ${
                p.tradeAction !== 'return-of-capital'
                  ? html`
                      <div class="field">
                        <span class="field-label">
                          ${
                            p.tradeAction === 'yield'
                              ? 'Yield Category'
                              : p.tradeAction === 'interest-income'
                                ? 'Interest Income Category'
                                : 'Dividend Category'
                          }
                        </span>
                        <te-account-picker
                          .options=${buildAccountPickerOptions(p.ledgerState, {
                            mode: 'income-categories',
                            selectedAccountId: p.tradeIncomeCategoryId,
                          })}
                          .value=${p.tradeIncomeCategoryId}
                          ariaLabel="Income category"
                          inputTestId="inv-income-category-select"
                          placeholder="Type to search income category…"
                          @account-pick=${(e: CustomEvent<{ value: string }>) =>
                            p.onIncomeCategoryChange(e.detail.value)}
                        ></te-account-picker>
                      </div>
                    `
                  : nothing
              }

              <label class="field">
                <span class="field-label">
                  ${
                    p.tradeAction === 'yield'
                      ? 'Yield'
                      : p.tradeAction === 'interest-income'
                        ? 'Interest Income'
                        : p.tradeAction === 'return-of-capital'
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
                  .value=${p.tradeDividendCashInput}
                  @input=${(e: Event) =>
                    p.onDividendCashInput((e.currentTarget as HTMLInputElement).value)}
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
                    .value=${p.tradeSharesInput}
                    @input=${(e: Event) =>
                      p.onSharesInput((e.currentTarget as HTMLInputElement).value)}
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
                    .value=${p.tradePriceInput}
                    @input=${(e: Event) =>
                      p.onPriceInput((e.currentTarget as HTMLInputElement).value)}
                  />
                </label>

                ${
                  isBuySell
                    ? html`
                        <label class="field">
                          <span class="field-label"> Commission / Fee (${tradingCurrency}) </span>
                          <input
                            type="text"
                            class="te-input te-num"
                            placeholder="0.00"
                            data-testid="inv-fee-input"
                            .value=${p.tradeFeeInput}
                            @input=${(e: Event) =>
                              p.onFeeInput((e.currentTarget as HTMLInputElement).value)}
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
                          .options=${buildAccountPickerOptions(p.ledgerState, {
                            mode: 'expense-categories',
                            selectedAccountId: p.tradeFeeCategoryId,
                          })}
                          .value=${p.tradeFeeCategoryId}
                          ariaLabel="Fee or commission category"
                          inputTestId="inv-fee-category-select"
                          placeholder="Type to search expense category…"
                          @account-pick=${(e: CustomEvent<{ value: string }>) =>
                            p.onFeeCategoryChange(e.detail.value)}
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
                    p.tradeAction === 'stock-split'
                      ? 'Split Ratio (e.g. 2/1 for 2-for-1 split)'
                      : 'Shares'
                  }
                </span>
                <input
                  type="text"
                  class="te-input te-num"
                  autofocus
                  placeholder=${p.tradeAction === 'stock-split' ? '2/1' : '10'}
                  data-testid="inv-shares-input"
                  .value=${p.tradeSharesInput}
                  @input=${(e: Event) =>
                    p.onSharesInput((e.currentTarget as HTMLInputElement).value)}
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
          .options=${buildTagPickerOptions(p.ledgerState)}
          .selectedIds=${p.tradeTagIds}
          @tags-change=${(e: CustomEvent<{ tagIds: readonly string[] }>) =>
            p.onTagsChange(e.detail.tagIds)}
        ></te-tag-picker>
      </div>

      <label class="field">
        <span class="field-label">Memo</span>
        <input
          type="text"
          class="te-input"
          placeholder="Optional trade or dividend note…"
          data-testid="inv-memo-input"
          .value=${p.tradeMemo}
          @input=${(e: Event) => p.onMemoInput((e.currentTarget as HTMLInputElement).value)}
        />
      </label>
    </div>
  `;
}
