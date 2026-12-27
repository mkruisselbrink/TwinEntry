// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Consistency audit rules for root accounts, accounts, securities, payees, budgets,
 * and saved report configurations.
 */

import { stripUndefinedProps } from '../commands/split-normalization.js';
import { STANDARD_ACCOUNT_IDS, isStandardRootAccountId, type LedgerState } from '../entities.js';
import { formatAccountPath, hasAccountParentCycle } from '../lookup.js';
import {
  canSafelyUpsertAccount,
  isKnownCommodity,
  nonEmptyOrUndefined,
  withClearedOptionalKeys,
  type AddConsistencyFinding,
} from './types.js';

export function auditEntityConsistency(
  state: LedgerState,
  addFinding: AddConsistencyFinding,
): void {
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

  // 2. Accounts & account statement reconciliation dates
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

  // 3. Securities, Payees, Budgets & Saved Reports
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

  for (const tmpl of Object.values(state.transactionTemplates ?? {}).sort((a, b) =>
    a.id.localeCompare(b.id),
  )) {
    if (!isKnownCommodity(state, tmpl.commodity)) {
      addFinding({
        id: `tmpl-commodity:${tmpl.id}`,
        severity: 'error',
        category: 'dangling-reference',
        title: `Template "${tmpl.name}" references unknown commodity "${tmpl.commodity || '(empty)'}"`,
        detail: `Commodity "${tmpl.commodity || '(empty)'}" is not defined in Currencies or Securities.`,
        entityId: tmpl.id,
        repairable: false,
      });
    }

    const missingAcctIds = Array.from(
      new Set(tmpl.splits.map((sp) => sp.accountId).filter((id) => !state.accounts[id])),
    );
    if (missingAcctIds.length > 0) {
      addFinding({
        id: `tmpl-split-acct:${tmpl.id}`,
        severity: 'error',
        category: 'dangling-reference',
        title: `Template "${tmpl.name}" references ${missingAcctIds.length} missing account(s)`,
        detail: `Missing split account IDs: ${missingAcctIds.join(', ')}.`,
        entityId: tmpl.id,
        repairable: false,
      });
    }

    if (tmpl.defaultAccountId && !state.accounts[tmpl.defaultAccountId]) {
      addFinding(
        {
          id: `tmpl-default-acct:${tmpl.id}`,
          severity: 'warning',
          category: 'dangling-reference',
          title: `Template "${tmpl.name}" references missing default account ${tmpl.defaultAccountId}`,
          detail: `Default account "${tmpl.defaultAccountId}" no longer exists.`,
          entityId: tmpl.id,
          repairable: true,
          repairLabel: 'Clear default account',
        },
        (cur) => {
          const latest = cur.transactionTemplates?.[tmpl.id];
          return latest
            ? {
                type: 'upsert-transaction-template',
                template: withClearedOptionalKeys(latest, {
                  ...latest,
                  defaultAccountId: undefined,
                }),
              }
            : null;
        },
      );
    }

    const hasBadPayee = tmpl.splits.some((sp) => Boolean(sp.payeeId && !state.payees[sp.payeeId]));
    const hasBadTag = tmpl.splits.some((sp) => sp.tagIds.some((tId) => !state.tags[tId]));
    if (hasBadPayee || hasBadTag) {
      addFinding(
        {
          id: `tmpl-split-refs:${tmpl.id}`,
          severity: 'warning',
          category: 'dangling-reference',
          title: `Template "${tmpl.name}" references deleted payees or tags`,
          detail: `Contains stale payeeId or tagIds that no longer exist in this book.`,
          entityId: tmpl.id,
          repairable: true,
          repairLabel: 'Scrub stale payee/tag links',
        },
        (cur) => {
          const latest = cur.transactionTemplates?.[tmpl.id];
          if (!latest) return null;
          return {
            type: 'upsert-transaction-template',
            template: {
              ...latest,
              splits: latest.splits.map((sp) =>
                stripUndefinedProps({
                  ...sp,
                  payeeId: sp.payeeId && cur.payees[sp.payeeId] ? sp.payeeId : undefined,
                  tagIds: sp.tagIds.filter((tId) => Boolean(cur.tags[tId])),
                }),
              ),
            },
          };
        },
      );
    }
  }
}
