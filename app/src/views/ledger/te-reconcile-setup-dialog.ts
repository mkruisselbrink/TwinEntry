// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * KMyMoney-style Statement Reconciliation Setup Modal (`<te-reconcile-setup-dialog>`).
 *
 * Prompts for Statement Date and Ending Balance (showing last reconciled date & starting
 * balance) plus optional cleared Bank Interest and Bank Charges entries posted on the
 * statement date before returning to the register to check off transactions.
 */

import {
  STANDARD_ACCOUNT_IDS,
  ZERO_RATIONAL,
  absRational,
  addDaysIso,
  addRational,
  buildAccountHierarchyRows,
  computeAccountBalances,
  currencySpecForCommodity,
  decimalsForSmallestFraction,
  findPayeeByName,
  formatDecimal,
  formatMoney,
  isValidIsoDate,
  negRational,
  parseAmountExpression,
  quantizeRational,
  smallestFractionForCommodity,
  subRational,
  type Account,
  type IsoDate,
  type LedgerState,
  type Rational,
} from '@twinentry/core';
import '@twinentry/ui';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { emitLedgerCommand } from '../../state/command-event.js';
import { teModalFormCss } from '../../styles/modal-form.css.js';

export interface ReconcileSetupConfirmedDetail {
  readonly statementDate: IsoDate;
  readonly endingBalance: Rational;
}

@customElement('te-reconcile-setup-dialog')
export class TeReconcileSetupDialog extends LitElement {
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
    `,
  ];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ attribute: false })
  public account!: Account;

  @property({ type: String })
  public referenceDate: IsoDate = '';

  @state()
  private open = false;

  @state()
  private statementDate: IsoDate = '';

  @state()
  private endingBalanceInput = '';

  @state()
  private endingTouchedByUser = false;

  @state()
  private interestAmountInput = '';

  @state()
  private interestCategoryId = '';

  @state()
  private chargeAmountInput = '';

  @state()
  private chargeCategoryId = '';

  @state()
  private formError = '';

  private resolveDefaultInterestCategoryId(): string {
    const accounts = Object.values(this.ledgerState?.accounts ?? {});
    return (
      accounts.find(
        (a) => a.type === 'income' && !a.closed && /interest|dividend/i.test(a.name)
      )?.id ??
      accounts.find((a) => a.type === 'income' && !a.closed)?.id ??
      STANDARD_ACCOUNT_IDS.income
    );
  }

  private resolveDefaultChargeCategoryId(): string {
    const accounts = Object.values(this.ledgerState?.accounts ?? {});
    return (
      accounts.find(
        (a) =>
          a.type === 'expense' &&
          !a.closed &&
          /bank|fee|charge|service|interest/i.test(a.name)
      )?.id ??
      accounts.find((a) => a.type === 'expense' && !a.closed)?.id ??
      STANDARD_ACCOUNT_IDS.expense
    );
  }

  private formatAccountDecimal(amount: Rational): string {
    const sf = smallestFractionForCommodity(this.ledgerState, this.account.currencyId);
    const decimals = decimalsForSmallestFraction(sf);
    return formatDecimal(amount, decimals, { groupThousands: false });
  }

  private prefillEndingForDate(date: IsoDate): void {
    if (!isValidIsoDate(date) || !this.ledgerState || !this.account) return;
    const snap = computeAccountBalances(this.ledgerState, date);
    const cleared = snap.byAccount[this.account.id]?.nativeCleared ?? ZERO_RATIONAL;
    this.endingBalanceInput = this.formatAccountDecimal(cleared);
  }

  public openSetup(existing?: ReconcileSetupConfirmedDetail): void {
    if (!this.ledgerState || !this.account) return;

    let initDate = existing?.statementDate || this.referenceDate;
    if (
      !existing &&
      this.account.lastReconciledDate &&
      initDate <= this.account.lastReconciledDate
    ) {
      initDate = addDaysIso(this.account.lastReconciledDate, 1);
    }
    this.statementDate = initDate;
    if (existing) {
      this.endingBalanceInput = this.formatAccountDecimal(existing.endingBalance);
      this.endingTouchedByUser = true;
    } else {
      this.endingTouchedByUser = false;
      this.prefillEndingForDate(initDate);
    }

    this.interestAmountInput = '';
    this.interestCategoryId = this.resolveDefaultInterestCategoryId();
    this.chargeAmountInput = '';
    this.chargeCategoryId = this.resolveDefaultChargeCategoryId();
    this.formError = '';
    this.open = true;

    queueMicrotask(() => {
      void this.updateComplete.then(() => {
        const input = this.renderRoot.querySelector<HTMLInputElement>(
          '[data-testid="reconcile-ending-input"]'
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

  private handleDateKeyDown(ev: KeyboardEvent): void {
    if (!isValidIsoDate(this.statementDate)) return;
    let nextDate = '';
    if (ev.key === '+' || ev.key === '=') {
      ev.preventDefault();
      nextDate = addDaysIso(this.statementDate, 1);
    } else if (ev.key === '-') {
      ev.preventDefault();
      nextDate = addDaysIso(this.statementDate, -1);
    } else if (ev.key === 't' || ev.key === 'T') {
      ev.preventDefault();
      nextDate = this.referenceDate;
    }
    if (nextDate) {
      this.statementDate = nextDate;
      if (!this.endingTouchedByUser) {
        this.prefillEndingForDate(nextDate);
      }
    }
  }

  private handleSubmit(ev: Event): void {
    ev.preventDefault();
    this.formError = '';

    if (!isValidIsoDate(this.statementDate)) {
      this.formError = 'Enter a valid YYYY-MM-DD statement date.';
      return;
    }
    if (
      this.account.lastReconciledDate &&
      this.statementDate <= this.account.lastReconciledDate
    ) {
      this.formError = `Statement date must be after Last Reconciled (${this.account.lastReconciledDate}). Open History… to delete the latest reconciliation if you need to redo it.`;
      return;
    }

    const parsedEnding = parseAmountExpression(this.endingBalanceInput);
    if (!parsedEnding) {
      this.formError = 'Enter the statement ending balance.';
      return;
    }

    const rawInterest = this.interestAmountInput.trim();
    const parsedInterest = rawInterest ? parseAmountExpression(rawInterest) : null;
    if (rawInterest && (!parsedInterest || parsedInterest.num < 0n)) {
      this.formError = 'Enter a non-negative interest amount (or leave blank).';
      return;
    }

    const rawCharge = this.chargeAmountInput.trim();
    const parsedCharge = rawCharge ? parseAmountExpression(rawCharge) : null;
    if (rawCharge && (!parsedCharge || parsedCharge.num < 0n)) {
      this.formError = 'Enter a non-negative bank charge amount (or leave blank).';
      return;
    }

    const ccy = this.account.currencyId;
    const sf = smallestFractionForCommodity(this.ledgerState, ccy);
    const qEnding = quantizeRational(parsedEnding, sf);
    const qInterest =
      parsedInterest && parsedInterest.num > 0n
        ? quantizeRational(absRational(parsedInterest), sf)
        : ZERO_RATIONAL;
    const qCharge =
      parsedCharge && parsedCharge.num > 0n
        ? quantizeRational(absRational(parsedCharge), sf)
        : ZERO_RATIONAL;

    const instName = this.account.institutionId
      ? (this.ledgerState.institutions[this.account.institutionId]?.name ?? '')
      : '';
    const instPayee = instName ? findPayeeByName(this.ledgerState, instName) : undefined;
    const txKey =
      qInterest.num > 0n && qCharge.num > 0n
        ? `reconcile-adj-${Date.now()}`
        : undefined;

    if (qInterest.num > 0n) {
      const targetIncomeId = this.interestCategoryId || STANDARD_ACCOUNT_IDS.income;
      const out = emitLedgerCommand(
        this,
        {
          type: 'upsert-transaction',
          transaction: {
            postDate: this.statementDate,
            commodity: ccy,
            memo: 'Bank statement interest',
            splits: [
              {
                accountId: this.account.id,
                payeeId: instPayee?.id,
                tagIds: [],
                reconcileState: 'cleared',
                value: qInterest,
                shares: qInterest,
                memo: 'Bank statement interest',
              },
              {
                accountId: targetIncomeId,
                payeeId: instPayee?.id,
                tagIds: [],
                reconcileState: 'not-reconciled',
                value: negRational(qInterest),
                shares: negRational(qInterest),
                memo: 'Bank statement interest',
              },
            ],
          },
        },
        txKey
      );
      if (!out.ok) {
        this.formError = out.error;
        return;
      }
    }

    if (qCharge.num > 0n) {
      const targetExpenseId = this.chargeCategoryId || STANDARD_ACCOUNT_IDS.expense;
      const out = emitLedgerCommand(
        this,
        {
          type: 'upsert-transaction',
          transaction: {
            postDate: this.statementDate,
            commodity: ccy,
            memo: 'Bank statement charge',
            splits: [
              {
                accountId: this.account.id,
                payeeId: instPayee?.id,
                tagIds: [],
                reconcileState: 'cleared',
                value: negRational(qCharge),
                shares: negRational(qCharge),
                memo: 'Bank statement charge',
              },
              {
                accountId: targetExpenseId,
                payeeId: instPayee?.id,
                tagIds: [],
                reconcileState: 'not-reconciled',
                value: qCharge,
                shares: qCharge,
                memo: 'Bank statement charge',
              },
            ],
          },
        },
        txKey
      );
      if (!out.ok) {
        this.formError = out.error;
        return;
      }
    }

    this.closeModal();
    this.dispatchEvent(
      new CustomEvent<ReconcileSetupConfirmedDetail>('reconcile-setup-confirmed', {
        detail: {
          statementDate: this.statementDate,
          endingBalance: qEnding,
        },
        bubbles: true,
        composed: true,
      })
    );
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

    const effectiveDate = isValidIsoDate(this.statementDate)
      ? this.statementDate
      : this.referenceDate;
    const snap = computeAccountBalances(this.ledgerState, effectiveDate);
    const acctBal = snap.byAccount[this.account.id];
    const startingReconciled = acctBal?.nativeReconciled ?? ZERO_RATIONAL;
    const currentCleared = acctBal?.nativeCleared ?? ZERO_RATIONAL;

    const previewInterest = this.interestAmountInput.trim()
      ? (parseAmountExpression(this.interestAmountInput) ?? ZERO_RATIONAL)
      : ZERO_RATIONAL;
    const previewCharge = this.chargeAmountInput.trim()
      ? (parseAmountExpression(this.chargeAmountInput) ?? ZERO_RATIONAL)
      : ZERO_RATIONAL;
    const projectedCleared = subRational(
      addRational(
        currentCleared,
        previewInterest.num > 0n ? quantizeRational(previewInterest, sf) : ZERO_RATIONAL
      ),
      previewCharge.num > 0n ? quantizeRational(previewCharge, sf) : ZERO_RATIONAL
    );

    const parsedEnding = this.endingBalanceInput.trim()
      ? parseAmountExpression(this.endingBalanceInput)
      : null;
    const projectedDiff = parsedEnding
      ? subRational(quantizeRational(parsedEnding, sf), projectedCleared)
      : null;

    const incomeNodes = buildAccountHierarchyRows(this.ledgerState, {
      rootIds: [STANDARD_ACCOUNT_IDS.income],
      includeRootNodes: false,
      includeClosed: false,
    });
    const expenseNodes = buildAccountHierarchyRows(this.ledgerState, {
      rootIds: [STANDARD_ACCOUNT_IDS.expense],
      includeRootNodes: false,
      includeClosed: false,
    });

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
            <span style="display:inline-flex;align-items:center;gap:8px">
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
                    })
                  );
                }}
              >
                History…
              </button>
            </span>
            <span>
              Starting Balance:
              <strong class="te-num">
                ${formatMoney(startingReconciled, ccySpec, sf)}
              </strong>
            </span>
          </div>

          <div class="grid-2">
            <label class="field">
              <span class="field-head">
                <span class="field-label">Statement Date</span>
                <span class="field-hint">+ / − / T</span>
              </span>
              <input
                type="date"
                class="te-input"
                min=${this.account.lastReconciledDate
                  ? addDaysIso(this.account.lastReconciledDate, 1)
                  : ''}
                data-testid="reconcile-statement-date-input"
                .value=${this.statementDate}
                @keydown=${(e: KeyboardEvent) => this.handleDateKeyDown(e)}
                @input=${(e: Event) => {
                  const nextDate = (e.currentTarget as HTMLInputElement).value;
                  this.statementDate = nextDate;
                  if (!this.endingTouchedByUser) {
                    this.prefillEndingForDate(nextDate);
                  }
                }}
              />
            </label>

            <label class="field">
              <span class="field-label">Ending Statement Balance (${ccy})</span>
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

            <div class="grid-2">
              <label class="field">
                <span class="field-label">Bank Interest Earned (${ccy})</span>
                <input
                  type="text"
                  class="te-input te-num"
                  placeholder="0.00"
                  data-testid="reconcile-interest-amount-input"
                  .value=${this.interestAmountInput}
                  @input=${(e: Event) => {
                    this.interestAmountInput = (
                      e.currentTarget as HTMLInputElement
                    ).value;
                    this.formError = '';
                  }}
                />
              </label>

              <label class="field">
                <span class="field-label">Interest Category</span>
                <select
                  class="te-select"
                  data-testid="reconcile-interest-category-select"
                  .value=${this.interestCategoryId}
                  @change=${(e: Event) => {
                    this.interestCategoryId = (
                      e.currentTarget as HTMLSelectElement
                    ).value;
                  }}
                >
                  ${incomeNodes.map(
                    (node) =>
                      html`<option
                        value=${node.account.id}
                        ?selected=${node.account.id === this.interestCategoryId}
                      >
                        ${'\u00A0\u00A0'.repeat(node.depth)}${node.account.name}
                      </option>`
                  )}
                </select>
              </label>
            </div>

            <div class="grid-2">
              <label class="field">
                <span class="field-label">Bank Charges / Service Fee (${ccy})</span>
                <input
                  type="text"
                  class="te-input te-num"
                  placeholder="0.00"
                  data-testid="reconcile-charge-amount-input"
                  .value=${this.chargeAmountInput}
                  @input=${(e: Event) => {
                    this.chargeAmountInput = (
                      e.currentTarget as HTMLInputElement
                    ).value;
                    this.formError = '';
                  }}
                />
              </label>

              <label class="field">
                <span class="field-label">Charges Category</span>
                <select
                  class="te-select"
                  data-testid="reconcile-charge-category-select"
                  .value=${this.chargeCategoryId}
                  @change=${(e: Event) => {
                    this.chargeCategoryId = (
                      e.currentTarget as HTMLSelectElement
                    ).value;
                  }}
                >
                  ${expenseNodes.map(
                    (node) =>
                      html`<option
                        value=${node.account.id}
                        ?selected=${node.account.id === this.chargeCategoryId}
                      >
                        ${'\u00A0\u00A0'.repeat(node.depth)}${node.account.name}
                      </option>`
                  )}
                </select>
              </label>
            </div>
          </fieldset>

          <div class="checks-row" style="justify-content:space-between">
            <span>
              Cleared as of ${effectiveDate}:
              <strong class="te-num">${formatMoney(projectedCleared, ccySpec, sf)}</strong>
            </span>
            ${projectedDiff !== null
              ? html`<span
                  class="te-badge ${projectedDiff.num === 0n
                    ? 'te-badge-ok'
                    : 'te-badge-warn'}"
                >
                  To Clear in Register: ${formatMoney(projectedDiff, ccySpec, sf)}
                </span>`
              : nothing}
          </div>

          ${this.formError
            ? html`<div class="error-msg" role="alert">${this.formError}</div>`
            : nothing}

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
