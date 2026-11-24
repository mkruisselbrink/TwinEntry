// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Streamlined Investments & Securities workspace (`<te-investments-view>`).
 *
 * Combines Portfolio KPIs, Holdings performance summary, quick Security creation,
 * and a single-screen Investment Transaction Editor (`Buy`, `Sell`, `Dividend`,
 * `Reinvest Dividend`, `Add Shares`, `Remove Shares`, `Stock Split`) that automatically
 * manages KMyMoney's paired Brokerage cash split and Stock sub-account conventions.
 */

import {
  STANDARD_ACCOUNT_IDS,
  ZERO_RATIONAL,
  absRational,
  addRational,
  computeAccountBalances,
  computeInvestmentHoldings,
  formatDecimal,
  formatMoney,
  isNegativeRational,
  isValidIsoDate,
  mulRational,
  negRational,
  parseAmountExpression,
  quantizeRational,
  sortTransactionsChronologically,
  subRational,
  type IsoDate,
  type LedgerCommand,
  type LedgerState,
  type SecurityType,
  type Split,
} from '@twinentry/core';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';

type InvestmentTradeAction =
  | 'buy'
  | 'sell'
  | 'dividend'
  | 'reinvest'
  | 'add-shares'
  | 'remove-shares'
  | 'stock-split';

@customElement('te-investments-view')
export class TeInvestmentsView extends LitElement {
  static styles = [
    teTokensCss,
    css`
      :host {
        display: block;
        height: 100%;
        overflow-y: auto;
        padding: 16px 20px 28px;
      }

      .wrap {
        max-width: 1280px;
        margin: 0 auto;
        display: flex;
        flex-direction: column;
        gap: 16px;
      }

      .head-row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
      }

      .head-title {
        margin: 0;
        font-size: 16px;
        font-weight: 700;
      }

      .kpi-row {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
        gap: 12px;
      }

      .kpi-box {
        background: var(--_te-bg-surface);
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-md);
        padding: 10px 14px;
      }

      .kpi-lbl {
        font-size: 11px;
        font-weight: 600;
        text-transform: uppercase;
        color: var(--_te-text-muted);
      }

      .kpi-val {
        margin-top: 4px;
        font-size: 18px;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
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

      table {
        width: 100%;
        border-collapse: collapse;
        font-size: 12px;
      }

      th {
        padding: 7px 12px;
        text-align: left;
        font-weight: 600;
        color: var(--_te-text-muted);
        border-bottom: 1px solid var(--_te-border-strong);
        background: var(--_te-bg-surface);
      }

      th.te-num {
        text-align: right;
      }

      td {
        padding: 7px 12px;
        border-bottom: 1px solid var(--_te-border);
      }

      tr:last-child td {
        border-bottom: none;
      }
    `,
  ];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ type: String })
  public referenceDate: IsoDate = '2026-04-15';

  @state()
  private selectedInvestmentAccountId = '';

  // Trade entry state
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

  // New Security quick drawer
  @state()
  private showNewSecurity = false;

  @state()
  private newSecSymbol = '';

  @state()
  private newSecName = '';

  @state()
  private newSecType: SecurityType = 'stock';

  protected willUpdate(): void {
    if (!this.tradeDate) this.tradeDate = this.referenceDate;
    if (!this.ledgerState) return;

    const invAccounts = Object.values(this.ledgerState.accounts).filter(
      (a) => a.type === 'investment'
    );
    if (!this.selectedInvestmentAccountId && invAccounts[0]) {
      this.selectedInvestmentAccountId = invAccounts[0].id;
    }
    const invAcct = this.ledgerState.accounts[this.selectedInvestmentAccountId];
    if (invAcct?.brokerageAccountId && !this.tradeBrokerageAccountId) {
      this.tradeBrokerageAccountId = invAcct.brokerageAccountId;
    }
    if (!this.tradeSecurityId) {
      const firstSec = Object.keys(this.ledgerState.securities)[0];
      if (firstSec) this.tradeSecurityId = firstSec;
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
  }

  private emitCommand(command: LedgerCommand): void {
    this.dispatchEvent(
      new CustomEvent('ledger-command', {
        detail: command,
        bubbles: true,
        composed: true,
      })
    );
  }

  private handleCreateSecurity(ev: Event): void {
    ev.preventDefault();
    const symbol = this.newSecSymbol.trim().toUpperCase();
    const name = this.newSecName.trim() || symbol;
    if (!symbol) return;

    this.emitCommand({
      type: 'upsert-security',
      security: {
        symbol,
        name,
        type: this.newSecType,
        tradingCurrency: this.ledgerState.fileMeta.baseCurrencyId,
        smallestAccountFraction: 10000,
        pricePrecision: 4,
      },
    });
    const created = Object.values(this.ledgerState.securities).find(
      (s) => s.symbol === symbol
    );
    if (created) this.tradeSecurityId = created.id;
    this.newSecSymbol = '';
    this.newSecName = '';
    this.showNewSecurity = false;
  }

  private ensureStockSubAccount(investmentAccountId: string, securityId: string): string {
    const existing = Object.values(this.ledgerState.accounts).find(
      (a) => a.type === 'stock' && a.parentId === investmentAccountId && a.currencyId === securityId
    );
    if (existing) return existing.id;

    const sec = this.ledgerState.securities[securityId];
    const inv = this.ledgerState.accounts[investmentAccountId];
    this.emitCommand({
      type: 'upsert-account',
      account: {
        name: sec?.symbol ?? securityId,
        type: 'stock',
        parentId: investmentAccountId,
        institutionId: inv?.institutionId ?? null,
        currencyId: securityId,
        openingDate: this.tradeDate,
        closed: false,
        favorite: false,
      },
    });
    const created = Object.values(this.ledgerState.accounts).find(
      (a) => a.type === 'stock' && a.parentId === investmentAccountId && a.currencyId === securityId
    );
    return created?.id ?? '';
  }

  private handleSubmitTrade(ev: Event): void {
    ev.preventDefault();
    this.formError = '';

    if (!this.selectedInvestmentAccountId || !this.tradeSecurityId) {
      this.formError = 'Select an investment account and security.';
      return;
    }
    if (!isValidIsoDate(this.tradeDate)) {
      this.formError = 'Enter a valid YYYY-MM-DD trade date.';
      return;
    }

    const sec = this.ledgerState.securities[this.tradeSecurityId];
    const ccy = sec?.tradingCurrency ?? this.ledgerState.fileMeta.baseCurrencyId;
    const stockAccountId = this.ensureStockSubAccount(
      this.selectedInvestmentAccountId,
      this.tradeSecurityId
    );
    if (!stockAccountId) {
      this.formError = 'Could not resolve stock sub-account.';
      return;
    }

    const splits: Array<Omit<Split, 'id'>> = [];
    const fee = this.tradeFeeInput.trim()
      ? (parseAmountExpression(this.tradeFeeInput) ?? ZERO_RATIONAL)
      : ZERO_RATIONAL;

    if (this.tradeAction === 'stock-split') {
      const ratio = parseAmountExpression(this.tradeSharesInput);
      if (!ratio || ratio.num <= 0n) {
        this.formError = 'Enter a positive split ratio (e.g. "2" or "3/2").';
        return;
      }
      splits.push({
        accountId: stockAccountId,
        action: 'split-shares',
        tagIds: [],
        reconcileState: 'not-reconciled',
        value: ZERO_RATIONAL,
        shares: ratio,
        memo: this.tradeMemo.trim() || 'Stock split',
      });
    } else if (this.tradeAction === 'dividend') {
      const cashAmt = parseAmountExpression(this.tradeDividendCashInput);
      if (!cashAmt || cashAmt.num <= 0n || !this.tradeBrokerageAccountId) {
        this.formError = 'Enter a positive dividend amount and brokerage cash account.';
        return;
      }
      const qCash = quantizeRational(absRational(cashAmt), 100);
      splits.push(
        {
          accountId: this.tradeBrokerageAccountId,
          tagIds: [],
          reconcileState: 'not-reconciled',
          value: qCash,
          shares: qCash,
          memo: this.tradeMemo.trim(),
        },
        {
          accountId: stockAccountId,
          action: 'dividend',
          tagIds: [],
          reconcileState: 'not-reconciled',
          value: ZERO_RATIONAL,
          shares: ZERO_RATIONAL,
          memo: this.tradeMemo.trim(),
        },
        {
          accountId: this.tradeIncomeCategoryId || STANDARD_ACCOUNT_IDS.income,
          tagIds: [],
          reconcileState: 'not-reconciled',
          value: negRational(qCash),
          shares: negRational(qCash),
          memo: this.tradeMemo.trim(),
        }
      );
    } else if (
      this.tradeAction === 'add-shares' ||
      this.tradeAction === 'remove-shares'
    ) {
      const sh = parseAmountExpression(this.tradeSharesInput);
      if (!sh || sh.num <= 0n) {
        this.formError = 'Enter a positive share quantity.';
        return;
      }
      const qSh = quantizeRational(absRational(sh), sec?.smallestAccountFraction ?? 10000);
      splits.push({
        accountId: stockAccountId,
        action: 'add-shares',
        tagIds: [],
        reconcileState: 'not-reconciled',
        value: ZERO_RATIONAL,
        shares: this.tradeAction === 'remove-shares' ? negRational(qSh) : qSh,
        memo: this.tradeMemo.trim(),
      });
    } else {
      // buy, sell, reinvest
      const sh = parseAmountExpression(this.tradeSharesInput);
      const pr = parseAmountExpression(this.tradePriceInput);
      if (!sh || sh.num <= 0n || !pr || pr.num <= 0n) {
        this.formError = 'Enter positive share quantity and share price.';
        return;
      }
      const qShares = quantizeRational(
        absRational(sh),
        sec?.smallestAccountFraction ?? 10000
      );
      const grossValue = quantizeRational(mulRational(qShares, absRational(pr)), 100);
      const qFee = quantizeRational(absRational(fee), 100);

      // Save price into price table automatically
      this.emitCommand({
        type: 'upsert-price',
        price: {
          fromId: this.tradeSecurityId,
          toId: ccy,
          date: this.tradeDate,
          rate: absRational(pr),
          source: 'Transaction',
        },
      });

      if (this.tradeAction === 'reinvest') {
        splits.push(
          {
            accountId: stockAccountId,
            action: 'reinvest-dividend',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: grossValue,
            shares: qShares,
            price: absRational(pr),
            memo: this.tradeMemo.trim(),
          },
          {
            accountId: this.tradeIncomeCategoryId || STANDARD_ACCOUNT_IDS.income,
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: negRational(grossValue),
            shares: negRational(grossValue),
            memo: this.tradeMemo.trim(),
          }
        );
      } else if (this.tradeAction === 'buy') {
        const cashOut = addRational(grossValue, qFee);
        splits.push(
          {
            accountId: this.tradeBrokerageAccountId,
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: negRational(cashOut),
            shares: negRational(cashOut),
            memo: this.tradeMemo.trim(),
          },
          {
            accountId: stockAccountId,
            action: 'buy-shares',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: grossValue,
            shares: qShares,
            price: absRational(pr),
            memo: this.tradeMemo.trim(),
          }
        );
        if (qFee.num > 0n) {
          splits.push({
            accountId: this.tradeFeeCategoryId || STANDARD_ACCOUNT_IDS.expense,
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: qFee,
            shares: qFee,
            memo: 'Commission / fee',
          });
        }
      } else {
        // sell: KMyMoney stores action="Buy" with negative shares & negative value on stock split
        const cashIn = subRational(grossValue, qFee);
        splits.push(
          {
            accountId: this.tradeBrokerageAccountId,
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: cashIn,
            shares: cashIn,
            memo: this.tradeMemo.trim(),
          },
          {
            accountId: stockAccountId,
            action: 'buy-shares',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: negRational(grossValue),
            shares: negRational(qShares),
            price: absRational(pr),
            memo: this.tradeMemo.trim(),
          }
        );
        if (qFee.num > 0n) {
          splits.push({
            accountId: this.tradeFeeCategoryId || STANDARD_ACCOUNT_IDS.expense,
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: qFee,
            shares: qFee,
            memo: 'Commission / fee',
          });
        }
      }
    }

    this.emitCommand({
      type: 'upsert-transaction',
      transaction: {
        postDate: this.tradeDate,
        commodity: ccy,
        memo: this.tradeMemo.trim(),
        splits,
      },
    });

    this.tradeSharesInput = '';
    this.tradePriceInput = '';
    this.tradeFeeInput = '';
    this.tradeDividendCashInput = '';
    this.tradeMemo = '';
  }

  protected render() {
    if (!this.ledgerState) return nothing;

    const invAccounts = Object.values(this.ledgerState.accounts).filter(
      (a) => a.type === 'investment'
    );
    const activeInv = this.ledgerState.accounts[this.selectedInvestmentAccountId];
    const holdings = computeInvestmentHoldings(
      this.ledgerState,
      this.selectedInvestmentAccountId || undefined,
      this.referenceDate
    );

    const summary = computeAccountBalances(this.ledgerState, this.referenceDate);
    const baseCcy = summary.baseCurrencyId;
    const brokerageId = activeInv?.brokerageAccountId ?? this.tradeBrokerageAccountId;
    const brokerageCash = brokerageId
      ? (summary.byAccount[brokerageId]?.nativeTotal ?? ZERO_RATIONAL)
      : ZERO_RATIONAL;

    let totalMarketBase = ZERO_RATIONAL;
    let totalGainBase = ZERO_RATIONAL;
    let totalReturnBase = ZERO_RATIONAL;
    for (const h of holdings) {
      totalMarketBase = addRational(totalMarketBase, h.marketValueBase);
      totalGainBase = addRational(totalGainBase, h.unrealizedGainTrading);
      totalReturnBase = addRational(totalReturnBase, h.totalReturnTrading);
    }

    const stockSubIds = new Set(holdings.map((h) => h.stockAccountId));
    const recentInvTxs = sortTransactionsChronologically(
      Object.values(this.ledgerState.transactions)
    )
      .filter((tx) => tx.splits.some((s) => stockSubIds.has(s.accountId)))
      .reverse()
      .slice(0, 12);

    const cashAccounts = Object.values(this.ledgerState.accounts).filter(
      (a) => a.type === 'checking' || a.type === 'savings' || a.type === 'cash'
    );
    const incomeCategories = Object.values(this.ledgerState.accounts).filter(
      (a) => a.type === 'income'
    );

    return html`
      <div class="wrap" data-doc-region="investments-workspace">
        <div class="head-row">
          <div style="display:flex;align-items:center;gap:10px">
            <h1 class="head-title">Investments & Securities</h1>
            <select
              class="te-select"
              aria-label="Investment account"
              .value=${this.selectedInvestmentAccountId}
              @change=${(e: Event) => {
                const id = (e.currentTarget as HTMLSelectElement).value;
                this.selectedInvestmentAccountId = id;
                const inv = this.ledgerState.accounts[id];
                if (inv?.brokerageAccountId) {
                  this.tradeBrokerageAccountId = inv.brokerageAccountId;
                }
              }}
            >
              ${invAccounts.map((a) => html`<option value=${a.id}>${a.name}</option>`)}
            </select>
          </div>

          <button
            type="button"
            class="te-btn te-btn-sm"
            data-testid="new-security-btn"
            @click=${() => {
              this.showNewSecurity = !this.showNewSecurity;
            }}
          >
            + New Security / ETF
          </button>
        </div>

        ${this.showNewSecurity
          ? html`
              <section class="card">
                <form class="trade-grid" @submit=${(e: Event) => this.handleCreateSecurity(e)}>
                  <label class="field-lbl">
                    Ticker Symbol
                    <input
                      type="text"
                      class="te-input"
                      placeholder="BND"
                      data-testid="new-sec-symbol"
                      .value=${this.newSecSymbol}
                      @input=${(e: Event) => {
                        this.newSecSymbol = (e.currentTarget as HTMLInputElement).value;
                      }}
                    />
                  </label>
                  <label class="field-lbl">
                    Security Name
                    <input
                      type="text"
                      class="te-input"
                      placeholder="Vanguard Total Bond ETF"
                      data-testid="new-sec-name"
                      .value=${this.newSecName}
                      @input=${(e: Event) => {
                        this.newSecName = (e.currentTarget as HTMLInputElement).value;
                      }}
                    />
                  </label>
                  <label class="field-lbl">
                    Type
                    <select
                      class="te-select"
                      .value=${this.newSecType}
                      @change=${(e: Event) => {
                        this.newSecType = (e.currentTarget as HTMLSelectElement)
                          .value as SecurityType;
                      }}
                    >
                      <option value="stock">Stock / ETF</option>
                      <option value="mutual-fund">Mutual Fund</option>
                      <option value="bond">Bond</option>
                    </select>
                  </label>
                  <button
                    type="submit"
                    class="te-btn te-btn-primary"
                    data-testid="save-security-btn"
                  >
                    Create Security
                  </button>
                </form>
              </section>
            `
          : nothing}

        <div class="kpi-row">
          <div class="kpi-box">
            <div class="kpi-lbl">Holdings Market Value</div>
            <div class="kpi-val te-pos">${formatMoney(totalMarketBase, baseCcy)}</div>
          </div>
          <div class="kpi-box">
            <div class="kpi-lbl">Brokerage Settlement Cash</div>
            <div class="kpi-val">${formatMoney(brokerageCash, baseCcy)}</div>
          </div>
          <div class="kpi-box">
            <div class="kpi-lbl">Unrealized Gain / Loss</div>
            <div class="kpi-val ${isNegativeRational(totalGainBase) ? 'te-neg' : 'te-pos'}">
              ${formatMoney(totalGainBase, baseCcy)}
            </div>
          </div>
          <div class="kpi-box">
            <div class="kpi-lbl">Total Return (incl. Divs)</div>
            <div class="kpi-val ${isNegativeRational(totalReturnBase) ? 'te-neg' : 'te-pos'}">
              ${formatMoney(totalReturnBase, baseCcy)}
            </div>
          </div>
        </div>

        <!-- Holdings Summary -->
        <section class="card" data-doc-region="investments-holdings">
          <div class="card-head">
            <h2 class="card-title">Portfolio Holdings</h2>
          </div>
          <table>
            <thead>
              <tr>
                <th>Symbol</th>
                <th>Security</th>
                <th class="te-num">Shares</th>
                <th class="te-num">Latest Price</th>
                <th class="te-num">Net Invested</th>
                <th class="te-num">Market Value</th>
                <th class="te-num">Unrealized Gain</th>
                <th class="te-num">Dividends</th>
              </tr>
            </thead>
            <tbody>
              ${holdings.map(
                (h) => html`
                  <tr>
                    <td><strong>${h.symbol}</strong></td>
                    <td>${h.name}</td>
                    <td class="te-num">
                      ${formatDecimal(h.shares, 4, { trimTrailingZeros: true })}
                    </td>
                    <td class="te-num">${formatMoney(h.latestPrice, h.tradingCurrency)}</td>
                    <td class="te-num">
                      ${formatMoney(h.netInvestedTrading, h.tradingCurrency)}
                    </td>
                    <td class="te-num" style="font-weight:600">
                      ${formatMoney(h.marketValueTrading, h.tradingCurrency)}
                    </td>
                    <td
                      class="te-num ${isNegativeRational(h.unrealizedGainTrading)
                        ? 'te-neg'
                        : 'te-pos'}"
                    >
                      ${formatMoney(h.unrealizedGainTrading, h.tradingCurrency)}
                    </td>
                    <td class="te-num te-pos">
                      ${formatMoney(h.dividendsTrading, h.tradingCurrency)}
                    </td>
                  </tr>
                `
              )}
            </tbody>
          </table>
        </section>

        <!-- Single-Screen Investment Transaction Editor -->
        <section class="card" data-doc-region="investment-trade-form">
          <div class="card-head">
            <h2 class="card-title">Record Investment Activity</h2>
          </div>
          <form class="trade-grid" @submit=${(e: Event) => this.handleSubmitTrade(e)}>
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
                <option value="buy">Buy Shares</option>
                <option value="sell">Sell Shares</option>
                <option value="dividend">Cash Dividend</option>
                <option value="reinvest">Reinvest Dividend</option>
                <option value="add-shares">Add Shares</option>
                <option value="remove-shares">Remove Shares</option>
                <option value="stock-split">Stock Split (Ratio)</option>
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
                  (s) => html`<option value=${s.id}>${s.symbol} — ${s.name}</option>`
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
                        (a) => html`<option value=${a.id}>${a.name}</option>`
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
                        (c) => html`<option value=${c.id}>${c.name}</option>`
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
                    ${this.tradeAction === 'stock-split' ? 'Split Factor (e.g. 2/1)' : 'Shares'}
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
            ? html`<div style="padding:0 14px 12px;color:var(--_te-negative);font-size:12px">
                ${this.formError}
              </div>`
            : nothing}
        </section>

        <!-- Recent Investment Transactions -->
        <section class="card">
          <div class="card-head">
            <h2 class="card-title">Recent Investment Activity</h2>
          </div>
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Security</th>
                <th>Action</th>
                <th class="te-num">Shares</th>
                <th class="te-num">Value</th>
                <th>Memo</th>
              </tr>
            </thead>
            <tbody>
              ${recentInvTxs.map((tx) => {
                const sp = tx.splits.find((s) => stockSubIds.has(s.accountId))!;
                const acct = this.ledgerState.accounts[sp.accountId];
                return html`
                  <tr>
                    <td>${tx.postDate}</td>
                    <td><strong>${acct?.name ?? sp.accountId}</strong></td>
                    <td><span class="te-badge">${sp.action || 'trade'}</span></td>
                    <td class="te-num">
                      ${formatDecimal(sp.shares, 4, { trimTrailingZeros: true })}
                    </td>
                    <td class="te-num">${formatMoney(sp.value, tx.commodity)}</td>
                    <td style="color:var(--_te-text-muted)">${sp.memo || tx.memo || '—'}</td>
                  </tr>
                `;
              })}
            </tbody>
          </table>
        </section>
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-investments-view': TeInvestmentsView;
  }
}
