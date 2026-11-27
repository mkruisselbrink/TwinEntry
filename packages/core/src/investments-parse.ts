// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure KMyMoney investment transaction detection, action labeling, and draft hydration
 * (`isInvestmentTransaction`, `formatInvestmentActionLabel`, `parseInvestmentTransaction`).
 */

import type { IsoDate } from './calendar.js';
import {
  isCategoryAccountType,
  type LedgerState,
  type Split,
  type Transaction,
} from './entities.js';
import type { InvestmentTradeAction } from './investments.js';
import {
  absRational,
  divRational,
  isNegativeRational,
  type Rational,
} from './rational.js';

const INVESTMENT_SPLIT_ACTIONS = new Set<string>([
  'buy-shares',
  'dividend',
  'reinvest-dividend',
  'yield',
  'interest-income',
  'return-of-capital',
  'add-shares',
  'split-shares',
]);

export function isInvestmentSplitAction(action: string | undefined): boolean {
  return Boolean(action && INVESTMENT_SPLIT_ACTIONS.has(action));
}

/**
 * Returns `true` when `tx` is a KMyMoney investment transaction (either referencing a
 * child `stock` sub-account or carrying an investment split action).
 */
export function isInvestmentTransaction(state: LedgerState, tx: Transaction): boolean {
  return tx.splits.some(
    (sp) =>
      state.accounts[sp.accountId]?.type === 'stock' || isInvestmentSplitAction(sp.action)
  );
}

/**
 * Human-readable badge label for a KMyMoney investment split action and signed share count.
 */
export function formatInvestmentActionLabel(
  action: string | undefined,
  shares?: Rational
): string {
  switch (action) {
    case 'buy-shares':
      return shares && isNegativeRational(shares) ? 'Sell' : 'Buy';
    case 'dividend':
      return 'Dividend';
    case 'yield':
      return 'Yield';
    case 'interest-income':
      return 'Interest Income';
    case 'return-of-capital':
      return 'Return of Capital';
    case 'reinvest-dividend':
      return 'Reinvest';
    case 'add-shares':
      return shares && isNegativeRational(shares) ? 'Remove Shares' : 'Add Shares';
    case 'split-shares':
      return 'Stock Split';
    default:
      return shares && isNegativeRational(shares) ? 'Sell' : 'Buy';
  }
}

export interface ParsedInvestmentTransaction {
  readonly transactionId: string;
  readonly investmentAccountId: string;
  readonly stockAccountId: string;
  readonly securityId: string;
  readonly postDate: IsoDate;
  readonly action: InvestmentTradeAction;
  readonly brokerageAccountId: string;
  readonly incomeCategoryId: string;
  readonly feeCategoryId: string;
  readonly shares?: Rational;
  readonly pricePerShare?: Rational;
  readonly feeAmount?: Rational;
  readonly dividendCashAmount?: Rational;
  readonly number: string;
  readonly tagIds: readonly string[];
  readonly memo: string;
}

export interface ExistingInvestmentSplitRoles {
  readonly stockSplit?: Split;
  readonly brokerageSplit?: Split;
  readonly incomeSplit?: Split;
  readonly feeSplit?: Split;
}

export function classifyExistingInvestmentSplits(
  state: LedgerState,
  tx: Transaction
): ExistingInvestmentSplitRoles {
  const stockSplit = tx.splits.find((s) => state.accounts[s.accountId]?.type === 'stock');
  const otherSplits = tx.splits.filter((s) => s.id !== stockSplit?.id);

  const brokerageSplit = otherSplits.find((s) => {
    const a = state.accounts[s.accountId];
    return Boolean(a && !isCategoryAccountType(a.type) && a.type !== 'stock');
  });

  const isDivLike =
    stockSplit?.action === 'dividend' ||
    stockSplit?.action === 'yield' ||
    stockSplit?.action === 'interest-income' ||
    stockSplit?.action === 'return-of-capital' ||
    stockSplit?.action === 'reinvest-dividend';

  const incomeSplit =
    otherSplits.find(
      (s) => s.id !== brokerageSplit?.id && state.accounts[s.accountId]?.type === 'income'
    ) ??
    (isDivLike
      ? otherSplits.find(
          (s) =>
            s.id !== brokerageSplit?.id &&
            isCategoryAccountType(state.accounts[s.accountId]?.type ?? 'asset')
        )
      : undefined);

  const feeSplit = otherSplits.find(
    (s) =>
      s.id !== brokerageSplit?.id &&
      s.id !== incomeSplit?.id &&
      isCategoryAccountType(state.accounts[s.accountId]?.type ?? 'asset')
  );

  return { stockSplit, brokerageSplit, incomeSplit, feeSplit };
}

/**
 * Hydrates an existing `Transaction` into a structured `ParsedInvestmentTransaction`
 * suitable for editing inside `<te-investment-transaction-dialog>`.
 */
export function parseInvestmentTransaction(
  state: LedgerState,
  tx: Transaction
): ParsedInvestmentTransaction | null {
  const roles = classifyExistingInvestmentSplits(state, tx);
  const { stockSplit, brokerageSplit, incomeSplit, feeSplit } = roles;
  if (!stockSplit) return null;

  const stockAcct = state.accounts[stockSplit.accountId];
  if (!stockAcct) return null;

  const parentId = stockAcct.parentId;
  const investmentAccountId =
    parentId && state.accounts[parentId]?.type === 'investment'
      ? parentId
      : (Object.values(state.accounts).find((a) => a.type === 'investment' && !a.closed)
          ?.id ?? '');

  let action: InvestmentTradeAction;
  switch (stockSplit.action) {
    case 'split-shares':
      action = 'stock-split';
      break;
    case 'dividend':
      action = 'dividend';
      break;
    case 'yield':
      action = 'yield';
      break;
    case 'interest-income':
      action = 'interest-income';
      break;
    case 'return-of-capital':
      action = 'return-of-capital';
      break;
    case 'reinvest-dividend':
      action = 'reinvest';
      break;
    case 'add-shares':
      action = isNegativeRational(stockSplit.shares) ? 'remove-shares' : 'add-shares';
      break;
    default:
      action = isNegativeRational(stockSplit.shares) ? 'sell' : 'buy';
      break;
  }

  const isCashDistribution =
    action === 'dividend' ||
    action === 'yield' ||
    action === 'interest-income' ||
    action === 'return-of-capital';
  const shares = isCashDistribution ? undefined : absRational(stockSplit.shares);

  let pricePerShare: Rational | undefined;
  if (action === 'buy' || action === 'sell' || action === 'reinvest') {
    if (stockSplit.price && stockSplit.price.num > 0n) {
      pricePerShare = absRational(stockSplit.price);
    } else if (stockSplit.shares.num !== 0n && stockSplit.value.num !== 0n) {
      pricePerShare = divRational(
        absRational(stockSplit.value),
        absRational(stockSplit.shares)
      );
    }
  }

  const feeAmount =
    feeSplit && feeSplit.value.num !== 0n ? absRational(feeSplit.value) : undefined;

  const dividendCashAmount = isCashDistribution
    ? brokerageSplit
      ? absRational(brokerageSplit.value)
      : incomeSplit
        ? absRational(incomeSplit.value)
        : undefined
    : undefined;

  const tagIds =
    stockSplit.tagIds.length > 0
      ? stockSplit.tagIds
      : (brokerageSplit?.tagIds ?? incomeSplit?.tagIds ?? []);

  return {
    transactionId: tx.id,
    investmentAccountId,
    stockAccountId: stockSplit.accountId,
    securityId: stockAcct.currencyId,
    postDate: tx.postDate,
    action,
    brokerageAccountId: brokerageSplit?.accountId ?? '',
    incomeCategoryId: incomeSplit?.accountId ?? '',
    feeCategoryId: feeSplit?.accountId ?? '',
    shares,
    pricePerShare,
    feeAmount,
    dividendCashAmount,
    number: brokerageSplit?.number || stockSplit.number || '',
    tagIds,
    memo: stockSplit.memo || tx.memo || brokerageSplit?.memo || '',
  };
}
