// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Lit `ReactiveController` handling transaction submission, reconciled-split
 * confirmation guards, void/unvoid, and delete commands for `<te-transaction-entry-form>`.
 */

import {
  KVP_VOIDED,
  KVP_VOIDED_YES,
  buildCounterSplitsFromDraftForm,
  buildTransactionFromDraft,
  detectReconciledSplitImpact,
  findPayeeByName,
  hasReconciledOrFrozenSplit,
  isInvestmentTransaction,
  isTransactionVoided,
  isVoidReversalTransaction,
  type Account,
  type BuiltRegisterTransaction,
  type IsoDate,
  type LedgerState,
  type Payee,
} from '@twinentry/core';
import type { ReactiveController, ReactiveControllerHost } from 'lit';
import { emitLedgerCommand, requestActionConfirmation } from '../../state/command-event.js';
import {
  parseDraftPrimarySignedAmount,
  type TransactionEntryDraftValues,
} from './transaction-entry-draft.js';

/** Host contract required by {@link TransactionEntryActionsController}. */
export interface TransactionEntryActionsHost extends HTMLElement, ReactiveControllerHost {
  readonly ledgerState: LedgerState;
  readonly account: Account;
  readonly editingTransactionId: string | null;
  readFormDraft(): TransactionEntryDraftValues | undefined;
  setFormError(message: string): void;
  closeModal(): void;
  resetForAnother(): void;
}

/**
 * Encapsulates `upsert-transaction`, `void-transaction`, `unvoid-transaction`, and
 * `delete-transaction` command building and confirmation prompts for `<te-transaction-entry-form>`.
 */
export class TransactionEntryActionsController implements ReactiveController {
  private readonly host: TransactionEntryActionsHost;

  constructor(host: TransactionEntryActionsHost) {
    this.host = host;
    this.host.addController(this);
  }

  public hostConnected(): void {}

  public hostDisconnected(): void {}

  private emitFeedback(message: string, tone: 'info' | 'error'): void {
    this.host.dispatchEvent(
      new CustomEvent<{ message: string; tone: 'info' | 'error' }>('ledger-feedback', {
        detail: { message, tone },
        bubbles: true,
        composed: true,
      }),
    );
  }

  /** Voids the currently edited transaction (confirming Path A or delegating Path B). */
  public voidEditing(): void {
    const txId = this.host.editingTransactionId;
    const tx = txId ? this.host.ledgerState?.transactions[txId] : undefined;
    if (!tx || isInvestmentTransaction(this.host.ledgerState, tx)) return;
    if (isTransactionVoided(this.host.ledgerState, tx) || isVoidReversalTransaction(tx)) return;

    if (hasReconciledOrFrozenSplit(tx)) {
      this.host.closeModal();
      this.host.dispatchEvent(
        new CustomEvent<{ transactionId: string }>('request-void-transaction', {
          detail: { transactionId: tx.id },
          bubbles: true,
          composed: true,
        }),
      );
      return;
    }

    requestActionConfirmation(this.host, {
      title: 'Void Transaction',
      message:
        'Void this transaction? Its splits will be zeroed to $0.00 and marked VOID (reversible via Unvoid or Cmd/Ctrl+Z).',
      confirmLabel: 'Void Transaction',
      onConfirm: () => {
        const res = emitLedgerCommand(this.host, {
          type: 'void-transaction',
          transactionId: tx.id,
        });
        if (res.ok) {
          this.host.closeModal();
          this.emitFeedback('Transaction voided (Undo available)', 'info');
        } else {
          this.host.setFormError(res.error);
        }
      },
    });
  }

  /** Unvoids the currently edited voided or void-reversal transaction. */
  public unvoidEditing(): void {
    const txId = this.host.editingTransactionId;
    if (!txId) return;
    const res = emitLedgerCommand(this.host, {
      type: 'unvoid-transaction',
      transactionId: txId,
    });
    if (res.ok) {
      this.host.closeModal();
      this.emitFeedback('Transaction unvoided (Undo available)', 'info');
    } else {
      this.host.setFormError(res.error);
      this.emitFeedback(res.error, 'error');
    }
  }

  /** Confirms and deletes the currently edited transaction. */
  public deleteEditing(): void {
    const txId = this.host.editingTransactionId;
    if (!txId) return;
    const draft = this.host.readFormDraft();
    const recWarning = detectReconciledSplitImpact(this.host.ledgerState, txId, null);
    const dateLabel = draft?.entryDate || '';
    const payeeLabel = draft?.entryPayeeName ? ` · ${draft.entryPayeeName}` : '';
    requestActionConfirmation(this.host, {
      title: recWarning ? 'Delete Reconciled Transaction' : 'Delete Transaction',
      message:
        recWarning ??
        `Delete this transaction (${dateLabel}${payeeLabel})? You can Undo immediately with Cmd/Ctrl+Z.`,
      confirmLabel: 'Delete Transaction',
      onConfirm: () => {
        const res = emitLedgerCommand(this.host, {
          type: 'delete-transaction',
          transactionId: txId,
        });
        if (res.ok) {
          this.host.closeModal();
        } else {
          this.host.setFormError(res.error);
        }
      },
    });
  }

  /** Validates form fields and commits `upsert-transaction` (with reconciled guard if needed). */
  public submit(keepOpenForAnother: boolean): void {
    this.host.setFormError('');
    const editingTx = this.host.editingTransactionId
      ? this.host.ledgerState?.transactions[this.host.editingTransactionId]
      : undefined;
    if (editingTx?.kmyMeta?.kvp?.[KVP_VOIDED] === KVP_VOIDED_YES) {
      this.host.setFormError(
        'This transaction is voided. Click Unvoid to restore original amounts before editing.',
      );
      return;
    }
    const draft = this.host.readFormDraft();
    if (!draft) return;

    const signedPrimary = parseDraftPrimarySignedAmount(draft.entryDirection, draft.entryAmount);
    if (!signedPrimary || signedPrimary.num === 0n) {
      this.host.setFormError('Enter a non-zero transaction amount.');
      return;
    }

    const counterRes = buildCounterSplitsFromDraftForm({
      splitMode: draft.splitMode,
      draftSplits: [...draft.draftSplits],
      entryCounterAccountId: draft.entryCounterAccountId,
      signedPrimary,
      fxTargetAmountInput: draft.fxTargetAmountInput,
      fxRateInput: draft.fxRateInput,
    });
    if (!counterRes.ok) {
      this.host.setFormError(counterRes.error);
      return;
    }

    const trimmedPayee = draft.entryPayeeName.trim();
    const existingPayee = trimmedPayee
      ? findPayeeByName(this.host.ledgerState, trimmedPayee)
      : undefined;

    try {
      const built = buildTransactionFromDraft(this.host.ledgerState, {
        editingTransactionId: this.host.editingTransactionId ?? undefined,
        primaryAccountId: this.host.account.id,
        postDate: draft.entryDate,
        number: draft.entryNumber,
        payeeId: existingPayee?.id,
        tagIds: Array.from(new Set(draft.entryTagIds)),
        memo: draft.entryMemo,
        primarySignedAmount: signedPrimary,
        counterSplits: counterRes.counterSplits,
        saveImpliedFxPrice: draft.saveFxToPriceTable,
      });

      if (this.host.editingTransactionId) {
        const recWarning = detectReconciledSplitImpact(
          this.host.ledgerState,
          this.host.editingTransactionId,
          built.transaction,
        );
        if (recWarning) {
          requestActionConfirmation(this.host, {
            title: 'Modify Reconciled Transaction',
            message: recWarning,
            confirmLabel: 'Save Changes',
            onConfirm: () => {
              this.commitBuilt(built, existingPayee, trimmedPayee, keepOpenForAnother);
            },
          });
          return;
        }
      }

      this.commitBuilt(built, existingPayee, trimmedPayee, keepOpenForAnother);
    } catch (err) {
      this.host.setFormError(err instanceof Error ? err.message : String(err));
    }
  }

  private commitBuilt(
    built: BuiltRegisterTransaction,
    existingPayee: Payee | undefined,
    trimmedPayee: string,
    keepOpenForAnother: boolean,
  ): void {
    const outcome = emitLedgerCommand(this.host, {
      type: 'upsert-transaction',
      transaction: built.transaction,
      newPayeeName: !existingPayee && trimmedPayee ? trimmedPayee : undefined,
      impliedPrices: built.impliedPrices.length > 0 ? built.impliedPrices : undefined,
    });

    if (!outcome.ok) {
      this.host.setFormError(outcome.error);
      return;
    }

    if (!this.host.editingTransactionId) {
      this.host.dispatchEvent(
        new CustomEvent<{ postDate: IsoDate }>('transaction-created', {
          detail: { postDate: built.transaction.postDate },
          bubbles: true,
          composed: true,
        }),
      );
    }

    if (keepOpenForAnother) {
      this.host.resetForAnother();
    } else {
      this.host.closeModal();
    }
  }
}
