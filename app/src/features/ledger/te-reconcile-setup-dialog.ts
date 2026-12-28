// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * KMyMoney-style Statement Reconciliation Setup Modal (`<te-reconcile-setup-dialog>`).
 *
 * Prompts for Statement Date and Ending Balance (showing positive Balance Owed on credit cards
 * and loans) plus optional cleared Statement Interest/Credits and Charges/Fees with an
 * explicit shared Payee input (selecting existing payees or creating a new payee inline).
 */

import {
  ZERO_RATIONAL,
  absRational,
  addDaysIso,
  computeAccountBalances,
  currencySpecForCommodity,
  decimalsForSmallestFraction,
  formatDecimal,
  formatMoney,
  isValidIsoDate,
  parseAmountExpression,
  predictNextStatementDate,
  quantizeRational,
  smallestFractionForCommodity,
  toDisplayAccountBalance,
  type Account,
  type IsoDate,
  type LedgerState,
  type Rational,
} from '@twinentry/core';
import '@twinentry/ui/define/te-account-picker';
import '@twinentry/ui/define/te-date-input';
import '@twinentry/ui/define/te-modal';
import '@twinentry/ui/define/te-payee-input';
import {
  TeDialogBase,
  buildAccountPickerOptions,
  buildPayeePickerOptions,
  teTokensCss,
} from '@twinentry/ui';
import { css, html, nothing, type TemplateResult } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { teModalFormCss } from '../../shared/styles/modal-form.css.js';
import { loadAppSettings } from '../../state/app-settings.js';
import {
  computeReconcileSetupPreview,
  dispatchReconcileAdjustments,
  parseInternalEndingBalanceInput,
  resolveDefaultReconcileAdjustmentPayeeName,
  resolveDefaultReconcileChargeCategoryId,
  resolveDefaultReconcileInterestCategoryId,
} from './reconcile-setup-preview.js';

export interface ReconcileSetupConfirmedDetail {
  readonly statementDate: IsoDate;
  readonly endingBalance: Rational;
  readonly hideReconciled?: boolean;
}

/** Statement reconciliation setup modal (`<te-reconcile-setup-dialog>`) with balance preview and optional interest/fee adjustments. */
@customElement('te-reconcile-setup-dialog')
export class TeReconcileSetupDialog extends TeDialogBase {
  static styles = [
    teTokensCss,
    teModalFormCss,
    css`
      .prev-summary {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 8px 16px;
        padding: 8px 12px;
        border-radius: var(--_te-radius-sm);
        background: var(--_te-bg-subtle);
        border: 1px solid var(--_te-border);
        font-size: 12px;
      }

      fieldset.interest-fieldset {
        margin: 0;
        padding: 10px 12px 12px;
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-md);
        display: flex;
        flex-direction: column;
        gap: 10px;
      }

      fieldset.interest-fieldset > legend {
        padding: 0 6px;
        font-size: 11px;
        font-weight: 700;
        color: var(--_te-text-muted);
      }

      .prev-history {
        display: inline-flex;
        align-items: center;
        gap: 8px;
      }

      .checks-row-spaced {
        justify-content: space-between;
      }
    `,
  ];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ attribute: false })
  public account!: Account;

  @property({ type: String })
  public referenceDate: IsoDate = '';

  @state()
  private statementDate: IsoDate = '';

  @state()
  private endingBalanceInput = '';

  @state()
  private endingTouchedByUser = false;

  @state()
  private adjustmentPayeeName = '';

  @state()
  private interestAmountInput = '';

  @state()
  private interestCategoryId = '';

  @state()
  private chargeAmountInput = '';

  @state()
  private chargeCategoryId = '';

  @state()
  private hideReconciled = true;

  private formatAccountDisplayDecimal(internalAmount: Rational): string {
    const sf = smallestFractionForCommodity(this.ledgerState, this.account.currencyId);
    const decimals = decimalsForSmallestFraction(sf);
    const displayAmt = toDisplayAccountBalance(this.account.type, internalAmount);
    return formatDecimal(displayAmt, decimals, { groupThousands: false });
  }

  private prefillEndingForDate(date: IsoDate): void {
    if (!isValidIsoDate(date) || !this.ledgerState || !this.account) return;
    const snap = computeAccountBalances(this.ledgerState, date);
    const cleared = snap.byAccount[this.account.id]?.nativeCleared ?? ZERO_RATIONAL;
    this.endingBalanceInput = this.formatAccountDisplayDecimal(cleared);
  }

  public openSetup(existing?: ReconcileSetupConfirmedDetail): void {
    if (!this.ledgerState || !this.account) return;

    const initDate =
      existing?.statementDate ||
      predictNextStatementDate(this.ledgerState, this.account.id, this.referenceDate);
    this.statementDate = initDate;
    if (existing) {
      this.endingBalanceInput = this.formatAccountDisplayDecimal(existing.endingBalance);
      this.endingTouchedByUser = true;
      this.hideReconciled = existing.hideReconciled ?? loadAppSettings().defaultHideReconciled;
    } else {
      this.endingTouchedByUser = false;
      this.prefillEndingForDate(initDate);
      this.hideReconciled = loadAppSettings().defaultHideReconciled;
    }

    this.adjustmentPayeeName = resolveDefaultReconcileAdjustmentPayeeName(
      this.ledgerState,
      this.account,
    );
    this.interestAmountInput = '';
    this.interestCategoryId = resolveDefaultReconcileInterestCategoryId(this.ledgerState);
    this.chargeAmountInput = '';
    this.chargeCategoryId = resolveDefaultReconcileChargeCategoryId(this.ledgerState);
    this.formError = '';
    this.open = true;

    queueMicrotask(() => {
      void this.updateComplete.then(() => {
        const input = this.renderRoot.querySelector<HTMLInputElement>(
          '[data-testid="reconcile-ending-input"]',
        );
        input?.focus();
        input?.select();
      });
    });
  }

  public closeModal(): void {
    this.open = false;
    this.formError = '';
  }

  private handleSubmit(ev: Event): void {
    ev.preventDefault();
    this.formError = '';

    if (!isValidIsoDate(this.statementDate)) {
      this.formError = 'Enter a valid YYYY-MM-DD statement date.';
      return;
    }
    if (this.account.lastReconciledDate && this.statementDate <= this.account.lastReconciledDate) {
      this.formError = `Statement date must be after Last Reconciled (${this.account.lastReconciledDate}). Open History… to delete the latest reconciliation if you need to redo it.`;
      return;
    }

    const qEnding = parseInternalEndingBalanceInput(
      this.ledgerState,
      this.account,
      this.endingBalanceInput,
    );
    if (!qEnding) {
      this.formError = 'Enter the statement ending balance.';
      return;
    }

    const rawInterest = this.interestAmountInput.trim();
    const parsedInterest = rawInterest ? parseAmountExpression(rawInterest) : null;
    if (rawInterest && (!parsedInterest || parsedInterest.num < 0n)) {
      this.formError = 'Enter a non-negative interest / credit amount (or leave blank).';
      return;
    }

    const rawCharge = this.chargeAmountInput.trim();
    const parsedCharge = rawCharge ? parseAmountExpression(rawCharge) : null;
    if (rawCharge && (!parsedCharge || parsedCharge.num < 0n)) {
      this.formError = 'Enter a non-negative charge / fee amount (or leave blank).';
      return;
    }

    const sf = smallestFractionForCommodity(this.ledgerState, this.account.currencyId);
    const qInterest =
      parsedInterest && parsedInterest.num > 0n
        ? quantizeRational(absRational(parsedInterest), sf)
        : ZERO_RATIONAL;
    const qCharge =
      parsedCharge && parsedCharge.num > 0n
        ? quantizeRational(absRational(parsedCharge), sf)
        : ZERO_RATIONAL;

    const adjError = dispatchReconcileAdjustments({
      host: this,
      ledgerState: this.ledgerState,
      account: this.account,
      statementDate: this.statementDate,
      payeeNameInput: this.adjustmentPayeeName,
      qInterest,
      interestCategoryId: this.interestCategoryId,
      qCharge,
      chargeCategoryId: this.chargeCategoryId,
    });
    if (adjError) {
      this.formError = adjError;
      return;
    }

    this.closeModal();
    this.dispatchEvent(
      new CustomEvent<ReconcileSetupConfirmedDetail>('reconcile-setup-confirmed', {
        detail: {
          statementDate: this.statementDate,
          endingBalance: qEnding,
          hideReconciled: this.hideReconciled,
        },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private renderAdjustmentRow(
    kind: 'interest' | 'charge',
    ccy: string,
    isLiability: boolean,
  ): TemplateResult {
    const isInt = kind === 'interest';
    const label = isInt
      ? isLiability
        ? `Statement Credit / Rewards (${ccy})`
        : `Bank Interest Earned (${ccy})`
      : isLiability
        ? `Interest / Finance Charge (${ccy})`
        : `Bank Charges / Service Fee (${ccy})`;
    const catLabel = isInt
      ? isLiability
        ? 'Credit / Income Category'
        : 'Interest Category'
      : isLiability
        ? 'Interest / Fee Category'
        : 'Charges Category';
    const amtVal = isInt ? this.interestAmountInput : this.chargeAmountInput;
    const catVal = isInt ? this.interestCategoryId : this.chargeCategoryId;
    return html`
      <div class="grid-2">
        <label class="field">
          <span class="field-label">${label}</span>
          <input
            type="text"
            class="te-input te-num"
            placeholder="0.00"
            data-testid=${isInt ? 'reconcile-interest-amount-input' : 'reconcile-charge-amount-input'}
            .value=${amtVal}
            @input=${(e: Event) => {
              const v = (e.currentTarget as HTMLInputElement).value;
              if (isInt) this.interestAmountInput = v;
              else this.chargeAmountInput = v;
              this.formError = '';
            }}
          />
        </label>
        <div class="field">
          <span class="field-label">${catLabel}</span>
          <te-account-picker
            .options=${buildAccountPickerOptions(this.ledgerState, {
              mode: isInt ? 'income-categories' : 'expense-categories',
              selectedAccountId: catVal,
            })}
            .value=${catVal}
            ariaLabel=${catLabel}
            inputTestId=${isInt ? 'reconcile-interest-category-select' : 'reconcile-charge-category-select'}
            placeholder=${isInt ? 'Type to search income category…' : 'Type to search expense category…'}
            @account-pick=${(e: CustomEvent<{ value: string }>) => {
              if (isInt) this.interestCategoryId = e.detail.value;
              else this.chargeCategoryId = e.detail.value;
            }}
          ></te-account-picker>
        </div>
      </div>
    `;
  }

  protected render() {
    if (!this.ledgerState || !this.account) return nothing;
    if (!this.open) {
      return html`<te-modal
        .open=${false}
        modalTitle="Reconcile Account"
        maxWidth="580px"
        dialogTestId="reconcile-setup-modal"
      ></te-modal>`;
    }

    const ccy = this.account.currencyId;
    const ccySpec = currencySpecForCommodity(this.ledgerState, ccy);
    const sf = smallestFractionForCommodity(this.ledgerState, ccy);
    const preview = computeReconcileSetupPreview({
      ledgerState: this.ledgerState,
      account: this.account,
      statementDate: this.statementDate,
      referenceDate: this.referenceDate,
      endingBalanceInput: this.endingBalanceInput,
      interestAmountInput: this.interestAmountInput,
      chargeAmountInput: this.chargeAmountInput,
    });
    const { isLiability, effectiveDate } = preview;

    return html`
      <te-modal
        .open=${this.open}
        .modalTitle=${`Reconcile Account — ${this.account.name}`}
        maxWidth="580px"
        dialogTestId="reconcile-setup-modal"
        @close-modal=${() => this.closeModal()}
      >
        <form class="dlg-form" @submit=${(e: Event) => this.handleSubmit(e)}>
          <div class="prev-summary">
            <span class="prev-history">
              <span>
                Last Reconciled:
                <strong>${this.account.lastReconciledDate || 'Never'}</strong>
              </span>
              <button
                type="button"
                class="te-btn te-btn-sm"
                data-testid="open-reconciliations-from-setup-btn"
                @click=${() => {
                  this.closeModal();
                  this.dispatchEvent(
                    new CustomEvent('open-reconciliations-history', {
                      bubbles: true,
                      composed: true,
                    }),
                  );
                }}
              >
                History…
              </button>
            </span>
            <span>
              ${isLiability ? 'Starting Balance Owed:' : 'Starting Balance:'}
              <strong class="te-num">
                ${formatMoney(preview.displayStartingReconciled, ccySpec, sf)}
              </strong>
            </span>
          </div>

          <div class="grid-2">
            <div class="field">
              <span class="field-head">
                <span class="field-label">Statement Date</span>
                <span class="field-hint">+ / − / T</span>
              </span>
              <te-date-input
                ariaLabel="Statement date"
                testId="reconcile-statement-date-input"
                .min=${
                  this.account.lastReconciledDate
                    ? addDaysIso(this.account.lastReconciledDate, 1)
                    : ''
                }
                .value=${this.statementDate}
                .referenceDate=${this.referenceDate}
                @date-change=${(e: CustomEvent<{ date: IsoDate }>) => {
                  const nextDate = e.detail.date;
                  this.statementDate = nextDate;
                  if (!this.endingTouchedByUser) {
                    this.prefillEndingForDate(nextDate);
                  }
                }}
              ></te-date-input>
            </div>

            <label class="field">
              <span class="field-head">
                <span class="field-label">
                  ${
                    isLiability
                      ? `Ending Statement Balance Owed (${ccy})`
                      : `Ending Statement Balance (${ccy})`
                  }
                </span>
              </span>
              <input
                type="text"
                class="te-input te-num"
                autofocus
                placeholder="0.00"
                data-testid="reconcile-ending-input"
                .value=${this.endingBalanceInput}
                @input=${(e: Event) => {
                  this.endingTouchedByUser = true;
                  this.endingBalanceInput = (e.currentTarget as HTMLInputElement).value;
                  this.formError = '';
                }}
              />
            </label>
          </div>

          <fieldset class="interest-fieldset">
            <legend>Statement Interest &amp; Charges (Optional — Posted as Cleared)</legend>

            <div class="field">
              <span class="field-head">
                <span class="field-label">Payee (Optional)</span>
                <span class="field-hint">Select existing or type a new payee name</span>
              </span>
              <te-payee-input
                .options=${buildPayeePickerOptions(this.ledgerState)}
                .value=${this.adjustmentPayeeName}
                ariaLabel="Statement adjustment payee"
                inputTestId="reconcile-adjustment-payee-input"
                placeholder="Bank or card issuer name…"
                @payee-input=${(e: CustomEvent<{ name: string }>) => {
                  this.adjustmentPayeeName = e.detail.name;
                }}
                @payee-pick=${(e: CustomEvent<{ name: string }>) => {
                  this.adjustmentPayeeName = e.detail.name;
                }}
              ></te-payee-input>
            </div>

            ${
              isLiability
                ? html`${this.renderAdjustmentRow('charge', ccy, true)}${this.renderAdjustmentRow('interest', ccy, true)}`
                : html`${this.renderAdjustmentRow('interest', ccy, false)}${this.renderAdjustmentRow('charge', ccy, false)}`
            }
          </fieldset>

          <div class="checks-row checks-row-spaced">
            <label>
              <input
                type="checkbox"
                data-testid="reconcile-setup-hide-reconciled"
                .checked=${this.hideReconciled}
                @change=${(e: Event) => {
                  this.hideReconciled = (e.currentTarget as HTMLInputElement).checked;
                }}
              />
              <span>Hide reconciled transactions</span>
            </label>
          </div>

          <div class="checks-row checks-row-spaced">
            <span>
              ${isLiability ? `Cleared Owed as of ${effectiveDate}:` : `Cleared as of ${effectiveDate}:`}
              <strong class="te-num">
                ${formatMoney(preview.displayProjectedCleared, ccySpec, sf)}
              </strong>
            </span>
            ${
              preview.displayProjectedDiff !== null
                ? html`<span
                    class="te-badge ${
                      preview.displayProjectedDiff.num === 0n ? 'te-badge-ok' : 'te-badge-warn'
                    }"
                  >
                    To Clear in Register: ${formatMoney(preview.displayProjectedDiff, ccySpec, sf)}
                  </span>`
                : nothing
            }
          </div>

          ${
            this.formError
              ? html`<div class="error-msg" role="alert">${this.formError}</div>`
              : nothing
          }

          <div class="modal-footer">
            <div></div>
            <div class="footer-group">
              <button
                type="button"
                class="te-btn"
                data-testid="reconcile-setup-cancel-btn"
                @click=${() => this.closeModal()}
              >
                Cancel
              </button>
              <button
                type="submit"
                class="te-btn te-btn-primary"
                data-testid="reconcile-setup-continue-btn"
              >
                Continue to Reconcile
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
    'te-reconcile-setup-dialog': TeReconcileSetupDialog;
  }
}
