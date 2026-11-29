// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * KMyMoney-style Modal Investment Transaction Dialog (`<te-investment-transaction-dialog>`)
 * supporting creation and lossless in-place editing of `Buy`, `Sell`, `Cash Dividend`,
 * `Reinvest Dividend`, `Yield`, `Add/Remove Shares`, and `Stock Split` transactions across
 * both the Investments workspace and Account/Portfolio Ledgers.
 */

import {
  STANDARD_ACCOUNT_IDS,
  addDaysIso,
  buildAccountHierarchyRows,
  buildInvestmentTrade,
  decimalsForSmallestFraction,
  detectReconciledSplitImpact,
  findExchangeRate,
  formatDecimal,
  formatRational,
  isValidIsoDate,
  parseAmountExpression,
  parseInvestmentTransaction,
  smallestFractionForCommodity,
  type AccountHierarchyNode,
  type InvestmentTradeAction,
  type InvestmentTradeSpec,
  type IsoDate,
  type LedgerState,
} from '@twinentry/core';
import '@twinentry/ui';
import { buildAccountPickerOptions, teTokensCss } from '@twinentry/ui';
import { LitElement, html, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { emitLedgerCommand, requestActionConfirmation } from '../../state/command-event.js';
import { teModalFormCss } from '../../styles/modal-form.css.js';
import {
  INVESTMENT_ACTIVITY_OPTIONS,
  computeInvestmentTradePreview,
  resolveDefaultBrokerageAccountId,
  resolveDefaultCommissionCategoryId,
  resolveDefaultDividendCategoryId,
  resolveDefaultInvestmentAccountId,
} from './investment-dialog-helpers.js';

@customElement('te-investment-transaction-dialog')
export class TeInvestmentTransactionDialog extends LitElement {
  static styles = [teTokensCss, teModalFormCss];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ type: String })
  public defaultInvestmentAccountId = '';

  @property({ type: String })
  public preferredSecurityId = '';

  @property({ type: String })
  public referenceDate: IsoDate = '';

  @state()
  private open = false;

  @state()
  private editingTransactionId: string | null = null;

  @state()
  private investmentAccountId = '';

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
  private tradeNumber = '';

  @state()
  private tradeTagId = '';

  @state()
  private tradeMemo = '';

  @state()
  private formError = '';

  protected willUpdate(changed: PropertyValues): void {
    if (
      changed.has('preferredSecurityId') &&
      this.preferredSecurityId &&
      !this.editingTransactionId
    ) {
      this.tradeSecurityId = this.preferredSecurityId;
    }
  }

  public openNew(options?: {
    readonly investmentAccountId?: string;
    readonly securityId?: string;
    readonly action?: InvestmentTradeAction;
  }): void {
    const invId = resolveDefaultInvestmentAccountId(
      this.ledgerState,
      this.defaultInvestmentAccountId,
      options?.investmentAccountId,
    );
    const firstSec = Object.keys(this.ledgerState?.securities ?? {})[0] ?? '';

    this.editingTransactionId = null;
    this.investmentAccountId = invId;
    this.tradeDate = this.referenceDate;
    this.tradeAction = options?.action ?? 'buy';
    this.tradeSecurityId = options?.securityId || this.preferredSecurityId || firstSec;
    this.tradeBrokerageAccountId = resolveDefaultBrokerageAccountId(
      this.ledgerState,
      invId,
      this.tradeSecurityId || undefined,
    );
    this.tradeIncomeCategoryId = resolveDefaultDividendCategoryId(this.ledgerState);
    this.tradeFeeCategoryId = resolveDefaultCommissionCategoryId(this.ledgerState);
    this.tradeSharesInput = '';
    this.tradePriceInput = '';
    this.tradeFeeInput = '';
    this.tradeDividendCashInput = '';
    this.tradeNumber = '';
    this.tradeTagId = '';
    this.tradeMemo = '';
    this.formError = '';
    this.open = true;
    this.focusPrimaryControl();
  }

  public openEdit(transactionId: string): void {
    const tx = this.ledgerState?.transactions[transactionId];
    if (!tx) return;
    const parsed = parseInvestmentTransaction(this.ledgerState, tx);
    if (!parsed) return;

    const sec = this.ledgerState.securities[parsed.securityId];
    const tradingCcy = sec?.tradingCurrency || this.ledgerState.fileMeta.baseCurrencyId;
    const cashDec = decimalsForSmallestFraction(
      smallestFractionForCommodity(this.ledgerState, tradingCcy),
    );
    const priceDec = Math.max(cashDec, sec?.pricePrecision ?? 4);

    this.editingTransactionId = parsed.transactionId;
    this.investmentAccountId =
      parsed.investmentAccountId ||
      resolveDefaultInvestmentAccountId(this.ledgerState, this.defaultInvestmentAccountId);
    this.tradeDate = parsed.postDate;
    this.tradeAction = parsed.action;
    this.tradeSecurityId = parsed.securityId;
    this.tradeBrokerageAccountId =
      parsed.brokerageAccountId ||
      resolveDefaultBrokerageAccountId(this.ledgerState, this.investmentAccountId);
    this.tradeIncomeCategoryId =
      parsed.incomeCategoryId || resolveDefaultDividendCategoryId(this.ledgerState);
    this.tradeFeeCategoryId =
      parsed.feeCategoryId || resolveDefaultCommissionCategoryId(this.ledgerState);

    this.tradeSharesInput = parsed.shares
      ? parsed.action === 'stock-split' && parsed.shares.denom !== 1n
        ? formatRational(parsed.shares)
        : formatDecimal(parsed.shares, 6, {
            groupThousands: false,
            trimTrailingZeros: true,
          })
      : '';
    this.tradePriceInput = parsed.pricePerShare
      ? formatDecimal(parsed.pricePerShare, priceDec, {
          groupThousands: false,
          trimTrailingZeros: true,
        })
      : '';
    this.tradeFeeInput = parsed.feeAmount
      ? formatDecimal(parsed.feeAmount, cashDec, { groupThousands: false })
      : '';
    this.tradeDividendCashInput = parsed.dividendCashAmount
      ? formatDecimal(parsed.dividendCashAmount, cashDec, { groupThousands: false })
      : '';
    this.tradeNumber = parsed.number;
    this.tradeTagId = parsed.tagIds[0] ?? '';
    this.tradeMemo = parsed.memo;
    this.formError = '';
    this.open = true;
    this.focusPrimaryControl();
  }

  public closeModal(): void {
    this.open = false;
    this.editingTransactionId = null;
    this.formError = '';
  }

  private focusPrimaryControl(): void {
    queueMicrotask(() => {
      void this.updateComplete.then(() => {
        const target =
          this.renderRoot.querySelector<HTMLElement>('[data-testid="inv-shares-input"]') ??
          this.renderRoot.querySelector<HTMLElement>('[data-testid="inv-dividend-amount-input"]') ??
          this.renderRoot.querySelector<HTMLElement>('[data-testid="inv-action-select"]');
        target?.focus();
      });
    });
  }

  private handleDateKeyDown(ev: KeyboardEvent): void {
    if (!isValidIsoDate(this.tradeDate)) return;
    if (ev.key === '+' || ev.key === '=') {
      ev.preventDefault();
      this.tradeDate = addDaysIso(this.tradeDate, 1);
    } else if (ev.key === '-') {
      ev.preventDefault();
      this.tradeDate = addDaysIso(this.tradeDate, -1);
    } else if (ev.key === 't' || ev.key === 'T') {
      ev.preventDefault();
      this.tradeDate = this.referenceDate;
    }
  }

  private commitTradeSpec(spec: InvestmentTradeSpec, keepOpenForAnother: boolean): void {
    const outcome = emitLedgerCommand(this, {
      type: 'record-investment-trade',
      spec,
    });

    if (!outcome.ok) {
      this.formError = outcome.error;
      return;
    }

    if (keepOpenForAnother) {
      this.editingTransactionId = null;
      this.tradeSharesInput = '';
      this.tradePriceInput = '';
      this.tradeFeeInput = '';
      this.tradeDividendCashInput = '';
      this.tradeNumber = '';
      this.tradeMemo = '';
      this.focusPrimaryControl();
    } else {
      this.closeModal();
    }
  }

  private submitTrade(keepOpenForAnother: boolean): void {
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

    const spec: InvestmentTradeSpec = {
      editingTransactionId: this.editingTransactionId ?? undefined,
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
      number: this.tradeNumber,
      tagIds: this.tradeTagId ? [this.tradeTagId] : [],
      memo: this.tradeMemo,
    };

    if (this.editingTransactionId) {
      try {
        const previewBuilt = buildInvestmentTrade(this.ledgerState, spec);
        const previewTx = previewBuilt.buildTransaction(
          previewBuilt.existingStockAccountId ?? '__new_stock__',
        );
        const recWarning = detectReconciledSplitImpact(
          this.ledgerState,
          this.editingTransactionId,
          previewTx,
        );
        if (recWarning) {
          requestActionConfirmation(this, {
            title: 'Modify Reconciled Investment Transaction',
            message: recWarning,
            confirmLabel: 'Save Changes',
            onConfirm: () => {
              this.commitTradeSpec(spec, keepOpenForAnother);
            },
          });
          return;
        }
      } catch (err) {
        this.formError = err instanceof Error ? err.message : String(err);
        return;
      }
    }

    this.commitTradeSpec(spec, keepOpenForAnother);
  }

  protected render() {
    if (!this.ledgerState) return nothing;
    if (!this.open) {
      return html`<te-modal
        .open=${false}
        modalTitle="Investment Transaction"
        maxWidth="680px"
        dialogTestId="investment-tx-modal"
      ></te-modal>`;
    }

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

    const cashAccountNodes = buildAccountHierarchyRows(this.ledgerState, {
      rootIds: [STANDARD_ACCOUNT_IDS.asset, STANDARD_ACCOUNT_IDS.liability],
      includeRootNodes: false,
      includeClosed: false,
      filterAccount: (a) => a.type !== 'stock' && a.type !== 'investment',
    });
    const incomeCategoryNodes = buildAccountHierarchyRows(this.ledgerState, {
      rootIds: [STANDARD_ACCOUNT_IDS.income],
      includeRootNodes: false,
      includeClosed: false,
    });
    const expenseCategoryNodes = buildAccountHierarchyRows(this.ledgerState, {
      rootIds: [STANDARD_ACCOUNT_IDS.expense],
      includeRootNodes: false,
      includeClosed: false,
    });

    const isBuySell = this.tradeAction === 'buy' || this.tradeAction === 'sell';
    const isCashDiv =
      this.tradeAction === 'dividend' ||
      this.tradeAction === 'yield' ||
      this.tradeAction === 'interest-income' ||
      this.tradeAction === 'return-of-capital';
    const needsPrice = isBuySell || this.tradeAction === 'reinvest';
    const needsBrokerage = isBuySell || isCashDiv;
    const needsIncomeCat =
      (isCashDiv && this.tradeAction !== 'return-of-capital') || this.tradeAction === 'reinvest';
    const parsedFee = this.tradeFeeInput.trim() ? parseAmountExpression(this.tradeFeeInput) : null;

    const previewSummary = computeInvestmentTradePreview({
      ledgerState: this.ledgerState,
      action: this.tradeAction,
      securityId: this.tradeSecurityId,
      sharesInput: this.tradeSharesInput,
      priceInput: this.tradePriceInput,
      feeInput: this.tradeFeeInput,
      dividendCashInput: this.tradeDividendCashInput,
    });

    const activeInvName = this.ledgerState.accounts[this.investmentAccountId]?.name ?? 'Portfolio';
    const modalTitle = this.editingTransactionId
      ? `Edit Investment Transaction — ${activeInvName}`
      : `New Investment Transaction — ${activeInvName}`;

    return html`
      <te-modal
        .open=${this.open}
        .modalTitle=${modalTitle}
        maxWidth="680px"
        dialogTestId="investment-tx-modal"
        docRegion="investment-trade-form"
        @close-modal=${() => this.closeModal()}
      >
        <form
          class="dlg-form"
          @submit=${(e: Event) => {
            e.preventDefault();
            this.submitTrade(false);
          }}
        >
          <div class="grid-3">
            <label class="field">
              <span class="field-head">
                <span class="field-label">Date</span>
                <span class="field-hint">+ / − / T</span>
              </span>
              <input
                type="date"
                class="te-input"
                data-testid="inv-date-input"
                .value=${this.tradeDate}
                @keydown=${(e: KeyboardEvent) => this.handleDateKeyDown(e)}
                @input=${(e: Event) => {
                  this.tradeDate = (e.currentTarget as HTMLInputElement).value;
                }}
              />
            </label>

            <label class="field">
              <span class="field-label">Activity</span>
              <select
                class="te-select"
                data-testid="inv-action-select"
                .value=${this.tradeAction}
                @change=${(e: Event) => {
                  this.tradeAction = (e.currentTarget as HTMLSelectElement)
                    .value as InvestmentTradeAction;
                  this.formError = '';
                }}
              >
                ${INVESTMENT_ACTIVITY_OPTIONS.map(
                  ([val, label]) =>
                    html`<option value=${val} ?selected=${this.tradeAction === val}>
                      ${label}
                    </option>`,
                )}
              </select>
            </label>

            <label class="field">
              <span class="field-label">Investment Account</span>
              <select
                class="te-select"
                data-testid="inv-portfolio-select"
                .value=${this.investmentAccountId}
                @change=${(e: Event) => {
                  const nextId = (e.currentTarget as HTMLSelectElement).value;
                  this.investmentAccountId = nextId;
                  if (!this.editingTransactionId) {
                    this.tradeBrokerageAccountId = resolveDefaultBrokerageAccountId(
                      this.ledgerState,
                      nextId,
                      this.tradeSecurityId || undefined,
                    );
                  }
                }}
              >
                ${invAccounts.map(
                  (a) =>
                    html`<option value=${a.id} ?selected=${a.id === this.investmentAccountId}>
                      ${a.name}
                    </option>`,
                )}
              </select>
            </label>
          </div>

          <div class="grid-2">
            <label class="field">
              <span class="field-label">Security</span>
              <select
                class="te-select"
                data-testid="inv-security-select"
                .value=${this.tradeSecurityId}
                @change=${(e: Event) => {
                  this.tradeSecurityId = (e.currentTarget as HTMLSelectElement).value;
                  this.formError = '';
                }}
              >
                ${Object.values(this.ledgerState.securities).map(
                  (s) =>
                    html`<option value=${s.id} ?selected=${s.id === this.tradeSecurityId}>
                      ${s.symbol} — ${s.name} (${s.tradingCurrency})
                    </option>`,
                )}
              </select>
            </label>

            ${
              needsBrokerage
                ? html`
                    <div class="field">
                      <span class="field-label">Brokerage / Settlement Account</span>
                      <te-account-picker
                        .options=${buildAccountPickerOptions(this.ledgerState, {
                          mode: 'payment-accounts',
                          accounts: cashAccountNodes.map((n) => n.account),
                          selectedAccountId: this.tradeBrokerageAccountId,
                          primaryCurrencyId: tradingCurrency,
                        })}
                        .value=${this.tradeBrokerageAccountId}
                        ariaLabel="Brokerage or settlement account"
                        inputTestId="inv-brokerage-select"
                        placeholder="Type to search settlement account…"
                        @account-pick=${(e: CustomEvent<{ value: string }>) => {
                          this.tradeBrokerageAccountId = e.detail.value;
                        }}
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
                          @account-pick=${(e: CustomEvent<{ value: string }>) => {
                            this.tradeIncomeCategoryId = e.detail.value;
                          }}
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
                          @input=${(e: Event) => {
                            this.tradeNumber = (e.currentTarget as HTMLInputElement).value;
                          }}
                        />
                      </label>
                    `
            }
          </div>

          ${
            isCashDiv
              ? html`
                  <div class="grid-2">
                    <div class="field">
                      <span class="field-label">
                        ${
                          this.tradeAction === 'yield'
                            ? 'Yield Category'
                            : this.tradeAction === 'interest-income'
                              ? 'Interest Income Category'
                              : this.tradeAction === 'return-of-capital'
                                ? 'Return of Capital Category'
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
                        @account-pick=${(e: CustomEvent<{ value: string }>) => {
                          this.tradeIncomeCategoryId = e.detail.value;
                        }}
                      ></te-account-picker>
                    </div>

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
                        @input=${(e: Event) => {
                          this.tradeDividendCashInput = (e.currentTarget as HTMLInputElement).value;
                          this.formError = '';
                        }}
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
                          @input=${(e: Event) => {
                            this.tradeSharesInput = (e.currentTarget as HTMLInputElement).value;
                            this.formError = '';
                          }}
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
                          @input=${(e: Event) => {
                            this.tradePriceInput = (e.currentTarget as HTMLInputElement).value;
                            this.formError = '';
                          }}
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
                                  @input=${(e: Event) => {
                                    this.tradeFeeInput = (
                                      e.currentTarget as HTMLInputElement
                                    ).value;
                                  }}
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
                                @account-pick=${(e: CustomEvent<{ value: string }>) => {
                                  this.tradeFeeCategoryId = e.detail.value;
                                }}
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
                        @input=${(e: Event) => {
                          this.tradeSharesInput = (e.currentTarget as HTMLInputElement).value;
                          this.formError = '';
                        }}
                      />
                    </label>
                  `
          }

          <div class="grid-2">
            <label class="field">
              <span class="field-label">Tag</span>
              <select
                class="te-select"
                .value=${this.tradeTagId}
                @change=${(e: Event) => {
                  this.tradeTagId = (e.currentTarget as HTMLSelectElement).value;
                }}
              >
                <option value="" ?selected=${!this.tradeTagId}>No Tag</option>
                ${Object.values(this.ledgerState.tags).map(
                  (t) =>
                    html`<option value=${t.id} ?selected=${t.id === this.tradeTagId}>
                      ${t.name}
                    </option>`,
                )}
              </select>
            </label>

            <label class="field">
              <span class="field-label">Memo</span>
              <input
                type="text"
                class="te-input"
                placeholder="Optional trade or dividend note…"
                data-testid="inv-memo-input"
                .value=${this.tradeMemo}
                @input=${(e: Event) => {
                  this.tradeMemo = (e.currentTarget as HTMLInputElement).value;
                }}
              />
            </label>
          </div>

          ${
            previewSummary
              ? html`<div class="checks-row" style="font-weight:600">${previewSummary}</div>`
              : nothing
          }
          ${
            this.formError
              ? html`<div class="error-msg" role="alert">${this.formError}</div>`
              : nothing
          }

          <div class="modal-footer">
            <div class="footer-group">
              ${
                this.editingTransactionId
                  ? html`
                      <button
                        type="button"
                        class="te-btn te-btn-danger"
                        data-testid="inv-delete-btn"
                        @click=${() => {
                          const txId = this.editingTransactionId;
                          if (!txId) return;
                          const recWarning = detectReconciledSplitImpact(
                            this.ledgerState,
                            txId,
                            null,
                          );
                          requestActionConfirmation(this, {
                            title: recWarning
                              ? 'Delete Reconciled Investment Transaction'
                              : 'Delete Investment Transaction',
                            message:
                              recWarning ??
                              'Delete this investment transaction and remove all of its splits from the ledger?',
                            confirmLabel: 'Delete Transaction',
                            onConfirm: () => {
                              const out = emitLedgerCommand(this, {
                                type: 'delete-transaction',
                                transactionId: txId,
                              });
                              if (out.ok) this.closeModal();
                            },
                          });
                        }}
                      >
                        Delete Transaction
                      </button>
                    `
                  : nothing
              }
            </div>

            <div class="footer-group">
              <button
                type="button"
                class="te-btn"
                data-testid="inv-cancel-btn"
                @click=${() => this.closeModal()}
              >
                Cancel
              </button>
              ${
                !this.editingTransactionId
                  ? html`
                      <button
                        type="button"
                        class="te-btn"
                        data-testid="inv-save-and-new-btn"
                        @click=${() => this.submitTrade(true)}
                      >
                        Save & New
                      </button>
                    `
                  : nothing
              }
              <button type="submit" class="te-btn te-btn-primary" data-testid="inv-submit-btn">
                ${this.editingTransactionId ? 'Save Changes' : 'Record Activity'}
              </button>
            </div>
          </div>
        </form>
      </te-modal>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-investment-transaction-dialog': TeInvestmentTransactionDialog;
  }
}
