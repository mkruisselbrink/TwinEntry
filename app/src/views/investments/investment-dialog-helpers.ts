// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure default-account lookup and live cash-total preview helpers for
 * `<te-investment-transaction-dialog>`.
 */

import {
  STANDARD_ACCOUNT_IDS,
  ZERO_RATIONAL,
  absRational,
  addRational,
  currencySpecForCommodity,
  formatMoney,
  mulRational,
  parseAmountExpression,
  quantizeRational,
  smallestFractionForCommodity,
  subRational,
  type InvestmentTradeAction,
  type LedgerState,
} from '@twinentry/core';

export const INVESTMENT_ACTIVITY_OPTIONS: ReadonlyArray<
  readonly [InvestmentTradeAction, string]
> = [
  ['buy', 'Buy Shares'],
  ['sell', 'Sell Shares'],
  ['dividend', 'Cash Dividend'],
  ['reinvest', 'Reinvest Dividend'],
  ['interest-income', 'Interest Income'],
  ['return-of-capital', 'Return of Capital'],
  ['yield', 'Yield'],
  ['add-shares', 'Add Shares'],
  ['remove-shares', 'Remove Shares'],
  ['stock-split', 'Stock Split (Ratio)'],
];

export function resolveDefaultInvestmentAccountId(
  ledgerState: LedgerState | undefined,
  preferredId: string,
  requestedId?: string
): string {
  if (requestedId && ledgerState?.accounts[requestedId]?.type === 'investment') {
    return requestedId;
  }
  if (preferredId && ledgerState?.accounts[preferredId]?.type === 'investment') {
    return preferredId;
  }
  return (
    Object.values(ledgerState?.accounts ?? {}).find(
      (a) => a.type === 'investment' && !a.closed
    )?.id ?? ''
  );
}

export function resolveDefaultBrokerageAccountId(
  ledgerState: LedgerState | undefined,
  invAcctId: string
): string {
  const invAcct = ledgerState?.accounts[invAcctId];
  if (invAcct?.brokerageAccountId && ledgerState?.accounts[invAcct.brokerageAccountId]) {
    return invAcct.brokerageAccountId;
  }
  return (
    Object.values(ledgerState?.accounts ?? {}).find(
      (a) =>
        !a.closed &&
        (a.type === 'checking' || a.type === 'savings' || a.type === 'cash')
    )?.id ?? ''
  );
}

export function resolveDefaultDividendCategoryId(
  ledgerState: LedgerState | undefined
): string {
  const accounts = Object.values(ledgerState?.accounts ?? {});
  return (
    accounts.find(
      (a) => a.type === 'income' && !a.closed && /dividend|yield/i.test(a.name)
    )?.id ??
    accounts.find((a) => a.type === 'income' && !a.closed)?.id ??
    STANDARD_ACCOUNT_IDS.income
  );
}

export function resolveDefaultCommissionCategoryId(
  ledgerState: LedgerState | undefined
): string {
  const accounts = Object.values(ledgerState?.accounts ?? {});
  return (
    accounts.find(
      (a) => a.type === 'expense' && !a.closed && /fee|commission/i.test(a.name)
    )?.id ??
    accounts.find((a) => a.type === 'expense' && !a.closed)?.id ??
    STANDARD_ACCOUNT_IDS.expense
  );
}

export function computeInvestmentTradePreview(params: {
  readonly ledgerState: LedgerState;
  readonly action: InvestmentTradeAction;
  readonly securityId: string;
  readonly sharesInput: string;
  readonly priceInput: string;
  readonly feeInput: string;
  readonly dividendCashInput: string;
}): string {
  const activeSec = params.ledgerState.securities[params.securityId];
  const tradingCurrency =
    activeSec?.tradingCurrency || params.ledgerState.fileMeta.baseCurrencyId;
  const cashSpec = currencySpecForCommodity(params.ledgerState, tradingCurrency);
  const cashSf = smallestFractionForCommodity(params.ledgerState, tradingCurrency);
  const shareSf = activeSec?.smallestAccountFraction || 10000;

  const isBuySell = params.action === 'buy' || params.action === 'sell';
  const isCashDiv =
    params.action === 'dividend' ||
    params.action === 'yield' ||
    params.action === 'interest-income' ||
    params.action === 'return-of-capital';
  const needsPrice = isBuySell || params.action === 'reinvest';

  const parsedSh = params.sharesInput.trim()
    ? parseAmountExpression(params.sharesInput)
    : null;
  const parsedPr = params.priceInput.trim()
    ? parseAmountExpression(params.priceInput)
    : null;
  const parsedFee = params.feeInput.trim()
    ? parseAmountExpression(params.feeInput)
    : null;
  const parsedDiv = params.dividendCashInput.trim()
    ? parseAmountExpression(params.dividendCashInput)
    : null;

  if (needsPrice && parsedSh && parsedSh.num > 0n && parsedPr && parsedPr.num > 0n) {
    const qSh = quantizeRational(absRational(parsedSh), shareSf);
    const gross = quantizeRational(mulRational(qSh, absRational(parsedPr)), cashSf);
    const fee = parsedFee
      ? quantizeRational(absRational(parsedFee), cashSf)
      : ZERO_RATIONAL;
    if (params.action === 'buy') {
      const totalOut = addRational(gross, fee);
      return fee.num > 0n
        ? `Shares Subtotal: ${formatMoney(gross, cashSpec, cashSf)} + Fee: ${formatMoney(fee, cashSpec, cashSf)} = Total Cash Out: ${formatMoney(totalOut, cashSpec, cashSf)}`
        : `Total Cash Out: ${formatMoney(totalOut, cashSpec, cashSf)}`;
    }
    if (params.action === 'sell') {
      const netIn = subRational(gross, fee);
      return fee.num > 0n
        ? `Gross Sale: ${formatMoney(gross, cashSpec, cashSf)} − Fee: ${formatMoney(fee, cashSpec, cashSf)} = Net Proceeds: ${formatMoney(netIn, cashSpec, cashSf)}`
        : `Net Sale Proceeds: ${formatMoney(netIn, cashSpec, cashSf)}`;
    }
    return `Reinvested Amount: ${formatMoney(gross, cashSpec, cashSf)}`;
  }

  if (isCashDiv && parsedDiv && parsedDiv.num > 0n) {
    const qDiv = quantizeRational(absRational(parsedDiv), cashSf);
    return `Cash Credited to Brokerage: ${formatMoney(qDiv, cashSpec, cashSf)}`;
  }

  return '';
}
