// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Lit `ReactiveController` managing user-touched guards and Payee autofill
 * (default category/transfer account, inferred direction, FX prefill, and
 * last amount) for `<te-transaction-entry-fields>`.
 */

import {
  absRational,
  decimalsForSmallestFraction,
  findPayeeAutofillTemplate,
  findPayeeByName,
  formatDecimal,
  inferredDirectionForCounterAccount,
  isNegativeRational,
  smallestFractionForCommodity,
  type Account,
  type LedgerState,
  type PrimaryFlowDirection,
} from '@twinentry/core';
import type { ReactiveController, ReactiveControllerHost } from 'lit';

/** Host contract required by {@link PayeeAutofillController}. */
export interface PayeeAutofillHost extends ReactiveControllerHost {
  readonly ledgerState: LedgerState;
  readonly account: Account;
  readonly isEditing: boolean;
  readonly renderRoot: HTMLElement | DocumentFragment;
}

/** Patch emitted by {@link PayeeAutofillController.resolveAutofill} to update field state. */
export interface PayeeAutofillPatch {
  readonly counterAccountId?: string;
  readonly direction?: PrimaryFlowDirection;
  readonly amount?: string;
  readonly selectAmountInput: boolean;
}

/**
 * Tracks touched flags (`direction`, `category`, `amount`) and applies KMyMoney-style
 * Payee autofill defaults when creating a new transaction.
 */
export class PayeeAutofillController implements ReactiveController {
  private readonly host: PayeeAutofillHost;
  private directionTouchedByUser = false;
  private categoryTouchedByUser = false;
  private amountTouchedByUser = false;
  private lastAutofilledPayeeId: string | null = null;

  constructor(host: PayeeAutofillHost) {
    this.host = host;
    this.host.addController(this);
  }

  /** Resets all touched guards when initializing or loading a transaction draft. */
  public hostDisconnected(): void {
    // No external listeners; state resets explicitly via reset().
  }

  /** Clears all user-touched guards and last autofilled payee ID. */
  public reset(): void {
    this.directionTouchedByUser = false;
    this.categoryTouchedByUser = false;
    this.amountTouchedByUser = false;
    this.lastAutofilledPayeeId = null;
  }

  /** Marks the category/transfer field as explicitly chosen by the user. */
  public markCategoryTouched(): void {
    this.categoryTouchedByUser = true;
  }

  /** Marks the amount field as explicitly edited by the user. */
  public markAmountTouched(): void {
    this.amountTouchedByUser = true;
  }

  /** Marks the flow direction segmented control as explicitly toggled by the user. */
  public markDirectionTouched(): void {
    this.directionTouchedByUser = true;
  }

  /** Infers primary flow direction from `counterAccountId` unless the user already chose a direction. */
  public inferDirection(counterAccountId: string): PrimaryFlowDirection | null {
    if (this.directionTouchedByUser) return null;
    const counterAcct = counterAccountId
      ? this.host.ledgerState.accounts[counterAccountId]
      : undefined;
    return inferredDirectionForCounterAccount(this.host.account, counterAcct);
  }

  /**
   * Resolves category, direction, and amount autofill for the given payee input/pick,
   * returning `null` if editing, unmatched, or already autofilled for this payee.
   */
  public resolveAutofill(params: {
    readonly value: string;
    readonly payeeId?: string;
    readonly currentCounterAccountId: string;
    readonly currentAmount: string;
    readonly relatedTarget: EventTarget | null;
  }): PayeeAutofillPatch | null {
    if (this.host.isEditing) return null;
    const { ledgerState, account } = this.host;

    const matchedPayee =
      (params.payeeId ? ledgerState.payees[params.payeeId] : undefined) ??
      findPayeeByName(ledgerState, params.value);
    if (!matchedPayee || matchedPayee.id === this.lastAutofilledPayeeId) {
      return null;
    }

    const template = findPayeeAutofillTemplate(ledgerState, matchedPayee.id, account.id);
    if (!template) return null;

    this.lastAutofilledPayeeId = matchedPayee.id;

    let counterAccountId: string | undefined;
    let direction: PrimaryFlowDirection | undefined;
    let amount: string | undefined;
    let selectAmountInput = false;

    if (
      (!this.categoryTouchedByUser || !params.currentCounterAccountId) &&
      template.defaultCategoryOrAccountId
    ) {
      counterAccountId = template.defaultCategoryOrAccountId;
      direction = this.inferDirection(template.defaultCategoryOrAccountId) ?? undefined;
    }

    if (
      (!this.amountTouchedByUser || !params.currentAmount) &&
      template.lastAmountInCurrentAccount
    ) {
      const amt = template.lastAmountInCurrentAccount;
      if (!this.directionTouchedByUser && amt.num !== 0n) {
        direction = isNegativeRational(amt) ? 'decrease' : 'increase';
      }
      if (amt.num !== 0n) {
        const dec = decimalsForSmallestFraction(
          smallestFractionForCommodity(ledgerState, account.currencyId),
        );
        amount = formatDecimal(absRational(amt), dec, { groupThousands: false });
        const amountInput = this.host.renderRoot.querySelector<HTMLInputElement>(
          '[data-testid="entry-amount-input"]',
        );
        if (
          amountInput &&
          (params.relatedTarget === amountInput ||
            (this.host.renderRoot instanceof ShadowRoot &&
              this.host.renderRoot.activeElement === amountInput))
        ) {
          selectAmountInput = true;
        }
      }
    }

    return { counterAccountId, direction, amount, selectAmountInput };
  }
}
