// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Exact-`Rational` Amortization Schedule & Extra-Principal Payoff Calculator Panel
 * (`<te-loan-amortization-panel>`), embedded inside `<te-loan-dialog>`.
 */

import {
  ZERO_RATIONAL,
  currencySpecForCommodity,
  formatDecimal,
  formatMoney,
  generateAmortizationSchedule,
  parseAmountExpression,
  smallestFractionForCommodity,
  subRational,
  type IsoDate,
  type LedgerState,
  type Rational,
  type ScheduleFrequency,
} from '@twinentry/core';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { teModalFormCss } from './styles/modal-form.css.js';

/** Interactive loan amortization schedule and extra-principal payoff preview panel (`<te-loan-amortization-panel>`). */
@customElement('te-loan-amortization-panel')
export class TeLoanAmortizationPanel extends LitElement {
  static styles = [
    teTokensCss,
    teModalFormCss,
    css`
      :host {
        display: block;
      }

      .kpi-strip {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(135px, 1fr));
        gap: 8px;
      }

      .kpi-tile {
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-sm);
        padding: 8px 10px;
        background: var(--_te-bg-surface);
      }

      .kpi-lbl {
        font-size: 10px;
        font-weight: 600;
        text-transform: uppercase;
        color: var(--_te-text-muted);
      }

      .kpi-val {
        margin-top: 3px;
        font-size: 14px;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
      }

      .savings-banner {
        padding: 8px 10px;
        border-radius: var(--_te-radius-sm);
        background: color-mix(in srgb, var(--_te-positive) 12%, transparent);
        border: 1px solid color-mix(in srgb, var(--_te-positive) 40%, transparent);
        font-size: 12px;
        display: flex;
        flex-wrap: wrap;
        gap: 12px;
        align-items: center;
      }

      .amort-wrap {
        max-block-size: min(340px, 50vh);
        overflow: auto;
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-sm);
      }

      table.amort-table {
        width: 100%;
        border-collapse: separate;
        border-spacing: 0;
        font-size: 12px;
      }

      table.amort-table thead th {
        position: sticky;
        inset-block-start: 0;
        z-index: 1;
        padding: 6px 10px;
        background: var(--_te-bg-subtle);
        border-bottom: 1px solid var(--_te-border-strong);
        color: var(--_te-text-muted);
        font-weight: 600;
        text-align: left;
        white-space: nowrap;
      }

      table.amort-table thead th.te-num,
      table.amort-table tbody td.te-num {
        text-align: right;
      }

      table.amort-table tbody td {
        padding: 5px 10px;
        border-bottom: 1px solid var(--_te-border);
        white-space: nowrap;
      }

      table.amort-table tbody tr:last-child td {
        border-bottom: none;
      }

      .hint-note {
        font-size: 11px;
        color: var(--_te-text-muted);
        line-height: 1.4;
      }

      .hint-note-center {
        align-self: center;
      }
    `,
  ];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ type: String })
  public currencyId = 'USD';

  @property({ type: String })
  public principalInput = '';

  @property({ type: String })
  public rateInput = '';

  @property({ attribute: false })
  public rateHistory: Readonly<Record<IsoDate, Rational>> = {};

  @property({ attribute: false })
  public periodicPayment: Rational = ZERO_RATIONAL;

  @property({ attribute: false })
  public finalPayment?: Rational;

  @property({ attribute: false })
  public escrowPerPeriod: Rational = ZERO_RATIONAL;

  @property({ type: String })
  public startDate: IsoDate = '';

  @property({ type: String })
  public frequency: ScheduleFrequency = 'monthly';

  @property({ type: Number })
  public termMonths = 360;

  @property({ type: String })
  public whatIfExtraPrincipalInput = '';

  protected render() {
    if (!this.ledgerState) return nothing;

    const ccySpec = currencySpecForCommodity(this.ledgerState, this.currencyId);
    const sf = smallestFractionForCommodity(this.ledgerState, this.currencyId);
    const principal = parseAmountExpression(this.principalInput) ?? ZERO_RATIONAL;
    const rate = parseAmountExpression(this.rateInput) ?? ZERO_RATIONAL;
    const extra = parseAmountExpression(this.whatIfExtraPrincipalInput) ?? ZERO_RATIONAL;
    const history = Object.keys(this.rateHistory).length > 0 ? this.rateHistory : undefined;

    const baseline = generateAmortizationSchedule({
      startingPrincipal: principal,
      annualRatePercent: rate,
      interestRateHistory: history,
      periodicPayment: this.periodicPayment,
      finalPayment: this.finalPayment && this.finalPayment.num > 0n ? this.finalPayment : undefined,
      startDate: this.startDate,
      frequency: this.frequency,
      smallestFraction: sf,
      termMonths: this.termMonths,
      escrowPerPeriod: this.escrowPerPeriod,
    });

    const active =
      extra.num > 0n
        ? generateAmortizationSchedule({
            startingPrincipal: principal,
            annualRatePercent: rate,
            interestRateHistory: history,
            periodicPayment: this.periodicPayment,
            finalPayment:
              this.finalPayment && this.finalPayment.num > 0n ? this.finalPayment : undefined,
            startDate: this.startDate,
            frequency: this.frequency,
            smallestFraction: sf,
            termMonths: this.termMonths,
            escrowPerPeriod: this.escrowPerPeriod,
            extraPrincipalPerPeriod: extra,
          })
        : baseline;

    const interestSaved = subRational(baseline.totalInterest, active.totalInterest);
    const paymentsSaved = Math.max(0, baseline.paymentCount - active.paymentCount);

    return html`
      <div class="dlg-form">
        <div class="grid-3">
          <div class="field">
            <label class="field-label" for="loan-amort-principal"> Starting Principal </label>
            <input
              id="loan-amort-principal"
              class="te-input te-num"
              data-testid="loan-amort-principal-input"
              .value=${this.principalInput}
              @input=${(e: Event) => {
                this.dispatchEvent(
                  new CustomEvent('principal-input-change', {
                    detail: (e.currentTarget as HTMLInputElement).value,
                    bubbles: true,
                    composed: true,
                  }),
                );
              }}
            />
          </div>
          <div class="field">
            <label class="field-label" for="loan-extra-principal">
              What-If Extra Principal / Payment
            </label>
            <input
              id="loan-extra-principal"
              class="te-input te-num"
              data-testid="loan-whatif-extra-input"
              placeholder="0.00"
              .value=${this.whatIfExtraPrincipalInput}
              @input=${(e: Event) => {
                this.dispatchEvent(
                  new CustomEvent('extra-input-change', {
                    detail: (e.currentTarget as HTMLInputElement).value,
                    bubbles: true,
                    composed: true,
                  }),
                );
              }}
            />
          </div>
          <div class="hint-note hint-note-center">
            Simulates adding extra principal to every future payment using exact
            <code>Rational</code> math. Does not modify your loan schedule.
          </div>
        </div>

        <div class="kpi-strip">
          <div class="kpi-tile">
            <div class="kpi-lbl">Payoff Date</div>
            <div class="kpi-val">${active.payoffDate ?? '—'}</div>
          </div>
          <div class="kpi-tile">
            <div class="kpi-lbl">Payments</div>
            <div class="kpi-val">${active.paymentCount}</div>
          </div>
          <div class="kpi-tile">
            <div class="kpi-lbl">Total Interest</div>
            <div class="kpi-val">${formatMoney(active.totalInterest, ccySpec, sf)}</div>
          </div>
          <div class="kpi-tile">
            <div class="kpi-lbl">Total Paid</div>
            <div class="kpi-val">${formatMoney(active.totalPaid, ccySpec, sf)}</div>
          </div>
        </div>

        ${
          extra.num > 0n && (interestSaved.num > 0n || paymentsSaved > 0)
            ? html`
                <div class="savings-banner" data-testid="loan-payoff-savings">
                  <span>
                    Interest Saved:
                    <strong class="te-num">${formatMoney(interestSaved, ccySpec, sf)}</strong>
                  </span>
                  <span>
                    Payments Saved:
                    <strong class="te-num">${paymentsSaved}</strong>
                  </span>
                </div>
              `
            : nothing
        }

        <div class="amort-wrap">
          <table class="amort-table">
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">Date</th>
                <th scope="col" class="te-num">Rate</th>
                <th scope="col" class="te-num">Payment</th>
                <th scope="col" class="te-num">Principal</th>
                <th scope="col" class="te-num">Interest</th>
                ${
                  this.escrowPerPeriod.num > 0n
                    ? html`<th scope="col" class="te-num">Escrow</th>`
                    : nothing
                }
                <th scope="col" class="te-num">Balance</th>
              </tr>
            </thead>
            <tbody>
              ${active.rows.map(
                (row) => html`
                  <tr>
                    <td class="te-num">${row.paymentNumber}</td>
                    <td class="te-num">${row.date}</td>
                    <td class="te-num">
                      ${formatDecimal(row.annualRatePercent, 3).replace(/(\.\d{2})0+$/, '$1')}%
                    </td>
                    <td class="te-num">${formatMoney(row.payment, ccySpec, sf)}</td>
                    <td class="te-num">${formatMoney(row.principal, ccySpec, sf)}</td>
                    <td class="te-num">${formatMoney(row.interest, ccySpec, sf)}</td>
                    ${
                      this.escrowPerPeriod.num > 0n
                        ? html`<td class="te-num">${formatMoney(row.escrow, ccySpec, sf)}</td>`
                        : nothing
                    }
                    <td class="te-num">${formatMoney(row.endingBalance, ccySpec, sf)}</td>
                  </tr>
                `,
              )}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-loan-amortization-panel': TeLoanAmortizationPanel;
  }
}
