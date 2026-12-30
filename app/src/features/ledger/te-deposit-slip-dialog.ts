// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Multi-item Batch Deposit Slip Modal (`<te-deposit-slip-dialog>`) built on
 * `TeDialogBase`, `@twinentry/ui` pickers (`<te-date-input>`, `<te-payee-input>`,
 * `<te-account-picker>`), and `@twinentry/core`'s `buildDepositSlipCommands`.
 */

import {
  ZERO_RATIONAL,
  buildDepositSlipCommands,
  currencySpecForCommodity,
  formatMoney,
  isDepositEligibleAccountType,
  isValidIsoDate,
  parseAmountExpression,
  quantizeRational,
  smallestFractionForCommodity,
  suggestTransactionMemos,
  sumRationals,
  todayIsoDate,
  type Account,
  type DepositSlipLineInput,
  type IsoDate,
  type LedgerCommandInput,
  type LedgerState,
  type Rational,
} from '@twinentry/core';
import '@twinentry/ui/define/te-account-picker';
import '@twinentry/ui/define/te-date-input';
import '@twinentry/ui/define/te-memo-input';
import '@twinentry/ui/define/te-modal';
import '@twinentry/ui/define/te-payee-input';
import {
  TeDialogBase,
  buildAccountPickerOptions,
  buildMemoSuggestionOptions,
  buildPayeePickerOptions,
  teTokensCss,
} from '@twinentry/ui';
import { html, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { repeat } from 'lit/directives/repeat.js';
import { teModalFormCss } from '../../shared/styles/modal-form.css.js';
import { emitLedgerCommand } from '../../state/command-event.js';
import { teDepositSlipDialogCss } from './te-deposit-slip-dialog.css.js';

interface DepositSlipDraftLine {
  readonly key: string;
  readonly payeeId?: string;
  readonly payeeName: string;
  readonly number: string;
  readonly categoryId: string;
  readonly memo: string;
  readonly amountInput: string;
}

/**
 * Batch deposit slip modal (`<te-deposit-slip-dialog>`) for recording multiple
 * checks or cash items into a single balanced `action: 'deposit'` transaction.
 *
 * @fires transaction-created - Emitted with `{ postDate }` after committing a deposit slip.
 * @fires ledger-feedback - Emitted with `{ message, tone }` after committing a deposit slip.
 */
@customElement('te-deposit-slip-dialog')
export class TeDepositSlipDialog extends TeDialogBase {
  static styles = [teTokensCss, teModalFormCss, teDepositSlipDialogCss];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ attribute: false })
  public account!: Account;

  @property({ type: String })
  public referenceDate: IsoDate = '';

  @property({ type: String })
  public defaultDate: IsoDate = '';

  @state()
  private postDate: IsoDate = '';

  @state()
  private slipNumber = '';

  @state()
  private slipMemo = '';

  @state()
  private lines: readonly DepositSlipDraftLine[] = [];

  private lineSeq = 0;

  protected override willUpdate(changed: PropertyValues): void {
    if (changed.has('account') && this.open) {
      this.closeModal();
    }
  }

  private createEmptyLine(): DepositSlipDraftLine {
    return {
      key: `dep-line-${++this.lineSeq}`,
      payeeName: '',
      number: '',
      categoryId: '',
      memo: '',
      amountInput: '',
    };
  }

  /** Opens the batch deposit slip modal for the active deposit-eligible account. */
  public openNew(initialDate?: IsoDate): void {
    if (!this.ledgerState || !this.account || !isDepositEligibleAccountType(this.account.type)) {
      return;
    }
    this.postDate = initialDate || this.defaultDate || this.referenceDate || todayIsoDate();
    this.slipNumber = '';
    this.slipMemo = '';
    this.lines = [this.createEmptyLine()];
    this.openWithFocus('[data-testid="deposit-slip-date-input"]');
  }

  private updateLine(index: number, patch: Partial<DepositSlipDraftLine>): void {
    const next = [...this.lines];
    next[index] = { ...next[index], ...patch };
    this.lines = next;
    this.formError = '';
  }

  private addLine(): void {
    this.lines = [...this.lines, this.createEmptyLine()];
    this.formError = '';
  }

  private removeLine(index: number): void {
    if (this.lines.length <= 1) return;
    this.lines = this.lines.filter((_, i) => i !== index);
    this.formError = '';
  }

  private computeLiveTotal(smallestFraction: number): Rational {
    const validAmounts: Rational[] = [];
    for (const line of this.lines) {
      const raw = line.amountInput.trim();
      if (!raw) continue;
      const parsed = parseAmountExpression(raw);
      if (parsed && parsed.num > 0n) {
        validAmounts.push(quantizeRational(parsed, smallestFraction));
      }
    }
    return validAmounts.length > 0 ? sumRationals(validAmounts) : ZERO_RATIONAL;
  }

  private handleSubmit(ev: Event): void {
    ev.preventDefault();
    this.formError = '';

    if (!isValidIsoDate(this.postDate)) {
      this.formError = 'Enter a valid YYYY-MM-DD deposit date.';
      return;
    }
    if (this.lines.length === 0) {
      this.formError = 'Deposit slip must include at least one deposit item.';
      return;
    }

    const lineInputs: DepositSlipLineInput[] = [];
    for (let i = 0; i < this.lines.length; i++) {
      const line = this.lines[i];
      const lineLabel = `Line ${i + 1}`;
      if (!line.categoryId) {
        this.formError = `${lineLabel}: select a category or transfer account.`;
        return;
      }
      const rawAmt = line.amountInput.trim();
      const parsedAmt = rawAmt ? parseAmountExpression(rawAmt) : null;
      if (!parsedAmt || parsedAmt.num <= 0n) {
        this.formError = `${lineLabel}: enter a deposit amount greater than zero.`;
        return;
      }
      const trimmedPayee = line.payeeName.trim();
      lineInputs.push({
        payeeId: line.payeeId || undefined,
        newPayeeName: !line.payeeId && trimmedPayee ? trimmedPayee : undefined,
        number: line.number.trim() || undefined,
        categoryId: line.categoryId,
        memo: line.memo.trim() || undefined,
        amount: parsedAmt,
      });
    }

    let commands: readonly LedgerCommandInput[];
    try {
      commands = buildDepositSlipCommands(this.ledgerState, {
        depositAccountId: this.account.id,
        postDate: this.postDate,
        slipNumber: this.slipNumber.trim() || undefined,
        memo: this.slipMemo.trim() || undefined,
        lines: lineInputs,
      });
    } catch (err) {
      this.formError = err instanceof Error ? err.message : String(err);
      return;
    }

    const cmd: LedgerCommandInput =
      commands.length === 1
        ? commands[0]
        : {
            type: 'batch',
            label: `Deposit slip (${lineInputs.length} items)`,
            commands,
          };

    const outcome = emitLedgerCommand(this, cmd);
    if (!outcome.ok) {
      this.formError = outcome.error;
      return;
    }

    const committedDate = this.postDate;
    this.closeModal();
    this.dispatchEvent(
      new CustomEvent<{ postDate: IsoDate }>('transaction-created', {
        detail: { postDate: committedDate },
        bubbles: true,
        composed: true,
      }),
    );
    this.dispatchEvent(
      new CustomEvent<{ message: string; tone: 'info' | 'error' }>('ledger-feedback', {
        detail: {
          message: `Recorded deposit slip (${lineInputs.length} ${
            lineInputs.length === 1 ? 'item' : 'items'
          }) (Undo available)`,
          tone: 'info',
        },
        bubbles: true,
        composed: true,
      }),
    );
  }

  protected override render() {
    if (!this.ledgerState || !this.account) return nothing;
    if (!this.open) {
      return html`<te-modal
        .open=${false}
        modalTitle="Deposit Slip"
        maxWidth="840px"
        dialogTestId="deposit-slip-modal"
      ></te-modal>`;
    }

    const ccy = this.account.currencyId;
    const ccySpec = currencySpecForCommodity(this.ledgerState, ccy);
    const sf = smallestFractionForCommodity(this.ledgerState, ccy);
    const liveTotal = this.computeLiveTotal(sf);
    const eligibleCounterAccounts = Object.values(this.ledgerState.accounts).filter(
      (a) => a.type !== 'investment' && a.type !== 'stock',
    );
    const payeeOptions = buildPayeePickerOptions(this.ledgerState);

    return this.renderModalFrame({
      title: `Deposit Slip — ${this.account.name} (${ccy})`,
      maxWidth: '840px',
      dialogTestId: 'deposit-slip-modal',
      body: html`
        <form
          class="dlg-form"
          @submit=${(e: Event) => this.handleSubmit(e)}
          @memo-submit=${(e: Event) => {
            e.stopPropagation();
            (e.currentTarget as HTMLFormElement).requestSubmit();
          }}
        >
          <div class="grid-3">
            <div class="field">
              <span class="field-head">
                <span class="field-label">Deposit Date</span>
                <span class="field-hint">+ / − / T</span>
              </span>
              <te-date-input
                ariaLabel="Deposit date"
                testId="deposit-slip-date-input"
                .value=${this.postDate}
                .referenceDate=${this.referenceDate}
                .required=${true}
                @date-change=${(e: CustomEvent<{ date: IsoDate }>) => {
                  this.postDate = e.detail.date;
                  this.formError = '';
                }}
              ></te-date-input>
            </div>

            <label class="field">
              <span class="field-label">Slip # (Optional)</span>
              <input
                type="text"
                class="te-input"
                placeholder="e.g. DEP-104"
                aria-label="Deposit slip number"
                data-testid="deposit-slip-number-input"
                .value=${this.slipNumber}
                @input=${(e: Event) => {
                  this.slipNumber = (e.currentTarget as HTMLInputElement).value;
                }}
              />
            </label>

            <label class="field">
              <span class="field-label">Slip Memo (Optional)</span>
              <input
                type="text"
                class="te-input"
                placeholder="Batch deposit note…"
                aria-label="Deposit slip memo"
                data-testid="deposit-slip-memo-input"
                .value=${this.slipMemo}
                @input=${(e: Event) => {
                  this.slipMemo = (e.currentTarget as HTMLInputElement).value;
                }}
              />
            </label>
          </div>

          <div class="lines-box">
            <div class="lines-head">
              <span class="lines-title">Deposit Items (${this.lines.length})</span>
              <button
                type="button"
                class="te-btn te-btn-sm"
                data-testid="deposit-add-line-btn"
                @click=${() => this.addLine()}
              >
                + Add Line
              </button>
            </div>

            <div class="lines-col-headers" aria-hidden="true">
              <span>Payer</span>
              <span>Check #</span>
              <span>Category / Transfer</span>
              <span>Item Memo</span>
              <span class="num-hdr">Amount (${ccy})</span>
              <span></span>
            </div>

            ${repeat(
              this.lines,
              (line) => line.key,
              (line, idx) => html`
                <div class="deposit-line-row">
                  <te-payee-input
                    .options=${payeeOptions}
                    .value=${line.payeeName}
                    placeholder="Payer name…"
                    ariaLabel="Line ${idx + 1} payer"
                    inputTestId="deposit-line-payee-${idx}"
                    @payee-input=${(e: CustomEvent<{ name: string; payeeId?: string }>) =>
                      this.updateLine(idx, {
                        payeeName: e.detail.name,
                        payeeId: e.detail.payeeId,
                      })}
                    @payee-pick=${(e: CustomEvent<{ name: string; payeeId: string }>) =>
                      this.updateLine(idx, {
                        payeeName: e.detail.name,
                        payeeId: e.detail.payeeId || undefined,
                      })}
                  ></te-payee-input>

                  <input
                    type="text"
                    class="te-input"
                    placeholder="Check #"
                    aria-label="Line ${idx + 1} check number"
                    data-testid="deposit-line-check-${idx}"
                    .value=${line.number}
                    @input=${(e: Event) =>
                      this.updateLine(idx, { number: (e.currentTarget as HTMLInputElement).value })}
                  />

                  <te-account-picker
                    .options=${buildAccountPickerOptions(this.ledgerState, {
                      mode: 'categories-and-transfers',
                      excludeAccountId: this.account.id,
                      selectedAccountId: line.categoryId,
                      primaryCurrencyId: ccy,
                      accounts: eligibleCounterAccounts,
                    })}
                    .value=${line.categoryId}
                    placeholder="Category or account…"
                    ariaLabel="Line ${idx + 1} category"
                    inputTestId="deposit-line-category-${idx}"
                    @account-pick=${(e: CustomEvent<{ value: string }>) =>
                      this.updateLine(idx, { categoryId: e.detail.value })}
                  ></te-account-picker>

                  <te-memo-input
                    placeholder="Item memo"
                    ariaLabel="Line ${idx + 1} memo"
                    inputTestId="deposit-line-memo-${idx}"
                    .value=${line.memo}
                    .suggestions=${buildMemoSuggestionOptions(
                      suggestTransactionMemos(this.ledgerState, {
                        payeeId: line.payeeId,
                        categoryOrAccountId: line.categoryId || undefined,
                      }),
                    )}
                    @memo-input=${(e: CustomEvent<{ value: string }>) => {
                      e.stopPropagation();
                      this.updateLine(idx, { memo: e.detail.value });
                    }}
                  ></te-memo-input>

                  <input
                    type="text"
                    class="te-input te-num"
                    placeholder="0.00"
                    aria-label="Line ${idx + 1} amount"
                    data-testid="deposit-line-amount-${idx}"
                    .value=${line.amountInput}
                    @input=${(e: Event) =>
                      this.updateLine(idx, {
                        amountInput: (e.currentTarget as HTMLInputElement).value,
                      })}
                  />

                  <button
                    type="button"
                    class="te-btn te-btn-sm remove-line-btn"
                    data-testid="deposit-line-remove-${idx}"
                    aria-label="Remove line ${idx + 1}"
                    ?disabled=${this.lines.length <= 1}
                    @click=${() => this.removeLine(idx)}
                  >
                    ×
                  </button>
                </div>
              `,
            )}
          </div>

          <div class="deposit-summary">
            <span>
              Depositing into <strong>${this.account.name}</strong> (${this.lines.length}
              ${this.lines.length === 1 ? 'item' : 'items'})
            </span>
            <span>
              Total Deposit:
              <strong class="te-num deposit-total-val" data-testid="deposit-slip-total">
                ${formatMoney(liveTotal, ccySpec, sf)}
              </strong>
            </span>
          </div>

          ${this.renderFormError()}

          <div class="modal-footer">
            <div></div>
            <div class="footer-group">
              <button
                type="button"
                class="te-btn"
                data-testid="deposit-slip-cancel-btn"
                @click=${() => this.closeModal()}
              >
                Cancel
              </button>
              <button
                type="submit"
                class="te-btn te-btn-primary"
                data-testid="deposit-slip-commit-btn"
              >
                Commit Deposit Slip
              </button>
            </div>
          </div>
        </form>
      `,
    });
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-deposit-slip-dialog': TeDepositSlipDialog;
  }
}
