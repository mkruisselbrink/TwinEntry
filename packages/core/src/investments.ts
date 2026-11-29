// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure KMyMoney investment trade builder (`buildInvestmentTrade`) handling `buy`, `sell`,
 * `dividend`, `yield`, `reinvest`, `add-shares`, `remove-shares`, and `stock-split`
 * actions with commodity-aware minor-unit quantization and edit-preserving split metadata.
 */

import { isValidIsoDate, type IsoDate } from './calendar.js';
import type { SplitInput, TransactionInput } from './commands/types.js';
import {
  STANDARD_ACCOUNT_IDS,
  type Account,
  type LedgerState,
  type PriceEntry,
  type Split,
} from './entities.js';
import { classifyExistingInvestmentSplits } from './investments-parse.js';
import { smallestFractionForCommodity } from './lookup.js';
import { findExchangeRate } from './prices.js';
import {
  ZERO_RATIONAL,
  absRational,
  addRational,
  mulRational,
  negRational,
  quantizeRational,
  subRational,
  type Rational,
} from './rational.js';

export type InvestmentTradeAction =
  | 'buy'
  | 'sell'
  | 'dividend'
  | 'yield'
  | 'interest-income'
  | 'return-of-capital'
  | 'reinvest'
  | 'add-shares'
  | 'remove-shares'
  | 'stock-split';

export interface InvestmentTradeSpec {
  readonly editingTransactionId?: string;
  readonly investmentAccountId: string;
  readonly securityId: string;
  readonly postDate: IsoDate;
  readonly action: InvestmentTradeAction;
  readonly brokerageAccountId?: string;
  readonly incomeCategoryId?: string;
  readonly feeCategoryId?: string;
  readonly shares?: Rational;
  readonly pricePerShare?: Rational;
  readonly feeAmount?: Rational;
  readonly dividendCashAmount?: Rational;
  readonly number?: string;
  readonly tagIds?: readonly string[];
  readonly memo?: string;
}

export interface BuiltInvestmentTrade {
  readonly existingStockAccountId?: string;
  readonly stockAccountToCreate?: Omit<Account, 'id' | 'uuid'>;
  /** Builds the final transaction payload once the `stockAccountId` is known. */
  readonly buildTransaction: (stockAccountId: string) => TransactionInput;
  readonly impliedPrice?: PriceEntry;
}

function sharesForCashAccount(
  state: LedgerState,
  accountId: string,
  txCommodity: string,
  postDate: IsoDate,
  signedValueInTxCommodity: Rational,
): Rational {
  const acct = state.accounts[accountId];
  if (!acct || acct.currencyId === txCommodity || signedValueInTxCommodity.num === 0n) {
    return signedValueInTxCommodity;
  }
  const rate = findExchangeRate(state, txCommodity, acct.currencyId, postDate);
  if (!rate) {
    throw new Error(
      `Missing exchange rate from ${txCommodity} to ${acct.currencyId} on or before ${postDate} for account "${acct.name}".`,
    );
  }
  const targetSf = smallestFractionForCommodity(state, acct.currencyId);
  return quantizeRational(mulRational(signedValueInTxCommodity, rate), targetSf);
}

export function buildInvestmentTrade(
  state: LedgerState,
  spec: InvestmentTradeSpec,
): BuiltInvestmentTrade {
  const invAcct = state.accounts[spec.investmentAccountId];
  if (!invAcct || invAcct.type !== 'investment') {
    throw new Error('Select a valid investment account.');
  }
  const sec = state.securities[spec.securityId];
  if (!sec) {
    throw new Error('Select a valid security.');
  }
  if (!isValidIsoDate(spec.postDate)) {
    throw new Error('Enter a valid YYYY-MM-DD trade date.');
  }

  const existingTx = spec.editingTransactionId
    ? state.transactions[spec.editingTransactionId]
    : undefined;
  const existingRoles = existingTx ? classifyExistingInvestmentSplits(state, existingTx) : {};

  const tradingCurrency = sec.tradingCurrency || state.fileMeta.baseCurrencyId;
  const cashSf = smallestFractionForCommodity(state, tradingCurrency);
  const shareSf = sec.smallestAccountFraction || 10000;
  const memo = (spec.memo ?? '').trim() || undefined;
  const number = (spec.number ?? '').trim() || undefined;
  const explicitTags = spec.tagIds ? [...spec.tagIds] : undefined;

  const existingStock = Object.values(state.accounts).find(
    (a) =>
      a.type === 'stock' &&
      a.parentId === spec.investmentAccountId &&
      a.currencyId === spec.securityId,
  );

  const stockAccountToCreate: Omit<Account, 'id' | 'uuid'> | undefined = existingStock
    ? undefined
    : {
        name: sec.symbol || sec.name || spec.securityId,
        type: 'stock',
        parentId: spec.investmentAccountId,
        institutionId: invAcct.institutionId,
        currencyId: spec.securityId,
        openingDate: spec.postDate,
        closed: false,
        favorite: false,
      };

  const bindRoleSplit = (
    existingSplit: Split | undefined,
    draft: Omit<Split, 'id' | 'tagIds' | 'reconcileState'>,
    applyNumber: boolean = false,
  ): { readonly split: SplitInput; readonly origIndex: number } => {
    const sameAccount = Boolean(existingSplit && existingSplit.accountId === draft.accountId);
    const origIndex = existingTx && existingSplit ? existingTx.splits.indexOf(existingSplit) : 999;

    return {
      origIndex: origIndex >= 0 ? origIndex : 999,
      split: {
        ...draft,
        id: existingSplit?.id,
        payeeId: existingSplit?.payeeId,
        tagIds: explicitTags ?? existingSplit?.tagIds ?? [],
        reconcileState: sameAccount ? existingSplit!.reconcileState : 'not-reconciled',
        reconcileDate: sameAccount ? existingSplit!.reconcileDate : undefined,
        number: applyNumber
          ? (number ?? (sameAccount ? existingSplit?.number : undefined))
          : sameAccount
            ? existingSplit?.number
            : undefined,
        bankId: sameAccount ? existingSplit?.bankId : undefined,
        kmyMeta: sameAccount ? existingSplit?.kmyMeta : undefined,
      },
    };
  };

  const finalizeTx = (
    roleBoundSplits: ReadonlyArray<{ readonly split: SplitInput; readonly origIndex: number }>,
    txMemo: string | undefined,
  ): TransactionInput => {
    const orderedSplits = [...roleBoundSplits]
      .sort((a, b) => a.origIndex - b.origIndex)
      .map((entry) => entry.split);

    return {
      id: existingTx?.id,
      uuid: existingTx?.uuid,
      postDate: spec.postDate,
      entryDate: existingTx?.entryDate ?? spec.postDate,
      commodity: tradingCurrency,
      memo: txMemo,
      bankId: existingTx?.bankId,
      kmyMeta: existingTx?.kmyMeta,
      splits: orderedSplits,
    };
  };

  if (spec.action === 'stock-split') {
    if (!spec.shares || spec.shares.num <= 0n) {
      throw new Error('Enter a positive split ratio (e.g. "2" or "3/2").');
    }
    const ratio = spec.shares;
    return {
      existingStockAccountId: existingStock?.id,
      stockAccountToCreate,
      buildTransaction: (stockAccountId) =>
        finalizeTx(
          [
            bindRoleSplit(
              existingRoles.stockSplit,
              {
                accountId: stockAccountId,
                action: 'split-shares',
                value: ZERO_RATIONAL,
                shares: ratio,
                memo: memo ?? 'Stock split',
              },
              true,
            ),
          ],
          memo ?? 'Stock split',
        ),
    };
  }

  if (spec.action === 'return-of-capital') {
    if (!spec.dividendCashAmount || spec.dividendCashAmount.num <= 0n || !spec.brokerageAccountId) {
      throw new Error('Enter a positive return of capital amount and brokerage cash account.');
    }
    const qCash = quantizeRational(absRational(spec.dividendCashAmount), cashSf);
    const brokerageId = spec.brokerageAccountId;
    return {
      existingStockAccountId: existingStock?.id,
      stockAccountToCreate,
      buildTransaction: (stockAccountId) =>
        finalizeTx(
          [
            bindRoleSplit(
              existingRoles.brokerageSplit,
              {
                accountId: brokerageId,
                value: qCash,
                shares: sharesForCashAccount(
                  state,
                  brokerageId,
                  tradingCurrency,
                  spec.postDate,
                  qCash,
                ),
                memo,
              },
              true,
            ),
            bindRoleSplit(existingRoles.stockSplit, {
              accountId: stockAccountId,
              action: 'return-of-capital',
              value: negRational(qCash),
              shares: ZERO_RATIONAL,
              memo,
            }),
          ],
          memo,
        ),
    };
  }

  if (spec.action === 'dividend' || spec.action === 'yield' || spec.action === 'interest-income') {
    if (!spec.dividendCashAmount || spec.dividendCashAmount.num <= 0n || !spec.brokerageAccountId) {
      throw new Error('Enter a positive distribution amount and brokerage cash account.');
    }
    const qCash = quantizeRational(absRational(spec.dividendCashAmount), cashSf);
    const brokerageId = spec.brokerageAccountId;
    const incomeId = spec.incomeCategoryId || STANDARD_ACCOUNT_IDS.income;
    const splitAction =
      spec.action === 'yield'
        ? 'yield'
        : spec.action === 'interest-income'
          ? 'interest-income'
          : 'dividend';

    return {
      existingStockAccountId: existingStock?.id,
      stockAccountToCreate,
      buildTransaction: (stockAccountId) =>
        finalizeTx(
          [
            bindRoleSplit(
              existingRoles.brokerageSplit,
              {
                accountId: brokerageId,
                value: qCash,
                shares: sharesForCashAccount(
                  state,
                  brokerageId,
                  tradingCurrency,
                  spec.postDate,
                  qCash,
                ),
                memo,
              },
              true,
            ),
            bindRoleSplit(existingRoles.stockSplit, {
              accountId: stockAccountId,
              action: splitAction,
              value: ZERO_RATIONAL,
              shares: ZERO_RATIONAL,
              memo,
            }),
            bindRoleSplit(existingRoles.incomeSplit, {
              accountId: incomeId,
              value: negRational(qCash),
              shares: sharesForCashAccount(
                state,
                incomeId,
                tradingCurrency,
                spec.postDate,
                negRational(qCash),
              ),
              memo,
            }),
          ],
          memo,
        ),
    };
  }

  if (spec.action === 'add-shares' || spec.action === 'remove-shares') {
    if (!spec.shares || spec.shares.num <= 0n) {
      throw new Error('Enter a positive share quantity.');
    }
    const qSh = quantizeRational(absRational(spec.shares), shareSf);
    const signedShares = spec.action === 'remove-shares' ? negRational(qSh) : qSh;
    return {
      existingStockAccountId: existingStock?.id,
      stockAccountToCreate,
      buildTransaction: (stockAccountId) =>
        finalizeTx(
          [
            bindRoleSplit(
              existingRoles.stockSplit,
              {
                accountId: stockAccountId,
                action: 'add-shares',
                value: ZERO_RATIONAL,
                shares: signedShares,
                memo,
              },
              true,
            ),
          ],
          memo,
        ),
    };
  }

  // buy, sell, reinvest
  if (
    !spec.shares ||
    spec.shares.num <= 0n ||
    !spec.pricePerShare ||
    spec.pricePerShare.num <= 0n
  ) {
    throw new Error('Enter positive share quantity and share price.');
  }
  if ((spec.action === 'buy' || spec.action === 'sell') && !spec.brokerageAccountId) {
    throw new Error('Select a brokerage cash account.');
  }

  const qShares = quantizeRational(absRational(spec.shares), shareSf);
  const unitPrice = absRational(spec.pricePerShare);
  const grossValue = quantizeRational(mulRational(qShares, unitPrice), cashSf);
  const qFee = spec.feeAmount
    ? quantizeRational(absRational(spec.feeAmount), cashSf)
    : ZERO_RATIONAL;

  const impliedPrice: PriceEntry = {
    fromId: spec.securityId,
    toId: tradingCurrency,
    date: spec.postDate,
    rate: unitPrice,
    source: 'Transaction',
  };

  if (spec.action === 'reinvest') {
    const incomeId = spec.incomeCategoryId || STANDARD_ACCOUNT_IDS.income;
    return {
      existingStockAccountId: existingStock?.id,
      stockAccountToCreate,
      impliedPrice,
      buildTransaction: (stockAccountId) =>
        finalizeTx(
          [
            bindRoleSplit(
              existingRoles.stockSplit,
              {
                accountId: stockAccountId,
                action: 'reinvest-dividend',
                value: grossValue,
                shares: qShares,
                price: unitPrice,
                memo,
              },
              true,
            ),
            bindRoleSplit(existingRoles.incomeSplit, {
              accountId: incomeId,
              value: negRational(grossValue),
              shares: sharesForCashAccount(
                state,
                incomeId,
                tradingCurrency,
                spec.postDate,
                negRational(grossValue),
              ),
              memo,
            }),
          ],
          memo,
        ),
    };
  }

  const brokerageId = spec.brokerageAccountId!;
  const feeCategoryId = spec.feeCategoryId || STANDARD_ACCOUNT_IDS.expense;

  if (spec.action === 'buy') {
    const cashOut = addRational(grossValue, qFee);
    const signedCash = negRational(cashOut);
    return {
      existingStockAccountId: existingStock?.id,
      stockAccountToCreate,
      impliedPrice,
      buildTransaction: (stockAccountId) => {
        const bound = [
          bindRoleSplit(
            existingRoles.brokerageSplit,
            {
              accountId: brokerageId,
              value: signedCash,
              shares: sharesForCashAccount(
                state,
                brokerageId,
                tradingCurrency,
                spec.postDate,
                signedCash,
              ),
              memo,
            },
            true,
          ),
          bindRoleSplit(existingRoles.stockSplit, {
            accountId: stockAccountId,
            action: 'buy-shares',
            value: grossValue,
            shares: qShares,
            price: unitPrice,
            memo,
          }),
        ];
        if (qFee.num > 0n) {
          bound.push(
            bindRoleSplit(existingRoles.feeSplit, {
              accountId: feeCategoryId,
              value: qFee,
              shares: sharesForCashAccount(
                state,
                feeCategoryId,
                tradingCurrency,
                spec.postDate,
                qFee,
              ),
              memo: existingRoles.feeSplit?.memo ?? 'Commission / fee',
            }),
          );
        }
        return finalizeTx(bound, memo);
      },
    };
  }

  // sell: KMyMoney stores action="Buy" ('buy-shares') with negative shares & negative value
  const cashIn = subRational(grossValue, qFee);
  return {
    existingStockAccountId: existingStock?.id,
    stockAccountToCreate,
    impliedPrice,
    buildTransaction: (stockAccountId) => {
      const bound = [
        bindRoleSplit(
          existingRoles.brokerageSplit,
          {
            accountId: brokerageId,
            value: cashIn,
            shares: sharesForCashAccount(
              state,
              brokerageId,
              tradingCurrency,
              spec.postDate,
              cashIn,
            ),
            memo,
          },
          true,
        ),
        bindRoleSplit(existingRoles.stockSplit, {
          accountId: stockAccountId,
          action: 'buy-shares',
          value: negRational(grossValue),
          shares: negRational(qShares),
          price: unitPrice,
          memo,
        }),
      ];
      if (qFee.num > 0n) {
        bound.push(
          bindRoleSplit(existingRoles.feeSplit, {
            accountId: feeCategoryId,
            value: qFee,
            shares: sharesForCashAccount(
              state,
              feeCategoryId,
              tradingCurrency,
              spec.postDate,
              qFee,
            ),
            memo: existingRoles.feeSplit?.memo ?? 'Commission / fee',
          }),
        );
      }
      return finalizeTx(bound, memo);
    },
  };
}
