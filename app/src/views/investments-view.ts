// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Streamlined Investments & Securities workspace (`<te-investments-view>`) paired with
 * `<te-investment-transaction-dialog>` for creating and editing Buy, Sell, Dividend,
 * Reinvest, Yield, and Stock Split transactions.
 */

import {
  ZERO_RATIONAL,
  absRational,
  addRational,
  computeAccountBalances,
  computeInvestmentHoldings,
  convertCommodityAmount,
  currencySpecForCommodity,
  formatDecimal,
  formatInvestmentActionLabel,
  formatMoney,
  getLedgerIndex,
  isCategoryAccountType,
  isNegativeRational,
  smallestFractionForCommodity,
  type IsoDate,
  type LedgerState,
} from '@twinentry/core';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import '../components/te-finnhub-settings-dialog.js';
import type {
  FinnhubKeySavedDetail,
  TeFinnhubSettingsDialog,
} from '../components/te-finnhub-settings-dialog.js';
import { emitLedgerCommand } from '../state/command-event.js';
import {
  fetchFinnhubSecurityQuotes,
  loadFinnhubApiKey,
} from '../state/quote-provider.js';
import './investments/te-investment-lots-panel.js';
import { resolveLinkedBrokerageAccountId } from './investments/investment-dialog-helpers.js';
import './investments/te-investment-transaction-dialog.js';
import type { TeInvestmentTransactionDialog } from './investments/te-investment-transaction-dialog.js';
import './investments/te-new-security-form.js';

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

      tr.clickable-row {
        cursor: pointer;
      }

      tr.clickable-row:hover td {
        background: var(--_te-bg-hover);
      }
    `,
  ];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ type: String })
  public referenceDate: IsoDate = '';

  @state()
  private selectedInvestmentAccountId = '';

  @state()
  private preferredSecurityId = '';

  @state()
  private showNewSecurity = false;

  @state()
  private activeTab: 'holdings' | 'lots' = 'holdings';

  @state()
  private fetchingQuotes = false;

  @state()
  private quoteStatusMsg = '';

  @state()
  private quoteStatusTone: 'ok' | 'warn' = 'ok';

  private get tradeDialog(): TeInvestmentTransactionDialog | null {
    return this.renderRoot.querySelector<TeInvestmentTransactionDialog>(
      'te-investment-transaction-dialog'
    );
  }

  private get finnhubDialog(): TeFinnhubSettingsDialog | null {
    return this.renderRoot.querySelector<TeFinnhubSettingsDialog>(
      'te-finnhub-settings-dialog'
    );
  }

  private async handleUpdateQuotes(explicitKey?: string): Promise<void> {
    const apiKey = explicitKey ?? loadFinnhubApiKey();
    if (!apiKey) {
      this.finnhubDialog?.openModal();
      return;
    }

    this.fetchingQuotes = true;
    this.quoteStatusMsg = '';
    try {
      const outcome = await fetchFinnhubSecurityQuotes({
        ledgerState: this.ledgerState,
        apiKey,
        fallbackDate: this.referenceDate,
      });
      if (!outcome.ok) {
        this.quoteStatusTone = 'warn';
        this.quoteStatusMsg = outcome.error;
        return;
      }
      if (outcome.prices.length > 0) {
        emitLedgerCommand(this, { type: 'import-prices', prices: outcome.prices });
      }
      this.quoteStatusTone = outcome.prices.length > 0 ? 'ok' : 'warn';
      this.quoteStatusMsg =
        outcome.prices.length > 0
          ? `Updated ${outcome.prices.length} Finnhub quote(s) (${outcome.updatedSymbols.join(', ')}).`
          : 'No matching security quotes returned.';
    } catch (err) {
      this.quoteStatusTone = 'warn';
      this.quoteStatusMsg = `Quote fetch failed (${err instanceof Error ? err.message : String(err)}).`;
    } finally {
      this.fetchingQuotes = false;
    }
  }

  protected willUpdate(): void {
    if (!this.ledgerState) return;
    const invAccounts = Object.values(this.ledgerState.accounts).filter(
      (a) => a.type === 'investment' && !a.closed
    );
    if (!this.selectedInvestmentAccountId && invAccounts[0]) {
      this.selectedInvestmentAccountId = invAccounts[0].id;
    }
  }

  protected render() {
    if (!this.ledgerState) return nothing;

    const invAccounts = Object.values(this.ledgerState.accounts).filter(
      (a) => a.type === 'investment' && !a.closed
    );
    const activeInv = this.ledgerState.accounts[this.selectedInvestmentAccountId];
    const holdings = computeInvestmentHoldings(
      this.ledgerState,
      this.selectedInvestmentAccountId || undefined,
      this.referenceDate
    );

    const summary = computeAccountBalances(this.ledgerState, this.referenceDate);
    const baseCcy = summary.baseCurrencyId;
    const baseSpec = currencySpecForCommodity(this.ledgerState, baseCcy);
    const baseSf = smallestFractionForCommodity(this.ledgerState, baseCcy);

    const brokerageId = activeInv
      ? resolveLinkedBrokerageAccountId(this.ledgerState, activeInv.id)
      : '';
    const brokerageAcct = brokerageId ? this.ledgerState.accounts[brokerageId] : undefined;
    const brokerageNative = brokerageId
      ? (summary.byAccount[brokerageId]?.nativeTotal ?? ZERO_RATIONAL)
      : ZERO_RATIONAL;
    const brokerageBase = brokerageAcct
      ? convertCommodityAmount(
          this.ledgerState,
          brokerageNative,
          brokerageAcct.currencyId,
          baseCcy,
          this.referenceDate
        )
      : ZERO_RATIONAL;

    let totalMarketBase = ZERO_RATIONAL;
    let totalGainBase = ZERO_RATIONAL;
    let totalReturnBase = ZERO_RATIONAL;
    for (const h of holdings) {
      totalMarketBase = addRational(totalMarketBase, h.marketValueBase);
      totalGainBase = addRational(totalGainBase, h.unrealizedGainBase);
      totalReturnBase = addRational(totalReturnBase, h.totalReturnBase);
    }

    const stockSubIds = new Set(
      Object.values(this.ledgerState.accounts)
        .filter(
          (a) =>
            a.type === 'stock' &&
            (!this.selectedInvestmentAccountId ||
              a.parentId === this.selectedInvestmentAccountId)
        )
        .map((a) => a.id)
    );
    const { sortedTransactions } = getLedgerIndex(this.ledgerState);
    const recentInvTxs = [];
    for (let i = sortedTransactions.length - 1; i >= 0 && recentInvTxs.length < 15; i--) {
      const tx = sortedTransactions[i];
      if (tx.splits.some((s) => stockSubIds.has(s.accountId))) {
        recentInvTxs.push(tx);
      }
    }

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
                this.selectedInvestmentAccountId = (
                  e.currentTarget as HTMLSelectElement
                ).value;
              }}
            >
              ${invAccounts.map(
                (a) =>
                  html`<option
                    value=${a.id}
                    ?selected=${a.id === this.selectedInvestmentAccountId}
                  >
                    ${a.name}
                  </option>`
              )}
            </select>
          </div>

          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <button
              type="button"
              class="te-btn te-btn-sm ${this.activeTab === 'holdings' ? 'te-btn-primary' : ''}"
              data-testid="inv-tab-holdings"
              @click=${() => {
                this.activeTab = 'holdings';
              }}
            >
              Holdings
            </button>
            <button
              type="button"
              class="te-btn te-btn-sm ${this.activeTab === 'lots' ? 'te-btn-primary' : ''}"
              data-testid="inv-tab-lots"
              @click=${() => {
                this.activeTab = 'lots';
              }}
            >
              Open Tax Lots
            </button>
            <button
              type="button"
              class="te-btn te-btn-sm"
              data-testid="inv-fetch-quotes-btn"
              ?disabled=${this.fetchingQuotes}
              title="Fetch latest market quotes from Finnhub"
              @click=${() => void this.handleUpdateQuotes()}
            >
              ${this.fetchingQuotes ? 'Updating Quotes…' : 'Update Quotes'}
            </button>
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
            <button
              type="button"
              class="te-btn te-btn-primary te-btn-sm"
              data-testid="new-investment-tx-btn"
              @click=${() =>
                this.tradeDialog?.openNew({
                  investmentAccountId: this.selectedInvestmentAccountId,
                  securityId: this.preferredSecurityId || undefined,
                })}
            >
              + Record Investment Activity
            </button>
          </div>
        </div>

        ${this.quoteStatusMsg
          ? html`<div
              role="status"
              class="te-badge ${this.quoteStatusTone === 'warn'
                ? 'te-badge-warn'
                : 'te-badge-ok'}"
              style="align-self:start;padding:4px 10px"
            >
              ${this.quoteStatusMsg}
            </div>`
          : nothing}

        ${this.showNewSecurity
          ? html`
              <te-new-security-form
                .defaultCurrencyId=${baseCcy}
                .currencies=${this.ledgerState.currencies}
                @security-created=${(e: CustomEvent<{ securityId?: string }>) => {
                  if (e.detail.securityId) {
                    this.preferredSecurityId = e.detail.securityId;
                  }
                  this.showNewSecurity = false;
                }}
              ></te-new-security-form>
            `
          : nothing}

        <div class="kpi-row">
          <div class="kpi-box">
            <div class="kpi-lbl">Holdings Market Value (${baseCcy})</div>
            <div class="kpi-val te-pos">
              ${formatMoney(totalMarketBase, baseSpec, baseSf)}
            </div>
          </div>
          <div class="kpi-box">
            <div class="kpi-lbl">Brokerage Settlement Cash</div>
            <div class="kpi-val">${formatMoney(brokerageBase, baseSpec, baseSf)}</div>
          </div>
          <div class="kpi-box">
            <div class="kpi-lbl">Unrealized Gain / Loss</div>
            <div class="kpi-val ${isNegativeRational(totalGainBase) ? 'te-neg' : 'te-pos'}">
              ${formatMoney(totalGainBase, baseSpec, baseSf)}
            </div>
          </div>
          <div class="kpi-box">
            <div class="kpi-lbl">Total Return (incl. Divs)</div>
            <div
              class="kpi-val ${isNegativeRational(totalReturnBase) ? 'te-neg' : 'te-pos'}"
            >
              ${formatMoney(totalReturnBase, baseSpec, baseSf)}
            </div>
          </div>
        </div>

        ${this.activeTab === 'lots'
          ? html`
              <te-investment-lots-panel
                .ledgerState=${this.ledgerState}
                investmentAccountId=${this.selectedInvestmentAccountId}
                referenceDate=${this.referenceDate}
              ></te-investment-lots-panel>
            `
          : nothing}

        <section class="card" data-doc-region="investments-holdings" ?hidden=${this.activeTab === 'lots'}>
          <div class="card-head">
            <h2 class="card-title">Portfolio Holdings</h2>
          </div>
          <table>
            <thead>
              <tr>
                <th scope="col">Symbol</th>
                <th scope="col">Security</th>
                <th scope="col" class="te-num">Shares</th>
                <th scope="col" class="te-num">Latest Price</th>
                <th scope="col" class="te-num">Net Invested</th>
                <th scope="col" class="te-num">Market Value</th>
                <th scope="col" class="te-num">Unrealized Gain</th>
                <th scope="col" class="te-num">Dividends</th>
                <th scope="col" class="te-num">Actions</th>
              </tr>
            </thead>
            <tbody>
              ${holdings.map((h) => {
                const trSpec = currencySpecForCommodity(
                  this.ledgerState,
                  h.tradingCurrency
                );
                return html`
                  <tr>
                    <td>
                      <strong>${h.symbol}</strong>
                      ${h.unpriced
                        ? html`<span class="te-badge te-badge-warn">Unpriced</span>`
                        : nothing}
                    </td>
                    <td>${h.name}</td>
                    <td class="te-num">
                      ${formatDecimal(h.shares, 4, { trimTrailingZeros: true })}
                    </td>
                    <td class="te-num">
                      ${h.unpriced ? '—' : formatMoney(h.latestPrice, trSpec)}
                    </td>
                    <td class="te-num">${formatMoney(h.netInvestedTrading, trSpec)}</td>
                    <td class="te-num" style="font-weight:600">
                      ${formatMoney(h.marketValueTrading, trSpec)}
                    </td>
                    <td
                      class="te-num ${isNegativeRational(h.unrealizedGainTrading)
                        ? 'te-neg'
                        : 'te-pos'}"
                    >
                      ${formatMoney(h.unrealizedGainTrading, trSpec)}
                    </td>
                    <td class="te-num te-pos">
                      ${formatMoney(h.dividendsTrading, trSpec)}
                    </td>
                    <td class="te-num">
                      <button
                        type="button"
                        class="te-btn te-btn-sm"
                        @click=${() =>
                          this.tradeDialog?.openNew({
                            investmentAccountId: this.selectedInvestmentAccountId,
                            securityId: h.securityId,
                          })}
                      >
                        Trade…
                      </button>
                    </td>
                  </tr>
                `;
              })}
            </tbody>
          </table>
        </section>

        <section class="card">
          <div class="card-head">
            <h2 class="card-title">Recent Investment Activity</h2>
          </div>
          <table>
            <thead>
              <tr>
                <th scope="col">Date</th>
                <th scope="col">Security</th>
                <th scope="col">Activity</th>
                <th scope="col" class="te-num">Shares</th>
                <th scope="col" class="te-num">Amount</th>
                <th scope="col">Memo</th>
                <th scope="col" class="te-num">Actions</th>
              </tr>
            </thead>
            <tbody>
              ${recentInvTxs.map((tx) => {
                const sp = tx.splits.find((s) => stockSubIds.has(s.accountId))!;
                const acct = this.ledgerState.accounts[sp.accountId];
                const txSpec = currencySpecForCommodity(this.ledgerState, tx.commodity);
                const isCashDiv =
                  sp.action === 'dividend' ||
                  sp.action === 'yield' ||
                  sp.action === 'interest-income' ||
                  sp.action === 'return-of-capital';
                const cashSplit = isCashDiv
                  ? tx.splits.find(
                      (s) =>
                        s.id !== sp.id &&
                        !isCategoryAccountType(
                          this.ledgerState.accounts[s.accountId]?.type ?? 'asset'
                        )
                    )
                  : undefined;
                const displayVal = isCashDiv
                  ? absRational(cashSplit?.value ?? ZERO_RATIONAL)
                  : sp.value;

                return html`
                  <tr
                    class="clickable-row"
                    title="Double-click to edit investment transaction"
                    @dblclick=${() => this.tradeDialog?.openEdit(tx.id)}
                  >
                    <td>${tx.postDate}</td>
                    <td><strong>${acct?.name ?? sp.accountId}</strong></td>
                    <td>
                      <span class="te-badge">
                        ${formatInvestmentActionLabel(sp.action, sp.shares)}
                      </span>
                    </td>
                    <td class="te-num">
                      ${isCashDiv
                        ? '—'
                        : formatDecimal(sp.shares, 4, { trimTrailingZeros: true })}
                    </td>
                    <td class="te-num">${formatMoney(displayVal, txSpec)}</td>
                    <td style="color:var(--_te-text-muted)">
                      ${sp.memo || tx.memo || '—'}
                    </td>
                    <td class="te-num">
                      <button
                        type="button"
                        class="te-btn te-btn-sm"
                        data-testid="edit-inv-tx-btn-${tx.id}"
                        @click=${(e: Event) => {
                          e.stopPropagation();
                          this.tradeDialog?.openEdit(tx.id);
                        }}
                      >
                        Edit
                      </button>
                    </td>
                  </tr>
                `;
              })}
            </tbody>
          </table>
        </section>
      </div>

      <te-investment-transaction-dialog
        .ledgerState=${this.ledgerState}
        .defaultInvestmentAccountId=${this.selectedInvestmentAccountId}
        .preferredSecurityId=${this.preferredSecurityId}
        .referenceDate=${this.referenceDate}
      ></te-investment-transaction-dialog>

      <te-finnhub-settings-dialog
        @finnhub-key-saved=${(e: CustomEvent<FinnhubKeySavedDetail>) => {
          if (e.detail.fetchNow) {
            void this.handleUpdateQuotes(e.detail.apiKey);
          }
        }}
      ></te-finnhub-settings-dialog>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-investments-view': TeInvestmentsView;
  }
}
