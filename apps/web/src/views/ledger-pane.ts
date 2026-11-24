// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Self-contained Account Register Pane (`<te-ledger-pane>`) supporting:
 * - Virtualized 50k+ row ledger (`<te-virtual-ledger>`),
 * - Live search/filter (current account or global *All Accounts*),
 * - Statement Reconciliation mode (`Statement Date`, `Ending Balance`, live `Difference -> 0.00`),
 * - Keyboard-first inline transaction entry with Payee last-transaction autofill,
 * - Expandable inline multi-row Split Editor & automatic two-way Multi-Currency FX converter.
 */

import {
  ZERO_RATIONAL,
  absRational,
  addDaysIso,
  addRational,
  computeAccountBalances,
  computeAccountRegisterRows,
  divRational,
  findPayeeAutofillTemplate,
  formatAccountPath,
  formatDecimal,
  formatMoney,
  isCategoryAccountType,
  isNegativeRational,
  isPositiveRational,
  isStandardRootAccountId,
  isValidIsoDate,
  lookupExchangeRate,
  mulRational,
  negRational,
  parseAmountExpression,
  quantizeRational,
  subRational,
  type Account,
  type IsoDate,
  type LedgerCommand,
  type LedgerState,
  type Rational,
  type ReconcileState,
  type RegisterRow,
  type Split,
} from '@twinentry/core';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';

interface DraftSplitRow {
  readonly key: string;
  accountId: string;
  memo: string;
  decreaseInput: string;
  increaseInput: string;
  fxTargetSharesInput: string;
}

@customElement('te-ledger-pane')
export class TeLedgerPane extends LitElement {
  static styles = [
    teTokensCss,
    css`
      :host {
        display: flex;
        flex-direction: column;
        height: 100%;
        min-width: 0;
        gap: 8px;
        padding: 10px 12px;
      }

      .toolbar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
      }

      .toolbar-spacer {
        flex: 1;
      }

      .reconcile-bar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 12px;
        padding: 8px 12px;
        background: var(--_te-warning-bg);
        border: 1px solid var(--_te-warning);
        border-radius: var(--_te-radius-md);
        font-size: 12px;
      }

      .reconcile-bar.balanced {
        background: var(--_te-positive-bg);
        border-color: var(--_te-positive);
      }

      .ledger-wrap {
        flex: 1;
        min-height: 180px;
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

      .fx-bar,
      .split-panel {
        padding: 8px 10px;
        border-radius: var(--_te-radius-sm);
        background: var(--_te-bg-subtle);
        border: 1px solid var(--_te-border);
        font-size: 12px;
      }

      .fx-bar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 10px;
      }

      .split-row {
        display: grid;
        grid-template-columns: minmax(180px, 1.6fr) minmax(130px, 1.3fr) 105px 105px auto;
        gap: 6px;
        align-items: center;
        margin-top: 6px;
      }

      .split-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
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

  @property({ type: String })
  public accountId = 'A000001';

  @property({ type: String })
  public referenceDate: IsoDate = '2026-04-15';

  @property({ type: String })
  public externalSearchQuery = '';

  @property({ type: String })
  public externalCategoryFilter = '';

  @property({ type: String })
  public externalStartDate = '';

  @property({ type: String })
  public externalEndDate = '';

  @property({ type: Boolean })
  public externalAllAccounts = false;

  @state()
  private searchQuery = '';

  @state()
  private statusFilter: 'all' | 'unreconciled' | 'cleared' = 'all';

  @state()
  private searchAllAccounts = false;

  @state()
  private selectedTransactionId = '';

  @state()
  private editingTransactionId: string | null = null;

  // Reconciliation mode state
  @state()
  private reconciling = false;

  @state()
  private statementDate: IsoDate = '';

  @state()
  private statementEndingInput = '';

  // Entry form state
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

  protected willUpdate(changed: Map<string, unknown>): void {
    if (!this.entryDate && this.referenceDate) {
      this.entryDate = this.referenceDate;
    }
    if (changed.has('externalSearchQuery') && this.externalSearchQuery !== undefined) {
      this.searchQuery = this.externalSearchQuery;
    }
    if (changed.has('externalAllAccounts')) {
      this.searchAllAccounts = this.externalAllAccounts;
    }
    if (changed.has('accountId')) {
      this.reconciling = false;
      this.resetEntryForm();
    }
  }

  private emitDispatchCommand(command: LedgerCommand): void {
    this.dispatchEvent(
      new CustomEvent('ledger-command', {
        detail: command,
        bubbles: true,
        composed: true,
      })
    );
  }

  private emitAccountChange(nextAccountId: string): void {
    this.dispatchEvent(
      new CustomEvent('account-change', {
        detail: { accountId: nextAccountId },
        bubbles: true,
        composed: true,
      })
    );
  }

  private get currentAccount(): Account | undefined {
    return this.ledgerState?.accounts[this.accountId];
  }

  private smallestFractionFor(commodityId: string): number {
    return (
      this.ledgerState.currencies[commodityId]?.smallestAccountFraction ??
      this.ledgerState.securities[commodityId]?.smallestAccountFraction ??
      100
    );
  }

  private resetEntryForm(): void {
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

  private loadTransactionIntoForm(transactionId: string): void {
    const tx = this.ledgerState.transactions[transactionId];
    const acct = this.currentAccount;
    if (!tx || !acct) return;

    const primarySplit =
      tx.splits.find((s) => s.accountId === acct.id) ?? tx.splits[0];
    if (!primarySplit) return;

    const others = tx.splits.filter((s) => s.id !== primarySplit.id);
    this.editingTransactionId = tx.id;
    this.selectedTransactionId = tx.id;
    this.entryDate = tx.postDate;
    this.entryNumber = primarySplit.number ?? '';
    const pId =
      primarySplit.payeeId || tx.splits.find((s) => Boolean(s.payeeId))?.payeeId || '';
    this.entryPayeeName = pId ? (this.ledgerState.payees[pId]?.name ?? '') : '';
    this.entryTagId = primarySplit.tagIds[0] ?? '';
    this.entryMemo = primarySplit.memo || tx.memo || '';

    const decimals = Math.round(
      Math.log10(Math.max(1, this.smallestFractionFor(acct.currencyId)))
    );
    if (isNegativeRational(primarySplit.shares)) {
      this.entryDecrease = formatDecimal(absRational(primarySplit.shares), decimals, {
        groupThousands: false,
      });
      this.entryIncrease = '';
    } else {
      this.entryIncrease = formatDecimal(primarySplit.shares, decimals, {
        groupThousands: false,
      });
      this.entryDecrease = '';
    }

    if (others.length > 1) {
      this.splitMode = true;
      this.entryCounterAccountId = '';
      this.draftSplits = others.map((o, i) => ({
        key: `sp-${i}-${o.id}`,
        accountId: o.accountId,
        memo: o.memo ?? '',
        decreaseInput: isPositiveRational(o.value)
          ? formatDecimal(o.value, 2, { groupThousands: false })
          : '',
        increaseInput: isNegativeRational(o.value)
          ? formatDecimal(absRational(o.value), 2, { groupThousands: false })
          : '',
        fxTargetSharesInput: formatDecimal(absRational(o.shares), 2, {
          groupThousands: false,
        }),
      }));
    } else {
      this.splitMode = false;
      this.draftSplits = [];
      const counter = others[0];
      this.entryCounterAccountId = counter?.accountId ?? '';
      if (counter) {
        const counterAcct = this.ledgerState.accounts[counter.accountId];
        if (counterAcct && counterAcct.currencyId !== acct.currencyId) {
          this.fxTargetAmountInput = formatDecimal(absRational(counter.shares), 2, {
            groupThousands: false,
          });
          if (primarySplit.shares.num !== 0n) {
            const implied = divRational(
              absRational(counter.shares),
              absRational(primarySplit.shares)
            );
            this.fxRateInput = formatDecimal(implied, 4, { groupThousands: false });
          }
        }
      }
    }
    this.formError = '';
  }

  private handlePayeeInput(value: string): void {
    this.entryPayeeName = value;
    if (this.editingTransactionId) return;

    const matchedPayee = Object.values(this.ledgerState.payees).find(
      (p) => p.name.toLowerCase() === value.trim().toLowerCase()
    );
    if (!matchedPayee) return;

    const template = findPayeeAutofillTemplate(
      this.ledgerState,
      matchedPayee.id,
      this.accountId
    );
    if (!template) return;

    if (!this.entryCounterAccountId && template.defaultCategoryOrAccountId) {
      this.entryCounterAccountId = template.defaultCategoryOrAccountId;
      this.prefillFxIfCrossCurrency(template.defaultCategoryOrAccountId);
    }
    if (!this.entryDecrease && !this.entryIncrease && template.lastAmountInCurrentAccount) {
      const amt = template.lastAmountInCurrentAccount;
      if (isNegativeRational(amt)) {
        this.entryDecrease = formatDecimal(absRational(amt), 2, { groupThousands: false });
      } else if (isPositiveRational(amt)) {
        this.entryIncrease = formatDecimal(amt, 2, { groupThousands: false });
      }
    }
  }

  private prefillFxIfCrossCurrency(counterAccountId: string): void {
    const acct = this.currentAccount;
    const counterAcct = this.ledgerState.accounts[counterAccountId];
    if (!acct || !counterAcct || acct.currencyId === counterAcct.currencyId) {
      this.fxRateInput = '';
      this.fxTargetAmountInput = '';
      return;
    }
    const rate = lookupExchangeRate(
      this.ledgerState,
      acct.currencyId,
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
      this.fxTargetAmountInput = formatDecimal(mulRational(primaryAbs, rate), 2, {
        groupThousands: false,
      });
    }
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

  private toggleSplitEditor(): void {
    if (!this.splitMode) {
      const signed = this.parsedPrimarySignedAmount() ?? ZERO_RATIONAL;
      const absStr =
        signed.num !== 0n
          ? formatDecimal(absRational(signed), 2, { groupThousands: false })
          : '';
      this.splitMode = true;
      if (this.draftSplits.length === 0) {
        this.draftSplits = [
          {
            key: `sp-${Date.now()}-1`,
            accountId: this.entryCounterAccountId,
            memo: '',
            decreaseInput: isNegativeRational(signed) ? absStr : '',
            increaseInput: isPositiveRational(signed) ? absStr : '',
            fxTargetSharesInput: '',
          },
          {
            key: `sp-${Date.now()}-2`,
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
    // Sum of counter split values must equal -primarySigned so primary + counters == 0
    const targetCounterSum = negRational(primarySigned);
    let currentCounterSum = ZERO_RATIONAL;

    for (const row of this.draftSplits) {
      const expOut = row.decreaseInput.trim()
        ? parseAmountExpression(row.decreaseInput)
        : null;
      const incIn = row.increaseInput.trim()
        ? parseAmountExpression(row.increaseInput)
        : null;
      // When primary account decreases (-100), counter expense splits have positive value (+100)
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
    const formatted = formatDecimal(absRational(rem), 2, { groupThousands: false });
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

  private submitEntryForm(ev?: Event): void {
    ev?.preventDefault();
    this.formError = '';

    const acct = this.currentAccount;
    if (!acct) return;
    if (!isValidIsoDate(this.entryDate)) {
      this.formError = 'Enter a valid YYYY-MM-DD date.';
      return;
    }

    const signedPrimary = this.parsedPrimarySignedAmount();
    if (!signedPrimary || signedPrimary.num === 0n) {
      this.formError = 'Enter a Decrease or Increase amount.';
      return;
    }

    const acctSf = this.smallestFractionFor(acct.currencyId);
    const quantizedPrimary = quantizeRational(signedPrimary, acctSf);

    // Resolve or create payee if entered
    let payeeId: string | undefined;
    const trimmedPayee = this.entryPayeeName.trim();
    if (trimmedPayee) {
      const existingPayee = Object.values(this.ledgerState.payees).find(
        (p) => p.name.toLowerCase() === trimmedPayee.toLowerCase()
      );
      if (existingPayee) {
        payeeId = existingPayee.id;
      } else {
        this.emitDispatchCommand({
          type: 'upsert-payee',
          payee: { name: trimmedPayee },
        });
        // Look up newly created payee on updated ledgerState
        const created = Object.values(this.ledgerState.payees).find(
          (p) => p.name.toLowerCase() === trimmedPayee.toLowerCase()
        );
        payeeId = created?.id;
      }
    }

    const existingTx = this.editingTransactionId
      ? this.ledgerState.transactions[this.editingTransactionId]
      : undefined;
    const existingPrimarySplit = existingTx?.splits.find((s) => s.accountId === acct.id);
    const tagIds = this.entryTagId ? [this.entryTagId] : [];

    const splits: Array<Omit<Split, 'id'> & { id?: string }> = [
      {
        id: existingPrimarySplit?.id,
        accountId: acct.id,
        payeeId,
        tagIds,
        reconcileState: existingPrimarySplit?.reconcileState ?? 'not-reconciled',
        reconcileDate: existingPrimarySplit?.reconcileDate,
        value: quantizedPrimary,
        shares: quantizedPrimary,
        memo: this.entryMemo.trim(),
        number: this.entryNumber.trim(),
      },
    ];

    if (this.splitMode) {
      const activeRows = this.draftSplits.filter(
        (r) => r.accountId && (r.decreaseInput.trim() || r.increaseInput.trim())
      );
      if (activeRows.length === 0) {
        this.formError = 'Add at least one split line with a category/account and amount.';
        return;
      }
      const unassigned = this.computeSplitUnassigned();
      if (quantizeRational(unassigned, acctSf).num !== 0n) {
        this.formError = `Splits have an unassigned remainder of ${formatMoney(unassigned, acct.currencyId, acctSf)}.`;
        return;
      }

      for (const r of activeRows) {
        const expOut = r.decreaseInput.trim()
          ? parseAmountExpression(r.decreaseInput)
          : null;
        const incIn = r.increaseInput.trim()
          ? parseAmountExpression(r.increaseInput)
          : null;
        const rawVal = expOut
          ? absRational(expOut)
          : incIn
            ? negRational(absRational(incIn))
            : ZERO_RATIONAL;
        const val = quantizeRational(rawVal, acctSf);
        const targetAcct = this.ledgerState.accounts[r.accountId];
        let targetShares = val;
        if (targetAcct && targetAcct.currencyId !== acct.currencyId) {
          const rate = lookupExchangeRate(
            this.ledgerState,
            acct.currencyId,
            targetAcct.currencyId,
            this.entryDate
          );
          if (!rate) {
            this.formError = `Missing exchange rate for ${acct.currencyId} → ${targetAcct.currencyId}.`;
            return;
          }
          targetShares = quantizeRational(
            mulRational(val, rate),
            this.smallestFractionFor(targetAcct.currencyId)
          );
        }

        splits.push({
          accountId: r.accountId,
          payeeId,
          tagIds,
          reconcileState: 'not-reconciled',
          value: val,
          shares: targetShares,
          memo: r.memo.trim(),
        });
      }
    } else {
      if (!this.entryCounterAccountId) {
        this.formError = 'Select a Category or Transfer Account.';
        return;
      }
      const counterAcct = this.ledgerState.accounts[this.entryCounterAccountId];
      const counterVal = negRational(quantizedPrimary);
      let counterShares = counterVal;

      if (counterAcct && counterAcct.currencyId !== acct.currencyId) {
        const parsedTargetAbs = this.fxTargetAmountInput.trim()
          ? parseAmountExpression(this.fxTargetAmountInput)
          : null;
        const parsedRate = this.fxRateInput.trim()
          ? parseAmountExpression(this.fxRateInput)
          : null;
        const counterSf = this.smallestFractionFor(counterAcct.currencyId);

        if (parsedTargetAbs && parsedTargetAbs.num > 0n) {
          const absShares = quantizeRational(absRational(parsedTargetAbs), counterSf);
          counterShares = isNegativeRational(counterVal) ? negRational(absShares) : absShares;
        } else if (parsedRate && parsedRate.num > 0n) {
          counterShares = quantizeRational(mulRational(counterVal, parsedRate), counterSf);
        }

        if (this.saveFxToPriceTable && quantizedPrimary.num !== 0n && counterShares.num !== 0n) {
          const impliedRate = divRational(
            absRational(counterShares),
            absRational(quantizedPrimary)
          );
          this.emitDispatchCommand({
            type: 'upsert-price',
            price: {
              fromId: acct.currencyId,
              toId: counterAcct.currencyId,
              date: this.entryDate,
              rate: impliedRate,
              source: 'Transaction',
            },
          });
        }
      }

      splits.push({
        accountId: this.entryCounterAccountId,
        payeeId,
        tagIds,
        reconcileState: 'not-reconciled',
        value: counterVal,
        shares: counterShares,
        memo: this.entryMemo.trim(),
      });
    }

    this.emitDispatchCommand({
      type: 'upsert-transaction',
      transaction: {
        id: this.editingTransactionId ?? undefined,
        postDate: this.entryDate,
        commodity: acct.currencyId,
        memo: this.entryMemo.trim(),
        splits,
      },
    });

    this.resetEntryForm();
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

  private handleToggleRowReconcile(row: RegisterRow): void {
    const nextState: ReconcileState =
      row.reconcileState === 'not-reconciled'
        ? 'cleared'
        : row.reconcileState === 'cleared'
          ? this.reconciling
            ? 'not-reconciled'
            : 'reconciled'
          : 'not-reconciled';
    this.emitDispatchCommand({
      type: 'set-split-reconcile-state',
      transactionId: row.transactionId,
      splitId: row.splitId,
      reconcileState: nextState,
      reconcileDate: nextState === 'reconciled' ? this.referenceDate : undefined,
    });
  }

  private startReconciliation(): void {
    const summary = computeAccountBalances(this.ledgerState);
    const bal = summary.byAccount[this.accountId];
    this.reconciling = true;
    this.statementDate = this.referenceDate;
    this.statementEndingInput = bal
      ? formatDecimal(bal.nativeCleared, 2, { groupThousands: false })
      : '0.00';
  }

  private finishReconciliation(): void {
    const acct = this.currentAccount;
    if (!acct) return;
    const ending = parseAmountExpression(this.statementEndingInput);
    if (!ending || !isValidIsoDate(this.statementDate)) return;
    this.emitDispatchCommand({
      type: 'finish-reconciliation',
      accountId: acct.id,
      statementDate: this.statementDate,
      endingBalance: quantizeRational(ending, this.smallestFractionFor(acct.currencyId)),
    });
    this.reconciling = false;
  }

  protected render() {
    if (!this.ledgerState) return nothing;
    const acct = this.currentAccount;
    if (!acct) return html`<div>Select an account to view its register.</div>`;

    const ccy = acct.currencyId;
    const sf = this.smallestFractionFor(ccy);

    const registerAccounts = Object.values(this.ledgerState.accounts)
      .filter((a) => !isStandardRootAccountId(a.id) && !isCategoryAccountType(a.type) && !a.closed)
      .sort((a, b) => a.name.localeCompare(b.name));

    const allSelectableCounterAccounts = Object.values(this.ledgerState.accounts)
      .filter((a) => !isStandardRootAccountId(a.id) && a.id !== acct.id && !a.closed)
      .sort((a, b) =>
        isCategoryAccountType(a.type) !== isCategoryAccountType(b.type)
          ? isCategoryAccountType(a.type)
            ? -1
            : 1
          : formatAccountPath(this.ledgerState.accounts, a.id).localeCompare(
              formatAccountPath(this.ledgerState.accounts, b.id)
            )
      );

    let rows: RegisterRow[] = [];
    if (this.searchAllAccounts) {
      for (const a of registerAccounts) {
        rows.push(...computeAccountRegisterRows(this.ledgerState, a.id));
      }
      rows.sort((a, b) => a.postDate.localeCompare(b.postDate));
    } else {
      rows = computeAccountRegisterRows(this.ledgerState, acct.id);
    }

    const q = this.searchQuery.trim().toLowerCase();
    const filteredRows = rows.filter((r) => {
      if (this.statusFilter === 'unreconciled' && r.reconcileState === 'reconciled') {
        return false;
      }
      if (this.statusFilter === 'cleared' && r.reconcileState !== 'cleared') {
        return false;
      }
      if (this.externalCategoryFilter) {
        const tx = this.ledgerState.transactions[r.transactionId];
        if (!tx?.splits.some((s) => s.accountId === this.externalCategoryFilter)) {
          return false;
        }
      }
      if (this.externalStartDate && r.postDate < this.externalStartDate) return false;
      if (this.externalEndDate && r.postDate > this.externalEndDate) return false;
      if (!q) return true;
      return (
        r.payeeName.toLowerCase().includes(q) ||
        r.counterAccountLabel.toLowerCase().includes(q) ||
        r.memo.toLowerCase().includes(q) ||
        r.number.toLowerCase().includes(q) ||
        r.postDate.includes(q)
      );
    });

    const summary = computeAccountBalances(this.ledgerState, this.statementDate || undefined);
    const acctBal = summary.byAccount[acct.id];

    // Reconcile difference calculation
    const targetEnding =
      this.reconciling && this.statementEndingInput.trim()
        ? (parseAmountExpression(this.statementEndingInput) ?? ZERO_RATIONAL)
        : ZERO_RATIONAL;
    const clearedAsOfStmt = acctBal?.nativeCleared ?? ZERO_RATIONAL;
    const reconcileDiff = subRational(targetEnding, clearedAsOfStmt);
    const isReconcileBalanced = quantizeRational(reconcileDiff, sf).num === 0n;

    const counterAcct = this.entryCounterAccountId
      ? this.ledgerState.accounts[this.entryCounterAccountId]
      : undefined;
    const isCrossCurrency =
      !this.splitMode && Boolean(counterAcct && counterAcct.currencyId !== ccy);

    const splitUnassigned = this.splitMode ? this.computeSplitUnassigned() : ZERO_RATIONAL;

    return html`
      <div class="toolbar">
        <select
          class="te-select"
          aria-label="Active ledger account"
          .value=${acct.id}
          @change=${(e: Event) =>
            this.emitAccountChange((e.currentTarget as HTMLSelectElement).value)}
        >
          ${registerAccounts.map(
            (a) => html`<option value=${a.id}>${a.name} (${a.currencyId})</option>`
          )}
        </select>

        <input
          type="search"
          class="te-input"
          style="min-width:210px"
          placeholder="Search payee, category, memo, #…"
          aria-label="Filter transactions"
          .value=${this.searchQuery}
          @input=${(e: Event) => {
            this.searchQuery = (e.currentTarget as HTMLInputElement).value;
          }}
        />

        <select
          class="te-select"
          aria-label="Status filter"
          .value=${this.statusFilter}
          @change=${(e: Event) => {
            this.statusFilter = (e.currentTarget as HTMLSelectElement).value as
              | 'all'
              | 'unreconciled'
              | 'cleared';
          }}
        >
          <option value="all">All Statuses</option>
          <option value="unreconciled">Unreconciled & Cleared</option>
          <option value="cleared">Cleared Only</option>
        </select>

        <label style="display:inline-flex;align-items:center;gap:5px;font-size:12px">
          <input
            type="checkbox"
            .checked=${this.searchAllAccounts}
            @change=${(e: Event) => {
              this.searchAllAccounts = (e.currentTarget as HTMLInputElement).checked;
            }}
          />
          All accounts
        </label>

        <div class="toolbar-spacer"></div>

        <span style="font-size:12px;color:var(--_te-text-muted)">
          Cleared:
          <strong class="te-num">${formatMoney(acctBal?.nativeCleared ?? ZERO_RATIONAL, ccy, sf)}</strong>
          · Balance:
          <strong class="te-num">${formatMoney(acctBal?.nativeTotal ?? ZERO_RATIONAL, ccy, sf)}</strong>
        </span>

        ${!this.reconciling
          ? html`
              <button
                type="button"
                class="te-btn"
                data-testid="start-reconcile-btn"
                @click=${() => this.startReconciliation()}
              >
                Reconcile…
              </button>
            `
          : nothing}
      </div>

      ${this.reconciling
        ? html`
            <div
              class="reconcile-bar ${isReconcileBalanced ? 'balanced' : ''}"
              data-doc-region="reconcile-banner"
            >
              <strong>Reconcile ${acct.name}</strong>
              <label>
                Statement Date:
                <input
                  type="date"
                  class="te-input"
                  .value=${this.statementDate}
                  @input=${(e: Event) => {
                    this.statementDate = (e.currentTarget as HTMLInputElement).value;
                  }}
                />
              </label>
              <span>
                Starting:
                <strong class="te-num">
                  ${formatMoney(acctBal?.nativeReconciled ?? ZERO_RATIONAL, ccy, sf)}
                </strong>
              </span>
              <label>
                Ending Balance (${ccy}):
                <input
                  type="text"
                  class="te-input te-num"
                  style="width:110px"
                  data-testid="reconcile-ending-input"
                  .value=${this.statementEndingInput}
                  @input=${(e: Event) => {
                    this.statementEndingInput = (e.currentTarget as HTMLInputElement).value;
                  }}
                />
              </label>
              <span>
                Cleared:
                <strong class="te-num">${formatMoney(clearedAsOfStmt, ccy, sf)}</strong>
              </span>
              <span class="te-badge ${isReconcileBalanced ? 'te-badge-ok' : 'te-badge-warn'}">
                Difference: ${formatMoney(reconcileDiff, ccy, sf)}
              </span>
              <div class="toolbar-spacer"></div>
              <button
                type="button"
                class="te-btn te-btn-primary te-btn-sm"
                data-testid="finish-reconcile-btn"
                ?disabled=${!isReconcileBalanced}
                @click=${() => this.finishReconciliation()}
              >
                Finish Reconciliation
              </button>
              <button
                type="button"
                class="te-btn te-btn-sm"
                @click=${() => {
                  this.reconciling = false;
                }}
              >
                Cancel
              </button>
            </div>
          `
        : nothing}

      <div class="ledger-wrap" data-doc-region="ledger-grid">
        <te-virtual-ledger
          .rows=${filteredRows}
          .currencyId=${ccy}
          .smallestFraction=${sf}
          .selectedTransactionId=${this.selectedTransactionId}
          .tagsById=${this.ledgerState.tags}
          ariaLabel="${acct.name} register"
          @select-row=${(e: CustomEvent<RegisterRow>) => {
            this.selectedTransactionId = e.detail.transactionId;
          }}
          @edit-row=${(e: CustomEvent<RegisterRow>) => {
            this.loadTransactionIntoForm(e.detail.transactionId);
          }}
          @toggle-reconcile=${(e: CustomEvent<RegisterRow>) => {
            this.handleToggleRowReconcile(e.detail);
          }}
        ></te-virtual-ledger>
      </div>

      <form
        class="entry-card"
        data-doc-region="ledger-entry-bar"
        @submit=${(e: Event) => this.submitEntryForm(e)}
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
              list="payees-list-${acct.id}"
              placeholder="Payee (autofills last)"
              aria-label="Payee"
              data-testid="entry-payee-input"
              .value=${this.entryPayeeName}
              @input=${(e: Event) =>
                this.handlePayeeInput((e.currentTarget as HTMLInputElement).value)}
            />
            <datalist id="payees-list-${acct.id}">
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
              <option value="">
                ${this.splitMode
                  ? `Split (${this.draftSplits.length} rows)`
                  : 'Category / Transfer…'}
              </option>
              ${allSelectableCounterAccounts.map(
                (c) =>
                  html`<option value=${c.id}>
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
            <option value="">No Tag</option>
            ${Object.values(this.ledgerState.tags).map(
              (t) => html`<option value=${t.id}>${t.name}</option>`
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
              if (isCrossCurrency && this.fxRateInput) {
                const mag = this.parsedPrimaryMagnitude();
                const r = parseAmountExpression(this.fxRateInput);
                if (mag && r) {
                  this.fxTargetAmountInput = formatDecimal(mulRational(mag, r), 2, {
                    groupThousands: false,
                  });
                }
              }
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
                      if (this.editingTransactionId) {
                        this.emitDispatchCommand({
                          type: 'delete-transaction',
                          transactionId: this.editingTransactionId,
                        });
                        this.resetEntryForm();
                      }
                    }}
                  >
                    Del
                  </button>
                `
              : nothing}
            <button
              type="button"
              class="te-btn te-btn-sm"
              @click=${() => this.resetEntryForm()}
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
                      this.fxTargetAmountInput = (e.currentTarget as HTMLInputElement).value;
                      const t = parseAmountExpression(this.fxTargetAmountInput);
                      const p = this.parsedPrimaryMagnitude();
                      if (t && p && p.num > 0n) {
                        this.fxRateInput = formatDecimal(divRational(absRational(t), p), 4, {
                          groupThousands: false,
                        });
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
                      const r = parseAmountExpression(this.fxRateInput);
                      const p = this.parsedPrimaryMagnitude();
                      if (r && p) {
                        this.fxTargetAmountInput = formatDecimal(mulRational(p, r), 2, {
                          groupThousands: false,
                        });
                      }
                    }}
                  />
                </label>
                <label style="display:inline-flex;align-items:center;gap:4px">
                  <input
                    type="checkbox"
                    .checked=${this.saveFxToPriceTable}
                    @change=${(e: Event) => {
                      this.saveFxToPriceTable = (e.currentTarget as HTMLInputElement).checked;
                    }}
                  />
                  Save rate to Price Table
                </label>
              </div>
            `
          : nothing}

        ${this.splitMode
          ? html`
              <div class="split-panel" data-doc-region="split-editor">
                <div class="split-head">
                  <strong>Split Lines (in ${ccy})</strong>
                  <div style="display:flex;align-items:center;gap:8px">
                    <span
                      class="te-badge ${quantizeRational(splitUnassigned, sf).num === 0n
                        ? 'te-badge-ok'
                        : 'te-badge-warn'}"
                    >
                      Unassigned: ${formatMoney(splitUnassigned, ccy, sf)}
                    </span>
                    <button
                      type="button"
                      class="te-btn te-btn-sm"
                      @click=${() => {
                        this.draftSplits = [
                          ...this.draftSplits,
                          {
                            key: `sp-${Date.now()}-${this.draftSplits.length}`,
                            accountId: '',
                            memo: '',
                            decreaseInput: '',
                            increaseInput: '',
                            fxTargetSharesInput: '',
                          },
                        ];
                      }}
                    >
                      + Add Split Line
                    </button>
                  </div>
                </div>

                ${this.draftSplits.map(
                  (sp, idx) => html`
                    <div class="split-row">
                      <select
                        class="te-select"
                        aria-label="Split ${idx + 1} category"
                        data-testid="split-account-${idx}"
                        .value=${sp.accountId}
                        @change=${(e: Event) => {
                          const next = [...this.draftSplits];
                          next[idx] = {
                            ...sp,
                            accountId: (e.currentTarget as HTMLSelectElement).value,
                          };
                          this.draftSplits = next;
                        }}
                      >
                        <option value="">Select category / account…</option>
                        ${allSelectableCounterAccounts.map(
                          (c) =>
                            html`<option value=${c.id}>
                              ${formatAccountPath(this.ledgerState.accounts, c.id)}
                            </option>`
                        )}
                      </select>

                      <input
                        type="text"
                        class="te-input"
                        placeholder="Split memo"
                        .value=${sp.memo}
                        @input=${(e: Event) => {
                          const next = [...this.draftSplits];
                          next[idx] = {
                            ...sp,
                            memo: (e.currentTarget as HTMLInputElement).value,
                          };
                          this.draftSplits = next;
                        }}
                      />

                      <input
                        type="text"
                        class="te-input te-num"
                        placeholder="Expense / Out"
                        data-testid="split-expense-${idx}"
                        .value=${sp.decreaseInput}
                        @input=${(e: Event) => {
                          const v = (e.currentTarget as HTMLInputElement).value;
                          const next = [...this.draftSplits];
                          next[idx] = {
                            ...sp,
                            decreaseInput: v,
                            increaseInput: v.trim() ? '' : sp.increaseInput,
                          };
                          this.draftSplits = next;
                        }}
                      />

                      <input
                        type="text"
                        class="te-input te-num"
                        placeholder="Income / In"
                        .value=${sp.increaseInput}
                        @input=${(e: Event) => {
                          const v = (e.currentTarget as HTMLInputElement).value;
                          const next = [...this.draftSplits];
                          next[idx] = {
                            ...sp,
                            increaseInput: v,
                            decreaseInput: v.trim() ? '' : sp.decreaseInput,
                          };
                          this.draftSplits = next;
                        }}
                      />

                      <div style="display:flex;gap:4px">
                        <button
                          type="button"
                          class="te-btn te-btn-sm"
                          title="Assign remaining unassigned balance to this split"
                          @click=${() => this.fillRemainderIntoSplit(idx)}
                        >
                          Remainder
                        </button>
                        <button
                          type="button"
                          class="te-btn te-btn-sm"
                          @click=${() => {
                            this.draftSplits = this.draftSplits.filter((_, i) => i !== idx);
                          }}
                        >
                          ×
                        </button>
                      </div>
                    </div>
                  `
                )}
              </div>
            `
          : nothing}

        ${this.formError ? html`<div class="error-msg">${this.formError}</div>` : nothing}
      </form>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-ledger-pane': TeLedgerPane;
  }
}
