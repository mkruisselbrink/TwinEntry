// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Commodity Prices & Foreign Exchange Rate Table (`<te-prices-view>`).
 *
 * Strictly offline by default: supports manual fraction/decimal entry, CSV historical
 * price import, implied-rate extraction from ledger splits, and an explicit opt-in
 * client-side ECB foreign-exchange fetch that sends only currency symbols.
 */

import {
  absRational,
  divRational,
  formatDecimal,
  formatRational,
  isValidIsoDate,
  parseRational,
  tryParseRational,
  type IsoDate,
  type LedgerCommand,
  type LedgerState,
} from '@twinentry/core';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';

@customElement('te-prices-view')
export class TePricesView extends LitElement {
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
  public referenceDate: IsoDate = '2026-04-15';

  @state()
  private fromId = 'EUR';

  @state()
  private toId = 'USD';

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

  protected willUpdate(): void {
    if (!this.priceDate) this.priceDate = this.referenceDate;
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

  private handleAddPrice(ev: Event): void {
    ev.preventDefault();
    const rate = tryParseRational(this.rateInput);
    if (!rate || rate.num <= 0n || !isValidIsoDate(this.priceDate)) return;
    if (this.fromId === this.toId) return;

    this.emitCommand({
      type: 'upsert-price',
      price: {
        fromId: this.fromId,
        toId: this.toId,
        date: this.priceDate,
        rate,
        source: 'User',
      },
    });
    this.rateInput = '';
    this.statusMsg = `Saved ${this.fromId} → ${this.toId} rate for ${this.priceDate}.`;
  }

  private handleImportCsv(): void {
    const lines = this.csvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.toLowerCase().startsWith('date'));

    let imported = 0;
    const bySymbol = new Map<string, string>();
    for (const c of Object.values(this.ledgerState.currencies)) {
      bySymbol.set(c.id.toUpperCase(), c.id);
    }
    for (const sec of Object.values(this.ledgerState.securities)) {
      bySymbol.set(sec.symbol.toUpperCase(), sec.id);
      bySymbol.set(sec.id.toUpperCase(), sec.id);
    }

    for (const line of lines) {
      const [dateStr, symStr, rateStr, toStr] = line.split(/[,\t;]/).map((s) => s.trim());
      if (!dateStr || !symStr || !rateStr || !isValidIsoDate(dateStr)) continue;
      const fromId = bySymbol.get(symStr.toUpperCase()) ?? symStr.toUpperCase();
      const toId = toStr ? toStr.toUpperCase() : this.ledgerState.fileMeta.baseCurrencyId;
      const rate = tryParseRational(rateStr);
      if (!rate || rate.num <= 0n) continue;

      this.emitCommand({
        type: 'upsert-price',
        price: { fromId, toId, date: dateStr, rate, source: 'CSV Import' },
      });
      imported++;
    }
    this.statusMsg = `Imported ${imported} price row(s) from CSV.`;
    this.csvText = '';
    this.csvPanelOpen = false;
  }

  private extractImpliedRatesFromLedger(): void {
    let extracted = 0;
    for (const tx of Object.values(this.ledgerState.transactions)) {
      for (const sp of tx.splits) {
        const acct = this.ledgerState.accounts[sp.accountId];
        if (!acct || acct.currencyId === tx.commodity) continue;
        if (sp.value.num === 0n || sp.shares.num === 0n) continue;
        const rate = divRational(absRational(sp.value), absRational(sp.shares));
        this.emitCommand({
          type: 'upsert-price',
          price: {
            fromId: acct.currencyId,
            toId: tx.commodity,
            date: tx.postDate,
            rate,
            source: 'Implied Ledger',
          },
        });
        extracted++;
      }
    }
    this.statusMsg = `Extracted ${extracted} implied rate(s) from ledger transactions.`;
  }

  private async fetchOptInEcbRates(): Promise<void> {
    const base = this.ledgerState.fileMeta.baseCurrencyId;
    const otherCurrencies = Object.keys(this.ledgerState.currencies).filter(
      (c) => c !== base
    );
    if (otherCurrencies.length === 0) return;

    try {
      const url = `https://api.frankfurter.dev/v1/latest?base=${encodeURIComponent(base)}&symbols=${encodeURIComponent(otherCurrencies.join(','))}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const payload = (await res.json()) as {
        date?: string;
        rates?: Record<string, number>;
      };
      const date =
        payload.date && isValidIsoDate(payload.date) ? payload.date : this.referenceDate;
      let count = 0;
      for (const [ccy, quote] of Object.entries(payload.rates ?? {})) {
        if (typeof quote === 'number' && quote > 0) {
          // quote is 1 base = quote ccy -> store ccy -> base as 1/quote
          const inv = divRational(parseRational('1'), parseRational(quote.toFixed(6)));
          this.emitCommand({
            type: 'upsert-price',
            price: { fromId: ccy, toId: base, date, rate: inv, source: 'ECB (Opt-In)' },
          });
          count++;
        }
      }
      this.statusMsg = `Fetched ${count} public ECB currency rate(s) for ${date}.`;
    } catch (err) {
      this.statusMsg = `ECB fetch unavailable offline (${err instanceof Error ? err.message : String(err)}).`;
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
      b.date !== a.date ? b.date.localeCompare(a.date) : a.fromId.localeCompare(b.fromId)
    );

    return html`
      <div class="wrap" data-doc-region="prices-table">
        <div class="head-row">
          <h1 class="head-title">Commodity Prices & Foreign Exchange Rates</h1>
          <div style="display:flex;gap:8px">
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
              @click=${() => this.extractImpliedRatesFromLedger()}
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
          </div>
        </div>

        ${this.statusMsg
          ? html`<div class="te-badge te-badge-ok" style="align-self:start;padding:4px 10px">
              ${this.statusMsg}
            </div>`
          : nothing}

        ${this.csvPanelOpen
          ? html`
              <section class="card" style="padding:12px 14px">
                <p style="margin:0 0 8px;font-size:12px;color:var(--_te-text-muted)">
                  Paste CSV rows formatted as <code>YYYY-MM-DD,SYMBOL,PRICE[,CURRENCY]</code>:
                </p>
                <textarea
                  class="te-input"
                  rows="4"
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
          : nothing}

        <section class="card">
          <form class="form-bar" @submit=${(e: Event) => this.handleAddPrice(e)}>
            <label class="field-lbl">
              From Commodity / Security
              <select
                class="te-select"
                data-testid="price-from-select"
                .value=${this.fromId}
                @change=${(e: Event) => {
                  this.fromId = (e.currentTarget as HTMLSelectElement).value;
                }}
              >
                ${allCommodities.map(
                  (c) => html`<option value=${c.id}>${c.label}</option>`
                )}
              </select>
            </label>

            <label class="field-lbl">
              To Currency
              <select
                class="te-select"
                .value=${this.toId}
                @change=${(e: Event) => {
                  this.toId = (e.currentTarget as HTMLSelectElement).value;
                }}
              >
                ${Object.values(this.ledgerState.currencies).map(
                  (c) => html`<option value=${c.id}>${c.id} — ${c.name}</option>`
                )}
              </select>
            </label>

            <label class="field-lbl">
              Date
              <input
                type="date"
                class="te-input"
                .value=${this.priceDate}
                @input=${(e: Event) => {
                  this.priceDate = (e.currentTarget as HTMLInputElement).value;
                }}
              />
            </label>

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

            <button
              type="submit"
              class="te-btn te-btn-primary"
              data-testid="price-save-btn"
            >
              + Save Rate
            </button>
          </form>

          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Commodity</th>
                <th>Quote Currency</th>
                <th class="te-num">Decimal Rate</th>
                <th class="te-num">Exact Rational</th>
                <th>Source</th>
                <th class="te-num">Actions</th>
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
                          this.emitCommand({
                            type: 'delete-price',
                            fromId: p.fromId,
                            toId: p.toId,
                            date: p.date,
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
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-prices-view': TePricesView;
  }
}
