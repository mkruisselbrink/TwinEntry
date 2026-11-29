// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Exact `BigInt` `Rational` investment lot cost-basis and realized/unrealized capital
 * gains engine (`computeInvestmentLots`) supporting both **FIFO** and **Average Cost**
 * methods, US short-term (`<= 365d`) vs. long-term (`> 365d`) holding-period
 * classification, stock splits, buy/sell commission adjustments, Return of Capital basis
 * reduction, and zero-basis `add-shares` flagging.
 */

import {
  addMonthsIso,
  compareIsoDates,
  daysBetweenIso,
  todayIsoDate,
  type IsoDate,
} from './calendar.js';
import type { Account, LedgerState } from './entities.js';
import { getLedgerIndex } from './index-cache.js';
import { classifyExistingInvestmentSplits } from './investments-parse.js';
import { convertCommodityAmount, findExchangeRate } from './prices.js';
import {
  ZERO_RATIONAL,
  absRational,
  addRational,
  cmpRational,
  divRational,
  isNegativeRational,
  mulRational,
  subRational,
  sumRationals,
  type Rational,
} from './rational.js';

export type CostBasisMethod = 'fifo' | 'average-cost';
export type CapitalGainTerm = 'short-term' | 'long-term';

export interface OpenInvestmentLot {
  readonly lotId: string;
  readonly stockAccountId: string;
  readonly investmentAccountId: string;
  readonly securityId: string;
  readonly symbol: string;
  readonly securityName: string;
  readonly tradingCurrency: string;
  readonly acquiredDate: IsoDate;
  readonly shares: Rational;
  readonly costBasis: Rational;
  readonly unitCost: Rational;
  readonly marketPrice: Rational | null;
  readonly marketValue: Rational;
  readonly unrealizedGain: Rational;
  readonly holdingDays: number;
  readonly term: CapitalGainTerm;
  readonly isZeroBasis: boolean;
  readonly unpriced: boolean;
}

export interface RealizedCapitalGainRow {
  readonly transactionId: string;
  readonly stockAccountId: string;
  readonly investmentAccountId: string;
  readonly securityId: string;
  readonly symbol: string;
  readonly securityName: string;
  readonly tradingCurrency: string;
  readonly acquiredDate: IsoDate;
  readonly soldDate: IsoDate;
  readonly sharesSold: Rational;
  readonly proceeds: Rational;
  readonly costBasis: Rational;
  readonly gainLoss: Rational;
  readonly holdingDays: number;
  readonly term: CapitalGainTerm;
  readonly eventKind: 'sale' | 'return-of-capital-excess';
  readonly isZeroBasis: boolean;
}

export interface InvestmentLotsReport {
  readonly method: CostBasisMethod;
  readonly asOfDate: IsoDate;
  readonly baseCurrencyId: string;
  readonly openLots: readonly OpenInvestmentLot[];
  readonly realizedGains: readonly RealizedCapitalGainRow[];
  readonly shortTermGainBase: Rational;
  readonly longTermGainBase: Rational;
  readonly totalRealizedGainBase: Rational;
  readonly totalUnrealizedGainBase: Rational;
  readonly totalCostBasisBase: Rational;
  readonly totalMarketValueBase: Rational;
}

export interface ComputeInvestmentLotsOptions {
  readonly method?: CostBasisMethod;
  readonly investmentAccountId?: string;
  readonly startDate?: IsoDate;
  readonly endDate?: IsoDate;
  readonly asOfDate?: IsoDate;
}

interface MutableLot {
  lotId: string;
  acquiredDate: IsoDate;
  shares: Rational;
  costBasis: Rational;
  isZeroBasis: boolean;
}

function holdingTermForDates(acquiredDate: IsoDate, soldDate: IsoDate): CapitalGainTerm {
  // IRS long-term threshold: strictly more than 1 calendar year (handles leap years accurately)
  const anniversary = addMonthsIso(acquiredDate, 12);
  return compareIsoDates(soldDate, anniversary) > 0 ? 'long-term' : 'short-term';
}

function classifyHoldingStockAccounts(state: LedgerState, investmentAccountId?: string): Account[] {
  return Object.values(state.accounts)
    .filter((a) => {
      if (a.type !== 'stock') return false;
      if (investmentAccountId && a.parentId !== investmentAccountId) return false;
      return true;
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function computeInvestmentLots(
  state: LedgerState,
  options: ComputeInvestmentLotsOptions = {},
): InvestmentLotsReport {
  const method: CostBasisMethod = options.method ?? 'fifo';
  const asOfDate: IsoDate = options.asOfDate ?? options.endDate ?? todayIsoDate();
  const baseCurrencyId = state.fileMeta.baseCurrencyId;
  const index = getLedgerIndex(state);

  const stockAccounts = classifyHoldingStockAccounts(state, options.investmentAccountId);
  const openLots: OpenInvestmentLot[] = [];
  const realizedGains: RealizedCapitalGainRow[] = [];

  for (const stockAcct of stockAccounts) {
    const sec = state.securities[stockAcct.currencyId];
    const symbol = sec?.symbol || stockAcct.name;
    const securityName = sec?.name || stockAcct.name;
    const tradingCurrency = sec?.tradingCurrency || baseCurrencyId;
    const investmentAccountId = stockAcct.parentId ?? '';

    const entries = index.accountEntries.get(stockAcct.id) ?? [];
    const lots: MutableLot[] = [];
    let lotSeq = 1;

    for (const { transaction: tx, split: stockSplit } of entries) {
      if (compareIsoDates(tx.postDate, asOfDate) > 0) break;

      const roles = classifyExistingInvestmentSplits(state, tx);
      const toTrading = (amt: Rational): Rational =>
        tx.commodity === tradingCurrency
          ? amt
          : convertCommodityAmount(state, amt, tx.commodity, tradingCurrency, tx.postDate);
      const feeAbs =
        roles.feeSplit && roles.feeSplit.value.num !== 0n
          ? toTrading(absRational(roles.feeSplit.value))
          : ZERO_RATIONAL;
      const action = stockSplit.action ?? '';

      // 1. Stock Split: multiply all open lot shares by split ratio, keeping cost basis fixed
      if (action === 'split-shares') {
        const ratio = absRational(stockSplit.shares);
        if (ratio.num > 0n) {
          for (const lot of lots) {
            lot.shares = mulRational(lot.shares, ratio);
          }
        }
        continue;
      }

      // 2. Return of Capital: reduce open lot cost basis proportionally down to $0; excess -> realized gain
      if (action === 'return-of-capital') {
        const rawRocAmt = roles.brokerageSplit
          ? absRational(roles.brokerageSplit.value)
          : roles.incomeSplit
            ? absRational(roles.incomeSplit.value)
            : stockSplit.value.num !== 0n
              ? absRational(stockSplit.value)
              : ZERO_RATIONAL;
        const rocAmt = toTrading(rawRocAmt);
        if (rocAmt.num <= 0n) continue;

        const inDateRange =
          (!options.startDate || compareIsoDates(tx.postDate, options.startDate) >= 0) &&
          (!options.endDate || compareIsoDates(tx.postDate, options.endDate) <= 0);

        const totalShares = sumRationals(lots.map((l) => l.shares));
        if (totalShares.num <= 0n) {
          if (inDateRange) {
            realizedGains.push({
              transactionId: tx.id,
              stockAccountId: stockAcct.id,
              investmentAccountId,
              securityId: stockAcct.currencyId,
              symbol,
              securityName,
              tradingCurrency,
              acquiredDate: tx.postDate,
              soldDate: tx.postDate,
              sharesSold: ZERO_RATIONAL,
              proceeds: rocAmt,
              costBasis: ZERO_RATIONAL,
              gainLoss: rocAmt,
              holdingDays: 0,
              term: 'short-term',
              eventKind: 'return-of-capital-excess',
              isZeroBasis: true,
            });
          }
          continue;
        }

        for (const lot of lots) {
          const shareFraction = divRational(lot.shares, totalShares);
          const alloc = mulRational(rocAmt, shareFraction);
          if (cmpRational(alloc, lot.costBasis) > 0) {
            const lotExcess = subRational(alloc, lot.costBasis);
            lot.costBasis = ZERO_RATIONAL;
            if (lotExcess.num > 0n && inDateRange) {
              const days = Math.max(0, daysBetweenIso(lot.acquiredDate, tx.postDate));
              realizedGains.push({
                transactionId: tx.id,
                stockAccountId: stockAcct.id,
                investmentAccountId,
                securityId: stockAcct.currencyId,
                symbol,
                securityName,
                tradingCurrency,
                acquiredDate: lot.acquiredDate,
                soldDate: tx.postDate,
                sharesSold: ZERO_RATIONAL,
                proceeds: lotExcess,
                costBasis: ZERO_RATIONAL,
                gainLoss: lotExcess,
                holdingDays: days,
                term: holdingTermForDates(lot.acquiredDate, tx.postDate),
                eventKind: 'return-of-capital-excess',
                isZeroBasis: false,
              });
            }
          } else {
            lot.costBasis = subRational(lot.costBasis, alloc);
          }
        }
        continue;
      }

      // 3. Cash-only distributions (dividend, yield, interest-income) do not affect lots
      if (action === 'dividend' || action === 'yield' || action === 'interest-income') {
        continue;
      }

      // 4. Add Shares / Remove Shares
      if (action === 'add-shares') {
        const qty = absRational(stockSplit.shares);
        if (qty.num === 0n) continue;
        if (!isNegativeRational(stockSplit.shares)) {
          let basis = ZERO_RATIONAL;
          let isZeroBasis = true;
          if (stockSplit.price && stockSplit.price.num > 0n) {
            basis = mulRational(qty, absRational(stockSplit.price));
            isZeroBasis = false;
          } else if (stockSplit.value.num !== 0n) {
            basis = toTrading(absRational(stockSplit.value));
            isZeroBasis = false;
          }
          lots.push({
            lotId: `${stockAcct.id}-L${lotSeq++}`,
            acquiredDate: tx.postDate,
            shares: qty,
            costBasis: basis,
            isZeroBasis,
          });
        } else {
          // Remove Shares: reduce open lots FIFO without recording a sale gain
          let remainingToRemove = qty;
          while (remainingToRemove.num > 0n && lots.length > 0) {
            const head = lots[0];
            if (cmpRational(head.shares, remainingToRemove) <= 0) {
              remainingToRemove = subRational(remainingToRemove, head.shares);
              lots.shift();
            } else {
              const frac = divRational(remainingToRemove, head.shares);
              head.costBasis = subRational(head.costBasis, mulRational(head.costBasis, frac));
              head.shares = subRational(head.shares, remainingToRemove);
              remainingToRemove = ZERO_RATIONAL;
            }
          }
        }
        continue;
      }

      // 5. Buy / Reinvest Dividend (positive shares)
      if (!isNegativeRational(stockSplit.shares) && stockSplit.shares.num > 0n) {
        const qty = absRational(stockSplit.shares);
        const grossCost = toTrading(absRational(stockSplit.value));
        const totalCost = addRational(grossCost, feeAbs);
        lots.push({
          lotId: `${stockAcct.id}-L${lotSeq++}`,
          acquiredDate: tx.postDate,
          shares: qty,
          costBasis: totalCost,
          isZeroBasis: totalCost.num === 0n,
        });
        continue;
      }

      // 6. Sell Shares (negative shares)
      if (isNegativeRational(stockSplit.shares)) {
        const sharesToSell = absRational(stockSplit.shares);
        const grossProceeds = toTrading(absRational(stockSplit.value));
        const netProceeds = subRational(grossProceeds, feeAbs);

        const inDateRange =
          (!options.startDate || compareIsoDates(tx.postDate, options.startDate) >= 0) &&
          (!options.endDate || compareIsoDates(tx.postDate, options.endDate) <= 0);

        const totalOpenShares = sumRationals(lots.map((l) => l.shares));
        const totalOpenBasis = sumRationals(lots.map((l) => l.costBasis));
        const avgUnitCost =
          method === 'average-cost' && totalOpenShares.num > 0n
            ? divRational(totalOpenBasis, totalOpenShares)
            : ZERO_RATIONAL;

        let remainingToSell = sharesToSell;
        while (remainingToSell.num > 0n && lots.length > 0) {
          const head = lots[0];
          const takeShares =
            cmpRational(head.shares, remainingToSell) <= 0 ? head.shares : remainingToSell;
          const lotFraction = divRational(takeShares, head.shares);
          const fifoBasis = mulRational(head.costBasis, lotFraction);
          const appliedBasis =
            method === 'average-cost' ? mulRational(avgUnitCost, takeShares) : fifoBasis;
          const sliceProceeds = mulRational(netProceeds, divRational(takeShares, sharesToSell));
          const gainLoss = subRational(sliceProceeds, appliedBasis);
          const days = Math.max(0, daysBetweenIso(head.acquiredDate, tx.postDate));

          if (inDateRange) {
            realizedGains.push({
              transactionId: tx.id,
              stockAccountId: stockAcct.id,
              investmentAccountId,
              securityId: stockAcct.currencyId,
              symbol,
              securityName,
              tradingCurrency,
              acquiredDate: head.acquiredDate,
              soldDate: tx.postDate,
              sharesSold: takeShares,
              proceeds: sliceProceeds,
              costBasis: appliedBasis,
              gainLoss,
              holdingDays: days,
              term: holdingTermForDates(head.acquiredDate, tx.postDate),
              eventKind: 'sale',
              isZeroBasis: head.isZeroBasis,
            });
          }

          if (cmpRational(head.shares, takeShares) <= 0) {
            lots.shift();
          } else {
            head.shares = subRational(head.shares, takeShares);
            head.costBasis = subRational(head.costBasis, fifoBasis);
          }
          remainingToSell = subRational(remainingToSell, takeShares);
        }

        // Handle oversold / unmatched shares without prior buy lots as zero-basis realized gains
        if (remainingToSell.num > 0n && inDateRange) {
          const unmatchedProceeds = mulRational(
            netProceeds,
            divRational(remainingToSell, sharesToSell),
          );
          realizedGains.push({
            transactionId: tx.id,
            stockAccountId: stockAcct.id,
            investmentAccountId,
            securityId: stockAcct.currencyId,
            symbol,
            securityName,
            tradingCurrency,
            acquiredDate: tx.postDate,
            soldDate: tx.postDate,
            sharesSold: remainingToSell,
            proceeds: unmatchedProceeds,
            costBasis: ZERO_RATIONAL,
            gainLoss: unmatchedProceeds,
            holdingDays: 0,
            term: 'short-term',
            eventKind: 'sale',
            isZeroBasis: true,
          });
        }

        // For Average Cost, rebalance remaining open lots' basis to remainingShares * avgUnitCost
        if (method === 'average-cost' && lots.length > 0 && totalOpenShares.num > 0n) {
          for (const lot of lots) {
            lot.costBasis = mulRational(avgUnitCost, lot.shares);
          }
        }
      }
    }

    // Emit remaining open lots with current market valuation as of `asOfDate`
    const marketPrice = findExchangeRate(state, stockAcct.currencyId, tradingCurrency, asOfDate);
    for (const lot of lots) {
      if (lot.shares.num <= 0n) continue;
      const unitCost = divRational(lot.costBasis, lot.shares);
      const marketValue = marketPrice ? mulRational(lot.shares, marketPrice) : ZERO_RATIONAL;
      const unrealizedGain = marketPrice ? subRational(marketValue, lot.costBasis) : ZERO_RATIONAL;
      const holdingDays = Math.max(0, daysBetweenIso(lot.acquiredDate, asOfDate));

      openLots.push({
        lotId: lot.lotId,
        stockAccountId: stockAcct.id,
        investmentAccountId,
        securityId: stockAcct.currencyId,
        symbol,
        securityName,
        tradingCurrency,
        acquiredDate: lot.acquiredDate,
        shares: lot.shares,
        costBasis: lot.costBasis,
        unitCost,
        marketPrice,
        marketValue,
        unrealizedGain,
        holdingDays,
        term: holdingTermForDates(lot.acquiredDate, asOfDate),
        isZeroBasis: lot.isZeroBasis,
        unpriced: marketPrice === null,
      });
    }
  }

  realizedGains.sort((a, b) => {
    const cmp = compareIsoDates(b.soldDate, a.soldDate);
    return cmp !== 0 ? cmp : a.symbol.localeCompare(b.symbol);
  });
  openLots.sort((a, b) => {
    const sym = a.symbol.localeCompare(b.symbol);
    return sym !== 0 ? sym : compareIsoDates(a.acquiredDate, b.acquiredDate);
  });

  let shortTermGainBase = ZERO_RATIONAL;
  let longTermGainBase = ZERO_RATIONAL;
  for (const r of realizedGains) {
    const baseGain = convertCommodityAmount(
      state,
      r.gainLoss,
      r.tradingCurrency,
      baseCurrencyId,
      r.soldDate,
    );
    if (r.term === 'short-term') {
      shortTermGainBase = addRational(shortTermGainBase, baseGain);
    } else {
      longTermGainBase = addRational(longTermGainBase, baseGain);
    }
  }

  let totalCostBasisBase = ZERO_RATIONAL;
  let totalMarketValueBase = ZERO_RATIONAL;
  let totalUnrealizedGainBase = ZERO_RATIONAL;
  for (const lot of openLots) {
    totalCostBasisBase = addRational(
      totalCostBasisBase,
      convertCommodityAmount(state, lot.costBasis, lot.tradingCurrency, baseCurrencyId, asOfDate),
    );
    totalMarketValueBase = addRational(
      totalMarketValueBase,
      convertCommodityAmount(state, lot.marketValue, lot.tradingCurrency, baseCurrencyId, asOfDate),
    );
    totalUnrealizedGainBase = addRational(
      totalUnrealizedGainBase,
      convertCommodityAmount(
        state,
        lot.unrealizedGain,
        lot.tradingCurrency,
        baseCurrencyId,
        asOfDate,
      ),
    );
  }

  return {
    method,
    asOfDate,
    baseCurrencyId,
    openLots,
    realizedGains,
    shortTermGainBase,
    longTermGainBase,
    totalRealizedGainBase: addRational(shortTermGainBase, longTermGainBase),
    totalUnrealizedGainBase,
    totalCostBasisBase,
    totalMarketValueBase,
  };
}
