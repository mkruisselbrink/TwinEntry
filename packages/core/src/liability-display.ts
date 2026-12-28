// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure display and input sign conversion helpers for Liability accounts
 * (`credit-card`, `loan`, `liability`).
 *
 * Internal double-entry splits and `.kmy` serialization preserve KMyMoney's signed invariant
 * (charges/debt < 0, payments > 0, sum of splits = 0). In user-facing views, registers,
 * reconciliation dialogs, and opening balances, liability debt is presented and entered as a
 * positive "Balance Owed" (`owed = -internalBalance`), while an overpayment/credit balance
 * (`internalBalance > 0`) appears negative (`-$50.00`).
 */

import { accountGroupForType, isCategoryAccountType, type AccountType } from './entities.js';
import { negRational, type Rational } from './rational.js';

/** User-facing column headers for an account register (`decrease`, `increase`, and `balance`). */
export interface RegisterColumnLabels {
  readonly decreaseLabel: string;
  readonly increaseLabel: string;
  readonly balanceLabel: string;
}

/** Returns `true` when `type` belongs to the Liability account group (`credit-card`, `loan`, `liability`). */
export function isLiabilityAccountType(type?: AccountType): boolean {
  return Boolean(type && accountGroupForType(type) === 'liability');
}

function isBankingFlowAccountType(type?: AccountType): boolean {
  return (
    type === 'checking' ||
    type === 'savings' ||
    type === 'cash' ||
    type === 'certificate-dep' ||
    type === 'money-market'
  );
}

/** Converts an internal signed balance into its user-facing display sign (positive owed for liabilities). */
export function toDisplayAccountBalance(
  type: AccountType | undefined,
  internalBalance: Rational,
): Rational {
  if (!isLiabilityAccountType(type) || internalBalance.num === 0n) {
    return internalBalance;
  }
  return negRational(internalBalance);
}

/** Converts a user-entered display balance back into internal signed double-entry representation. */
export function fromDisplayAccountBalance(
  type: AccountType | undefined,
  displayBalance: Rational,
): Rational {
  if (!isLiabilityAccountType(type) || displayBalance.num === 0n) {
    return displayBalance;
  }
  return negRational(displayBalance);
}

/**
 * Returns user-facing column and flow labels for the given account type:
 * - Categories (`income`, `expense`): `Credit` / `Debit` / `Balance`
 * - Liabilities (`credit-card`, `loan`, `liability`): `Charge` / `Payment` / `Balance Owed`
 * - Banking & cash accounts (`checking`, `savings`, `cash`, `certificate-dep`, `money-market`):
 *   `Payment` / `Deposit` / `Balance`
 * - Pure assets, asset loans, investments, equity, or unknown: `Decrease` / `Increase` / `Balance`
 */
export function registerColumnLabelsForAccount(type?: AccountType): RegisterColumnLabels {
  if (type && isCategoryAccountType(type)) {
    return {
      decreaseLabel: 'Credit',
      increaseLabel: 'Debit',
      balanceLabel: 'Balance',
    };
  }
  if (isLiabilityAccountType(type)) {
    return {
      decreaseLabel: 'Charge',
      increaseLabel: 'Payment',
      balanceLabel: 'Balance Owed',
    };
  }
  if (isBankingFlowAccountType(type)) {
    return {
      decreaseLabel: 'Payment',
      increaseLabel: 'Deposit',
      balanceLabel: 'Balance',
    };
  }
  return {
    decreaseLabel: 'Decrease',
    increaseLabel: 'Increase',
    balanceLabel: 'Balance',
  };
}
