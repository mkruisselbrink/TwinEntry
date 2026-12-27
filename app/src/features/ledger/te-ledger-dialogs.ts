// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Ledger modal dialog host (`<te-ledger-dialogs>`) coordinating
 * `<te-transaction-entry-form>`, `<te-investment-transaction-dialog>`,
 * `<te-reconcile-setup-dialog>`, `<te-reconciliations-dialog>`, and `<te-loan-dialog>`.
 */

import {
  hasReconciledOrFrozenSplit,
  isInvestmentTransaction,
  isTransactionVoided,
  isVoidReversalTransaction,
  type Account,
  type IsoDate,
  type LedgerState,
} from '@twinentry/core';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import '../../shared/te-investment-transaction-dialog.js';
import type { TeInvestmentTransactionDialog } from '../../shared/te-investment-transaction-dialog.js';
import '../../shared/te-loan-dialog.js';
import type { TeLoanDialog } from '../../shared/te-loan-dialog.js';
import '../../shared/te-reconciliations-dialog.js';
import type { TeReconciliationsDialog } from '../../shared/te-reconciliations-dialog.js';
import { emitLedgerCommand, requestActionConfirmation } from '../../state/command-event.js';
import { LastEnteredDateStore } from '../../state/last-entered-date.js';
import type { InProgressReconciliation } from '../../state/reconciliation-drafts.js';
import './te-deposit-slip-dialog.js';
import type { TeDepositSlipDialog } from './te-deposit-slip-dialog.js';
import './te-reconcile-setup-dialog.js';
import type {
  ReconcileSetupConfirmedDetail,
  TeReconcileSetupDialog,
} from './te-reconcile-setup-dialog.js';
import './te-transaction-entry-form.js';
import type { TeTransactionEntryForm } from './te-transaction-entry-form.js';
import './te-void-transaction-dialog.js';
import type { TeVoidTransactionDialog } from './te-void-transaction-dialog.js';

/**
 * Child dialog host (`<te-ledger-dialogs>`) for all register-scoped modals inside `<te-ledger-pane>`.
 *
 * @fires reconcile-setup-confirmed - Emitted with `{ statementDate, endingBalance }` when reconciliation setup is confirmed.
 */
@customElement('te-ledger-dialogs')
export class TeLedgerDialogs extends LitElement {
  static styles = css`
    :host {
      display: contents;
    }
  `;

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ attribute: false })
  public account!: Account;

  @property({ type: String })
  public referenceDate: IsoDate = '';

  @property({ attribute: false })
  public activeReconciliation: InProgressReconciliation | null = null;

  @property({ attribute: false })
  public lastEnteredDates: LastEnteredDateStore = new LastEnteredDateStore();

  /** Opens the appropriate new-transaction dialog (standard or investment) for the active account. */
  public openNewTransaction(): void {
    if (!this.account) return;
    const resolvedDate = this.lastEnteredDates.resolveDefaultDate(
      this.account.id,
      this.activeReconciliation?.statementDate,
      this.referenceDate,
    );
    if (this.account.type === 'investment') {
      this.investmentDialog?.openNew({
        investmentAccountId: this.account.id,
        initialDate: resolvedDate,
      });
      return;
    }
    if (this.account.type === 'stock') {
      this.investmentDialog?.openNew({
        investmentAccountId: this.account.parentId ?? undefined,
        securityId: this.account.currencyId,
        initialDate: resolvedDate,
      });
      return;
    }
    this.transactionForm?.openNew(resolvedDate);
  }

  /** Opens the appropriate edit dialog (standard or investment) for `transactionId`. */
  public openEditTransaction(transactionId: string): void {
    const tx = this.ledgerState?.transactions[transactionId];
    if (!tx) return;
    if (isInvestmentTransaction(this.ledgerState, tx)) {
      this.investmentDialog?.openEdit(transactionId);
      return;
    }
    this.transactionForm?.openEdit(transactionId);
  }

  /** Opens the batch deposit slip modal for the active account. */
  public openDepositSlip(): void {
    if (!this.account) return;
    const resolvedDate = this.lastEnteredDates.resolveDefaultDate(
      this.account.id,
      this.activeReconciliation?.statementDate,
      this.referenceDate,
    );
    this.depositSlipDialog?.openNew(resolvedDate);
  }

  /** Initiates audit-safe voiding (Path A confirmation or Path B Void Date modal) for `transactionId`. */
  public requestVoidTransaction(transactionId: string): void {
    const tx = this.ledgerState?.transactions[transactionId];
    if (!tx || isInvestmentTransaction(this.ledgerState, tx)) return;
    if (isTransactionVoided(this.ledgerState, tx) || isVoidReversalTransaction(tx)) return;

    if (hasReconciledOrFrozenSplit(tx)) {
      this.voidDialog?.openForTransaction(transactionId);
      return;
    }

    requestActionConfirmation(this, {
      title: 'Void Transaction',
      message:
        'Void this transaction? Its splits will be zeroed to $0.00 and marked VOID (reversible via Unvoid or Cmd/Ctrl+Z).',
      confirmLabel: 'Void Transaction',
      onConfirm: () => {
        const outcome = emitLedgerCommand(this, {
          type: 'void-transaction',
          transactionId,
        });
        this.emitFeedback(
          outcome.ok
            ? 'Transaction voided (Undo available)'
            : (outcome.error ?? 'Could not void transaction.'),
          outcome.ok ? 'info' : 'error',
        );
      },
    });
  }

  /** Unvoids a voided transaction or void-reversal transaction and reports feedback. */
  public unvoidTransaction(transactionId: string): void {
    const outcome = emitLedgerCommand(this, {
      type: 'unvoid-transaction',
      transactionId,
    });
    this.emitFeedback(
      outcome.ok
        ? 'Transaction unvoided (Undo available)'
        : (outcome.error ?? 'Could not unvoid transaction.'),
      outcome.ok ? 'info' : 'error',
    );
  }

  private emitFeedback(message: string, tone: 'info' | 'error'): void {
    this.dispatchEvent(
      new CustomEvent<{ message: string; tone: 'info' | 'error' }>('ledger-feedback', {
        detail: { message, tone },
        bubbles: true,
        composed: true,
      }),
    );
  }

  /** Opens the Loan Details modal for `accountId`. */
  public openLoanDetails(accountId: string): void {
    this.renderRoot.querySelector<TeLoanDialog>('te-loan-dialog')?.openEdit(accountId);
  }

  /** Opens the Statement Reconciliations History dialog for `accountId`. */
  public openReconciliations(accountId: string): void {
    this.reconciliationsDialog?.openForAccount(accountId);
  }

  /** Opens the Statement Reconciliation Setup dialog seeded with any active draft. */
  public openReconcileSetup(): void {
    this.reconcileSetupDialog?.openSetup(this.activeReconciliation ?? undefined);
  }

  private get reconcileSetupDialog(): TeReconcileSetupDialog | null {
    return this.renderRoot.querySelector<TeReconcileSetupDialog>('te-reconcile-setup-dialog');
  }

  private get reconciliationsDialog(): TeReconciliationsDialog | null {
    return this.renderRoot.querySelector<TeReconciliationsDialog>('te-reconciliations-dialog');
  }

  private get transactionForm(): TeTransactionEntryForm | null {
    return this.renderRoot.querySelector<TeTransactionEntryForm>('te-transaction-entry-form');
  }

  private get investmentDialog(): TeInvestmentTransactionDialog | null {
    return this.renderRoot.querySelector<TeInvestmentTransactionDialog>(
      'te-investment-transaction-dialog',
    );
  }

  private get depositSlipDialog(): TeDepositSlipDialog | null {
    return this.renderRoot.querySelector<TeDepositSlipDialog>('te-deposit-slip-dialog');
  }

  private get voidDialog(): TeVoidTransactionDialog | null {
    return this.renderRoot.querySelector<TeVoidTransactionDialog>('te-void-transaction-dialog');
  }

  protected override render() {
    if (!this.ledgerState || !this.account) return nothing;
    const acct = this.account;
    const defaultDate = this.lastEnteredDates.resolveDefaultDate(
      acct.id,
      this.activeReconciliation?.statementDate,
      this.referenceDate,
    );

    return html`
      <te-transaction-entry-form
        .ledgerState=${this.ledgerState}
        .account=${acct}
        .referenceDate=${this.referenceDate}
        .defaultDate=${defaultDate}
        @request-void-transaction=${(e: CustomEvent<{ transactionId: string }>) => {
          e.stopPropagation();
          this.requestVoidTransaction(e.detail.transactionId);
        }}
        @transaction-created=${(e: CustomEvent<{ postDate: IsoDate }>) => {
          this.lastEnteredDates.record(acct.id, e.detail.postDate);
        }}
      ></te-transaction-entry-form>

      <te-deposit-slip-dialog
        .ledgerState=${this.ledgerState}
        .account=${acct}
        .referenceDate=${this.referenceDate}
        .defaultDate=${defaultDate}
        @transaction-created=${(e: CustomEvent<{ postDate: IsoDate }>) => {
          this.lastEnteredDates.record(acct.id, e.detail.postDate);
        }}
      ></te-deposit-slip-dialog>

      <te-void-transaction-dialog
        .ledgerState=${this.ledgerState}
        .referenceDate=${this.referenceDate}
      ></te-void-transaction-dialog>

      <te-investment-transaction-dialog
        .ledgerState=${this.ledgerState}
        .defaultInvestmentAccountId=${
          acct.type === 'investment'
            ? acct.id
            : acct.type === 'stock' && acct.parentId
              ? acct.parentId
              : ''
        }
        .preferredSecurityId=${acct.type === 'stock' ? acct.currencyId : ''}
        .referenceDate=${this.referenceDate}
        .defaultDate=${defaultDate}
        @transaction-created=${(e: CustomEvent<{ postDate: IsoDate }>) => {
          this.lastEnteredDates.record(acct.id, e.detail.postDate);
        }}
      ></te-investment-transaction-dialog>

      <te-reconcile-setup-dialog
        .ledgerState=${this.ledgerState}
        .account=${acct}
        .referenceDate=${this.referenceDate}
        @reconcile-setup-confirmed=${(e: CustomEvent<ReconcileSetupConfirmedDetail>) => {
          e.stopPropagation();
          this.dispatchEvent(
            new CustomEvent<ReconcileSetupConfirmedDetail>('reconcile-setup-confirmed', {
              detail: e.detail,
              bubbles: true,
              composed: false,
            }),
          );
        }}
        @open-reconciliations-history=${() => {
          this.reconciliationsDialog?.openForAccount(acct.id);
        }}
      ></te-reconcile-setup-dialog>

      <te-reconciliations-dialog
        .ledgerState=${this.ledgerState}
        .account=${acct}
      ></te-reconciliations-dialog>

      <te-loan-dialog
        .ledgerState=${this.ledgerState}
        .referenceDate=${this.referenceDate}
      ></te-loan-dialog>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-ledger-dialogs': TeLedgerDialogs;
  }
}
