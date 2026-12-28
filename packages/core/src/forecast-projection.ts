// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Forecast date-cutoff resolution, sequential scheduled event projection (with dynamic
 * `buildLoanPaymentSplits` amortization evolution), and exact `Rational` historical
 * moving-average cash-flow rate computation.
 */

import { computeAccountBalances } from './balances.js';
import { addDaysIso, compareIsoDates, daysBetweenIso, type IsoDate } from './calendar.js';
import { accountGroupForType, type LedgerState, type Split, type Transaction } from './entities.js';
import {
  applySplitToShareBalance,
  getLedgerIndex,
  sliceTransactionsByDateRange,
} from './index-cache.js';
import { buildLoanPaymentSplits, isKmyAutoCalcSentinel } from './loans.js';
import type { PeriodBucket } from './period-buckets.js';
import type { PivotColumn, PivotReportOptions } from './pivot-grid.js';
import { convertCommodityAmount, convertCommodityAmountWithStatus } from './prices.js';
import {
  ZERO_RATIONAL,
  addRational,
  divRational,
  isZeroRational,
  mulRational,
  negRational,
  rational,
  type Rational,
} from './rational.js';
import { getScheduleOccurrencesInRange } from './schedules.js';

export type ForecastMethod = 'scheduled' | 'moving-average';

export interface ResolvedPivotForecastConfig {
  readonly includeActuals: boolean;
  readonly forecastEnabled: boolean;
  readonly useMovingAverage: boolean;
  readonly useSchedules: boolean;
  readonly historyDays: number;
  readonly forecastCutoff: IsoDate;
}

/** Resolves normalized forecast/actuals flags and cutoff date for pivot reports. */
export function resolvePivotForecastConfig(
  state: LedgerState,
  startDate: IsoDate,
  endDate: IsoDate,
  options?: PivotReportOptions,
): ResolvedPivotForecastConfig {
  const includeForecast = Boolean(options?.includeForecast);
  const includeSchedules = Boolean(options?.includeSchedules);
  const includeMovingAverage = Boolean(options?.includeMovingAverage);
  const includeActuals = options?.includeActuals !== false;
  const forecastEnabled = includeForecast || includeSchedules || includeMovingAverage;
  const useMovingAverage = includeMovingAverage && !includeSchedules;
  const useSchedules = forecastEnabled && !useMovingAverage;
  const historyDays = Math.max(1, Math.trunc(options?.forecastHistoryDays ?? 90));
  const forecastCutoff = resolveForecastCutoff(
    state,
    startDate,
    endDate,
    options?.forecastStartDate,
  );
  return {
    includeActuals,
    forecastEnabled,
    useMovingAverage,
    useSchedules,
    historyDays,
    forecastCutoff,
  };
}

/** Applies historical moving-average daily flows across future Income/Expense pivot buckets. */
export function applyMovingAverageToPivotBuckets(params: {
  readonly state: LedgerState;
  readonly forecastCutoff: IsoDate;
  readonly historyDays: number;
  readonly buckets: readonly PeriodBucket[];
  readonly directByAccount: Map<string, Rational[]>;
  readonly transferByAccount: Map<string, Rational[]>;
  readonly accumulateTxInto: (
    tx: Transaction,
    colIdx: number,
    dMap: Map<string, Rational[]>,
    tMap: Map<string, Rational[]>,
    len?: number,
  ) => void;
}): void {
  const {
    state,
    forecastCutoff,
    historyDays,
    buckets,
    directByAccount,
    transferByAccount,
    accumulateTxInto,
  } = params;
  const histDirect = new Map<string, Rational[]>();
  const histTransfer = new Map<string, Rational[]>();
  const histStart = addDaysIso(forecastCutoff, -historyDays);
  for (const tx of sliceTransactionsByDateRange(
    getLedgerIndex(state).sortedTransactions,
    histStart,
    forecastCutoff,
  )) {
    accumulateTxInto(tx, 0, histDirect, histTransfer, 1);
  }
  const divisor = rational(historyDays, 1);
  const colCount = buckets.length;
  const applyMa = (src: Map<string, Rational[]>, dst: Map<string, Rational[]>) => {
    for (const [id, vals] of src) {
      if (vals[0].num === 0n) continue;
      const daily = divRational(vals[0], divisor);
      let row = dst.get(id);
      if (!row) {
        row = Array.from({ length: colCount }, () => ZERO_RATIONAL);
        dst.set(id, row);
      }
      for (let colIdx = 0; colIdx < colCount; colIdx++) {
        const b = buckets[colIdx];
        if (compareIsoDates(b.endDate, forecastCutoff) <= 0) continue;
        const fStart =
          compareIsoDates(b.startDate, forecastCutoff) > 0
            ? b.startDate
            : addDaysIso(forecastCutoff, 1);
        const fDays = daysBetweenIso(fStart, b.endDate) + 1;
        if (fDays <= 0) continue;
        row[colIdx] = addRational(row[colIdx], mulRational(daily, rational(fDays, 1)));
      }
    }
  };
  applyMa(histDirect, directByAccount);
  applyMa(histTransfer, transferByAccount);
}

/** Projects Net Worth pivot cells across `columns` honoring scheduled/moving-average forecast flags. */
export function computeNetWorthPivotCells(params: {
  readonly state: LedgerState;
  readonly endDate: IsoDate;
  readonly columns: readonly PivotColumn[];
  readonly eligibleIds: ReadonlySet<string>;
  readonly directCommodities: ReadonlyMap<string, string>;
  readonly convertCurrency: boolean;
  readonly config: ResolvedPivotForecastConfig;
}): {
  readonly directByAccount: Map<string, Rational[]>;
  readonly unpricedIds: Set<string>;
} {
  const { state, endDate, columns, eligibleIds, directCommodities, convertCurrency, config } =
    params;
  const baseId = state.fileMeta.baseCurrencyId;
  const colCount = columns.length;
  const directByAccount = new Map<string, Rational[]>();
  const unpricedIds = new Set<string>();

  const setCell = (id: string, colIdx: number, asOf: IsoDate, nativeVal: Rational) => {
    const acct = state.accounts[id]!;
    const grp = accountGroupForType(acct.type);
    let raw: Rational;
    if (convertCurrency) {
      const conv = convertCommodityAmountWithStatus(
        state,
        nativeVal,
        acct.currencyId,
        baseId,
        asOf,
      );
      raw = conv.value;
      if (conv.unpriced) unpricedIds.add(id);
    } else if (acct.type === 'stock') {
      const targetCcy = directCommodities.get(id) ?? baseId;
      const conv = convertCommodityAmountWithStatus(
        state,
        nativeVal,
        acct.currencyId,
        targetCcy,
        asOf,
      );
      raw = conv.value;
      if (conv.unpriced) unpricedIds.add(id);
    } else {
      raw = nativeVal;
    }
    let row = directByAccount.get(id);
    if (!row) {
      row = Array.from({ length: colCount }, () => ZERO_RATIONAL);
      directByAccount.set(id, row);
    }
    row[colIdx] = grp === 'liability' ? negRational(raw) : raw;
  };

  if (!config.forecastEnabled && config.includeActuals) {
    for (let colIdx = 0; colIdx < colCount; colIdx++) {
      const asOf = columns[colIdx].endDate;
      const snap = computeAccountBalances(state, asOf);
      for (const id of eligibleIds) {
        if (snap.byAccount[id]) setCell(id, colIdx, asOf, snap.byAccount[id].nativeTotal);
      }
    }
    return { directByAccount, unpricedIds };
  }

  const { forecastCutoff, includeActuals, useSchedules, useMovingAverage, historyDays } = config;
  const cutoffSnap = includeActuals ? computeAccountBalances(state, forecastCutoff) : null;
  const runningNative = new Map<string, Rational>();
  for (const id of eligibleIds) {
    runningNative.set(id, cutoffSnap?.byAccount[id]?.nativeTotal ?? ZERO_RATIONAL);
  }
  const events: Transaction[] = [];
  if (useSchedules) {
    if (includeActuals && compareIsoDates(addDaysIso(forecastCutoff, 1), endDate) <= 0) {
      events.push(
        ...sliceTransactionsByDateRange(
          getLedgerIndex(state).sortedTransactions,
          addDaysIso(forecastCutoff, 1),
          endDate,
        ),
      );
    }
    for (const ev of resolveProjectedScheduleTransactions(state, forecastCutoff, endDate)) {
      events.push(ev.transaction);
    }
    events.sort((a, b) => compareIsoDates(a.postDate, b.postDate));
  }
  const accountDailyNative = useMovingAverage
    ? computeHistoricalDailyRates(state, forecastCutoff, historyDays).accountDailyNative
    : new Map<string, Rational>();
  let evIdx = 0;

  for (let colIdx = 0; colIdx < colCount; colIdx++) {
    const asOf = columns[colIdx].endDate;
    if (compareIsoDates(asOf, forecastCutoff) <= 0 && (includeActuals || !useSchedules)) {
      const snap = includeActuals ? computeAccountBalances(state, asOf) : null;
      for (const id of eligibleIds) {
        setCell(id, colIdx, asOf, snap?.byAccount[id]?.nativeTotal ?? ZERO_RATIONAL);
      }
      continue;
    }
    if (useSchedules) {
      while (evIdx < events.length && compareIsoDates(events[evIdx].postDate, asOf) <= 0) {
        for (const sp of events[evIdx].splits) {
          if (eligibleIds.has(sp.accountId)) {
            runningNative.set(
              sp.accountId,
              applySplitToShareBalance(runningNative.get(sp.accountId)!, sp),
            );
          }
        }
        evIdx++;
      }
      for (const id of eligibleIds) setCell(id, colIdx, asOf, runningNative.get(id)!);
    } else {
      const fDays = Math.max(0, daysBetweenIso(forecastCutoff, asOf));
      const mult = rational(fDays, 1);
      for (const id of eligibleIds) {
        const baseBal = cutoffSnap?.byAccount[id]?.nativeTotal ?? ZERO_RATIONAL;
        const rate = accountDailyNative.get(id) ?? ZERO_RATIONAL;
        setCell(
          id,
          colIdx,
          asOf,
          addRational(baseBal, useMovingAverage ? mulRational(rate, mult) : ZERO_RATIONAL),
        );
      }
    }
  }
  return { directByAccount, unpricedIds };
}

export interface ProjectedScheduleEvent {
  readonly scheduleId: string;
  readonly name: string;
  readonly postDate: IsoDate;
  readonly transaction: Transaction;
}

/** Resolves the effective actuals-to-forecast cutoff date when `forecastStartDate` is omitted. */
export function resolveForecastCutoff(
  state: LedgerState,
  startDate: IsoDate,
  endDate: IsoDate,
  explicitCutoff?: IsoDate,
): IsoDate {
  if (explicitCutoff) return explicitCutoff;
  const lastMod = state.fileMeta.lastModifiedDate;
  if (
    lastMod &&
    compareIsoDates(lastMod, startDate) > 0 &&
    compareIsoDates(lastMod, endDate) <= 0
  ) {
    return lastMod;
  }
  return startDate;
}

/**
 * Projects all unrecorded schedule occurrences in `[startDate, endDate]`, invoking
 * `buildLoanPaymentSplits` sequentially against an evolving simulated principal balance.
 */
export function resolveProjectedScheduleTransactions(
  state: LedgerState,
  startDate: IsoDate,
  endDate: IsoDate,
): ProjectedScheduleEvent[] {
  if (compareIsoDates(startDate, endDate) > 0) return [];
  const occurrences = getScheduleOccurrencesInRange(state, startDate, endDate, startDate);
  if (occurrences.length === 0) return [];

  let simState = state;
  let seq = 0;
  const out: ProjectedScheduleEvent[] = [];

  for (const occ of occurrences) {
    const sch = state.schedules[occ.scheduleId];
    if (!sch) continue;
    const tmplSplits = sch.templateTransaction.splits;
    const hasAutoCalc = tmplSplits.some(
      (sp) => isKmyAutoCalcSentinel(sp.value) || isKmyAutoCalcSentinel(sp.shares),
    );
    const resolved =
      sch.type === 'loan-payment' || hasAutoCalc
        ? (buildLoanPaymentSplits(simState, sch, occ.adjustedDueDate) ?? tmplSplits)
        : tmplSplits;

    const finalSplits: Split[] = resolved
      .filter((sp) => !isKmyAutoCalcSentinel(sp.value) && !isKmyAutoCalcSentinel(sp.shares))
      .map((sp, idx) => ({
        id: sp.id ?? `S${String(idx + 1).padStart(4, '0')}`,
        accountId: sp.accountId,
        payeeId: sp.payeeId,
        tagIds: sp.tagIds,
        reconcileState: 'not-reconciled',
        value: sp.value,
        shares: sp.shares,
        price: sp.price,
        memo: sp.memo,
        number: sp.number,
        action: sp.action,
      }));
    if (finalSplits.length === 0) continue;

    const synId = `__forecast_sched_${++seq}`;
    const synTx: Transaction = {
      ...sch.templateTransaction,
      id: synId,
      uuid: synId,
      postDate: occ.adjustedDueDate,
      splits: finalSplits,
    };
    out.push({
      scheduleId: sch.id,
      name: sch.name,
      postDate: occ.adjustedDueDate,
      transaction: synTx,
    });

    if (
      finalSplits.some((sp) => {
        const t = state.accounts[sp.accountId]?.type;
        return t === 'loan' || t === 'asset-loan';
      })
    ) {
      simState = { ...simState, transactions: { ...simState.transactions, [synId]: synTx } };
    }
  }
  return out;
}

/**
 * Computes exact `Rational` historical daily cash flow per account/category over
 * `[addDaysIso(startDate, -historyDays), startDate]` divided by `historyDays`.
 */
export function computeHistoricalDailyRates(
  state: LedgerState,
  startDate: IsoDate,
  historyDays: number,
): {
  readonly accountDailyNative: ReadonlyMap<string, Rational>;
  readonly categoryDailyBase: ReadonlyMap<string, Rational>;
} {
  const safeDays = Math.max(1, Math.trunc(historyDays));
  const divisor = rational(safeDays, 1);
  const baseId = state.fileMeta.baseCurrencyId;
  const slice = sliceTransactionsByDateRange(
    getLedgerIndex(state).sortedTransactions,
    addDaysIso(startDate, -safeDays),
    startDate,
  );
  const acctTotals = new Map<string, Rational>();
  const catTotals = new Map<string, Rational>();

  for (const tx of slice) {
    for (const sp of tx.splits) {
      if (sp.action === 'split-shares') continue;
      const acct = state.accounts[sp.accountId];
      if (!acct) continue;
      const grp = accountGroupForType(acct.type);
      if (grp === 'asset' || grp === 'liability') {
        acctTotals.set(acct.id, addRational(acctTotals.get(acct.id) ?? ZERO_RATIONAL, sp.shares));
      } else if (grp === 'income' || grp === 'expense') {
        const baseVal = convertCommodityAmount(state, sp.value, tx.commodity, baseId, tx.postDate);
        const signed = grp === 'income' ? negRational(baseVal) : baseVal;
        catTotals.set(acct.id, addRational(catTotals.get(acct.id) ?? ZERO_RATIONAL, signed));
      }
    }
  }

  const accountDailyNative = new Map<string, Rational>();
  for (const [id, total] of acctTotals) {
    if (!isZeroRational(total)) accountDailyNative.set(id, divRational(total, divisor));
  }
  const categoryDailyBase = new Map<string, Rational>();
  for (const [id, total] of catTotals) {
    if (!isZeroRational(total)) categoryDailyBase.set(id, divRational(total, divisor));
  }
  return { accountDailyNative, categoryDailyBase };
}
