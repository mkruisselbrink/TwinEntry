// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Modal Double-Entry Transaction Dialog (`<te-transaction-entry-form>`) with persistent
 * field labels, account-aware flow toggle (`Payment`/`Deposit` or `Charge`/`Payment`) +
 * single `Amount` input, Payee autofill, two-way Multi-Currency FX conversion, inline
 * Split Editor, counter-split-preserving edits (`buildTransactionFromDraft`), `Save & New`
 * batch entry, and explicit `Cancel` (`Esc`) / `Delete` actions.
 */

import {
  ZERO_RATIONAL,
  absRational,
  buildTransactionFromDraft,
  decimalsForSmallestFraction,
  detectReconciledSplitImpact,
  divRational,
  findExchangeRate,
  findPayeeAutofillTemplate,
  findPayeeByName,
  formatCommodityMoney,
  formatDecimal,
  isNegativeRational,
  isPositiveRational,
  isStandardRootAccountId,
  mulRational,
  parseAmountExpression,
  quantizeRational,
  smallestFractionForCommodity,
  type Account,
  type BuiltRegisterTransaction,
  type DraftSplitRow,
  type IsoDate,
  type LedgerState,
  type Payee,
  type Rational,
  type SplitFlowDirection,
} from '@twinentry/core';
import '@twinentry/ui';
import {
  buildAccountPickerOptions,
  buildPayeePickerOptions,
  buildTagPickerOptions,
  teTokensCss,
  type EditableSplitRow,
  type TePayeeInput,
} from '@twinentry/ui';
import { LitElement, html, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import '../../components/te-fx-conversion-bar.js';
import { emitLedgerCommand, requestActionConfirmation } from '../../state/command-event.js';
import { teModalFormCss } from '../../styles/modal-form.css.js';
import { teTransactionEntryFormCss } from './te-transaction-entry-form.css.js';
import {
  buildCounterSplitsFromDraftForm,
  computeDraftSplitUnassigned,
  directionLabelsForAccount,
  hydrateTransactionDraft,
  inferredDirectionForCounterAccount,
  parseSignedPrimaryAmount,
  type PrimaryFlowDirection,
} from './transaction-entry-helpers.js';

@customElement('te-transaction-entry-form')
export class TeTransactionEntryForm extends LitElement {
  static styles = [teTokensCss, teModalFormCss, teTransactionEntryFormCss];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ attribute: false })
  public account!: Account;

  @property({ type: String })
  public referenceDate: IsoDate = '';

  @state()
  private open = false;

  @state()
  private editingTransactionId: string | null = null;

  @state()
  private entryDate: IsoDate = '';

  @state()
  private entryNumber = '';

  @state()
  private entryPayeeName = '';

  @state()
  private entryCounterAccountId = '';

  @state()
  private entryTagId = '';

  private preservedExtraTagIds: string[] = [];

  @state()
  private entryMemo = '';

  @state()
  private entryDirection: PrimaryFlowDirection = 'decrease';

  @state()
  private directionTouchedByUser = false;

  private categoryTouchedByUser = false;
  private amountTouchedByUser = false;
  private lastAutofilledPayeeId: string | null = null;

  @state()
  private entryAmount = '';

  @state()
  private fxTargetAmountInput = '';

  @state()
  private fxRateInput = '';

  @state()
  private saveFxToPriceTable = true;

  @state()
  private splitMode = false;

  @state()
  private draftSplits: DraftSplitRow[] = [];

  @state()
  private formError = '';

  protected willUpdate(changed: PropertyValues): void {
    if (!this.entryDate && this.referenceDate) {
      this.entryDate = this.referenceDate;
    }
    if (changed.has('account') && this.open) {
      this.closeModal();
    }
  }

  public resetFields(preserveDate: boolean = false): void {
    this.editingTransactionId = null;
    if (!preserveDate || !this.entryDate) {
      this.entryDate = this.referenceDate;
    }
    this.entryNumber = '';
    this.entryPayeeName = '';
    this.entryCounterAccountId = '';
    this.entryTagId = '';
    this.preservedExtraTagIds = [];
    this.entryMemo = '';
    this.entryDirection = 'decrease';
    this.directionTouchedByUser = false;
    this.categoryTouchedByUser = false;
    this.amountTouchedByUser = false;
    this.lastAutofilledPayeeId = null;
    this.entryAmount = '';
    this.fxTargetAmountInput = '';
    this.fxRateInput = '';
    this.splitMode = false;
    this.draftSplits = [];
    this.formError = '';
  }

  public openNew(): void {
    this.resetFields(false);
    this.open = true;
    this.focusPrimaryField();
  }

  public openEdit(transactionId: string): void {
    this.loadTransaction(transactionId);
    this.open = true;
    this.focusPrimaryField();
  }

  public closeModal(): void {
    this.open = false;
    this.resetFields(false);
  }

  private focusPrimaryField(): void {
    queueMicrotask(() => {
      void this.updateComplete.then(() => {
        this.renderRoot.querySelector<TePayeeInput>('te-payee-input')?.focusInput();
      });
    });
  }

  public loadTransaction(transactionId: string): void {
    if (!this.ledgerState || !this.account) return;
    const hydrated = hydrateTransactionDraft(this.ledgerState, this.account, transactionId);
    if (!hydrated) return;

    this.editingTransactionId = hydrated.editingTransactionId;
    this.entryDate = hydrated.entryDate;
    this.entryNumber = hydrated.entryNumber;
    this.entryPayeeName = hydrated.entryPayeeName;
    this.entryCounterAccountId = hydrated.entryCounterAccountId;
    this.entryTagId = hydrated.entryTagId;
    const rawPrimary = this.ledgerState.transactions[hydrated.editingTransactionId]?.splits.find(
      (s) => s.accountId === this.account.id,
    );
    this.preservedExtraTagIds = rawPrimary ? rawPrimary.tagIds.slice(1) : [];
    this.entryMemo = hydrated.entryMemo;
    this.entryDirection = hydrated.entryDirection;
    this.directionTouchedByUser = false;
    this.categoryTouchedByUser = false;
    this.amountTouchedByUser = false;
    this.lastAutofilledPayeeId = null;
    this.entryAmount = hydrated.entryAmount;
    this.fxTargetAmountInput = hydrated.fxTargetAmountInput;
    this.fxRateInput = hydrated.fxRateInput;
    this.splitMode = hydrated.splitMode;
    this.draftSplits = hydrated.draftSplits;
    this.formError = '';
  }

  private primaryDecimals(): number {
    return decimalsForSmallestFraction(
      smallestFractionForCommodity(this.ledgerState, this.account.currencyId),
    );
  }

  private parsedPrimarySignedAmount(): Rational | null {
    return parseSignedPrimaryAmount(this.entryDirection, this.entryAmount);
  }

  private parsedPrimaryMagnitude(): Rational | null {
    const signed = this.parsedPrimarySignedAmount();
    return signed ? absRational(signed) : null;
  }

  private applyInferredDirectionFromCategory(counterAccountId: string): void {
    if (this.directionTouchedByUser) return;
    const counterAcct = counterAccountId ? this.ledgerState.accounts[counterAccountId] : undefined;
    const inferred = inferredDirectionForCounterAccount(this.account, counterAcct);
    if (inferred) {
      this.entryDirection = inferred;
    }
  }

  private handlePayeeInput(value: string): void {
    this.entryPayeeName = value;
  }

  private applyPayeeAutofill(
    value: string,
    payeeId?: string,
    relatedTarget: EventTarget | null = null,
  ): void {
    this.entryPayeeName = value;
    if (this.editingTransactionId) return;

    const matchedPayee =
      (payeeId ? this.ledgerState.payees[payeeId] : undefined) ??
      findPayeeByName(this.ledgerState, value);
    if (!matchedPayee) return;
    if (matchedPayee.id === this.lastAutofilledPayeeId) return;

    const template = findPayeeAutofillTemplate(this.ledgerState, matchedPayee.id, this.account.id);
    if (!template) return;

    this.lastAutofilledPayeeId = matchedPayee.id;

    if (
      (!this.categoryTouchedByUser || !this.entryCounterAccountId) &&
      template.defaultCategoryOrAccountId
    ) {
      this.entryCounterAccountId = template.defaultCategoryOrAccountId;
      this.applyInferredDirectionFromCategory(template.defaultCategoryOrAccountId);
      this.prefillFxIfCrossCurrency(template.defaultCategoryOrAccountId);
    }
    if ((!this.amountTouchedByUser || !this.entryAmount) && template.lastAmountInCurrentAccount) {
      const amt = template.lastAmountInCurrentAccount;
      const dec = this.primaryDecimals();
      if (!this.directionTouchedByUser && amt.num !== 0n) {
        this.entryDirection = isNegativeRational(amt) ? 'decrease' : 'increase';
      }
      if (amt.num !== 0n) {
        this.entryAmount = formatDecimal(absRational(amt), dec, {
          groupThousands: false,
        });
        const amountInput = this.renderRoot.querySelector<HTMLInputElement>(
          '[data-testid="entry-amount-input"]',
        );
        if (
          amountInput &&
          (relatedTarget === amountInput || this.shadowRoot?.activeElement === amountInput)
        ) {
          amountInput.value = this.entryAmount;
          amountInput.select();
        }
      }
    }
  }

  private prefillFxIfCrossCurrency(counterAccountId: string): void {
    const counterAcct = this.ledgerState.accounts[counterAccountId];
    if (!counterAcct || this.account.currencyId === counterAcct.currencyId) {
      this.fxRateInput = '';
      this.fxTargetAmountInput = '';
      return;
    }
    const rate = findExchangeRate(
      this.ledgerState,
      this.account.currencyId,
      counterAcct.currencyId,
      this.entryDate || this.referenceDate,
    );
    if (!rate) {
      this.fxRateInput = '';
      this.fxTargetAmountInput = '';
      return;
    }
    this.fxRateInput = formatDecimal(rate, 4, { groupThousands: false });
    const primaryAbs = this.parsedPrimaryMagnitude();
    if (primaryAbs) {
      const counterDec = decimalsForSmallestFraction(
        smallestFractionForCommodity(this.ledgerState, counterAcct.currencyId),
      );
      this.fxTargetAmountInput = formatDecimal(mulRational(primaryAbs, rate), counterDec, {
        groupThousands: false,
      });
    }
  }

  private syncFxTargetFromRate(): void {
    const counterAcct = this.entryCounterAccountId
      ? this.ledgerState.accounts[this.entryCounterAccountId]
      : undefined;
    if (
      this.splitMode ||
      !counterAcct ||
      counterAcct.currencyId === this.account.currencyId ||
      !this.fxRateInput.trim()
    ) {
      return;
    }
    const mag = this.parsedPrimaryMagnitude();
    const rate = parseAmountExpression(this.fxRateInput);
    if (mag && rate && rate.num > 0n) {
      const counterDec = decimalsForSmallestFraction(
        smallestFractionForCommodity(this.ledgerState, counterAcct.currencyId),
      );
      this.fxTargetAmountInput = formatDecimal(mulRational(mag, rate), counterDec, {
        groupThousands: false,
      });
    }
  }

  private toggleSplitEditor(): void {
    if (!this.splitMode) {
      const signed = this.parsedPrimarySignedAmount() ?? ZERO_RATIONAL;
      const dec = this.primaryDecimals();
      const absStr =
        signed.num !== 0n ? formatDecimal(absRational(signed), dec, { groupThousands: false }) : '';
      const defaultSplitDir: SplitFlowDirection = this.entryDirection === 'increase' ? 'in' : 'out';
      this.splitMode = true;
      if (this.draftSplits.length === 0) {
        this.draftSplits = [
          {
            key: 'sp-init-1',
            accountId: this.entryCounterAccountId,
            memo: '',
            direction: defaultSplitDir,
            amountInput: absStr,
            fxTargetSharesInput: '',
          },
          {
            key: 'sp-init-2',
            accountId: '',
            memo: '',
            direction: defaultSplitDir,
            amountInput: '',
            fxTargetSharesInput: '',
          },
        ];
      }
    } else {
      this.splitMode = false;
    }
  }

  private fillRemainderIntoSplit(index: number): void {
    const rem = computeDraftSplitUnassigned(
      this.parsedPrimarySignedAmount() ?? ZERO_RATIONAL,
      this.draftSplits,
    );
    if (rem.num === 0n) return;
    const next = [...this.draftSplits];
    const formatted = formatDecimal(absRational(rem), this.primaryDecimals(), {
      groupThousands: false,
    });
    next[index] = {
      ...next[index],
      direction: isPositiveRational(rem) ? 'out' : 'in',
      directionTouched: true,
      amountInput: formatted,
    };
    this.draftSplits = next;
  }

  private handleDeleteEditing(): void {
    const txId = this.editingTransactionId;
    if (!txId) return;
    const recWarning = detectReconciledSplitImpact(this.ledgerState, txId, null);
    requestActionConfirmation(this, {
      title: recWarning ? 'Delete Reconciled Transaction' : 'Delete Transaction',
      message:
        recWarning ??
        `Delete this transaction (${this.entryDate}${this.entryPayeeName ? ` · ${this.entryPayeeName}` : ''})? You can Undo immediately with Cmd/Ctrl+Z.`,
      confirmLabel: 'Delete Transaction',
      onConfirm: () => {
        const res = emitLedgerCommand(this, {
          type: 'delete-transaction',
          transactionId: txId,
        });
        if (res.ok) {
          this.closeModal();
        } else {
          this.formError = res.error;
        }
      },
    });
  }

  private commitBuiltTransaction(
    built: BuiltRegisterTransaction,
    existingPayee: Payee | undefined,
    trimmedPayee: string,
    keepOpenForAnother: boolean,
  ): void {
    const outcome = emitLedgerCommand(this, {
      type: 'upsert-transaction',
      transaction: built.transaction,
      newPayeeName: !existingPayee && trimmedPayee ? trimmedPayee : undefined,
      impliedPrices: built.impliedPrices.length > 0 ? built.impliedPrices : undefined,
    });

    if (!outcome.ok) {
      this.formError = outcome.error;
      return;
    }

    if (keepOpenForAnother) {
      this.resetFields(true);
      this.focusPrimaryField();
    } else {
      this.closeModal();
    }
  }

  private submitTransaction(keepOpenForAnother: boolean): void {
    this.formError = '';

    const signedPrimary = this.parsedPrimarySignedAmount();
    if (!signedPrimary || signedPrimary.num === 0n) {
      this.formError = 'Enter a non-zero transaction amount.';
      return;
    }

    const counterRes = buildCounterSplitsFromDraftForm({
      splitMode: this.splitMode,
      draftSplits: this.draftSplits,
      entryCounterAccountId: this.entryCounterAccountId,
      signedPrimary,
      fxTargetAmountInput: this.fxTargetAmountInput,
      fxRateInput: this.fxRateInput,
    });
    if (!counterRes.ok) {
      this.formError = counterRes.error;
      return;
    }

    const trimmedPayee = this.entryPayeeName.trim();
    const existingPayee = trimmedPayee
      ? findPayeeByName(this.ledgerState, trimmedPayee)
      : undefined;

    try {
      const built = buildTransactionFromDraft(this.ledgerState, {
        editingTransactionId: this.editingTransactionId ?? undefined,
        primaryAccountId: this.account.id,
        postDate: this.entryDate,
        number: this.entryNumber,
        payeeId: existingPayee?.id,
        tagIds: Array.from(
          new Set([...(this.entryTagId ? [this.entryTagId] : []), ...this.preservedExtraTagIds]),
        ),
        memo: this.entryMemo,
        primarySignedAmount: signedPrimary,
        counterSplits: counterRes.counterSplits,
        saveImpliedFxPrice: this.saveFxToPriceTable,
      });

      if (this.editingTransactionId) {
        const recWarning = detectReconciledSplitImpact(
          this.ledgerState,
          this.editingTransactionId,
          built.transaction,
        );
        if (recWarning) {
          requestActionConfirmation(this, {
            title: 'Modify Reconciled Transaction',
            message: recWarning,
            confirmLabel: 'Save Changes',
            onConfirm: () => {
              this.commitBuiltTransaction(built, existingPayee, trimmedPayee, keepOpenForAnother);
            },
          });
          return;
        }
      }

      this.commitBuiltTransaction(built, existingPayee, trimmedPayee, keepOpenForAnother);
    } catch (err) {
      this.formError = err instanceof Error ? err.message : String(err);
    }
  }

  protected render() {
    if (!this.ledgerState || !this.account) return nothing;
    if (!this.open) {
      return html`<te-modal
        .open=${false}
        modalTitle="Transaction"
        maxWidth="760px"
        dialogTestId="transaction-modal"
        docRegion="ledger-entry-bar"
      ></te-modal>`;
    }
    const ccy = this.account.currencyId;
    const sf = smallestFractionForCommodity(this.ledgerState, ccy);
    const dirLabels = directionLabelsForAccount(this.account);

    const selectableAccounts = Object.values(this.ledgerState.accounts).filter(
      (a) => !isStandardRootAccountId(a.id) && a.id !== this.account.id && !a.closed,
    );

    const counterAcct = this.entryCounterAccountId
      ? this.ledgerState.accounts[this.entryCounterAccountId]
      : undefined;
    const isCrossCurrency =
      !this.splitMode && Boolean(counterAcct && counterAcct.currencyId !== ccy);

    const modalTitle = this.editingTransactionId
      ? `Edit Transaction — ${this.account.name} (${ccy})`
      : `New Transaction — ${this.account.name} (${ccy})`;

    return html`
      <te-modal
        .open=${this.open}
        .modalTitle=${modalTitle}
        maxWidth="760px"
        dialogTestId="transaction-modal"
        docRegion="ledger-entry-bar"
        @close-modal=${() => this.closeModal()}
      >
        <form
          class="dlg-form"
          @submit=${(e: Event) => {
            e.preventDefault();
            this.submitTransaction(false);
          }}
        >
          <div class="row-grid-top">
            <div class="field">
              <span class="field-head">
                <span class="field-label">Date</span>
                <span class="field-hint">+ / − / T</span>
              </span>
              <te-date-input
                ariaLabel="Transaction date"
                testId="entry-date-input"
                .value=${this.entryDate}
                .referenceDate=${this.referenceDate}
                @date-change=${(e: CustomEvent<{ date: IsoDate }>) => {
                  this.entryDate = e.detail.date;
                }}
              ></te-date-input>
            </div>

            <label class="field">
              <span class="field-label">Number / Ref</span>
              <input
                type="text"
                class="te-input"
                placeholder="Optional #"
                aria-label="Check or reference number"
                .value=${this.entryNumber}
                @input=${(e: Event) => {
                  this.entryNumber = (e.currentTarget as HTMLInputElement).value;
                }}
              />
            </label>

            <div class="field">
              <span class="field-head">
                <label class="field-label">Payee</label>
                ${
                  !this.editingTransactionId
                    ? html`<span class="field-hint">Autofills last category & amount</span>`
                    : nothing
                }
              </span>
              <te-payee-input
                .options=${buildPayeePickerOptions(this.ledgerState)}
                .value=${this.entryPayeeName}
                placeholder="Merchant, employer, or counterparty…"
                ariaLabel="Payee"
                inputTestId="entry-payee-input"
                @payee-input=${(e: CustomEvent<{ name: string }>) =>
                  this.handlePayeeInput(e.detail.name)}
                @payee-pick=${(e: CustomEvent<{ payeeId: string; name: string }>) =>
                  this.applyPayeeAutofill(e.detail.name, e.detail.payeeId)}
                @payee-blur=${(
                  e: CustomEvent<{
                    name: string;
                    payeeId?: string;
                    relatedTarget: EventTarget | null;
                  }>,
                ) =>
                  this.applyPayeeAutofill(e.detail.name, e.detail.payeeId, e.detail.relatedTarget)}
              ></te-payee-input>
            </div>
          </div>

          <div class="row-grid-mid">
            <div class="field">
              <span class="field-head">
                <label class="field-label" for="entry-cat-field">
                  Category or Transfer Account
                </label>
                <button
                  type="button"
                  class="te-btn te-btn-sm ${this.splitMode ? 'te-btn-primary' : ''}"
                  title="Toggle multi-category split lines"
                  data-testid="toggle-splits-btn"
                  @click=${() => this.toggleSplitEditor()}
                >
                  ${this.splitMode ? 'Single Category' : 'Split Lines…'}
                </button>
              </span>
              <te-account-picker
                .options=${buildAccountPickerOptions(this.ledgerState, {
                  mode: 'categories-and-transfers',
                  excludeAccountId: this.account.id,
                  selectedAccountId: this.entryCounterAccountId,
                  primaryCurrencyId: ccy,
                })}
                .value=${this.splitMode ? '' : this.entryCounterAccountId}
                .placeholder=${
                  this.splitMode
                    ? `Split across ${this.draftSplits.length} lines below`
                    : 'Type to search category or account…'
                }
                ariaLabel="Category or transfer account"
                inputTestId="entry-category-select"
                ?disabled=${this.splitMode}
                @account-pick=${(e: CustomEvent<{ value: string }>) => {
                  const v = e.detail.value;
                  this.entryCounterAccountId = v;
                  this.categoryTouchedByUser = true;
                  this.applyInferredDirectionFromCategory(v);
                  this.prefillFxIfCrossCurrency(v);
                }}
              ></te-account-picker>
            </div>

            <fieldset class="dir-fieldset">
              <legend class="field-label">Direction</legend>
              <div class="seg-group">
                <label class="seg-opt" data-testid="entry-direction-decrease">
                  <input
                    type="radio"
                    name="entry-direction"
                    value="decrease"
                    .checked=${this.entryDirection === 'decrease'}
                    @change=${() => {
                      this.entryDirection = 'decrease';
                      this.directionTouchedByUser = true;
                    }}
                  />
                  ${dirLabels.decrease}
                </label>
                <label class="seg-opt" data-testid="entry-direction-increase">
                  <input
                    type="radio"
                    name="entry-direction"
                    value="increase"
                    .checked=${this.entryDirection === 'increase'}
                    @change=${() => {
                      this.entryDirection = 'increase';
                      this.directionTouchedByUser = true;
                    }}
                  />
                  ${dirLabels.increase}
                </label>
              </div>
            </fieldset>

            <label class="field">
              <span class="field-label">Amount (${ccy})</span>
              <input
                type="text"
                class="te-input te-num"
                placeholder="0.00 or 40+9.75"
                aria-label="Transaction amount"
                data-testid="entry-amount-input"
                .value=${this.entryAmount}
                @input=${(e: Event) => {
                  this.entryAmount = (e.currentTarget as HTMLInputElement).value;
                  this.amountTouchedByUser = true;
                  this.syncFxTargetFromRate();
                }}
              />
            </label>
          </div>

          <div class="row-grid-bot">
            <div class="field">
              <span class="field-label">Tag</span>
              <te-tag-picker
                ariaLabel="Tag"
                placeholder="No Tag"
                .multiple=${false}
                .options=${buildTagPickerOptions(this.ledgerState, {
                  allowEmpty: true,
                  emptyLabel: 'No Tag',
                })}
                .selectedIds=${this.entryTagId ? [this.entryTagId] : []}
                @tag-pick=${(e: CustomEvent<{ tagId: string }>) => {
                  this.entryTagId = e.detail.tagId;
                }}
              ></te-tag-picker>
            </div>

            <label class="field">
              <span class="field-label">Memo</span>
              <input
                type="text"
                class="te-input"
                placeholder="Notes or description…"
                aria-label="Memo"
                data-testid="entry-memo-input"
                .value=${this.entryMemo}
                @input=${(e: Event) => {
                  this.entryMemo = (e.currentTarget as HTMLInputElement).value;
                }}
              />
            </label>
          </div>

          ${
            isCrossCurrency && counterAcct
              ? html`
                  <te-fx-conversion-bar
                    .fromCurrency=${ccy}
                    .toCurrency=${counterAcct.currencyId}
                    .targetAmountInput=${this.fxTargetAmountInput}
                    .rateInput=${this.fxRateInput}
                    .saveToPriceTable=${this.saveFxToPriceTable}
                    @target-amount-input=${(e: CustomEvent<{ value: string }>) => {
                      this.fxTargetAmountInput = e.detail.value;
                      const t = parseAmountExpression(this.fxTargetAmountInput);
                      const p = this.parsedPrimaryMagnitude();
                      if (t && p && p.num > 0n) {
                        this.fxRateInput = formatDecimal(divRational(absRational(t), p), 4, {
                          groupThousands: false,
                        });
                      }
                    }}
                    @rate-input=${(e: CustomEvent<{ value: string }>) => {
                      this.fxRateInput = e.detail.value;
                      this.syncFxTargetFromRate();
                    }}
                    @save-rate-toggle=${(e: CustomEvent<{ checked: boolean }>) => {
                      this.saveFxToPriceTable = e.detail.checked;
                    }}
                  ></te-fx-conversion-bar>
                `
              : nothing
          }
          ${
            this.splitMode
              ? (() => {
                  const unassigned = computeDraftSplitUnassigned(
                    this.parsedPrimarySignedAmount() ?? ZERO_RATIONAL,
                    this.draftSplits,
                  );
                  const isBalanced = quantizeRational(unassigned, sf).num === 0n;
                  const splitPickerOptions = buildAccountPickerOptions(this.ledgerState, {
                    mode: 'categories-and-transfers',
                    accounts: selectableAccounts,
                    primaryCurrencyId: ccy,
                  });
                  const editableRows: EditableSplitRow[] = this.draftSplits.map((sp) => {
                    const targetAcct = sp.accountId
                      ? this.ledgerState.accounts[sp.accountId]
                      : undefined;
                    return {
                      id: sp.splitId,
                      key: sp.key,
                      accountId: sp.accountId,
                      memo: sp.memo,
                      direction: sp.direction,
                      directionTouched: sp.directionTouched,
                      amountInput: sp.amountInput,
                      fxTargetSharesInput: sp.fxTargetSharesInput,
                      fxTargetCurrencyId:
                        targetAcct && targetAcct.currencyId !== ccy
                          ? targetAcct.currencyId
                          : undefined,
                    };
                  });
                  return html`
                    <te-splits-editor
                      docRegion="split-editor"
                      directionStyle="segmented"
                      amountCurrencyLabel=${ccy}
                      addButtonLabel="+ Add Split Line"
                      accountTestIdPrefix="split-account-"
                      amountTestIdPrefix="split-amount-"
                      .showColumnHeaders=${true}
                      .showRemainderButton=${true}
                      .allowEmpty=${true}
                      .defaultDirection=${this.entryDirection === 'increase' ? 'in' : 'out'}
                      .options=${splitPickerOptions}
                      .rows=${editableRows}
                      @rows-change=${(e: CustomEvent<{ rows: readonly EditableSplitRow[] }>) => {
                        this.draftSplits = e.detail.rows.map((r, i) => {
                          const prev = this.draftSplits[i];
                          let dir: SplitFlowDirection = r.direction;
                          if (
                            !r.directionTouched &&
                            r.accountId &&
                            r.accountId !== prev?.accountId
                          ) {
                            const picked = this.ledgerState.accounts[r.accountId];
                            if (picked?.type === 'income') dir = 'in';
                            else if (picked?.type === 'expense') dir = 'out';
                          }
                          return {
                            key: r.key ?? `sp-${i + 1}`,
                            splitId: r.id,
                            accountId: r.accountId,
                            memo: r.memo,
                            direction: dir,
                            directionTouched: r.directionTouched,
                            amountInput: r.amountInput,
                            fxTargetSharesInput: r.fxTargetSharesInput ?? '',
                          };
                        });
                      }}
                      @fill-split-remainder=${(e: CustomEvent<{ index: number }>) => {
                        this.fillRemainderIntoSplit(e.detail.index);
                      }}
                    >
                      <span slot="header">Split Lines (in ${ccy})</span>
                      <span
                        slot="header-status"
                        class="te-badge ${isBalanced ? 'te-badge-ok' : 'te-badge-warn'}"
                      >
                        Unassigned: ${formatCommodityMoney(this.ledgerState, ccy, unassigned)}
                      </span>
                    </te-splits-editor>
                  `;
                })()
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
                        data-testid="entry-delete-btn"
                        @click=${() => this.handleDeleteEditing()}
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
                data-testid="entry-cancel-btn"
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
                        data-testid="entry-save-and-new-btn"
                        @click=${() => this.submitTransaction(true)}
                      >
                        Save &amp; New
                      </button>
                    `
                  : nothing
              }
              <button type="submit" class="te-btn te-btn-primary" data-testid="entry-save-btn">
                ${this.editingTransactionId ? 'Save Changes' : 'Enter Transaction'}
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
    'te-transaction-entry-form': TeTransactionEntryForm;
  }
}
