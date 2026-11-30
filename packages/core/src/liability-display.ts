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

import { accountGroupForType, type AccountType } from './entities.js';
import { negRational, type Rational } from './rational.js';

export interface RegisterColumnLabels {
  readonly decreaseLabel: string;
  readonly increaseLabel: string;
  readonly balanceLabel: string;
}

export function isLiabilityAccountType(type?: AccountType): boolean {
  return Boolean(type && accountGroupForType(type) === 'liability');
}

export function toDisplayAccountBalance(
  type: AccountType | undefined,
  internalBalance: Rational,
): Rational {
  if (!isLiabilityAccountType(type) || internalBalance.num === 0n) {
    return internalBalance;
  }
  return negRational(internalBalance);
}

export function fromDisplayAccountBalance(
  type: AccountType | undefined,
  displayBalance: Rational,
): Rational {
  if (!isLiabilityAccountType(type) || displayBalance.num === 0n) {
    return displayBalance;
  }
  return negRational(displayBalance);
}

export function registerColumnLabelsForAccount(type?: AccountType): RegisterColumnLabels {
  if (isLiabilityAccountType(type)) {
    return {
      decreaseLabel: 'Charge',
      increaseLabel: 'Payment',
      balanceLabel: 'Balance Owed',
    };
  }
  return {
    decreaseLabel: 'Decrease',
    increaseLabel: 'Increase',
    balanceLabel: 'Balance',
  };
}
