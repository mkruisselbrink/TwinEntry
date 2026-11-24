// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure KMyMoney investment trade builder (`buildInvestmentTrade`) handling `buy`, `sell`,
 * `dividend`, `reinvest`, `add-shares`, `remove-shares`, and `stock-split` actions with
 * commodity-aware minor-unit quantization.
 */

import { isValidIsoDate, type IsoDate } from './calendar.js';
import {
  STANDARD_ACCOUNT_IDS,
  type Account,
  type LedgerState,
  type PriceEntry,
  type Split,
  type Transaction,
} from './entities.js';
import { smallestFractionForCommodity } from './lookup.js';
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
  | 'reinvest'
  | 'add-shares'
  | 'remove-shares'
  | 'stock-split';

export interface InvestmentTradeSpec {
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
  readonly memo?: string;
}

export interface BuiltInvestmentTrade {
  readonly existingStockAccountId?: string;
  readonly stockAccountToCreate?: Omit<Account, 'id' | 'uuid'>;
  /** Builds the final transaction payload once the `stockAccountId` is known. */
  readonly buildTransaction: (
    stockAccountId: string
  ) => Omit<Transaction, 'id' | 'uuid' | 'splits'> & {
    readonly splits: ReadonlyArray<Omit<Split, 'id'>>;
  };
  readonly impliedPrice?: PriceEntry;
}

export function buildInvestmentTrade(
  state: LedgerState,
  spec: InvestmentTradeSpec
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

  const tradingCurrency = sec.tradingCurrency || state.fileMeta.baseCurrencyId;
  const cashSf = smallestFractionForCommodity(state, tradingCurrency);
  const shareSf = sec.smallestAccountFraction || 10000;
  const memo = (spec.memo ?? '').trim() || undefined;

  const existingStock = Object.values(state.accounts).find(
    (a) =>
      a.type === 'stock' &&
      a.parentId === spec.investmentAccountId &&
      a.currencyId === spec.securityId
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

  if (spec.action === 'stock-split') {
    if (!spec.shares || spec.shares.num <= 0n) {
      throw new Error('Enter a positive split ratio (e.g. "2" or "3/2").');
    }
    const ratio = spec.shares;
    return {
      existingStockAccountId: existingStock?.id,
      stockAccountToCreate,
      buildTransaction: (stockAccountId) => ({
        postDate: spec.postDate,
        entryDate: spec.postDate,
        commodity: tradingCurrency,
        memo: memo ?? 'Stock split',
        splits: [
          {
            accountId: stockAccountId,
            action: 'split-shares',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: ZERO_RATIONAL,
            shares: ratio,
            memo: memo ?? 'Stock split',
          },
        ],
      }),
    };
  }

  if (spec.action === 'dividend') {
    if (!spec.dividendCashAmount || spec.dividendCashAmount.num <= 0n || !spec.brokerageAccountId) {
      throw new Error('Enter a positive dividend amount and brokerage cash account.');
    }
    const qCash = quantizeRational(absRational(spec.dividendCashAmount), cashSf);
    const brokerageId = spec.brokerageAccountId;
    const incomeId = spec.incomeCategoryId || STANDARD_ACCOUNT_IDS.income;
    return {
      existingStockAccountId: existingStock?.id,
      stockAccountToCreate,
      buildTransaction: (stockAccountId) => ({
        postDate: spec.postDate,
        entryDate: spec.postDate,
        commodity: tradingCurrency,
        memo,
        splits: [
          {
            accountId: brokerageId,
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: qCash,
            shares: qCash,
            memo,
          },
          {
            accountId: stockAccountId,
            action: 'dividend',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: ZERO_RATIONAL,
            shares: ZERO_RATIONAL,
            memo,
          },
          {
            accountId: incomeId,
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: negRational(qCash),
            shares: negRational(qCash),
            memo,
          },
        ],
      }),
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
      buildTransaction: (stockAccountId) => ({
        postDate: spec.postDate,
        entryDate: spec.postDate,
        commodity: tradingCurrency,
        memo,
        splits: [
          {
            accountId: stockAccountId,
            action: 'add-shares',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: ZERO_RATIONAL,
            shares: signedShares,
            memo,
          },
        ],
      }),
    };
  }

  // buy, sell, reinvest
  if (!spec.shares || spec.shares.num <= 0n || !spec.pricePerShare || spec.pricePerShare.num <= 0n) {
    throw new Error('Enter positive share quantity and share price.');
  }
  if ((spec.action === 'buy' || spec.action === 'sell') && !spec.brokerageAccountId) {
    throw new Error('Select a brokerage cash account.');
  }

  const qShares = quantizeRational(absRational(spec.shares), shareSf);
  const unitPrice = absRational(spec.pricePerShare);
  const grossValue = quantizeRational(mulRational(qShares, unitPrice), cashSf);
  const qFee = spec.feeAmount ? quantizeRational(absRational(spec.feeAmount), cashSf) : ZERO_RATIONAL;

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
      buildTransaction: (stockAccountId) => ({
        postDate: spec.postDate,
        entryDate: spec.postDate,
        commodity: tradingCurrency,
        memo,
        splits: [
          {
            accountId: stockAccountId,
            action: 'reinvest-dividend',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: grossValue,
            shares: qShares,
            price: unitPrice,
            memo,
          },
          {
            accountId: incomeId,
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: negRational(grossValue),
            shares: negRational(grossValue),
            memo,
          },
        ],
      }),
    };
  }

  const brokerageId = spec.brokerageAccountId!;
  const feeCategoryId = spec.feeCategoryId || STANDARD_ACCOUNT_IDS.expense;

  if (spec.action === 'buy') {
    const cashOut = addRational(grossValue, qFee);
    return {
      existingStockAccountId: existingStock?.id,
      stockAccountToCreate,
      impliedPrice,
      buildTransaction: (stockAccountId) => {
        const splits: Array<Omit<Split, 'id'>> = [
          {
            accountId: brokerageId,
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: negRational(cashOut),
            shares: negRational(cashOut),
            memo,
          },
          {
            accountId: stockAccountId,
            action: 'buy-shares',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: grossValue,
            shares: qShares,
            price: unitPrice,
            memo,
          },
        ];
        if (qFee.num > 0n) {
          splits.push({
            accountId: feeCategoryId,
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: qFee,
            shares: qFee,
            memo: 'Commission / fee',
          });
        }
        return {
          postDate: spec.postDate,
          entryDate: spec.postDate,
          commodity: tradingCurrency,
          memo,
          splits,
        };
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
      const splits: Array<Omit<Split, 'id'>> = [
        {
          accountId: brokerageId,
          tagIds: [],
          reconcileState: 'not-reconciled',
          value: cashIn,
          shares: cashIn,
          memo,
        },
        {
          accountId: stockAccountId,
          action: 'buy-shares',
          tagIds: [],
          reconcileState: 'not-reconciled',
          value: negRational(grossValue),
          shares: negRational(qShares),
          price: unitPrice,
          memo,
        },
      ];
      if (qFee.num > 0n) {
        splits.push({
          accountId: feeCategoryId,
          tagIds: [],
          reconcileState: 'not-reconciled',
          value: qFee,
          shares: qFee,
          memo: 'Commission / fee',
        });
      }
      return {
        postDate: spec.postDate,
        entryDate: spec.postDate,
        commodity: tradingCurrency,
        memo,
        splits,
      };
    },
  };
}
