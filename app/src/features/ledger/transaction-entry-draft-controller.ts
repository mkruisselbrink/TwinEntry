// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Lit `ReactiveController` managing transaction entry draft state, FX synchronization,
 * split-mode toggling, and Payee autofill coordination for `<te-transaction-entry-fields>`.
 */

import {
  ZERO_RATIONAL,
  absRational,
  computeDraftSplitUnassigned,
  type DraftSplitRow,
  type IsoDate,
  type PrimaryFlowDirection,
  type Rational,
} from '@twinentry/core';
import type { ReactiveController } from 'lit';
import { PayeeAutofillController, type PayeeAutofillHost } from './payee-autofill-controller.js';
import {
  applySplitRemainderAtIndex,
  computeImpliedFxRateInput,
  computePrefilledFxInputs,
  computeSyncedFxTargetInput,
  createInitialSplitRows,
  parseDraftPrimarySignedAmount,
  type TransactionEntryDraftValues,
  type TransactionEntrySessionDraft,
} from './transaction-entry-draft.js';

/** Host contract required by {@link TransactionEntryDraftController}. */
export interface TransactionEntryDraftHost extends PayeeAutofillHost {
  readonly referenceDate: IsoDate;
  readonly defaultDate: IsoDate;
}

/**
 * Manages mutable draft field values, FX rate/target sync, split-line draft state,
 * and Payee autofill updates on behalf of `<te-transaction-entry-fields>`.
 */
export class TransactionEntryDraftController implements ReactiveController {
  private readonly host: TransactionEntryDraftHost;
  private readonly autofill: PayeeAutofillController;

  public entryDate: IsoDate = '';
  public entryNumber = '';
  public entryPayeeName = '';
  public entryCounterAccountId = '';
  public entryTagIds: string[] = [];
  public entryMemo = '';
  public entryDirection: PrimaryFlowDirection = 'decrease';
  public entryAmount = '';
  public fxTargetAmountInput = '';
  public fxRateInput = '';
  public saveFxToPriceTable = true;
  public splitMode = false;
  public draftSplits: DraftSplitRow[] = [];

  constructor(host: TransactionEntryDraftHost) {
    this.host = host;
    this.autofill = new PayeeAutofillController(host);
    this.host.addController(this);
  }

  public hostDisconnected(): void {
    // No external listeners; state resets explicitly via applySessionDraft().
  }

  /** Populates `entryDate` from the default/reference date if currently blank. */
  public ensureFallbackDate(fallbackDate: IsoDate): void {
    if (!this.entryDate && fallbackDate) {
      this.entryDate = fallbackDate;
    }
  }

  /** Hydrates or resets draft state from a parent `sessionDraft` payload. */
  public applySessionDraft(draft: TransactionEntrySessionDraft): void {
    this.autofill.reset();
    if (draft.mode === 'new') {
      this.entryDate = draft.initialDate || this.host.defaultDate || this.host.referenceDate;
      this.entryNumber = '';
      this.entryPayeeName = '';
      this.entryCounterAccountId = '';
      this.entryTagIds = [];
      this.entryMemo = '';
      this.entryDirection = 'decrease';
      this.entryAmount = '';
      this.fxTargetAmountInput = '';
      this.fxRateInput = '';
      this.splitMode = false;
      this.draftSplits = [];
      return;
    }
    const { hydrated, tagIds } = draft;
    this.entryDate = hydrated.entryDate;
    this.entryNumber = hydrated.entryNumber;
    this.entryPayeeName = hydrated.entryPayeeName;
    this.entryCounterAccountId = hydrated.entryCounterAccountId;
    this.entryTagIds = [...tagIds];
    this.entryMemo = hydrated.entryMemo;
    this.entryDirection = hydrated.entryDirection;
    this.entryAmount = hydrated.entryAmount;
    this.fxTargetAmountInput = hydrated.fxTargetAmountInput;
    this.fxRateInput = hydrated.fxRateInput;
    this.splitMode = hydrated.splitMode;
    this.draftSplits = hydrated.draftSplits;
    if (draft.mode === 'template') {
      this.autofill.markDirectionTouched();
      if (hydrated.entryCounterAccountId || hydrated.splitMode) {
        this.autofill.markCategoryTouched();
      }
      if (hydrated.entryAmount) {
        this.autofill.markAmountTouched();
      }
    }
  }

  /** Returns an immutable snapshot of all current form field values. */
  public readDraft(): TransactionEntryDraftValues {
    return {
      entryDate: this.entryDate,
      entryNumber: this.entryNumber,
      entryPayeeName: this.entryPayeeName,
      entryCounterAccountId: this.entryCounterAccountId,
      entryTagIds: this.entryTagIds,
      entryMemo: this.entryMemo,
      entryDirection: this.entryDirection,
      entryAmount: this.entryAmount,
      fxTargetAmountInput: this.fxTargetAmountInput,
      fxRateInput: this.fxRateInput,
      saveFxToPriceTable: this.saveFxToPriceTable,
      splitMode: this.splitMode,
      draftSplits: this.draftSplits,
    };
  }

  /** Computes the currently unassigned rational balance across draft split rows. */
  public computeUnassigned(): Rational {
    const signed = parseDraftPrimarySignedAmount(this.entryDirection, this.entryAmount);
    return computeDraftSplitUnassigned(signed ?? ZERO_RATIONAL, this.draftSplits);
  }

  private parsedPrimaryMagnitude(): Rational | null {
    const signed = parseDraftPrimarySignedAmount(this.entryDirection, this.entryAmount);
    return signed ? absRational(signed) : null;
  }

  private prefillFxIfCrossCurrency(counterAccountId: string): void {
    const next = computePrefilledFxInputs({
      ledgerState: this.host.ledgerState,
      primaryCurrencyId: this.host.account.currencyId,
      counterAccountId,
      effectiveDate: this.entryDate || this.host.referenceDate,
      primaryMagnitude: this.parsedPrimaryMagnitude(),
    });
    this.fxRateInput = next.fxRateInput;
    this.fxTargetAmountInput = next.fxTargetAmountInput;
  }

  private syncFxTargetFromRate(): void {
    const nextTarget = computeSyncedFxTargetInput({
      ledgerState: this.host.ledgerState,
      primaryCurrencyId: this.host.account.currencyId,
      counterAccountId: this.entryCounterAccountId,
      splitMode: this.splitMode,
      fxRateInput: this.fxRateInput,
      primaryMagnitude: this.parsedPrimaryMagnitude(),
    });
    if (nextTarget !== null) {
      this.fxTargetAmountInput = nextTarget;
    }
  }

  /** Updates the posting date and refreshes the host element. */
  public setDate(date: IsoDate): void {
    this.entryDate = date;
    this.host.requestUpdate();
  }

  /** Updates the check/reference number and refreshes the host element. */
  public setNumber(value: string): void {
    this.entryNumber = value;
    this.host.requestUpdate();
  }

  /** Updates the payee text without triggering autofill. */
  public setPayeeName(value: string): void {
    this.entryPayeeName = value;
    this.host.requestUpdate();
  }

  /** Applies payee text and autofills category, direction, FX, and amount if applicable. */
  public applyPayeeAutofill(
    value: string,
    payeeId?: string,
    relatedTarget: EventTarget | null = null,
  ): void {
    this.entryPayeeName = value;
    const patch = this.autofill.resolveAutofill({
      value,
      payeeId,
      currentCounterAccountId: this.entryCounterAccountId,
      currentAmount: this.entryAmount,
      relatedTarget,
    });
    if (patch) {
      if (patch.direction !== undefined) {
        this.entryDirection = patch.direction;
      }
      if (patch.amount !== undefined) {
        this.entryAmount = patch.amount;
        const amountInput = this.host.renderRoot.querySelector<HTMLInputElement>(
          '[data-testid="entry-amount-input"]',
        );
        if (amountInput) {
          amountInput.value = this.entryAmount;
          if (patch.selectAmountInput) {
            amountInput.select();
          }
        }
      }
      if (patch.counterAccountId !== undefined) {
        this.entryCounterAccountId = patch.counterAccountId;
        this.prefillFxIfCrossCurrency(patch.counterAccountId);
      }
    }
    this.host.requestUpdate();
  }

  /** Updates the chosen category/transfer account, infers flow direction, and prefills FX. */
  public pickCounterAccount(accountId: string): void {
    this.entryCounterAccountId = accountId;
    this.autofill.markCategoryTouched();
    const inferred = this.autofill.inferDirection(accountId);
    if (inferred) {
      this.entryDirection = inferred;
    }
    this.prefillFxIfCrossCurrency(accountId);
    this.host.requestUpdate();
  }

  /** Sets the primary flow direction and marks direction as user-touched. */
  public setDirection(direction: PrimaryFlowDirection): void {
    this.entryDirection = direction;
    this.autofill.markDirectionTouched();
    this.host.requestUpdate();
  }

  /** Updates the amount expression, marks amount as user-touched, and syncs FX target amount. */
  public updateAmount(value: string): void {
    this.entryAmount = value;
    this.autofill.markAmountTouched();
    this.syncFxTargetFromRate();
    this.host.requestUpdate();
  }

  /** Updates the selected tag IDs. */
  public setTagIds(tagIds: readonly string[]): void {
    this.entryTagIds = [...tagIds];
    this.host.requestUpdate();
  }

  /** Updates the transaction memo text. */
  public setMemo(memo: string): void {
    this.entryMemo = memo;
    this.host.requestUpdate();
  }

  /** Updates the foreign-currency target amount and recalculates the implied exchange rate. */
  public updateFxTargetAmount(value: string): void {
    this.fxTargetAmountInput = value;
    const nextRate = computeImpliedFxRateInput(
      this.fxTargetAmountInput,
      this.parsedPrimaryMagnitude(),
    );
    if (nextRate !== null) {
      this.fxRateInput = nextRate;
    }
    this.host.requestUpdate();
  }

  /** Updates the FX exchange rate and recalculates the converted target amount. */
  public updateFxRate(value: string): void {
    this.fxRateInput = value;
    this.syncFxTargetFromRate();
    this.host.requestUpdate();
  }

  /** Toggles whether the implied FX rate is saved to the Price Table. */
  public setSaveFxToPriceTable(checked: boolean): void {
    this.saveFxToPriceTable = checked;
    this.host.requestUpdate();
  }

  /** Toggles multi-category split editing, seeding two initial rows if empty. */
  public toggleSplitEditor(): void {
    if (!this.splitMode) {
      this.splitMode = true;
      if (this.draftSplits.length === 0) {
        this.draftSplits = createInitialSplitRows({
          ledgerState: this.host.ledgerState,
          primaryCurrencyId: this.host.account.currencyId,
          entryDirection: this.entryDirection,
          entryAmount: this.entryAmount,
          entryCounterAccountId: this.entryCounterAccountId,
        });
      }
    } else {
      this.splitMode = false;
    }
    this.host.requestUpdate();
  }

  /** Replaces the draft split rows list. */
  public setDraftSplits(rows: readonly DraftSplitRow[]): void {
    this.draftSplits = [...rows];
    this.host.requestUpdate();
  }

  /** Assigns the remaining unassigned transaction balance into split row `index`. */
  public fillRemainderIntoSplit(index: number): void {
    const next = applySplitRemainderAtIndex({
      ledgerState: this.host.ledgerState,
      primaryCurrencyId: this.host.account.currencyId,
      entryDirection: this.entryDirection,
      entryAmount: this.entryAmount,
      draftSplits: this.draftSplits,
      index,
    });
    if (next) {
      this.draftSplits = next;
      this.host.requestUpdate();
    }
  }
}
