// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure ledger consistency audit (`checkLedgerConsistency`) and non-clobbering undoable
 * repair command builder (`buildConsistencyRepairCommand`) modeled after KMyMoney's
 * `Tools -> Consistency Check`.
 */

import { computeAccountBalances } from './balances.js';
import type { IsoDate } from './calendar.js';
import { stripUndefinedProps, validateTransactionSplits } from './commands/helpers.js';
import { applyLedgerCommand } from './commands/normalize.js';
import type { LedgerCommandInput } from './commands/types.js';
import {
  STANDARD_ACCOUNT_IDS,
  isCategoryAccountType,
  isStandardRootAccountId,
  type Account,
  type LedgerState,
  type PriceEntry,
  type Transaction,
} from './entities.js';
import { getLedgerIndex } from './index-cache.js';
import { isKmyAutoCalcSentinel } from './loans.js';
import { formatAccountPath, formatCommodityMoney, hasAccountParentCycle } from './lookup.js';
import { findExchangeRate } from './prices.js';
import { absRational, divRational, formatRational } from './rational.js';
import { isScheduleFinished } from './schedules.js';

export type ConsistencySeverity = 'error' | 'warning';

export type ConsistencyCategory =
  | 'unbalanced-transaction'
  | 'dangling-reference'
  | 'missing-price'
  | 'orphaned-schedule'
  | 'reconciliation-anomaly';

export type ConsistencyNavigationTarget =
  | {
      readonly kind: 'transaction';
      readonly accountId: string;
      readonly transactionId: string;
      readonly splitId?: string;
    }
  | { readonly kind: 'account'; readonly accountId: string }
  | { readonly kind: 'schedule'; readonly scheduleId: string }
  | { readonly kind: 'payee'; readonly payeeId: string }
  | { readonly kind: 'budgets'; readonly budgetId: string }
  | { readonly kind: 'reports'; readonly reportId: string }
  | {
      readonly kind: 'prices';
      readonly fromId: string;
      readonly toId: string;
      readonly date?: IsoDate;
    };

export interface ConsistencyFinding {
  readonly id: string;
  readonly severity: ConsistencySeverity;
  readonly category: ConsistencyCategory;
  readonly title: string;
  readonly detail: string;
  readonly entityId: string;
  readonly date?: IsoDate;
  readonly target?: ConsistencyNavigationTarget;
  readonly repairable: boolean;
  readonly repairLabel?: string;
}

export interface ConsistencyCheckedCounts {
  readonly accounts: number;
  readonly transactions: number;
  readonly splits: number;
  readonly schedules: number;
  readonly prices: number;
}

export interface ConsistencyReport {
  readonly findings: readonly ConsistencyFinding[];
  readonly errorCount: number;
  readonly warningCount: number;
  readonly repairableCount: number;
  readonly checkedCounts: ConsistencyCheckedCounts;
}

export interface CheckLedgerConsistencyOptions {
  readonly asOfDate?: IsoDate;
}

type RepairResolver = (current: LedgerState) => LedgerCommandInput | null;

interface InternalConsistencyResult {
  readonly report: ConsistencyReport;
  readonly repairResolvers: ReadonlyMap<string, RepairResolver>;
}

function isKnownCommodity(state: LedgerState, commodityId: string | undefined): boolean {
  if (!commodityId) return false;
  return Boolean(state.currencies[commodityId] || state.securities[commodityId]);
}

function primaryRegisterTargetForTx(
  state: LedgerState,
  tx: Transaction,
  preferredSplitId?: string,
): ConsistencyNavigationTarget | undefined {
  const preferred = preferredSplitId ? tx.splits.find((s) => s.id === preferredSplitId) : undefined;
  if (
    preferred &&
    state.accounts[preferred.accountId] &&
    !isStandardRootAccountId(preferred.accountId) &&
    !isCategoryAccountType(state.accounts[preferred.accountId].type)
  ) {
    return {
      kind: 'transaction',
      accountId: preferred.accountId,
      transactionId: tx.id,
      splitId: preferred.id,
    };
  }
  const nonCategorySplit = tx.splits.find((s) => {
    const acct = state.accounts[s.accountId];
    return Boolean(acct && !isStandardRootAccountId(acct.id) && !isCategoryAccountType(acct.type));
  });
  const fallbackSplit =
    nonCategorySplit ??
    tx.splits.find(
      (s) => Boolean(state.accounts[s.accountId]) && !isStandardRootAccountId(s.accountId),
    );
  if (!fallbackSplit) return undefined;
  return {
    kind: 'transaction',
    accountId: fallbackSplit.accountId,
    transactionId: tx.id,
    splitId: preferredSplitId ?? fallbackSplit.id,
  };
}

function nonEmptyOrUndefined<T>(items: readonly T[] | undefined): readonly T[] | undefined {
  return items && items.length > 0 ? items : undefined;
}

function withClearedOptionalKeys<T extends object>(orig: T | undefined, next: T): T {
  if (!orig) return next;
  const out: Record<string, unknown> = { ...(next as Record<string, unknown>) };
  for (const key of Object.keys(orig)) {
    if (!(key in out)) {
      out[key] = undefined;
    }
  }
  return out as T;
}

function canSafelyUpsertAccount(state: LedgerState, acct: Account): boolean {
  return (
    Boolean(acct.currencyId) &&
    Boolean(acct.parentId && state.accounts[acct.parentId]) &&
    !hasAccountParentCycle(state.accounts, acct.id, acct.parentId)
  );
}

function evaluateConsistency(
  state: LedgerState,
  options: CheckLedgerConsistencyOptions = {},
): InternalConsistencyResult {
  const findings: ConsistencyFinding[] = [];
  const repairResolvers = new Map<string, RepairResolver>();
  const addFinding = (finding: ConsistencyFinding, resolver?: RepairResolver): void => {
    findings.push(finding);
    if (finding.repairable && resolver) {
      repairResolvers.set(finding.id, resolver);
    }
  };

  // 1. Verify standard KMyMoney root accounts exist
  for (const rootId of Object.values(STANDARD_ACCOUNT_IDS)) {
    if (!state.accounts[rootId]) {
      addFinding({
        id: `missing-root:${rootId}`,
        severity: 'error',
        category: 'dangling-reference',
        title: `Missing standard root account ${rootId}`,
        detail: `Required KMyMoney root account "${rootId}" is absent from the chart of accounts.`,
        entityId: rootId,
        repairable: false,
      });
    }
  }

  // 2. Accounts, Securities, Payees, Budgets & Saved Reports
  const sortedAccounts = Object.values(state.accounts).sort((a, b) => a.id.localeCompare(b.id));
  for (const acct of sortedAccounts) {
    if (isStandardRootAccountId(acct.id)) continue;
    const acctLabel = formatAccountPath(state.accounts, acct.id);
    const safeToUpsert = canSafelyUpsertAccount(state, acct);

    if (!acct.parentId || !state.accounts[acct.parentId]) {
      addFinding({
        id: `acct-parent:${acct.id}`,
        severity: 'error',
        category: 'dangling-reference',
        title: `Account "${acct.name}" has missing parent account`,
        detail: `Parent account "${acct.parentId ?? '(none)'}" does not exist.`,
        entityId: acct.id,
        target: { kind: 'account', accountId: acct.id },
        repairable: false,
      });
    } else if (hasAccountParentCycle(state.accounts, acct.id, acct.parentId)) {
      addFinding({
        id: `acct-cycle:${acct.id}`,
        severity: 'error',
        category: 'dangling-reference',
        title: `Account "${acct.name}" has a parent hierarchy cycle`,
        detail: `Account "${acct.id}" forms a circular parent reference through "${acct.parentId}".`,
        entityId: acct.id,
        target: { kind: 'account', accountId: acct.id },
        repairable: false,
      });
    }

    if (!isKnownCommodity(state, acct.currencyId)) {
      addFinding({
        id: `acct-commodity:${acct.id}`,
        severity: 'error',
        category: 'dangling-reference',
        title: `Account "${acctLabel}" references unknown commodity "${acct.currencyId || '(empty)'}"`,
        detail: `Commodity "${acct.currencyId || '(empty)'}" is not defined in Currencies or Securities.`,
        entityId: acct.id,
        target: { kind: 'account', accountId: acct.id },
        repairable: false,
      });
    }

    if (acct.institutionId && !state.institutions[acct.institutionId]) {
      const findingId = `acct-institution:${acct.id}`;
      addFinding(
        {
          id: findingId,
          severity: 'warning',
          category: 'dangling-reference',
          title: `Account "${acctLabel}" references missing institution ${acct.institutionId}`,
          detail: `Institution "${acct.institutionId}" no longer exists.`,
          entityId: acct.id,
          target: { kind: 'account', accountId: acct.id },
          repairable: safeToUpsert,
          repairLabel: safeToUpsert ? 'Clear institution link' : undefined,
        },
        (cur) => {
          const latest = cur.accounts[acct.id];
          return latest
            ? {
                type: 'upsert-account',
                account: withClearedOptionalKeys(state.accounts[acct.id], {
                  ...latest,
                  institutionId: null,
                }),
              }
            : null;
        },
      );
    }

    if (acct.brokerageAccountId && !state.accounts[acct.brokerageAccountId]) {
      const findingId = `acct-brokerage:${acct.id}`;
      addFinding(
        {
          id: findingId,
          severity: 'warning',
          category: 'dangling-reference',
          title: `Investment account "${acctLabel}" links to missing brokerage ${acct.brokerageAccountId}`,
          detail: `Brokerage settlement account "${acct.brokerageAccountId}" no longer exists.`,
          entityId: acct.id,
          target: { kind: 'account', accountId: acct.id },
          repairable: safeToUpsert,
          repairLabel: safeToUpsert ? 'Clear brokerage link' : undefined,
        },
        (cur) => {
          const latest = cur.accounts[acct.id];
          return latest
            ? {
                type: 'upsert-account',
                account: withClearedOptionalKeys(state.accounts[acct.id], {
                  ...latest,
                  brokerageAccountId: undefined,
                }),
              }
            : null;
        },
      );
    }

    if (acct.loan?.interestCategoryId && !state.accounts[acct.loan.interestCategoryId]) {
      addFinding({
        id: `loan-interest-cat:${acct.id}`,
        severity: 'warning',
        category: 'dangling-reference',
        title: `Loan "${acctLabel}" references missing interest category ${acct.loan.interestCategoryId}`,
        detail: `Edit Loan Details to assign a valid interest category.`,
        entityId: acct.id,
        target: { kind: 'account', accountId: acct.id },
        repairable: false,
      });
    }

    if (acct.loan?.scheduleId && !state.schedules[acct.loan.scheduleId]) {
      const findingId = `loan-schedule:${acct.id}`;
      addFinding(
        {
          id: findingId,
          severity: 'warning',
          category: 'dangling-reference',
          title: `Loan "${acctLabel}" references missing schedule ${acct.loan.scheduleId}`,
          detail: `Scheduled payment "${acct.loan.scheduleId}" no longer exists.`,
          entityId: acct.id,
          target: { kind: 'account', accountId: acct.id },
          repairable: safeToUpsert,
          repairLabel: safeToUpsert ? 'Clear missing schedule link' : undefined,
        },
        (cur) => {
          const latest = cur.accounts[acct.id];
          if (!latest?.loan) return null;
          return {
            type: 'upsert-account',
            account: withClearedOptionalKeys(state.accounts[acct.id], {
              ...latest,
              loan: stripUndefinedProps({ ...latest.loan, scheduleId: undefined }),
            }),
          };
        },
      );
    }

    // Reconciliation history vs. lastReconciledDate check
    const historyDates = Object.keys(acct.reconciliationHistory ?? {}).sort();
    const maxHistoryDate = historyDates[historyDates.length - 1];
    if (maxHistoryDate && (!acct.lastReconciledDate || acct.lastReconciledDate < maxHistoryDate)) {
      const findingId = `rec-last-date:${acct.id}`;
      addFinding(
        {
          id: findingId,
          severity: 'warning',
          category: 'reconciliation-anomaly',
          title: `Account "${acctLabel}" last reconciled date lags statement history`,
          detail: `Latest statement in history is ${maxHistoryDate}, while lastReconciledDate is ${acct.lastReconciledDate ?? 'unset'}.`,
          entityId: acct.id,
          date: maxHistoryDate,
          target: { kind: 'account', accountId: acct.id },
          repairable: safeToUpsert,
          repairLabel: safeToUpsert ? `Sync date to ${maxHistoryDate}` : undefined,
        },
        (cur) => {
          const latest = cur.accounts[acct.id];
          return latest
            ? {
                type: 'upsert-account',
                account: withClearedOptionalKeys(state.accounts[acct.id], {
                  ...latest,
                  lastReconciledDate: maxHistoryDate,
                }),
              }
            : null;
        },
      );
    }
  }

  for (const sec of Object.values(state.securities).sort((a, b) => a.id.localeCompare(b.id))) {
    if (!state.currencies[sec.tradingCurrency]) {
      addFinding({
        id: `sec-currency:${sec.id}`,
        severity: 'error',
        category: 'dangling-reference',
        title: `Security "${sec.symbol || sec.name}" uses unknown trading currency "${sec.tradingCurrency}"`,
        detail: `Currency "${sec.tradingCurrency}" is missing from the book's currency table.`,
        entityId: sec.id,
        repairable: false,
      });
    }
  }

  for (const payee of Object.values(state.payees).sort((a, b) => a.id.localeCompare(b.id))) {
    if (payee.defaultAccountId && !state.accounts[payee.defaultAccountId]) {
      const findingId = `payee-default-acct:${payee.id}`;
      addFinding(
        {
          id: findingId,
          severity: 'warning',
          category: 'dangling-reference',
          title: `Payee "${payee.name}" references missing default category ${payee.defaultAccountId}`,
          detail: `Default autofill category "${payee.defaultAccountId}" no longer exists.`,
          entityId: payee.id,
          target: { kind: 'payee', payeeId: payee.id },
          repairable: true,
          repairLabel: 'Clear default category',
        },
        (cur) => {
          const latest = cur.payees[payee.id];
          return latest
            ? {
                type: 'upsert-payee',
                payee: withClearedOptionalKeys(state.payees[payee.id], {
                  ...latest,
                  defaultAccountId: undefined,
                }),
              }
            : null;
        },
      );
    }
  }

  for (const bud of Object.values(state.budgets ?? {}).sort((a, b) => a.id.localeCompare(b.id))) {
    const missingIds = Object.keys(bud.allocations).filter((aId) => !state.accounts[aId]);
    if (missingIds.length > 0) {
      const findingId = `budget-allocs:${bud.id}`;
      addFinding(
        {
          id: findingId,
          severity: 'warning',
          category: 'dangling-reference',
          title: `Budget "${bud.name}" references ${missingIds.length} missing categor${missingIds.length === 1 ? 'y' : 'ies'}`,
          detail: `Missing category IDs: ${missingIds.join(', ')}.`,
          entityId: bud.id,
          target: { kind: 'budgets', budgetId: bud.id },
          repairable: true,
          repairLabel: 'Remove missing allocations',
        },
        (cur) => {
          const latest = cur.budgets?.[bud.id];
          if (!latest) return null;
          const nextAllocations = Object.fromEntries(
            Object.entries(latest.allocations).filter(([aId]) => Boolean(cur.accounts[aId])),
          );
          return { type: 'upsert-budget', budget: { ...latest, allocations: nextAllocations } };
        },
      );
    }
  }

  for (const rep of Object.values(state.reports).sort((a, b) => a.id.localeCompare(b.id))) {
    const missingBudget = Boolean(rep.budgetId && !state.budgets?.[rep.budgetId]);
    const badAccts = (rep.accountIds ?? []).filter((id) => !state.accounts[id]);
    const badCats = (rep.categoryIds ?? []).filter((id) => !state.accounts[id]);
    const badFAccts = (rep.filter?.accountIds ?? []).filter((id) => !state.accounts[id]);
    const badFCats = (rep.filter?.categoryIds ?? []).filter((id) => !state.accounts[id]);
    const badFPayees = (rep.filter?.payeeIds ?? []).filter((id) => !state.payees[id]);
    const badFTags = (rep.filter?.tagIds ?? []).filter((id) => !state.tags[id]);
    if (
      missingBudget ||
      badAccts.length > 0 ||
      badCats.length > 0 ||
      badFAccts.length > 0 ||
      badFCats.length > 0 ||
      badFPayees.length > 0 ||
      badFTags.length > 0
    ) {
      const findingId = `report-refs:${rep.id}`;
      addFinding(
        {
          id: findingId,
          severity: 'warning',
          category: 'dangling-reference',
          title: `Saved report "${rep.name}" filters reference deleted entities`,
          detail: `Contains stale filter or budget IDs that no longer exist in this book.`,
          entityId: rep.id,
          target: { kind: 'reports', reportId: rep.id },
          repairable: true,
          repairLabel: 'Scrub stale report filters',
        },
        (cur) => {
          const latest = cur.reports[rep.id];
          if (!latest) return null;
          const nextFilter = latest.filter
            ? stripUndefinedProps({
                ...latest.filter,
                accountIds: nonEmptyOrUndefined(
                  latest.filter.accountIds?.filter((id) => Boolean(cur.accounts[id])),
                ),
                categoryIds: nonEmptyOrUndefined(
                  latest.filter.categoryIds?.filter((id) => Boolean(cur.accounts[id])),
                ),
                payeeIds: nonEmptyOrUndefined(
                  latest.filter.payeeIds?.filter((id) => Boolean(cur.payees[id])),
                ),
                tagIds: nonEmptyOrUndefined(
                  latest.filter.tagIds?.filter((id) => Boolean(cur.tags[id])),
                ),
              })
            : undefined;
          return {
            type: 'upsert-report',
            report: withClearedOptionalKeys(state.reports[rep.id], {
              ...latest,
              budgetId:
                latest.budgetId && cur.budgets?.[latest.budgetId] ? latest.budgetId : undefined,
              accountIds: nonEmptyOrUndefined(
                latest.accountIds?.filter((id) => Boolean(cur.accounts[id])),
              ),
              categoryIds: nonEmptyOrUndefined(
                latest.categoryIds?.filter((id) => Boolean(cur.accounts[id])),
              ),
              filter: nextFilter && Object.keys(nextFilter).length > 0 ? nextFilter : undefined,
            }),
          };
        },
      );
    }
  }

  // 3. Transactions, Splits, Implied Missing Prices & Reconciliation Anomalies
  const { sortedTransactions } = getLedgerIndex(state);
  let totalSplits = 0;
  const impliedPriceAddedKeys = new Set<string>();
  const impliedPrices: PriceEntry[] = [];

  for (const tx of sortedTransactions) {
    totalSplits += tx.splits.length;
    const navTarget = primaryRegisterTargetForTx(state, tx);
    const balanceCheck = validateTransactionSplits(tx.splits);
    const missingAccountSplits = tx.splits.filter((sp) => !state.accounts[sp.accountId]);
    const txStructurallyValid = balanceCheck.valid && missingAccountSplits.length === 0;

    if (!balanceCheck.valid) {
      const ccy = isKnownCommodity(state, tx.commodity)
        ? tx.commodity
        : state.fileMeta.baseCurrencyId;
      const formattedImbalance =
        balanceCheck.imbalance.num !== 0n
          ? formatCommodityMoney(state, ccy, balanceCheck.imbalance)
          : formatRational(balanceCheck.imbalance);
      addFinding({
        id: `tx-unbalanced:${tx.id}`,
        severity: 'error',
        category: 'unbalanced-transaction',
        title: `Unbalanced transaction ${tx.id} on ${tx.postDate}`,
        detail:
          tx.splits.length === 0
            ? 'Transaction contains zero splits.'
            : `Split values sum to ${formattedImbalance} instead of zero.`,
        entityId: tx.id,
        date: tx.postDate,
        target: navTarget,
        repairable: false,
      });
    }

    if (!isKnownCommodity(state, tx.commodity)) {
      addFinding({
        id: `tx-commodity:${tx.id}`,
        severity: 'error',
        category: 'dangling-reference',
        title: `Transaction ${tx.id} uses unknown commodity "${tx.commodity || '(empty)'}"`,
        detail: `Posted ${tx.postDate}; commodity is missing from Currencies and Securities.`,
        entityId: tx.id,
        date: tx.postDate,
        target: navTarget,
        repairable: false,
      });
    }

    for (const sp of missingAccountSplits) {
      addFinding({
        id: `tx-missing-acct:${tx.id}:${sp.id}`,
        severity: 'error',
        category: 'dangling-reference',
        title: `Transaction ${tx.id} split ${sp.id} references missing account ${sp.accountId || '(empty)'}`,
        detail: `Posted ${tx.postDate}${tx.memo ? ` (${tx.memo})` : ''}.`,
        entityId: tx.id,
        date: tx.postDate,
        target: navTarget,
        repairable: false,
      });
    }

    const hasDanglingPayeeOrTag = tx.splits.some(
      (sp) =>
        Boolean(sp.payeeId && !state.payees[sp.payeeId]) ||
        sp.tagIds.some((tId) => !state.tags[tId]),
    );
    if (hasDanglingPayeeOrTag) {
      const badPayees = Array.from(
        new Set(
          tx.splits
            .map((s) => s.payeeId)
            .filter((pId): pId is string => Boolean(pId && !state.payees[pId])),
        ),
      );
      const badTags = Array.from(
        new Set(tx.splits.flatMap((s) => s.tagIds).filter((tId) => !state.tags[tId])),
      );
      const parts = [
        badPayees.length > 0 ? `missing payee(s): ${badPayees.join(', ')}` : '',
        badTags.length > 0 ? `missing tag(s): ${badTags.join(', ')}` : '',
      ].filter(Boolean);
      const findingId = `tx-dangling-meta:${tx.id}`;
      addFinding(
        {
          id: findingId,
          severity: 'warning',
          category: 'dangling-reference',
          title: `Transaction ${tx.id} (${tx.postDate}) references deleted payee or tag`,
          detail: `Contains ${parts.join('; ')}.`,
          entityId: tx.id,
          date: tx.postDate,
          target: navTarget,
          repairable: txStructurallyValid,
          repairLabel: txStructurallyValid ? 'Scrub missing payee/tag' : undefined,
        },
        (cur) => {
          const latestTx = cur.transactions[tx.id];
          if (!latestTx) return null;
          return {
            type: 'upsert-transaction',
            transaction: {
              ...latestTx,
              splits: latestTx.splits.map((s) =>
                stripUndefinedProps({
                  ...s,
                  payeeId: s.payeeId && cur.payees[s.payeeId] ? s.payeeId : undefined,
                  tagIds: s.tagIds.filter((tId) => Boolean(cur.tags[tId])),
                }),
              ),
            },
          };
        },
      );
    }

    for (const sp of tx.splits) {
      const acct = state.accounts[sp.accountId];
      if (!acct) continue;

      // Cross-commodity split missing historical price on or before tx.postDate
      if (
        acct.currencyId !== tx.commodity &&
        isKnownCommodity(state, acct.currencyId) &&
        isKnownCommodity(state, tx.commodity) &&
        sp.value.num !== 0n &&
        sp.shares.num !== 0n &&
        sp.action !== 'return-of-capital' &&
        sp.action !== 'split-shares' &&
        sp.action !== 'add-shares'
      ) {
        const knownRate = findExchangeRate(state, acct.currencyId, tx.commodity, tx.postDate);
        const pairDateKey = `${acct.currencyId}\u0000${tx.commodity}\u0000${tx.postDate}`;
        if (!knownRate && !impliedPriceAddedKeys.has(pairDateKey)) {
          impliedPriceAddedKeys.add(pairDateKey);
          const impliedRate = divRational(absRational(sp.value), absRational(sp.shares));
          const impliedEntry: PriceEntry = {
            fromId: acct.currencyId,
            toId: tx.commodity,
            date: tx.postDate,
            rate: impliedRate,
            source: 'Consistency Check',
          };
          impliedPrices.push(impliedEntry);
          const sym = state.securities[acct.currencyId]?.symbol ?? acct.currencyId;
          const findingId = `missing-split-price:${acct.currencyId}:${tx.commodity}:${tx.postDate}`;
          addFinding(
            {
              id: findingId,
              severity: 'warning',
              category: 'missing-price',
              title: `Missing ${sym} -> ${tx.commodity} price on or before ${tx.postDate}`,
              detail: `Required by cross-commodity split in "${acct.name}" (${tx.id}); implied rate is ${formatRational(impliedRate)}.`,
              entityId: tx.id,
              date: tx.postDate,
              target: {
                kind: 'prices',
                fromId: acct.currencyId,
                toId: tx.commodity,
                date: tx.postDate,
              },
              repairable: true,
              repairLabel: 'Record implied price',
            },
            () => ({
              type: 'upsert-price',
              price: impliedEntry,
            }),
          );
        }
      }

      // Reconciled ('R') split dated after the account's latest statement date
      if (sp.reconcileState === 'reconciled') {
        const histDates = Object.keys(acct.reconciliationHistory ?? {}).sort();
        const latestHist = histDates[histDates.length - 1];
        const latestStmt =
          acct.lastReconciledDate && latestHist
            ? acct.lastReconciledDate >= latestHist
              ? acct.lastReconciledDate
              : latestHist
            : (acct.lastReconciledDate ?? latestHist);

        if (
          latestStmt &&
          (tx.postDate > latestStmt || (sp.reconcileDate && sp.reconcileDate > latestStmt))
        ) {
          addFinding({
            id: `rec-after-stmt:${tx.id}:${sp.id}`,
            severity: 'warning',
            category: 'reconciliation-anomaly',
            title: `Reconciled split in "${acct.name}" is dated after latest statement (${latestStmt})`,
            detail: `Transaction ${tx.id} posted ${tx.postDate}${sp.reconcileDate ? ` (reconcileDate ${sp.reconcileDate})` : ''} exceeds latest reconciled statement ${latestStmt}.`,
            entityId: tx.id,
            date: tx.postDate,
            target: primaryRegisterTargetForTx(state, tx, sp.id),
            repairable: false,
          });
        }
      }
    }
  }

  // 4. Non-zero foreign-currency / security accounts unpriced in baseCurrencyId as of asOfDate
  const effectiveAsOf = options.asOfDate;
  const balanceSummary = computeAccountBalances(state, effectiveAsOf);
  const baseId = state.fileMeta.baseCurrencyId;
  const stateWithImplied: LedgerState =
    impliedPrices.length > 0 ? { ...state, prices: [...state.prices, ...impliedPrices] } : state;

  for (const acctId of balanceSummary.unpricedAccountIds) {
    const acct = state.accounts[acctId];
    if (!acct || !isKnownCommodity(state, acct.currencyId) || !isKnownCommodity(state, baseId)) {
      continue;
    }
    if (findExchangeRate(stateWithImplied, acct.currencyId, baseId, effectiveAsOf) !== null) {
      continue;
    }

    const sym = state.securities[acct.currencyId]?.symbol ?? acct.currencyId;
    addFinding({
      id: `unpriced-account:${acct.id}`,
      severity: 'warning',
      category: 'missing-price',
      title: `Account "${acct.name}" (${sym}) has no exchange rate into ${baseId}`,
      detail: `Non-zero ${sym} balance cannot be converted into ${baseId}${effectiveAsOf ? ` as of ${effectiveAsOf}` : ''}; add a price quote in Prices / FX.`,
      entityId: acct.id,
      date: effectiveAsOf,
      target: {
        kind: 'prices',
        fromId: acct.currencyId,
        toId: baseId,
        date: effectiveAsOf,
      },
      repairable: false,
    });
  }

  // 5. Scheduled Transactions
  for (const sch of Object.values(state.schedules).sort((a, b) => a.id.localeCompare(b.id))) {
    const tmplSplits = sch.templateTransaction.splits;
    const hasAutoCalcSplit = tmplSplits.some(
      (sp) => isKmyAutoCalcSentinel(sp.value) || isKmyAutoCalcSentinel(sp.shares),
    );
    const tmplBalance = validateTransactionSplits(tmplSplits);
    const tmplBalanceOk = tmplSplits.length > 0 && (hasAutoCalcSplit || tmplBalance.valid);
    const missingTmplAccts = tmplSplits.filter((sp) => !state.accounts[sp.accountId]);
    const schStructurallyValid = tmplBalanceOk && missingTmplAccts.length === 0;

    if (missingTmplAccts.length > 0) {
      const missingList = Array.from(new Set(missingTmplAccts.map((s) => s.accountId))).join(', ');
      addFinding({
        id: `sch-missing-acct:${sch.id}`,
        severity: 'error',
        category: 'orphaned-schedule',
        title: `Schedule "${sch.name}" references deleted account (${missingList})`,
        detail: `Edit or delete schedule ${sch.id} so future occurrences point to existing accounts.`,
        entityId: sch.id,
        date: sch.nextDueDate,
        target: { kind: 'schedule', scheduleId: sch.id },
        repairable: false,
      });
    }

    if (!tmplBalanceOk) {
      addFinding({
        id: `sch-unbalanced:${sch.id}`,
        severity: 'error',
        category: 'orphaned-schedule',
        title: `Schedule "${sch.name}" has unbalanced template splits`,
        detail: tmplBalance.reason ?? 'Template splits do not sum to zero.',
        entityId: sch.id,
        date: sch.nextDueDate,
        target: { kind: 'schedule', scheduleId: sch.id },
        repairable: false,
      });
    }

    if (!isScheduleFinished(sch)) {
      const closedAccts = Array.from(
        new Set(
          tmplSplits
            .map((s) => state.accounts[s.accountId])
            .filter((a): a is Account => Boolean(a?.closed))
            .map((a) => a.name),
        ),
      );
      if (closedAccts.length > 0) {
        addFinding({
          id: `sch-closed-acct:${sch.id}`,
          severity: 'warning',
          category: 'orphaned-schedule',
          title: `Active schedule "${sch.name}" posts to closed account (${closedAccts.join(', ')})`,
          detail: `Next due ${sch.nextDueDate}; update the schedule's account or mark the schedule finished.`,
          entityId: sch.id,
          date: sch.nextDueDate,
          target: { kind: 'schedule', scheduleId: sch.id },
          repairable: false,
        });
      }
    }

    const hasDanglingSchMeta = tmplSplits.some(
      (sp) =>
        Boolean(sp.payeeId && !state.payees[sp.payeeId]) ||
        sp.tagIds.some((tId) => !state.tags[tId]),
    );
    if (hasDanglingSchMeta) {
      const findingId = `sch-dangling-meta:${sch.id}`;
      addFinding(
        {
          id: findingId,
          severity: 'warning',
          category: 'orphaned-schedule',
          title: `Schedule "${sch.name}" template references deleted payee or tag`,
          detail: `Scrubbing removes missing payee/tag IDs while keeping all schedule amounts intact.`,
          entityId: sch.id,
          date: sch.nextDueDate,
          target: { kind: 'schedule', scheduleId: sch.id },
          repairable: schStructurallyValid,
          repairLabel: schStructurallyValid ? 'Scrub schedule payee/tag' : undefined,
        },
        (cur) => {
          const latestSch = cur.schedules[sch.id];
          if (!latestSch) return null;
          return {
            type: 'upsert-schedule',
            schedule: {
              ...latestSch,
              templateTransaction: {
                ...latestSch.templateTransaction,
                splits: latestSch.templateTransaction.splits.map((s) =>
                  stripUndefinedProps({
                    ...s,
                    payeeId: s.payeeId && cur.payees[s.payeeId] ? s.payeeId : undefined,
                    tagIds: s.tagIds.filter((tId) => Boolean(cur.tags[tId])),
                  }),
                ),
              },
            },
          };
        },
      );
    }
  }

  let errorCount = 0;
  let warningCount = 0;
  let repairableCount = 0;
  for (const f of findings) {
    if (f.severity === 'error') errorCount++;
    else warningCount++;
    if (f.repairable) repairableCount++;
  }

  const nonRootAccounts = Object.keys(state.accounts).filter(
    (id) => !isStandardRootAccountId(id),
  ).length;

  return {
    report: {
      findings,
      errorCount,
      warningCount,
      repairableCount,
      checkedCounts: {
        accounts: nonRootAccounts,
        transactions: sortedTransactions.length,
        splits: totalSplits,
        schedules: Object.keys(state.schedules).length,
        prices: state.prices.length,
      },
    },
    repairResolvers,
  };
}

/**
 * Audits `state` across double-entry split balance, entity referential integrity,
 * foreign-currency & security price coverage, scheduled transaction health, and
 * reconciliation statement dates.
 */
export function checkLedgerConsistency(
  state: LedgerState,
  options: CheckLedgerConsistencyOptions = {},
): ConsistencyReport {
  return evaluateConsistency(state, options).report;
}

/**
 * Builds a single undoable `LedgerCommandInput` (or `null` when nothing selected is
 * repairable) by sequentially applying each repair against a simulated working state so
 * multiple repairs targeting the same entity never clobber one another.
 */
function entityKeyForRepairCommand(cmd: LedgerCommandInput): string | null {
  switch (cmd.type) {
    case 'upsert-account':
      return cmd.account.id ? `account:${cmd.account.id}` : null;
    case 'upsert-payee':
      return cmd.payee.id ? `payee:${cmd.payee.id}` : null;
    case 'upsert-budget':
      return cmd.budget.id ? `budget:${cmd.budget.id}` : null;
    case 'upsert-report':
      return cmd.report.id ? `report:${cmd.report.id}` : null;
    case 'upsert-transaction':
      return cmd.transaction.id ? `tx:${cmd.transaction.id}` : null;
    case 'upsert-schedule':
      return cmd.schedule.id ? `schedule:${cmd.schedule.id}` : null;
    default:
      return null;
  }
}

export function buildConsistencyRepairCommand(
  state: LedgerState,
  options: {
    readonly findingIds?: ReadonlySet<string>;
    readonly asOfDate?: IsoDate;
  } = {},
): LedgerCommandInput | null {
  const { report, repairResolvers } = evaluateConsistency(state, { asOfDate: options.asOfDate });
  let workingState = state;
  const commands: LedgerCommandInput[] = [];
  const entityCmdIndex = new Map<string, number>();
  const priceBatch: PriceEntry[] = [];

  for (const finding of report.findings) {
    if (!finding.repairable) continue;
    if (options.findingIds && !options.findingIds.has(finding.id)) continue;
    const resolver = repairResolvers.get(finding.id);
    if (!resolver) continue;
    const cmd = resolver(workingState);
    if (!cmd) continue;
    workingState = applyLedgerCommand(workingState, cmd);
    if (cmd.type === 'upsert-price') {
      priceBatch.push(cmd.price);
    } else {
      const entityKey = entityKeyForRepairCommand(cmd);
      const prevIdx = entityKey ? entityCmdIndex.get(entityKey) : undefined;
      if (prevIdx !== undefined) {
        commands[prevIdx] = cmd;
      } else {
        if (entityKey) entityCmdIndex.set(entityKey, commands.length);
        commands.push(cmd);
      }
    }
  }

  if (priceBatch.length === 1 && commands.length === 0) {
    return { type: 'upsert-price', price: priceBatch[0] };
  }
  if (priceBatch.length > 0) {
    commands.push({ type: 'import-prices', prices: priceBatch });
  }
  if (commands.length === 0) return null;
  if (commands.length === 1) return commands[0];
  return {
    type: 'batch',
    label: 'Repair consistency issues',
    commands,
  };
}
