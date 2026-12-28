// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure 5-tab Cash Flow Forecast engine (`computeCashFlowForecast`) producing Summary,
 * Details, Advanced, Budget Forecast, and `@twinentry/charts`-compatible Chart outputs
 * with exact `Rational` math and M3 Balance Limit alerts.
 */

import {
  computeAccountBalances,
  evaluateAccountBalanceLimits,
  type AccountBalanceLimitKind,
} from './balances.js';
import { addDaysIso, compareIsoDates, type IsoDate } from './calendar.js';
import {
  accountGroupForType,
  isStandardRootAccountId,
  type AccountType,
  type LedgerState,
  type Split,
} from './entities.js';
import {
  computeBudgetForecastSection,
  type ForecastBudgetMonth,
  type ForecastBudgetRow,
} from './forecast-budget.js';
import {
  computeHistoricalDailyRates,
  resolveProjectedScheduleTransactions,
  type ForecastMethod,
  type ProjectedScheduleEvent,
} from './forecast-projection.js';
import {
  applySplitToShareBalance,
  getLedgerIndex,
  sliceTransactionsByDateRange,
} from './index-cache.js';
import { isLiabilityAccountType, toDisplayAccountBalance } from './liability-display.js';
import { formatAccountPath, formatCommodityMoney } from './lookup.js';
import { convertCommodityAmount, convertCommodityAmountWithStatus } from './prices.js';
import {
  ZERO_RATIONAL,
  addRational,
  cmpRational,
  divRational,
  isZeroRational,
  rational,
  rationalToApproxNumber,
  subRational,
  sumRationals,
  type Rational,
} from './rational.js';

export {
  computeHistoricalDailyRates,
  resolveForecastCutoff,
  resolveProjectedScheduleTransactions,
  type ForecastMethod,
  type ProjectedScheduleEvent,
} from './forecast-projection.js';

export type {
  ForecastBudgetMonth,
  ForecastBudgetMonthCell,
  ForecastBudgetRow,
} from './forecast-budget.js';

export interface CashFlowForecastOptions {
  readonly startDate: IsoDate;
  readonly endDate: IsoDate;
  readonly cycleDays?: number;
  readonly method: ForecastMethod;
  readonly historyDays?: number;
  readonly accountIds?: readonly string[];
  readonly includeUnused?: boolean;
  readonly budgetId?: string;
}

export interface ForecastCycle {
  readonly index: number;
  readonly label: string;
  readonly startDate: IsoDate;
  readonly endDate: IsoDate;
}

export interface ForecastBalanceAlert {
  readonly accountId: string;
  readonly accountName: string;
  readonly date: IsoDate;
  readonly projectedBalance: Rational;
  readonly limitKind: AccountBalanceLimitKind;
  readonly limitValue: Rational;
}

export interface ForecastAccountRowMeta {
  readonly accountId: string;
  readonly accountName: string;
  readonly accountPath: string;
  readonly accountType: AccountType;
  readonly isLiability: boolean;
  readonly commodityId: string;
}

export interface ForecastSummaryRow extends ForecastAccountRowMeta {
  readonly startingBalance: Rational;
  readonly displayStartingBalance: Rational;
  readonly cycleEndBalances: readonly Rational[];
  readonly displayCycleEndBalances: readonly Rational[];
  readonly endingBalance: Rational;
  readonly displayEndingBalance: Rational;
  readonly netChange: Rational;
  readonly baseStartingBalance: Rational;
  readonly baseEndingBalance: Rational;
  readonly baseNetChange: Rational;
  readonly alerts: readonly ForecastBalanceAlert[];
}

export interface ForecastDetailColumn {
  readonly date: IsoDate;
  readonly label: string;
  readonly cycleIndex: number;
}

export interface ForecastDetailCell {
  readonly date: IsoDate;
  readonly balance: Rational;
  readonly displayBalance: Rational;
  readonly netChange: Rational;
}

export interface ForecastDetailRow extends ForecastAccountRowMeta {
  readonly cells: readonly ForecastDetailCell[];
}

export interface ForecastCycleStats {
  readonly cycleIndex: number;
  readonly startDate: IsoDate;
  readonly endDate: IsoDate;
  readonly minBalance: Rational;
  readonly maxBalance: Rational;
  readonly averageBalance: Rational;
  readonly displayMinBalance: Rational;
  readonly displayMaxBalance: Rational;
  readonly displayAverageBalance: Rational;
}

export interface ForecastAdvancedRow extends ForecastAccountRowMeta {
  readonly cycles: readonly ForecastCycleStats[];
}

export interface ForecastChartSeries {
  readonly key: string;
  readonly label: string;
  readonly values: readonly number[];
  readonly formattedValues: readonly string[];
}

export interface CashFlowForecastResult {
  readonly startDate: IsoDate;
  readonly endDate: IsoDate;
  readonly cycleDays: number;
  readonly method: ForecastMethod;
  readonly historyDays: number;
  readonly baseCurrencyId: string;
  readonly cycles: readonly ForecastCycle[];
  readonly summaryRows: readonly ForecastSummaryRow[];
  readonly alerts: readonly ForecastBalanceAlert[];
  readonly detailColumns: readonly ForecastDetailColumn[];
  readonly detailRows: readonly ForecastDetailRow[];
  readonly advancedRows: readonly ForecastAdvancedRow[];
  readonly budgetId: string | null;
  readonly budgetName: string | null;
  readonly budgetMonths: readonly ForecastBudgetMonth[];
  readonly budgetForecastRows: readonly ForecastBudgetRow[];
  readonly chartXKeys: readonly string[];
  readonly chartXLabels: readonly string[];
  readonly chartSeries: readonly ForecastChartSeries[];
}

function buildForecastCycles(
  startDate: IsoDate,
  endDate: IsoDate,
  cycleDays: number,
): ForecastCycle[] {
  if (compareIsoDates(startDate, endDate) > 0) return [];
  const cycles: ForecastCycle[] = [];
  let cursor = startDate;
  for (let index = 0; compareIsoDates(cursor, endDate) <= 0 && index < 2000; index++) {
    const rawEnd = index === 0 ? addDaysIso(cursor, cycleDays) : addDaysIso(cursor, cycleDays - 1);
    const cycleEnd = compareIsoDates(rawEnd, endDate) > 0 ? endDate : rawEnd;
    cycles.push({ index, label: `Cycle ${index + 1}`, startDate: cursor, endDate: cycleEnd });
    if (compareIsoDates(cycleEnd, endDate) >= 0) break;
    cursor = addDaysIso(cycleEnd, 1);
  }
  return cycles;
}

/**
 * Computes a complete 5-tab Cash Flow Forecast (`Summary`, `Details`, `Advanced`,
 * `Budget Forecast`, and `Chart`) using exact `Rational` math.
 */
export function computeCashFlowForecast(
  state: LedgerState,
  options: CashFlowForecastOptions,
): CashFlowForecastResult {
  const { startDate, endDate, method } = options;
  const cycleDays = Math.max(1, Math.trunc(options.cycleDays ?? 30));
  const historyDays = Math.max(1, Math.trunc(options.historyDays ?? 90));
  const includeUnused = options.includeUnused ?? false;
  const baseId = state.fileMeta.baseCurrencyId;
  const cycles = buildForecastCycles(startDate, endDate, cycleDays);

  if (cycles.length === 0) {
    return {
      startDate,
      endDate,
      cycleDays,
      method,
      historyDays,
      baseCurrencyId: baseId,
      cycles: [],
      summaryRows: [],
      alerts: [],
      detailColumns: [],
      detailRows: [],
      advancedRows: [],
      budgetId: null,
      budgetName: null,
      budgetMonths: [],
      budgetForecastRows: [],
      chartXKeys: [],
      chartXLabels: [],
      chartSeries: [],
    };
  }

  const openingSnap = computeAccountBalances(state, startDate);
  const projectedEvents: readonly ProjectedScheduleEvent[] =
    method === 'scheduled' ? resolveProjectedScheduleTransactions(state, startDate, endDate) : [];
  const { accountDailyNative, categoryDailyBase } =
    method === 'moving-average'
      ? computeHistoricalDailyRates(state, startDate, historyDays)
      : {
          accountDailyNative: new Map<string, Rational>(),
          categoryDailyBase: new Map<string, Rational>(),
        };

  const splitsByDateAccount = new Map<IsoDate, Map<string, Split[]>>();
  const activeEventAccounts = new Set<string>();
  const addDailySplit = (date: IsoDate, sp: Split) => {
    activeEventAccounts.add(sp.accountId);
    let byAcct = splitsByDateAccount.get(date);
    if (!byAcct) splitsByDateAccount.set(date, (byAcct = new Map()));
    let list = byAcct.get(sp.accountId);
    if (!list) byAcct.set(sp.accountId, (list = []));
    list.push(sp);
  };
  if (method === 'scheduled') {
    const futureStart = addDaysIso(startDate, 1);
    if (compareIsoDates(futureStart, endDate) <= 0) {
      for (const tx of sliceTransactionsByDateRange(
        getLedgerIndex(state).sortedTransactions,
        futureStart,
        endDate,
      )) {
        for (const sp of tx.splits) addDailySplit(tx.postDate, sp);
      }
    }
    for (const ev of projectedEvents) {
      for (const sp of ev.transaction.splits) addDailySplit(ev.postDate, sp);
    }
  }

  const requestedSet =
    options.accountIds && options.accountIds.length > 0 ? new Set(options.accountIds) : null;
  const accounts = Object.values(state.accounts)
    .filter((acct) => {
      if (isStandardRootAccountId(acct.id)) return false;
      const grp = accountGroupForType(acct.type);
      if (grp !== 'asset' && grp !== 'liability') return false;
      if (requestedSet) return requestedSet.has(acct.id);
      if (acct.type === 'stock' || acct.type === 'investment') return false;
      const openBal = openingSnap.byAccount[acct.id]?.nativeTotal ?? ZERO_RATIONAL;
      const hasFlow =
        activeEventAccounts.has(acct.id) || (accountDailyNative.get(acct.id)?.num ?? 0n) !== 0n;
      return !((acct.closed || !includeUnused) && isZeroRational(openBal) && !hasFlow);
    })
    .sort((a, b) =>
      formatAccountPath(state.accounts, a.id).localeCompare(
        formatAccountPath(state.accounts, b.id),
      ),
    );

  const detailColumns: ForecastDetailColumn[] = [];
  const cycleEndColIdx = new Map<number, number>();
  const cycleColIndices = new Map<number, number[]>();
  for (let cIdx = 0; cIdx < cycles.length; cIdx++) {
    const idxs: number[] = [];
    for (
      let d = cycles[cIdx].startDate;
      compareIsoDates(d, cycles[cIdx].endDate) <= 0 && detailColumns.length < 40_000;
      d = addDaysIso(d, 1)
    ) {
      const colIdx = detailColumns.length;
      detailColumns.push({ date: d, label: d, cycleIndex: cIdx });
      idxs.push(colIdx);
      cycleEndColIdx.set(cIdx, colIdx);
    }
    cycleColIndices.set(cIdx, idxs);
  }

  const summaryRows: ForecastSummaryRow[] = [];
  const detailRows: ForecastDetailRow[] = [];
  const advancedRows: ForecastAdvancedRow[] = [];
  const allAlerts: ForecastBalanceAlert[] = [];
  const netWorthDaily = Array.from({ length: detailColumns.length }, () => ZERO_RATIONAL);
  const chartSeries: ForecastChartSeries[] = [];

  for (const acct of accounts) {
    const startBal = openingSnap.byAccount[acct.id]?.nativeTotal ?? ZERO_RATIONAL;
    const acctMeta: ForecastAccountRowMeta = {
      accountId: acct.id,
      accountName: acct.name,
      accountPath: formatAccountPath(state.accounts, acct.id),
      accountType: acct.type,
      isLiability: isLiabilityAccountType(acct.type),
      commodityId: acct.currencyId,
    };
    const dailyRate = accountDailyNative.get(acct.id) ?? ZERO_RATIONAL;
    let running = startBal;
    const cells: ForecastDetailCell[] = [];
    const baseVals: number[] = [];
    const baseFmt: string[] = [];
    const acctAlerts: ForecastBalanceAlert[] = [];
    const seenKinds = new Set<AccountBalanceLimitKind>();

    for (let i = 0; i < detailColumns.length; i++) {
      const col = detailColumns[i];
      const prev = running;
      if (method === 'scheduled') {
        for (const sp of splitsByDateAccount.get(col.date)?.get(acct.id) ?? []) {
          running = applySplitToShareBalance(running, sp);
        }
      } else if (compareIsoDates(col.date, startDate) > 0 && !isZeroRational(dailyRate)) {
        running = addRational(running, dailyRate);
      }
      cells.push({
        date: col.date,
        balance: running,
        displayBalance: toDisplayAccountBalance(acct.type, running),
        netChange: subRational(running, prev),
      });
      const lim = evaluateAccountBalanceLimits(acct, running);
      if (lim.level !== 'ok' && lim.kind && !seenKinds.has(lim.kind)) {
        seenKinds.add(lim.kind);
        const alert: ForecastBalanceAlert = {
          accountId: acct.id,
          accountName: acct.name,
          date: col.date,
          projectedBalance: running,
          limitKind: lim.kind,
          limitValue: lim.limitValue ?? ZERO_RATIONAL,
        };
        acctAlerts.push(alert);
        allAlerts.push(alert);
      }
      const baseBal = convertCommodityAmount(state, running, acct.currencyId, baseId, col.date);
      netWorthDaily[i] = addRational(netWorthDaily[i], baseBal);
      baseVals.push(rationalToApproxNumber(baseBal));
      baseFmt.push(formatCommodityMoney(state, baseId, baseBal));
    }

    const cycleEndBalances = cycles.map((c) => cells[cycleEndColIdx.get(c.index)!].balance);
    const endingBalance = cells[cells.length - 1].balance;
    const baseStart = convertCommodityAmountWithStatus(
      state,
      startBal,
      acct.currencyId,
      baseId,
      startDate,
    ).value;
    const baseEnd = convertCommodityAmountWithStatus(
      state,
      endingBalance,
      acct.currencyId,
      baseId,
      endDate,
    ).value;

    summaryRows.push({
      ...acctMeta,
      startingBalance: startBal,
      displayStartingBalance: toDisplayAccountBalance(acct.type, startBal),
      cycleEndBalances,
      displayCycleEndBalances: cycleEndBalances.map((b) => toDisplayAccountBalance(acct.type, b)),
      endingBalance,
      displayEndingBalance: toDisplayAccountBalance(acct.type, endingBalance),
      netChange: subRational(endingBalance, startBal),
      baseStartingBalance: baseStart,
      baseEndingBalance: baseEnd,
      baseNetChange: subRational(baseEnd, baseStart),
      alerts: acctAlerts,
    });
    detailRows.push({ ...acctMeta, cells });
    advancedRows.push({
      ...acctMeta,
      cycles: cycles.map((c) => {
        const idxs = cycleColIndices.get(c.index) ?? [];
        const bals = idxs.map((idx) => cells[idx].balance);
        const disp = idxs.map((idx) => cells[idx].displayBalance);
        let minB = bals[0];
        let maxB = bals[0];
        let minD = disp[0];
        let maxD = disp[0];
        for (let k = 1; k < bals.length; k++) {
          if (cmpRational(bals[k], minB) < 0) minB = bals[k];
          if (cmpRational(bals[k], maxB) > 0) maxB = bals[k];
          if (cmpRational(disp[k], minD) < 0) minD = disp[k];
          if (cmpRational(disp[k], maxD) > 0) maxD = disp[k];
        }
        const len = rational(bals.length, 1);
        return {
          cycleIndex: c.index,
          startDate: c.startDate,
          endDate: c.endDate,
          minBalance: minB,
          maxBalance: maxB,
          averageBalance: divRational(sumRationals(bals), len),
          displayMinBalance: minD,
          displayMaxBalance: maxD,
          displayAverageBalance: divRational(sumRationals(disp), len),
        };
      }),
    });
    chartSeries.push({
      key: acct.id,
      label: acct.name,
      values: baseVals,
      formattedValues: baseFmt,
    });
  }

  chartSeries.push({
    key: '__net_worth__',
    label: 'Net Worth',
    values: netWorthDaily.map(rationalToApproxNumber),
    formattedValues: netWorthDaily.map((v) => formatCommodityMoney(state, baseId, v)),
  });
  allAlerts.sort(
    (a, b) => compareIsoDates(a.date, b.date) || a.accountName.localeCompare(b.accountName),
  );

  return {
    startDate,
    endDate,
    cycleDays,
    method,
    historyDays,
    baseCurrencyId: baseId,
    cycles,
    summaryRows,
    alerts: allAlerts,
    detailColumns,
    detailRows,
    advancedRows,
    ...computeBudgetForecastSection({
      state,
      startDate,
      endDate,
      method,
      budgetId: options.budgetId,
      projectedEvents,
      categoryDailyBase,
    }),
    chartXKeys: detailColumns.map((c) => c.date),
    chartXLabels: detailColumns.map((c) => c.date),
    chartSeries,
  };
}
