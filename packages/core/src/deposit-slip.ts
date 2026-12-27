// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure batch deposit slip builder (`buildDepositSlipCommands`) validating deposit-eligible
 * accounts, positive line amounts, FX rates, case-insensitive `newPayeeName` deduplication,
 * and producing a balanced `action: 'deposit'` multi-split transaction.
 */

import { isValidIsoDate, type IsoDate } from './calendar.js';
import { stripUndefinedProps } from './commands/split-normalization.js';
import type { LedgerCommandInput, SplitInput } from './commands/types.js';
import { formatKmyId } from './defaults.js';
import {
  isCategoryAccountType,
  isStandardRootAccountId,
  type Account,
  type AccountType,
  type LedgerState,
} from './entities.js';
import { findPayeeByName, smallestFractionForCommodity } from './lookup.js';
import { findExchangeRate } from './prices.js';
import {
  ZERO_RATIONAL,
  absRational,
  cmpRational,
  divRational,
  mulRational,
  negRational,
  quantizeRational,
  sumRationals,
  type Rational,
} from './rational.js';

/** A single item on a multi-check / batch deposit slip. */
export interface DepositSlipLineInput {
  readonly payeeId?: string;
  readonly newPayeeName?: string;
  readonly number?: string;
  readonly categoryId: string;
  readonly memo?: string;
  /** Positive deposit amount in the deposit account's currency. */
  readonly amount: Rational;
}

/** Input specification for building a batch deposit slip command list. */
export interface DepositSlipSpec {
  readonly depositAccountId: string;
  readonly postDate: IsoDate;
  readonly slipNumber?: string;
  readonly memo?: string;
  readonly lines: readonly DepositSlipLineInput[];
}

/** Returns `true` when an account type can receive batch deposit slips. */
export function isDepositEligibleAccountType(type: AccountType): boolean {
  return (
    !isCategoryAccountType(type) &&
    type !== 'investment' &&
    type !== 'stock' &&
    type !== 'loan' &&
    type !== 'asset-loan'
  );
}

function isValidDepositCounterAccount(
  acct: Account | undefined,
  depositAccountId: string,
): acct is Account {
  if (!acct || acct.id === depositAccountId || isStandardRootAccountId(acct.id)) {
    return false;
  }
  return !acct.closed && acct.type !== 'investment' && acct.type !== 'stock';
}

/**
 * Validates `spec` and returns sequential `LedgerCommandInput[]` (`upsert-payee` for unique
 * new payees followed by 1 balanced `upsert-transaction` with `action: 'deposit'`).
 */
export function buildDepositSlipCommands(
  state: LedgerState,
  spec: DepositSlipSpec,
): readonly LedgerCommandInput[] {
  if (!isValidIsoDate(spec.postDate)) {
    throw new Error('Enter a valid YYYY-MM-DD deposit date.');
  }

  const depositAcct = state.accounts[spec.depositAccountId];
  if (!depositAcct || isStandardRootAccountId(depositAcct.id)) {
    throw new Error(`Deposit account ${spec.depositAccountId} does not exist.`);
  }
  if (depositAcct.closed) {
    throw new Error(`Deposit account "${depositAcct.name}" is closed.`);
  }
  if (!isDepositEligibleAccountType(depositAcct.type)) {
    throw new Error(`Account "${depositAcct.name}" is not eligible for batch deposit slips.`);
  }

  if (spec.lines.length === 0) {
    throw new Error('Deposit slip must include at least one deposit item.');
  }

  const depositSf = smallestFractionForCommodity(state, depositAcct.currencyId);
  const commands: LedgerCommandInput[] = [];
  const allocatedPayeeIdByLowerName = new Map<string, string>();
  const allocatedPayeeIds = new Set<string>();
  let nextPayeeCounter = Math.max(1, state.fileMeta.nextCounters.payee);

  const quantizedLineAmounts: Rational[] = [];
  const counterSplits: SplitInput[] = [];

  for (let i = 0; i < spec.lines.length; i++) {
    const line = spec.lines[i];
    const lineLabel = `Line ${i + 1}`;

    if (cmpRational(line.amount, ZERO_RATIONAL) <= 0) {
      throw new Error(`${lineLabel}: deposit amount must be greater than zero.`);
    }
    const quantizedAmt = quantizeRational(line.amount, depositSf);
    if (cmpRational(quantizedAmt, ZERO_RATIONAL) <= 0) {
      throw new Error(`${lineLabel}: deposit amount rounds to zero for ${depositAcct.currencyId}.`);
    }

    const counterAcct = state.accounts[line.categoryId];
    if (line.categoryId === spec.depositAccountId) {
      throw new Error(`${lineLabel}: category or transfer account cannot be the deposit account.`);
    }
    if (!isValidDepositCounterAccount(counterAcct, spec.depositAccountId)) {
      throw new Error(`${lineLabel}: select an open, non-investment category or transfer account.`);
    }

    let resolvedPayeeId: string | undefined;
    const explicitPayeeId = line.payeeId?.trim();
    if (explicitPayeeId) {
      if (!state.payees[explicitPayeeId]) {
        throw new Error(`${lineLabel}: payee ${explicitPayeeId} does not exist.`);
      }
      resolvedPayeeId = explicitPayeeId;
    } else {
      const trimmedNewName = line.newPayeeName?.trim();
      if (trimmedNewName) {
        const lower = trimmedNewName.toLowerCase();
        const existingPayee = findPayeeByName(state, trimmedNewName);
        if (existingPayee) {
          resolvedPayeeId = existingPayee.id;
        } else if (allocatedPayeeIdByLowerName.has(lower)) {
          resolvedPayeeId = allocatedPayeeIdByLowerName.get(lower);
        } else {
          while (
            state.payees[formatKmyId('P', nextPayeeCounter)] ||
            allocatedPayeeIds.has(formatKmyId('P', nextPayeeCounter))
          ) {
            nextPayeeCounter++;
          }
          const allocatedId = formatKmyId('P', nextPayeeCounter++);
          allocatedPayeeIds.add(allocatedId);
          allocatedPayeeIdByLowerName.set(lower, allocatedId);
          commands.push({
            type: 'upsert-payee',
            payee: {
              id: allocatedId,
              name: trimmedNewName,
            },
          });
          resolvedPayeeId = allocatedId;
        }
      }
    }

    const counterValue = negRational(quantizedAmt);
    let counterShares = counterValue;
    let counterPrice: Rational | undefined;

    if (counterAcct.currencyId !== depositAcct.currencyId) {
      const rate = findExchangeRate(
        state,
        depositAcct.currencyId,
        counterAcct.currencyId,
        spec.postDate,
      );
      if (!rate || rate.num === 0n) {
        throw new Error(
          `${lineLabel}: missing exchange rate from ${depositAcct.currencyId} to ${counterAcct.currencyId} on ${spec.postDate}.`,
        );
      }
      const counterSf = smallestFractionForCommodity(state, counterAcct.currencyId);
      const convertedShares = quantizeRational(mulRational(counterValue, rate), counterSf);
      counterShares = convertedShares.num === 0n ? ZERO_RATIONAL : convertedShares;
      if (counterShares.num !== 0n) {
        counterPrice = divRational(absRational(counterValue), absRational(counterShares));
      }
    }

    const isTransfer = !isCategoryAccountType(counterAcct.type);
    quantizedLineAmounts.push(quantizedAmt);
    counterSplits.push(
      stripUndefinedProps<SplitInput>({
        accountId: counterAcct.id,
        payeeId: resolvedPayeeId,
        tagIds: [],
        reconcileState: 'not-reconciled',
        value: counterValue,
        shares: counterShares,
        price: counterPrice,
        number: line.number?.trim() || undefined,
        memo: line.memo?.trim() || undefined,
        action: isTransfer ? 'transfer' : undefined,
      }),
    );
  }

  const totalDeposit = sumRationals(quantizedLineAmounts);
  const trimmedSlipMemo = spec.memo?.trim() || undefined;
  const trimmedSlipNumber = spec.slipNumber?.trim() || undefined;

  const depositSplit: SplitInput = stripUndefinedProps<SplitInput>({
    accountId: depositAcct.id,
    tagIds: [],
    reconcileState: 'not-reconciled',
    value: totalDeposit,
    shares: totalDeposit,
    number: trimmedSlipNumber,
    memo: trimmedSlipMemo,
    action: 'deposit',
  });

  commands.push({
    type: 'upsert-transaction',
    transaction: stripUndefinedProps({
      postDate: spec.postDate,
      commodity: depositAcct.currencyId,
      memo: trimmedSlipMemo,
      splits: [depositSplit, ...counterSplits],
    }),
  });

  return commands;
}
