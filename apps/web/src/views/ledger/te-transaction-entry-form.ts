// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Keyboard-first inline Double-Entry Transaction Form (`<te-transaction-entry-form>`)
 * supporting Payee autofill, two-way Multi-Currency FX conversion, inline Split Editor,
 * counter-split-preserving edits (`buildTransactionFromDraft`), and error-safe dispatch.
 */

import {
  ZERO_RATIONAL,
  absRational,
  addDaysIso,
  addRational,
  buildTransactionFromDraft,
  decimalsForSmallestFraction,
  divRational,
  findExchangeRate,
  findPayeeAutofillTemplate,
  findPayeeByName,
  formatAccountPath,
  formatDecimal,
  isCategoryAccountType,
  isNegativeRational,
  isPositiveRational,
  isStandardRootAccountId,
  isValidIsoDate,
  mulRational,
  negRational,
  parseAmountExpression,
  smallestFractionForCommodity,
  subRational,
  type Account,
  type DraftCounterSplitInput,
  type IsoDate,
  type LedgerState,
  type Rational,
} from '@twinentry/core';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import {
  emitLedgerCommand,
  requestActionConfirmation,
} from '../../state/command-event.js';
import './te-split-editor.js';
import type { DraftSplitRow } from './te-split-editor.js';

@customElement('te-transaction-entry-form')
export class TeTransactionEntryForm extends LitElement {
  static styles = [
    teTokensCss,
    css`
      :host {
        display: block;
      }

      .entry-card {
        background: var(--_te-bg-surface);
        border: 1px solid var(--_te-border-strong);
        border-radius: var(--_te-radius-md);
        padding: 10px;
        display: flex;
        flex-direction: column;
        gap: 8px;
      }

      .entry-grid {
        display: grid;
        grid-template-columns: 118px 68px minmax(130px, 1.2fr) minmax(150px, 1.4fr) 115px minmax(110px, 1fr) 96px 96px auto;
        gap: 6px;
        align-items: center;
      }

      @media (max-width: 1180px) {
        .entry-grid {
          grid-template-columns: repeat(4, minmax(110px, 1fr));
        }
      }

      .fx-bar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 10px;
        padding: 8px 10px;
        border-radius: var(--_te-radius-sm);
        background: var(--_te-bg-subtle);
        border: 1px solid var(--_te-border);
        font-size: 12px;
      }

      .error-msg {
        font-size: 12px;
        color: var(--_te-negative);
        font-weight: 500;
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

  @state()
  private entryMemo = '';

  @state()
  private entryDecrease = '';

  @state()
  private entryIncrease = '';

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

  protected willUpdate(changed: PropertyValues<this>): void {
    if (!this.entryDate && this.referenceDate) {
      this.entryDate = this.referenceDate;
    }
    if (changed.has('account') && changed.get('account')?.id !== undefined) {
      this.resetForm();
    }
  }

  public resetForm(): void {
    this.editingTransactionId = null;
    this.entryDate = this.referenceDate;
    this.entryNumber = '';
    this.entryPayeeName = '';
    this.entryCounterAccountId = '';
    this.entryTagId = '';
    this.entryMemo = '';
    this.entryDecrease = '';
    this.entryIncrease = '';
    this.fxTargetAmountInput = '';
    this.fxRateInput = '';
    this.splitMode = false;
    this.draftSplits = [];
    this.formError = '';
  }

  public loadTransaction(transactionId: string): void {
    const tx = this.ledgerState?.transactions[transactionId];
    if (!tx || !this.account) return;

    const primarySplit =
      tx.splits.find((s) => s.accountId === this.account.id) ?? tx.splits[0];
    if (!primarySplit) return;

    const others = tx.splits.filter((s) => s.id !== primarySplit.id);
    this.editingTransactionId = tx.id;
    this.entryDate = tx.postDate;
    this.entryNumber = primarySplit.number ?? '';
    const pId =
      primarySplit.payeeId || tx.splits.find((s) => Boolean(s.payeeId))?.payeeId || '';
    this.entryPayeeName = pId ? (this.ledgerState.payees[pId]?.name ?? '') : '';
    this.entryTagId = primarySplit.tagIds[0] ?? '';
    this.entryMemo = primarySplit.memo || tx.memo || '';

    const primarySf = smallestFractionForCommodity(
      this.ledgerState,
      this.account.currencyId
    );
    const primaryDec = decimalsForSmallestFraction(primarySf);

    if (isNegativeRational(primarySplit.shares)) {
      this.entryDecrease = formatDecimal(absRational(primarySplit.shares), primaryDec, {
        groupThousands: false,
      });
      this.entryIncrease = '';
    } else {
      this.entryIncrease = formatDecimal(primarySplit.shares, primaryDec, {
        groupThousands: false,
      });
      this.entryDecrease = '';
    }

    if (others.length > 1) {
      this.splitMode = true;
      this.entryCounterAccountId = '';
      this.draftSplits = others.map((o, i) => {
        const targetAcct = this.ledgerState.accounts[o.accountId];
        const targetDecimals = targetAcct
          ? decimalsForSmallestFraction(
              smallestFractionForCommodity(this.ledgerState, targetAcct.currencyId)
            )
          : primaryDec;
        return {
          key: `sp-${i}-${o.id}`,
          splitId: o.id,
          accountId: o.accountId,
          memo: o.memo ?? '',
          decreaseInput: isPositiveRational(o.value)
            ? formatDecimal(o.value, primaryDec, { groupThousands: false })
            : '',
          increaseInput: isNegativeRational(o.value)
            ? formatDecimal(absRational(o.value), primaryDec, { groupThousands: false })
            : '',
          fxTargetSharesInput:
            targetAcct && targetAcct.currencyId !== this.account.currencyId
              ? formatDecimal(absRational(o.shares), targetDecimals, {
                  groupThousands: false,
                })
              : '',
        };
      });
    } else {
      this.splitMode = false;
      this.draftSplits = [];
      const counter = others[0];
      this.entryCounterAccountId = counter?.accountId ?? '';
      if (counter) {
        const counterAcct = this.ledgerState.accounts[counter.accountId];
        if (counterAcct && counterAcct.currencyId !== this.account.currencyId) {
          const counterDec = decimalsForSmallestFraction(
            smallestFractionForCommodity(this.ledgerState, counterAcct.currencyId)
          );
          this.fxTargetAmountInput = formatDecimal(
            absRational(counter.shares),
            counterDec,
            { groupThousands: false }
          );
          if (primarySplit.shares.num !== 0n) {
            const implied = divRational(
              absRational(counter.shares),
              absRational(primarySplit.shares)
            );
            this.fxRateInput = formatDecimal(implied, 4, { groupThousands: false });
          }
        } else {
          this.fxTargetAmountInput = '';
          this.fxRateInput = '';
        }
      }
    }
    this.formError = '';
  }

  private primaryDecimals(): number {
    return decimalsForSmallestFraction(
      smallestFractionForCommodity(this.ledgerState, this.account.currencyId)
    );
  }

  private parsedPrimarySignedAmount(): Rational | null {
    const dec = this.entryDecrease.trim()
      ? parseAmountExpression(this.entryDecrease)
      : null;
    const inc = this.entryIncrease.trim()
      ? parseAmountExpression(this.entryIncrease)
      : null;
    if (dec && inc) return subRational(inc, dec);
    if (dec) return negRational(absRational(dec));
    if (inc) return absRational(inc);
    return null;
  }

  private parsedPrimaryMagnitude(): Rational | null {
    const signed = this.parsedPrimarySignedAmount();
    return signed ? absRational(signed) : null;
  }

  private handlePayeeInput(value: string): void {
    this.entryPayeeName = value;
    if (this.editingTransactionId) return;

    const matchedPayee = findPayeeByName(this.ledgerState, value);
    if (!matchedPayee) return;

    const template = findPayeeAutofillTemplate(
      this.ledgerState,
      matchedPayee.id,
      this.account.id
    );
    if (!template) return;

    if (!this.entryCounterAccountId && template.defaultCategoryOrAccountId) {
      this.entryCounterAccountId = template.defaultCategoryOrAccountId;
      this.prefillFxIfCrossCurrency(template.defaultCategoryOrAccountId);
    }
    if (
      !this.entryDecrease &&
      !this.entryIncrease &&
      template.lastAmountInCurrentAccount
    ) {
      const amt = template.lastAmountInCurrentAccount;
      const dec = this.primaryDecimals();
      if (isNegativeRational(amt)) {
        this.entryDecrease = formatDecimal(absRational(amt), dec, {
          groupThousands: false,
        });
      } else if (isPositiveRational(amt)) {
        this.entryIncrease = formatDecimal(amt, dec, { groupThousands: false });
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
      this.entryDate || this.referenceDate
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
        smallestFractionForCommodity(this.ledgerState, counterAcct.currencyId)
      );
      this.fxTargetAmountInput = formatDecimal(
        mulRational(primaryAbs, rate),
        counterDec,
        { groupThousands: false }
      );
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
        smallestFractionForCommodity(this.ledgerState, counterAcct.currencyId)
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
        signed.num !== 0n
          ? formatDecimal(absRational(signed), dec, { groupThousands: false })
          : '';
      this.splitMode = true;
      if (this.draftSplits.length === 0) {
        this.draftSplits = [
          {
            key: 'sp-init-1',
            accountId: this.entryCounterAccountId,
            memo: '',
            decreaseInput: isNegativeRational(signed) ? absStr : '',
            increaseInput: isPositiveRational(signed) ? absStr : '',
            fxTargetSharesInput: '',
          },
          {
            key: 'sp-init-2',
            accountId: '',
            memo: '',
            decreaseInput: '',
            increaseInput: '',
            fxTargetSharesInput: '',
          },
        ];
      }
    } else {
      this.splitMode = false;
    }
  }

  private computeSplitUnassigned(): Rational {
    const primarySigned = this.parsedPrimarySignedAmount() ?? ZERO_RATIONAL;
    const targetCounterSum = negRational(primarySigned);
    let currentCounterSum = ZERO_RATIONAL;

    for (const row of this.draftSplits) {
      const expOut = row.decreaseInput.trim()
        ? parseAmountExpression(row.decreaseInput)
        : null;
      const incIn = row.increaseInput.trim()
        ? parseAmountExpression(row.increaseInput)
        : null;
      const rowValue =
        expOut && incIn
          ? subRational(expOut, incIn)
          : expOut
            ? absRational(expOut)
            : incIn
              ? negRational(absRational(incIn))
              : ZERO_RATIONAL;
      currentCounterSum = addRational(currentCounterSum, rowValue);
    }

    return subRational(targetCounterSum, currentCounterSum);
  }

  private fillRemainderIntoSplit(index: number): void {
    const rem = this.computeSplitUnassigned();
    if (rem.num === 0n) return;
    const next = [...this.draftSplits];
    const row = { ...next[index] };
    const formatted = formatDecimal(absRational(rem), this.primaryDecimals(), {
      groupThousands: false,
    });
    if (isPositiveRational(rem)) {
      row.decreaseInput = formatted;
      row.increaseInput = '';
    } else {
      row.increaseInput = formatted;
      row.decreaseInput = '';
    }
    next[index] = row;
    this.draftSplits = next;
  }

  private handleDateKeyDown(ev: KeyboardEvent): void {
    if (!isValidIsoDate(this.entryDate)) return;
    if (ev.key === '+' || ev.key === '=') {
      ev.preventDefault();
      this.entryDate = addDaysIso(this.entryDate, 1);
    } else if (ev.key === '-') {
      ev.preventDefault();
      this.entryDate = addDaysIso(this.entryDate, -1);
    } else if (ev.key === 't' || ev.key === 'T') {
      ev.preventDefault();
      this.entryDate = this.referenceDate;
    }
  }

  private handleSubmit(ev: Event): void {
    ev.preventDefault();
    this.formError = '';

    const signedPrimary = this.parsedPrimarySignedAmount();
    if (!signedPrimary || signedPrimary.num === 0n) {
      this.formError = 'Enter a Decrease or Increase amount.';
      return;
    }

    const trimmedPayee = this.entryPayeeName.trim();
    const existingPayee = trimmedPayee
      ? findPayeeByName(this.ledgerState, trimmedPayee)
      : undefined;

    const counterSplits: DraftCounterSplitInput[] = [];
    if (this.splitMode) {
      const activeRows = this.draftSplits.filter(
        (r) => r.accountId || r.decreaseInput.trim() || r.increaseInput.trim()
      );
      if (activeRows.length === 0) {
        this.formError = 'Add at least one split line with a category/account and amount.';
        return;
      }
      for (const r of activeRows) {
        if (!r.accountId) {
          this.formError = 'Select a category or account for every non-empty split line.';
          return;
        }
        const expOut = r.decreaseInput.trim()
          ? parseAmountExpression(r.decreaseInput)
          : null;
        const incIn = r.increaseInput.trim()
          ? parseAmountExpression(r.increaseInput)
          : null;
        const rowVal =
          expOut && incIn
            ? subRational(expOut, incIn)
            : expOut
              ? absRational(expOut)
              : incIn
                ? negRational(absRational(incIn))
                : ZERO_RATIONAL;
        const fxTarget = r.fxTargetSharesInput.trim()
          ? (parseAmountExpression(r.fxTargetSharesInput) ?? undefined)
          : undefined;
        counterSplits.push({
          splitId: r.splitId,
          accountId: r.accountId,
          memo: r.memo,
          value: rowVal,
          targetSharesMagnitude: fxTarget,
        });
      }
    } else {
      if (!this.entryCounterAccountId) {
        this.formError = 'Select a Category or Transfer Account.';
        return;
      }
      const parsedTargetAbs = this.fxTargetAmountInput.trim()
        ? (parseAmountExpression(this.fxTargetAmountInput) ?? undefined)
        : undefined;
      const parsedRate = this.fxRateInput.trim()
        ? (parseAmountExpression(this.fxRateInput) ?? undefined)
        : undefined;
      counterSplits.push({
        accountId: this.entryCounterAccountId,
        value: negRational(signedPrimary),
        targetSharesMagnitude: parsedTargetAbs,
        fxRate: parsedRate,
      });
    }

    try {
      const built = buildTransactionFromDraft(this.ledgerState, {
        editingTransactionId: this.editingTransactionId ?? undefined,
        primaryAccountId: this.account.id,
        postDate: this.entryDate,
        number: this.entryNumber,
        payeeId: existingPayee?.id,
        tagIds: this.entryTagId ? [this.entryTagId] : [],
        memo: this.entryMemo,
        primarySignedAmount: signedPrimary,
        counterSplits,
        saveImpliedFxPrice: this.saveFxToPriceTable,
      });

      const outcome = emitLedgerCommand(this, {
        type: 'upsert-transaction',
        transaction: built.transaction,
        newPayeeName: !existingPayee && trimmedPayee ? trimmedPayee : undefined,
        impliedPrices:
          built.impliedPrices.length > 0 ? built.impliedPrices : undefined,
      });

      if (!outcome.ok) {
        this.formError = outcome.error;
        return;
      }

      this.resetForm();
    } catch (err) {
      this.formError = err instanceof Error ? err.message : String(err);
    }
  }

  protected render() {
    if (!this.ledgerState || !this.account) return nothing;
    const ccy = this.account.currencyId;
    const sf = smallestFractionForCommodity(this.ledgerState, ccy);

    const selectableAccounts = Object.values(this.ledgerState.accounts)
      .filter(
        (a) =>
          !isStandardRootAccountId(a.id) && a.id !== this.account.id && !a.closed
      )
      .sort((a, b) =>
        isCategoryAccountType(a.type) !== isCategoryAccountType(b.type)
          ? isCategoryAccountType(a.type)
            ? -1
            : 1
          : formatAccountPath(this.ledgerState.accounts, a.id).localeCompare(
              formatAccountPath(this.ledgerState.accounts, b.id)
            )
      );

    const counterAcct = this.entryCounterAccountId
      ? this.ledgerState.accounts[this.entryCounterAccountId]
      : undefined;
    const isCrossCurrency =
      !this.splitMode && Boolean(counterAcct && counterAcct.currencyId !== ccy);

    return html`
      <form
        class="entry-card"
        data-doc-region="ledger-entry-bar"
        @submit=${(e: Event) => this.handleSubmit(e)}
      >
        <div class="entry-grid">
          <input
            type="date"
            class="te-input"
            aria-label="Transaction date"
            data-testid="entry-date-input"
            .value=${this.entryDate}
            @keydown=${(e: KeyboardEvent) => this.handleDateKeyDown(e)}
            @input=${(e: Event) => {
              this.entryDate = (e.currentTarget as HTMLInputElement).value;
            }}
          />

          <input
            type="text"
            class="te-input"
            placeholder="No."
            aria-label="Check or reference number"
            .value=${this.entryNumber}
            @input=${(e: Event) => {
              this.entryNumber = (e.currentTarget as HTMLInputElement).value;
            }}
          />

          <div>
            <input
              type="text"
              class="te-input"
              style="width:100%"
              list="payees-list-${this.account.id}"
              placeholder="Payee (autofills last)"
              aria-label="Payee"
              data-testid="entry-payee-input"
              .value=${this.entryPayeeName}
              @input=${(e: Event) =>
                this.handlePayeeInput((e.currentTarget as HTMLInputElement).value)}
            />
            <datalist id="payees-list-${this.account.id}">
              ${Object.values(this.ledgerState.payees).map(
                (p) => html`<option value=${p.name}></option>`
              )}
            </datalist>
          </div>

          <div style="display:flex;gap:4px">
            <select
              class="te-select"
              style="flex:1;min-width:0"
              aria-label="Category or transfer account"
              data-testid="entry-category-select"
              ?disabled=${this.splitMode}
              .value=${this.entryCounterAccountId}
              @change=${(e: Event) => {
                const v = (e.currentTarget as HTMLSelectElement).value;
                this.entryCounterAccountId = v;
                this.prefillFxIfCrossCurrency(v);
              }}
            >
              <option value="" ?selected=${!this.entryCounterAccountId}>
                ${this.splitMode
                  ? `Split (${this.draftSplits.length} rows)`
                  : 'Category / Transfer…'}
              </option>
              ${selectableAccounts.map(
                (c) =>
                  html`<option
                    value=${c.id}
                    ?selected=${c.id === this.entryCounterAccountId}
                  >
                    ${formatAccountPath(this.ledgerState.accounts, c.id)}
                    ${c.currencyId !== ccy ? ` (${c.currencyId})` : ''}
                  </option>`
              )}
            </select>
            <button
              type="button"
              class="te-btn te-btn-sm"
              title="Toggle multi-category split editor"
              data-testid="toggle-splits-btn"
              @click=${() => this.toggleSplitEditor()}
            >
              Splits
            </button>
          </div>

          <select
            class="te-select"
            aria-label="Tag"
            .value=${this.entryTagId}
            @change=${(e: Event) => {
              this.entryTagId = (e.currentTarget as HTMLSelectElement).value;
            }}
          >
            <option value="" ?selected=${!this.entryTagId}>No Tag</option>
            ${Object.values(this.ledgerState.tags).map(
              (t) =>
                html`<option value=${t.id} ?selected=${t.id === this.entryTagId}>
                  ${t.name}
                </option>`
            )}
          </select>

          <input
            type="text"
            class="te-input"
            placeholder="Memo"
            aria-label="Memo"
            data-testid="entry-memo-input"
            .value=${this.entryMemo}
            @input=${(e: Event) => {
              this.entryMemo = (e.currentTarget as HTMLInputElement).value;
            }}
          />

          <input
            type="text"
            class="te-input te-num"
            placeholder="Decrease"
            aria-label="Decrease amount"
            data-testid="entry-decrease-input"
            .value=${this.entryDecrease}
            @input=${(e: Event) => {
              this.entryDecrease = (e.currentTarget as HTMLInputElement).value;
              if (this.entryDecrease.trim()) this.entryIncrease = '';
              this.syncFxTargetFromRate();
            }}
          />

          <input
            type="text"
            class="te-input te-num"
            placeholder="Increase"
            aria-label="Increase amount"
            data-testid="entry-increase-input"
            .value=${this.entryIncrease}
            @input=${(e: Event) => {
              this.entryIncrease = (e.currentTarget as HTMLInputElement).value;
              if (this.entryIncrease.trim()) this.entryDecrease = '';
              this.syncFxTargetFromRate();
            }}
          />

          <div style="display:flex;gap:4px">
            <button
              type="submit"
              class="te-btn te-btn-primary"
              data-testid="entry-save-btn"
            >
              ${this.editingTransactionId ? 'Update' : 'Enter'}
            </button>
            ${this.editingTransactionId
              ? html`
                  <button
                    type="button"
                    class="te-btn te-btn-danger te-btn-sm"
                    @click=${() => {
                      const txId = this.editingTransactionId;
                      if (!txId) return;
                      requestActionConfirmation(this, {
                        title: 'Delete Transaction',
                        message:
                          'Delete this transaction and remove all of its splits from the ledger?',
                        confirmLabel: 'Delete Transaction',
                        onConfirm: () => {
                          const out = emitLedgerCommand(this, {
                            type: 'delete-transaction',
                            transactionId: txId,
                          });
                          if (out.ok) this.resetForm();
                        },
                      });
                    }}
                  >
                    Del
                  </button>
                `
              : nothing}
            <button
              type="button"
              class="te-btn te-btn-sm"
              @click=${() => this.resetForm()}
            >
              Clear
            </button>
          </div>
        </div>

        ${isCrossCurrency && counterAcct
          ? html`
              <div class="fx-bar" data-doc-region="fx-converter">
                <strong>
                  Currency Conversion (${ccy} → ${counterAcct.currencyId}):
                </strong>
                <label>
                  Amount in ${counterAcct.currencyId}:
                  <input
                    type="text"
                    class="te-input te-num"
                    style="width:105px"
                    .value=${this.fxTargetAmountInput}
                    @input=${(e: Event) => {
                      this.fxTargetAmountInput = (
                        e.currentTarget as HTMLInputElement
                      ).value;
                      const t = parseAmountExpression(this.fxTargetAmountInput);
                      const p = this.parsedPrimaryMagnitude();
                      if (t && p && p.num > 0n) {
                        this.fxRateInput = formatDecimal(
                          divRational(absRational(t), p),
                          4,
                          { groupThousands: false }
                        );
                      }
                    }}
                  />
                </label>
                <label>
                  Exchange Rate (1 ${ccy} = X ${counterAcct.currencyId}):
                  <input
                    type="text"
                    class="te-input te-num"
                    style="width:95px"
                    .value=${this.fxRateInput}
                    @input=${(e: Event) => {
                      this.fxRateInput = (e.currentTarget as HTMLInputElement).value;
                      this.syncFxTargetFromRate();
                    }}
                  />
                </label>
                <label style="display:inline-flex;align-items:center;gap:4px">
                  <input
                    type="checkbox"
                    .checked=${this.saveFxToPriceTable}
                    @change=${(e: Event) => {
                      this.saveFxToPriceTable = (
                        e.currentTarget as HTMLInputElement
                      ).checked;
                    }}
                  />
                  Save rate to Price Table
                </label>
              </div>
            `
          : nothing}

        ${this.splitMode
          ? html`
              <te-split-editor
                .ledgerState=${this.ledgerState}
                .primaryCurrencyId=${ccy}
                .smallestFraction=${sf}
                .selectableAccounts=${selectableAccounts}
                .rows=${this.draftSplits}
                .unassigned=${this.computeSplitUnassigned()}
                @splits-change=${(e: CustomEvent<{ rows: readonly DraftSplitRow[] }>) => {
                  this.draftSplits = [...e.detail.rows];
                }}
                @fill-split-remainder=${(e: CustomEvent<{ index: number }>) => {
                  this.fillRemainderIntoSplit(e.detail.index);
                }}
              ></te-split-editor>
            `
          : nothing}

        ${this.formError
          ? html`<div class="error-msg" role="alert">${this.formError}</div>`
          : nothing}
      </form>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-transaction-entry-form': TeTransactionEntryForm;
  }
}
