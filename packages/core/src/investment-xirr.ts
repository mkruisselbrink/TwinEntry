// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Exact-`Rational` investment cash-flow extractor (`extractInvestmentCashFlows`) and
 * clean-room annualized XIRR solver (`computeXirrPercent`).
 */

import { compareIsoDates, daysBetweenIso, type IsoDate } from './calendar.js';
import type { LedgerState, TransactionFilterSpec } from './entities.js';
import { getLedgerIndex } from './index-cache.js';
import { classifyExistingInvestmentSplits } from './investments-parse.js';
import {
  convertCommodityAmount,
  convertCommodityAmountWithStatus,
  findExchangeRate,
} from './prices.js';
import {
  ZERO_RATIONAL,
  absRational,
  addRational,
  isZeroRational,
  mulRational,
  negRational,
  rational,
  rationalToApproxNumber,
  subRational,
  type Rational,
} from './rational.js';
import { isEmptyTransactionFilter, matchesTransactionFilter } from './transaction-filter-match.js';

/** Kind of dated cash flow extracted for IRR/XIRR computation. */
export type InvestmentCashFlowKind =
  'starting-value' | 'buy' | 'sell' | 'dividend' | 'roc' | 'addition' | 'removal' | 'ending-value';

/** Dated exact-`Rational` cash flow (`amount < 0` outflow/invested, `amount > 0` inflow/returned). */
export interface InvestmentCashFlow {
  readonly date: IsoDate;
  readonly amount: Rational;
  readonly kind?: InvestmentCashFlowKind;
}

/** Extracted period cash flows and summary totals for a single stock holding. */
export interface ExtractedHoldingCashFlows {
  readonly cashFlows: readonly InvestmentCashFlow[];
  readonly startingShares: Rational;
  readonly endingShares: Rational;
  readonly startingValue: Rational;
  readonly netInvested: Rational;
  readonly grossAdditions: Rational;
  readonly dividendsIncome: Rational;
  readonly endingValue: Rational;
  readonly totalReturn: Rational;
  readonly hadActivity: boolean;
  readonly unpriced: boolean;
}

const XIRR_GRID = [
  1e-6, 1e-4, 1e-3, 0.01, 0.05, 0.1, 0.25, 0.5, 0.75, 0.9, 0.95, 0.99, 1.0, 1.01, 1.05, 1.1, 1.25,
  1.5, 2, 4, 10, 50, 500, 10_000,
];

function valueSharesOnDate(
  state: LedgerState,
  secId: string,
  tradingCcy: string,
  targetCcy: string,
  shares: Rational,
  date: IsoDate,
): { readonly value: Rational; readonly unpriced: boolean } {
  if (isZeroRational(shares)) return { value: ZERO_RATIONAL, unpriced: false };
  const px = findExchangeRate(state, secId, tradingCcy, date);
  if (!px) return { value: ZERO_RATIONAL, unpriced: true };
  return convertCommodityAmountWithStatus(
    state,
    mulRational(shares, px),
    tradingCcy,
    targetCcy,
    date,
  );
}

/**
 * Extracts exact-`Rational` dated cash flows for a stock holding over `[startDate, endDate]`
 * in `targetCurrency` (defaulting to `state.fileMeta.baseCurrencyId`).
 */
export function extractInvestmentCashFlows(
  state: LedgerState,
  stockAccountId: string,
  startDate: IsoDate,
  endDate: IsoDate,
  targetCurrency: string = state.fileMeta.baseCurrencyId,
  filter?: TransactionFilterSpec,
): ExtractedHoldingCashFlows {
  const stockAcct = state.accounts[stockAccountId];
  if (!stockAcct || stockAcct.type !== 'stock' || compareIsoDates(startDate, endDate) > 0) {
    return {
      cashFlows: [],
      startingShares: ZERO_RATIONAL,
      endingShares: ZERO_RATIONAL,
      startingValue: ZERO_RATIONAL,
      netInvested: ZERO_RATIONAL,
      grossAdditions: ZERO_RATIONAL,
      dividendsIncome: ZERO_RATIONAL,
      endingValue: ZERO_RATIONAL,
      totalReturn: ZERO_RATIONAL,
      hadActivity: false,
      unpriced: false,
    };
  }

  const sec = state.securities[stockAcct.currencyId];
  const tradingCcy = sec?.tradingCurrency || state.fileMeta.baseCurrencyId;
  const entries = getLedgerIndex(state).accountEntries.get(stockAccountId) ?? [];
  const hasFilter = Boolean(filter && !isEmptyTransactionFilter(filter));
  const toTarget = (amt: Rational, fromCcy: string, date: IsoDate) =>
    fromCcy === targetCurrency
      ? amt
      : convertCommodityAmount(state, amt, fromCcy, targetCurrency, date);

  let shares = ZERO_RATIONAL;
  let idx = 0;
  while (
    idx < entries.length &&
    compareIsoDates(entries[idx].transaction.postDate, startDate) < 0
  ) {
    const sp = entries[idx++].split;
    shares =
      sp.action === 'split-shares'
        ? mulRational(shares, sp.shares)
        : addRational(shares, sp.shares);
  }

  const startingShares = shares;
  const startVal = valueSharesOnDate(
    state,
    stockAcct.currencyId,
    tradingCcy,
    targetCurrency,
    shares,
    startDate,
  );
  let unpriced = startVal.unpriced;
  const cashFlows: InvestmentCashFlow[] =
    startVal.value.num > 0n
      ? [{ date: startDate, amount: negRational(startVal.value), kind: 'starting-value' }]
      : [];

  let netInvested = ZERO_RATIONAL;
  let grossAdditions = ZERO_RATIONAL;
  let dividendsIncome = ZERO_RATIONAL;
  let hadActivity = false;

  while (idx < entries.length && compareIsoDates(entries[idx].transaction.postDate, endDate) <= 0) {
    const { transaction: tx, split: sp } = entries[idx++];
    if (sp.action === 'split-shares') {
      shares = mulRational(shares, sp.shares);
      hadActivity = true;
      continue;
    }
    shares = addRational(shares, sp.shares);
    if (hasFilter && !matchesTransactionFilter(state, tx, { ...filter, accountIds: undefined })) {
      continue;
    }
    hadActivity = true;

    const roles = classifyExistingInvestmentSplits(state, tx);
    const action = sp.action ?? '';
    const fee =
      roles.feeSplit && roles.feeSplit.value.num !== 0n
        ? toTarget(absRational(roles.feeSplit.value), tx.commodity, tx.postDate)
        : ZERO_RATIONAL;
    const cashSplitAmt = () => {
      const r =
        roles.brokerageSplit && roles.brokerageSplit.value.num !== 0n
          ? absRational(roles.brokerageSplit.value)
          : roles.incomeSplit
            ? absRational(roles.incomeSplit.value)
            : absRational(sp.value);
      return toTarget(r, tx.commodity, tx.postDate);
    };

    if (action === 'dividend' || action === 'yield' || action === 'interest-income') {
      const amt = cashSplitAmt();
      if (amt.num > 0n) {
        dividendsIncome = addRational(dividendsIncome, amt);
        cashFlows.push({ date: tx.postDate, amount: amt, kind: 'dividend' });
      }
    } else if (action === 'return-of-capital') {
      const amt = cashSplitAmt();
      if (amt.num > 0n) {
        netInvested = subRational(netInvested, amt);
        cashFlows.push({ date: tx.postDate, amount: amt, kind: 'roc' });
      }
    } else if (action === 'reinvest-dividend') {
      const raw =
        sp.value.num !== 0n
          ? absRational(sp.value)
          : roles.incomeSplit
            ? absRational(roles.incomeSplit.value)
            : ZERO_RATIONAL;
      const amt = toTarget(raw, tx.commodity, tx.postDate);
      if (amt.num > 0n) {
        dividendsIncome = addRational(dividendsIncome, amt);
        netInvested = addRational(netInvested, amt);
        grossAdditions = addRational(grossAdditions, amt);
      }
    } else if (action === 'add-shares') {
      const qty = absRational(sp.shares);
      const px =
        sp.price && sp.price.num > 0n
          ? absRational(sp.price)
          : findExchangeRate(state, stockAcct.currencyId, tradingCcy, tx.postDate);
      const amt =
        sp.value.num !== 0n
          ? toTarget(absRational(sp.value), tx.commodity, tx.postDate)
          : qty.num > 0n && px
            ? toTarget(mulRational(qty, px), tradingCcy, tx.postDate)
            : ZERO_RATIONAL;
      if (amt.num > 0n) {
        netInvested =
          sp.shares.num > 0n ? addRational(netInvested, amt) : subRational(netInvested, amt);
        if (sp.shares.num > 0n) grossAdditions = addRational(grossAdditions, amt);
        cashFlows.push({
          date: tx.postDate,
          amount: sp.shares.num > 0n ? negRational(amt) : amt,
          kind: sp.shares.num > 0n ? 'addition' : 'removal',
        });
      }
    } else if (sp.shares.num > 0n) {
      const total = addRational(toTarget(absRational(sp.value), tx.commodity, tx.postDate), fee);
      if (total.num > 0n) {
        netInvested = addRational(netInvested, total);
        grossAdditions = addRational(grossAdditions, total);
        cashFlows.push({ date: tx.postDate, amount: negRational(total), kind: 'buy' });
      }
    } else if (sp.shares.num < 0n) {
      const proceeds = subRational(toTarget(absRational(sp.value), tx.commodity, tx.postDate), fee);
      if (proceeds.num > 0n) {
        netInvested = subRational(netInvested, proceeds);
        cashFlows.push({ date: tx.postDate, amount: proceeds, kind: 'sell' });
      }
    }
  }

  const endVal = valueSharesOnDate(
    state,
    stockAcct.currencyId,
    tradingCcy,
    targetCurrency,
    shares,
    endDate,
  );
  unpriced = unpriced || endVal.unpriced;
  if (endVal.value.num > 0n) {
    cashFlows.push({ date: endDate, amount: endVal.value, kind: 'ending-value' });
  }
  const totalReturn = addRational(
    subRational(subRational(endVal.value, startVal.value), netInvested),
    dividendsIncome,
  );
  return {
    cashFlows,
    startingShares,
    endingShares: shares,
    startingValue: startVal.value,
    netInvested,
    grossAdditions,
    dividendsIncome,
    endingValue: endVal.value,
    totalReturn,
    hadActivity,
    unpriced,
  };
}

/**
 * Clean-room annualized XIRR solver (bracketed bisection + guarded Newton-Raphson over
 * `x = 1 + r > 0` with exact 365-day year exponents). Returns quantized percentage
 * `Rational` (4 decimal places), or `null` when indeterminate.
 */
export function computeXirrPercent(flows: readonly InvestmentCashFlow[]): Rational | null {
  if (flows.length < 2) return null;
  const byDate = new Map<IsoDate, Rational>();
  for (const f of flows) {
    if (f.amount.num !== 0n) {
      byDate.set(f.date, addRational(byDate.get(f.date) ?? ZERO_RATIONAL, f.amount));
    }
  }
  const collapsed = Array.from(byDate.entries())
    .filter(([, amt]) => amt.num !== 0n)
    .sort(([a], [b]) => compareIsoDates(a, b));
  if (collapsed.length < 2 || collapsed[0][0] === collapsed[collapsed.length - 1][0]) return null;

  const baseDate = collapsed[0][0];
  let hasPos = false;
  let hasNeg = false;
  let netSum = ZERO_RATIONAL;
  for (const [, amt] of collapsed) {
    if (amt.num > 0n) hasPos = true;
    if (amt.num < 0n) hasNeg = true;
    netSum = addRational(netSum, amt);
  }
  if (!hasPos || !hasNeg) return null;
  if (netSum.num === 0n) return ZERO_RATIONAL;

  const points = collapsed.map(([date, amt]) => ({
    tau: daysBetweenIso(baseDate, date) / 365,
    cf: rationalToApproxNumber(amt),
  }));
  const scale = Math.max(1, ...points.map((p) => Math.abs(p.cf)));
  const evalX = (x: number): { readonly val: number; readonly deriv: number } => {
    if (!Number.isFinite(x) || x <= 0) return { val: Number.NaN, deriv: Number.NaN };
    const lnX = Math.log(x);
    let val = 0;
    let dSum = 0;
    for (const p of points) {
      const exp = -p.tau * lnX;
      if (exp > 700) return { val: p.cf > 0 ? Infinity : -Infinity, deriv: Number.NaN };
      const term = exp < -745 ? 0 : p.cf * Math.exp(exp);
      val += term;
      dSum += p.tau * term;
    }
    return { val, deriv: -dSum / x };
  };

  const zeroIdx = XIRR_GRID.indexOf(1.0);
  let lo = Number.NaN;
  let hi = Number.NaN;
  let fLo = Number.NaN;
  const check = (a: number, b: number): boolean => {
    const fa = evalX(a).val;
    const fb = evalX(b).val;
    if (!Number.isFinite(fa) || !Number.isFinite(fb)) return false;
    if (fa === 0) {
      lo = hi = a;
      fLo = 0;
      return true;
    }
    if (fb === 0) {
      lo = hi = b;
      fLo = 0;
      return true;
    }
    if ((fa < 0 && fb > 0) || (fa > 0 && fb < 0)) {
      lo = a;
      hi = b;
      fLo = fa;
      return true;
    }
    return false;
  };
  for (let off = 0; off < XIRR_GRID.length; off++) {
    if (
      zeroIdx + off + 1 < XIRR_GRID.length &&
      check(XIRR_GRID[zeroIdx + off], XIRR_GRID[zeroIdx + off + 1])
    ) {
      break;
    }
    if (zeroIdx - off - 1 >= 0 && check(XIRR_GRID[zeroIdx - off - 1], XIRR_GRID[zeroIdx - off])) {
      break;
    }
  }
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return null;

  let x = lo === hi ? lo : 0.5 * (lo + hi);
  if (lo !== hi) {
    const tol = 1e-10 * scale;
    for (let iter = 0; iter < 100; iter++) {
      const { val, deriv } = evalX(x);
      if (
        !Number.isFinite(val) ||
        Math.abs(val) <= tol ||
        Math.abs(hi - lo) <= 1e-11 * Math.max(1, x)
      ) {
        break;
      }
      if ((val < 0 && fLo < 0) || (val > 0 && fLo > 0)) {
        lo = x;
        fLo = val;
      } else {
        hi = x;
      }
      let next =
        Number.isFinite(deriv) && Math.abs(deriv) > 1e-15 * scale ? x - val / deriv : Number.NaN;
      if (!(next > lo && next < hi)) next = 0.5 * (lo + hi);
      if (Math.abs(next - x) <= 1e-12 * Math.max(1, x)) {
        x = next;
        break;
      }
      x = next;
    }
  }
  const rate = x - 1;
  if (!Number.isFinite(rate) || rate <= -1) return null;
  const pct = Math.round(rate * 100 * 10_000);
  return Number.isFinite(pct) ? rational(BigInt(pct), 10_000n) : null;
}
