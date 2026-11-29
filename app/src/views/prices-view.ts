// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Commodity Prices & Foreign Exchange Rate Table (`<te-prices-view>`).
 */

import {
  divRational,
  extractImpliedLedgerPrices,
  formatDecimal,
  formatRational,
  isValidIsoDate,
  parsePriceCsv,
  parseRational,
  tryParseRational,
  type IsoDate,
  type LedgerState,
  type PriceEntry,
} from '@twinentry/core';
import { teDataTableCss, teSurfaceCss, teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { emitLedgerCommand, requestActionConfirmation } from '../state/command-event.js';
import '../components/te-finnhub-settings-dialog.js';
import type {
  FinnhubKeySavedDetail,
  TeFinnhubSettingsDialog,
} from '../components/te-finnhub-settings-dialog.js';
import { fetchFinnhubSecurityQuotes, loadFinnhubApiKey } from '../state/quote-provider.js';

@customElement('te-prices-view')
export class TePricesView extends LitElement {
  static styles = [
    teTokensCss,
    teSurfaceCss,
    teDataTableCss,
    css`
      :host {
        display: block;
        height: 100%;
        overflow-y: auto;
        padding: 16px 20px 28px;
      }

      .wrap {
        max-width: 1180px;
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

      .card {
        background: var(--_te-bg-surface);
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-md);
        overflow: hidden;
      }

      .form-bar {
        display: flex;
        flex-wrap: wrap;
        align-items: end;
        gap: 8px;
        padding: 12px 14px;
        background: var(--_te-bg-subtle);
        border-bottom: 1px solid var(--_te-border);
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
        color: var(--_te-text-muted);
        border-bottom: 1px solid var(--_te-border-strong);
        background: var(--_te-bg-subtle);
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
  public referenceDate: IsoDate = '';

  @state()
  private fromId = '';

  @state()
  private toId = '';

  @state()
  private priceDate: IsoDate = '';

  @state()
  private rateInput = '';

  @state()
  private csvPanelOpen = false;

  @state()
  private csvText = '';

  @state()
  private statusMsg = '';

  @state()
  private statusTone: 'ok' | 'warn' = 'ok';

  @state()
  private fetchingQuotes = false;

  private get finnhubDialog(): TeFinnhubSettingsDialog | null {
    return this.renderRoot.querySelector<TeFinnhubSettingsDialog>('te-finnhub-settings-dialog');
  }

  protected willUpdate(): void {
    if (!this.priceDate && this.referenceDate) {
      this.priceDate = this.referenceDate;
    }
    if (this.ledgerState) {
      const baseCcy = this.ledgerState.fileMeta.baseCurrencyId;
      if (
        !this.toId ||
        (!this.ledgerState.currencies[this.toId] && !this.ledgerState.securities[this.toId])
      ) {
        this.toId = baseCcy;
      }
      const hasFrom =
        this.fromId &&
        (Boolean(this.ledgerState.currencies[this.fromId]) ||
          Boolean(this.ledgerState.securities[this.fromId]));
      if (!hasFrom) {
        const candidate =
          Object.keys(this.ledgerState.currencies).find((id) => id !== baseCcy) ??
          Object.keys(this.ledgerState.securities)[0] ??
          baseCcy;
        this.fromId = candidate;
      }
    }
  }

  private handleAddPrice(ev: Event): void {
    ev.preventDefault();
    const rate = tryParseRational(this.rateInput);
    if (!rate || rate.num <= 0n || !isValidIsoDate(this.priceDate)) return;
    if (this.fromId === this.toId) return;

    const out = emitLedgerCommand(this, {
      type: 'upsert-price',
      price: {
        fromId: this.fromId,
        toId: this.toId,
        date: this.priceDate,
        rate,
        source: 'User',
      },
    });
    if (out.ok) {
      this.rateInput = '';
      this.statusMsg = `Saved ${this.fromId} → ${this.toId} rate for ${this.priceDate}.`;
    }
  }

  private handleImportCsv(): void {
    const parsed = parsePriceCsv(this.ledgerState, this.csvText, 'CSV Import');
    if (parsed.length > 0) {
      emitLedgerCommand(this, { type: 'import-prices', prices: parsed });
    }
    this.statusMsg = `Imported ${parsed.length} price row(s) from CSV.`;
    this.csvText = '';
    this.csvPanelOpen = false;
  }

  private handleExtractImpliedRates(): void {
    const implied = extractImpliedLedgerPrices(this.ledgerState, 'Implied Ledger');
    if (implied.length > 0) {
      emitLedgerCommand(this, { type: 'import-prices', prices: implied });
    }
    this.statusMsg = `Extracted ${implied.length} implied rate(s) from ledger transactions.`;
  }

  private async fetchOptInEcbRates(): Promise<void> {
    const base = this.ledgerState.fileMeta.baseCurrencyId;
    const otherCurrencies = Object.keys(this.ledgerState.currencies).filter((c) => c !== base);
    if (otherCurrencies.length === 0) return;

    try {
      const url = `https://api.frankfurter.dev/v1/latest?base=${encodeURIComponent(base)}&symbols=${encodeURIComponent(otherCurrencies.join(','))}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const payload = (await res.json()) as {
        date?: string;
        rates?: Record<string, number>;
      };
      const date = payload.date && isValidIsoDate(payload.date) ? payload.date : this.referenceDate;
      const batch: PriceEntry[] = [];
      for (const [ccy, quote] of Object.entries(payload.rates ?? {})) {
        if (typeof quote === 'number' && quote > 0) {
          const inv = divRational(parseRational('1'), parseRational(quote.toFixed(6)));
          batch.push({
            fromId: ccy,
            toId: base,
            date,
            rate: inv,
            source: 'ECB (Opt-In)',
          });
        }
      }
      if (batch.length > 0) {
        emitLedgerCommand(this, { type: 'import-prices', prices: batch });
      }
      this.statusTone = 'ok';
      this.statusMsg = `Fetched ${batch.length} public ECB currency rate(s) for ${date}.`;
    } catch (err) {
      this.statusTone = 'warn';
      this.statusMsg = `ECB fetch unavailable offline (${err instanceof Error ? err.message : String(err)}).`;
    }
  }

  private async handleFetchSecurityQuotes(explicitKey?: string): Promise<void> {
    const apiKey = explicitKey ?? loadFinnhubApiKey();
    if (!apiKey) {
      this.finnhubDialog?.openModal();
      return;
    }

    this.fetchingQuotes = true;
    this.statusMsg = '';
    try {
      const outcome = await fetchFinnhubSecurityQuotes({
        ledgerState: this.ledgerState,
        apiKey,
        fallbackDate: this.referenceDate,
      });
      if (!outcome.ok) {
        this.statusTone = 'warn';
        this.statusMsg = outcome.error;
        return;
      }
      if (outcome.prices.length > 0) {
        emitLedgerCommand(this, { type: 'import-prices', prices: outcome.prices });
      }
      this.statusTone = outcome.prices.length > 0 ? 'ok' : 'warn';
      const skippedNote =
        outcome.skippedSymbols.length > 0
          ? ` (skipped unsupported/unquoted: ${outcome.skippedSymbols.join(', ')})`
          : '';
      this.statusMsg =
        outcome.prices.length > 0
          ? `Fetched ${outcome.prices.length} Finnhub quote(s): ${outcome.updatedSymbols.join(', ')}${skippedNote}.`
          : `No active security quotes returned${skippedNote}.`;
    } catch (err) {
      this.statusTone = 'warn';
      this.statusMsg = `Finnhub quote fetch failed (${err instanceof Error ? err.message : String(err)}).`;
    } finally {
      this.fetchingQuotes = false;
    }
  }

  protected render() {
    if (!this.ledgerState) return nothing;

    const allCommodities = [
      ...Object.values(this.ledgerState.currencies).map((c) => ({
        id: c.id,
        label: `${c.id} — ${c.name}`,
      })),
      ...Object.values(this.ledgerState.securities).map((s) => ({
        id: s.id,
        label: `${s.symbol} — ${s.name}`,
      })),
    ];

    const sortedPrices = [...this.ledgerState.prices].sort((a, b) =>
      b.date !== a.date ? b.date.localeCompare(a.date) : a.fromId.localeCompare(b.fromId),
    );

    return html`
      <div class="wrap" data-doc-region="prices-table">
        <div class="head-row">
          <h1 class="head-title">Commodity Prices & Foreign Exchange Rates</h1>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button
              type="button"
              class="te-btn te-btn-sm"
              @click=${() => {
                this.csvPanelOpen = !this.csvPanelOpen;
              }}
            >
              Import CSV Prices
            </button>
            <button
              type="button"
              class="te-btn te-btn-sm"
              @click=${() => {
                this.statusTone = 'ok';
                this.handleExtractImpliedRates();
              }}
            >
              Extract Implied Ledger Rates
            </button>
            <button
              type="button"
              class="te-btn te-btn-sm"
              title="Opt-in client-side request sending only ISO currency codes"
              @click=${() => void this.fetchOptInEcbRates()}
            >
              Fetch Public ECB FX Rates
            </button>
            <button
              type="button"
              class="te-btn te-btn-primary te-btn-sm"
              data-testid="fetch-finnhub-quotes-btn"
              ?disabled=${this.fetchingQuotes}
              title="Fetch latest US stock & ETF quotes directly from Finnhub using your local API key"
              @click=${() => void this.handleFetchSecurityQuotes()}
            >
              ${this.fetchingQuotes ? 'Fetching Quotes…' : 'Fetch Security Quotes'}
            </button>
            <button
              type="button"
              class="te-btn te-btn-sm"
              data-testid="finnhub-config-btn"
              title="Configure or remove your local Finnhub API key"
              @click=${() => this.finnhubDialog?.openModal()}
            >
              Finnhub Key…
            </button>
          </div>
        </div>

        ${
          this.statusMsg
            ? html`<div
                role="status"
                class="te-badge ${this.statusTone === 'warn' ? 'te-badge-warn' : 'te-badge-ok'}"
                style="align-self:start;padding:4px 10px"
              >
                ${this.statusMsg}
              </div>`
            : nothing
        }
        ${
          this.csvPanelOpen
            ? html`
                <section class="card" style="padding:12px 14px">
                  <p style="margin:0 0 8px;font-size:12px;color:var(--_te-text-muted)">
                    Paste CSV rows formatted as <code>YYYY-MM-DD,SYMBOL,PRICE[,CURRENCY]</code>:
                  </p>
                  <textarea
                    class="te-input"
                    rows="4"
                    aria-label="CSV price rows"
                    style="width:100%;font-family:monospace"
                    placeholder="2026-04-15,VTI,286.25,USD"
                    .value=${this.csvText}
                    @input=${(e: Event) => {
                      this.csvText = (e.currentTarget as HTMLTextAreaElement).value;
                    }}
                  ></textarea>
                  <div style="margin-top:8px;display:flex;gap:8px">
                    <button
                      type="button"
                      class="te-btn te-btn-primary te-btn-sm"
                      @click=${() => this.handleImportCsv()}
                    >
                      Import Rows
                    </button>
                  </div>
                </section>
              `
            : nothing
        }

        <section class="card">
          <form class="form-bar" @submit=${(e: Event) => this.handleAddPrice(e)}>
            <div class="field-lbl" style="min-width:210px">
              From Commodity / Security
              <te-commodity-picker
                ariaLabel="From commodity or security"
                inputTestId="price-from-select"
                .options=${allCommodities.map((c) => ({
                  id: c.id,
                  label: c.label,
                  searchText: `${c.id} ${c.label}`.toLowerCase(),
                }))}
                .value=${this.fromId}
                @commodity-pick=${(e: CustomEvent<{ commodityId: string }>) => {
                  this.fromId = e.detail.commodityId;
                }}
              ></te-commodity-picker>
            </div>

            <div class="field-lbl" style="min-width:190px">
              To Currency
              <te-commodity-picker
                ariaLabel="To currency"
                .options=${Object.values(this.ledgerState.currencies).map((c) => ({
                  id: c.id,
                  label: `${c.id} — ${c.name}`,
                  searchText: `${c.id} ${c.name}`.toLowerCase(),
                }))}
                .value=${this.toId}
                @commodity-pick=${(e: CustomEvent<{ commodityId: string }>) => {
                  this.toId = e.detail.commodityId;
                }}
              ></te-commodity-picker>
            </div>

            <div class="field-lbl">
              Date
              <te-date-input
                ariaLabel="Price date"
                .value=${this.priceDate}
                .referenceDate=${this.referenceDate}
                @date-change=${(e: CustomEvent<{ date: IsoDate }>) => {
                  this.priceDate = e.detail.date;
                }}
              ></te-date-input>
            </div>

            <label class="field-lbl">
              Price / Exchange Rate
              <input
                type="text"
                class="te-input te-num"
                placeholder="1.1050 or 1105/1000"
                data-testid="price-rate-input"
                .value=${this.rateInput}
                @input=${(e: Event) => {
                  this.rateInput = (e.currentTarget as HTMLInputElement).value;
                }}
              />
            </label>

            <button type="submit" class="te-btn te-btn-primary" data-testid="price-save-btn">
              + Save Rate
            </button>
          </form>

          <table>
            <thead>
              <tr>
                <th scope="col">Date</th>
                <th scope="col">Commodity</th>
                <th scope="col">Quote Currency</th>
                <th scope="col" class="te-num">Decimal Rate</th>
                <th scope="col" class="te-num">Exact Rational</th>
                <th scope="col">Source</th>
                <th scope="col" class="te-num">Actions</th>
              </tr>
            </thead>
            <tbody>
              ${sortedPrices.map((p) => {
                const sec = this.ledgerState.securities[p.fromId];
                const fromLabel = sec ? `${sec.symbol} (${sec.name})` : p.fromId;
                return html`
                  <tr>
                    <td>${p.date}</td>
                    <td><strong>${fromLabel}</strong></td>
                    <td>${p.toId}</td>
                    <td class="te-num">${formatDecimal(p.rate, 4)}</td>
                    <td class="te-num" style="color:var(--_te-text-muted)">
                      <code>${formatRational(p.rate)}</code>
                    </td>
                    <td><span class="te-badge">${p.source}</span></td>
                    <td class="te-num">
                      <button
                        type="button"
                        class="te-btn te-btn-danger te-btn-sm"
                        @click=${() =>
                          requestActionConfirmation(this, {
                            title: 'Delete Price Entry',
                            message: `Delete ${fromLabel} → ${p.toId} rate on ${p.date}?`,
                            confirmLabel: 'Delete Price',
                            onConfirm: () => {
                              emitLedgerCommand(this, {
                                type: 'delete-price',
                                fromId: p.fromId,
                                toId: p.toId,
                                date: p.date,
                              });
                            },
                          })}
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                `;
              })}
            </tbody>
          </table>
        </section>
      </div>

      <te-finnhub-settings-dialog
        @finnhub-key-saved=${(e: CustomEvent<FinnhubKeySavedDetail>) => {
          if (e.detail.fetchNow) {
            void this.handleFetchSecurityQuotes(e.detail.apiKey);
          } else {
            this.statusTone = 'ok';
            this.statusMsg = e.detail.apiKey
              ? 'Saved Finnhub API key locally.'
              : 'Removed saved Finnhub API key.';
          }
        }}
      ></te-finnhub-settings-dialog>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-prices-view': TePricesView;
  }
}
