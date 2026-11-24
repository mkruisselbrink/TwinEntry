// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Modal Double-Entry Transaction Dialog (`<te-transaction-entry-form>`) with persistent
 * field labels, Payee autofill, two-way Multi-Currency FX conversion, inline Split Editor,
 * counter-split-preserving edits (`buildTransactionFromDraft`), `Save & New` batch entry,
 * and explicit `Cancel` (`Esc`) / `Delete` actions.
 */

import {
  STANDARD_ACCOUNT_IDS,
  ZERO_RATIONAL,
  absRational,
  addDaysIso,
  addRational,
  buildAccountHierarchyRows,
  buildTransactionFromDraft,
  decimalsForSmallestFraction,
  divRational,
  findExchangeRate,
  findPayeeAutofillTemplate,
  findPayeeByName,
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
import '@twinentry/ui';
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
        display: contents;
      }

      .tx-form {
        display: flex;
        flex-direction: column;
        gap: 12px;
      }

      .row-grid-top {
        display: grid;
        grid-template-columns: 145px 110px minmax(200px, 1fr);
        gap: 10px;
        align-items: end;
      }

      .row-grid-mid {
        display: grid;
        grid-template-columns: minmax(220px, 1.5fr) 138px 138px;
        gap: 10px;
        align-items: end;
      }

      .row-grid-bot {
        display: grid;
        grid-template-columns: 180px minmax(220px, 1fr);
        gap: 10px;
        align-items: end;
      }

      @media (max-width: 660px) {
        .row-grid-top,
        .row-grid-mid,
        .row-grid-bot {
          grid-template-columns: 1fr;
        }
      }

      .field {
        display: flex;
        flex-direction: column;
        gap: 4px;
        min-width: 0;
      }

      .field-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
      }

      .field-label {
        font-size: 11px;
        font-weight: 600;
        color: var(--_te-text-muted);
      }

      .field-hint {
        font-size: 10px;
        color: var(--_te-text-muted);
      }

      .fx-bar {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
        gap: 10px;
        align-items: end;
        padding: 10px 12px;
        border-radius: var(--_te-radius-sm);
        background: var(--_te-bg-subtle);
        border: 1px solid var(--_te-border);
        font-size: 12px;
      }

      .fx-title {
        grid-column: 1 / -1;
        font-weight: 700;
        font-size: 12px;
      }

      .error-msg {
        padding: 8px 10px;
        border-radius: var(--_te-radius-sm);
        background: color-mix(in srgb, var(--_te-negative) 12%, var(--_te-bg-surface));
        border: 1px solid var(--_te-negative);
        font-size: 12px;
        color: var(--_te-negative);
        font-weight: 500;
      }

      .modal-footer {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding-top: 10px;
        border-top: 1px solid var(--_te-border);
      }

      .footer-group {
        display: flex;
        align-items: center;
        gap: 8px;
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
    this.entryMemo = '';
    this.entryDecrease = '';
    this.entryIncrease = '';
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
        this.renderRoot
          .querySelector<HTMLInputElement>('[data-testid="entry-payee-input"]')
          ?.focus();
      });
    });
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

  private submitTransaction(keepOpenForAnother: boolean): void {
    this.formError = '';

    const signedPrimary = this.parsedPrimarySignedAmount();
    if (!signedPrimary || signedPrimary.num === 0n) {
      this.formError = 'Enter a Payment / Decrease or Deposit / Increase amount.';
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
          ? parseAmountExpression(rowOrEmpty(r.decreaseInput))
          : null;
        const incIn = r.increaseInput.trim()
          ? parseAmountExpression(rowOrEmpty(r.increaseInput))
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

      if (keepOpenForAnother) {
        this.resetFields(true);
        this.focusPrimaryField();
      } else {
        this.closeModal();
      }
    } catch (err) {
      this.formError = err instanceof Error ? err.message : String(err);
    }
  }

  protected render() {
    if (!this.ledgerState || !this.account) return nothing;
    const ccy = this.account.currencyId;
    const sf = smallestFractionForCommodity(this.ledgerState, ccy);
    const isCategoryAcct = isCategoryAccountType(this.account.type);

    const categoryTreeNodes = buildAccountHierarchyRows(this.ledgerState, {
      rootIds: [STANDARD_ACCOUNT_IDS.expense, STANDARD_ACCOUNT_IDS.income],
      includeRootNodes: false,
      includeClosed: false,
      filterAccount: (a) => a.id !== this.account.id,
    });
    const transferTreeNodes = buildAccountHierarchyRows(this.ledgerState, {
      rootIds: [
        STANDARD_ACCOUNT_IDS.asset,
        STANDARD_ACCOUNT_IDS.liability,
        STANDARD_ACCOUNT_IDS.equity,
      ],
      includeRootNodes: false,
      includeClosed: false,
      filterAccount: (a) => a.id !== this.account.id,
    });

    const selectableAccounts = Object.values(this.ledgerState.accounts).filter(
      (a) => !isStandardRootAccountId(a.id) && a.id !== this.account.id && !a.closed
    );

    const counterAcct = this.entryCounterAccountId
      ? this.ledgerState.accounts[this.entryCounterAccountId]
      : undefined;
    const isCrossCurrency =
      !this.splitMode && Boolean(counterAcct && counterAcct.currencyId !== ccy);

    const modalTitle = this.editingTransactionId
      ? `Edit Transaction — ${this.account.name} (${ccy})`
      : `New Transaction — ${this.account.name} (${ccy})`;

    const decreaseLabel = isCategoryAcct
      ? `Income / Credit (${ccy})`
      : `Payment / Decrease (${ccy})`;
    const increaseLabel = isCategoryAcct
      ? `Expense / Debit (${ccy})`
      : `Deposit / Increase (${ccy})`;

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
          class="tx-form"
          @submit=${(e: Event) => {
            e.preventDefault();
            this.submitTransaction(false);
          }}
        >
          <div class="row-grid-top">
            <label class="field">
              <span class="field-head">
                <span class="field-label">Date</span>
                <span class="field-hint">+ / − / T</span>
              </span>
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
            </label>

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
                <label class="field-label" for="entry-payee-field">Payee</label>
                ${!this.editingTransactionId
                  ? html`<span class="field-hint">Autofills last category & amount</span>`
                  : nothing}
              </span>
              <input
                id="entry-payee-field"
                type="text"
                class="te-input"
                style="width:100%"
                list="payees-list-${this.account.id}"
                placeholder="Merchant, employer, or counterparty…"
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
              <select
                id="entry-cat-field"
                class="te-select"
                style="width:100%"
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
                    ? `Split across ${this.draftSplits.length} lines below`
                    : 'Select category or account…'}
                </option>
                <optgroup label="Categories">
                  ${categoryTreeNodes.map(
                    (node) =>
                      html`<option
                        value=${node.account.id}
                        ?selected=${node.account.id === this.entryCounterAccountId}
                      >
                        ${'\u00A0\u00A0'.repeat(node.depth)}${node.account.name}
                        ${node.account.currencyId !== ccy
                          ? ` (${node.account.currencyId})`
                          : ''}
                      </option>`
                  )}
                </optgroup>
                <optgroup label="Transfer Accounts">
                  ${transferTreeNodes.map(
                    (node) =>
                      html`<option
                        value=${node.account.id}
                        ?selected=${node.account.id === this.entryCounterAccountId}
                      >
                        ${'\u00A0\u00A0'.repeat(node.depth)}${node.account.name}
                        ${node.account.currencyId !== ccy
                          ? ` (${node.account.currencyId})`
                          : ''}
                      </option>`
                  )}
                </optgroup>
              </select>
            </div>

            <label class="field">
              <span class="field-label">${decreaseLabel}</span>
              <input
                type="text"
                class="te-input te-num"
                placeholder="0.00 or 40+9.75"
                aria-label="Decrease amount"
                data-testid="entry-decrease-input"
                .value=${this.entryDecrease}
                @input=${(e: Event) => {
                  this.entryDecrease = (e.currentTarget as HTMLInputElement).value;
                  if (this.entryDecrease.trim()) this.entryIncrease = '';
                  this.syncFxTargetFromRate();
                }}
              />
            </label>

            <label class="field">
              <span class="field-label">${increaseLabel}</span>
              <input
                type="text"
                class="te-input te-num"
                placeholder="0.00"
                aria-label="Increase amount"
                data-testid="entry-increase-input"
                .value=${this.entryIncrease}
                @input=${(e: Event) => {
                  this.entryIncrease = (e.currentTarget as HTMLInputElement).value;
                  if (this.entryIncrease.trim()) this.entryDecrease = '';
                  this.syncFxTargetFromRate();
                }}
              />
            </label>
          </div>

          <div class="row-grid-bot">
            <label class="field">
              <span class="field-label">Tag</span>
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
            </label>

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

          ${isCrossCurrency && counterAcct
            ? html`
                <div class="fx-bar" data-doc-region="fx-converter">
                  <div class="fx-title">
                    Currency Conversion (${ccy} → ${counterAcct.currencyId})
                  </div>
                  <label class="field">
                    <span class="field-label">
                      Converted Amount (${counterAcct.currencyId})
                    </span>
                    <input
                      type="text"
                      class="te-input te-num"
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
                  <label class="field">
                    <span class="field-label">
                      Exchange Rate (1 ${ccy} = X ${counterAcct.currencyId})
                    </span>
                    <input
                      type="text"
                      class="te-input te-num"
                      .value=${this.fxRateInput}
                      @input=${(e: Event) => {
                        this.fxRateInput = (e.currentTarget as HTMLInputElement).value;
                        this.syncFxTargetFromRate();
                      }}
                    />
                  </label>
                  <label
                    style="display:inline-flex;align-items:center;gap:6px;padding-bottom:6px"
                  >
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
                  @splits-change=${(
                    e: CustomEvent<{ rows: readonly DraftSplitRow[] }>
                  ) => {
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

          <div class="modal-footer">
            <div class="footer-group">
              ${this.editingTransactionId
                ? html`
                    <button
                      type="button"
                      class="te-btn te-btn-danger"
                      data-testid="entry-delete-btn"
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
                            if (out.ok) this.closeModal();
                          },
                        });
                      }}
                    >
                      Delete Transaction
                    </button>
                  `
                : html`
                    <button
                      type="button"
                      class="te-btn"
                      @click=${() => this.resetFields(true)}
                    >
                      Clear Fields
                    </button>
                  `}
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
              ${!this.editingTransactionId
                ? html`
                    <button
                      type="button"
                      class="te-btn"
                      data-testid="entry-save-and-new-btn"
                      @click=${() => this.submitTransaction(true)}
                    >
                      Save & New
                    </button>
                  `
                : nothing}
              <button
                type="submit"
                class="te-btn te-btn-primary"
                data-testid="entry-save-btn"
              >
                ${this.editingTransactionId ? 'Save Changes' : 'Enter Transaction'}
              </button>
            </div>
          </div>
        </form>
      </te-modal>
    `;
  }
}

function rowOrEmpty(v: string): string {
  return v;
}

declare global {
  interface HTMLElementTagNameMap {
    'te-transaction-entry-form': TeTransactionEntryForm;
  }
}
