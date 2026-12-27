// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure deterministic entity reducers for accounts, institutions, payees, tags, currencies,
 * securities, prices, and saved report configurations.
 */

import { formatKmyId, type KmyEntityPrefix } from '../defaults.js';
import {
  isStandardRootAccountId,
  type Account,
  type EntityIdCounters,
  type LedgerState,
  type Payee,
  type SavedReportConfig,
  type ScheduledTransaction,
  type Transaction,
  type TransactionTemplate,
  type TransactionTemplateSplit,
} from '../entities.js';
import { hasAccountParentCycle } from '../lookup.js';
import { mergePayeeMatchRules } from '../payee-matching.js';
import { advanceCounterIfInserted, stripUndefinedProps } from './split-normalization.js';
import { applyMarketOrBudgetAtomicCommand } from './market-budget-reducers.js';
import type { ResolvedAtomicCommand } from './types.js';

function resolveReplaySafeEntityId<
  T extends { readonly id: string; readonly uuid: string; readonly kmyMeta?: unknown },
>(
  existingMap: Readonly<Record<string, T>>,
  incoming: T,
  isInsert: boolean,
  currentCounter: number,
  prefix: KmyEntityPrefix,
): { readonly entity: T; readonly nextCounter: number } {
  const byUuid = Object.values(existingMap).find((e) => e.uuid === incoming.uuid);
  if (byUuid) {
    const merged =
      incoming.kmyMeta === undefined && byUuid.kmyMeta !== undefined
        ? ({ ...incoming, id: byUuid.id, kmyMeta: byUuid.kmyMeta } as T)
        : ({ ...incoming, id: byUuid.id } as T);
    return { entity: merged, nextCounter: currentCounter };
  }

  let targetId = incoming.id;
  let counter = currentCounter;
  const colliding = existingMap[targetId];

  if (colliding && isInsert && colliding.uuid !== incoming.uuid) {
    while (existingMap[formatKmyId(prefix, counter)]) {
      counter++;
    }
    targetId = formatKmyId(prefix, counter);
    return {
      entity: { ...incoming, id: targetId },
      nextCounter: counter + 1,
    };
  }

  const preserved =
    colliding && incoming.kmyMeta === undefined && colliding.kmyMeta !== undefined
      ? ({ ...incoming, id: targetId, kmyMeta: colliding.kmyMeta } as T)
      : ({ ...incoming, id: targetId } as T);

  return {
    entity: preserved,
    nextCounter: advanceCounterIfInserted(counter, targetId, !colliding),
  };
}

function mapTransactionTemplates(
  templates: Readonly<Record<string, TransactionTemplate>> | undefined,
  transform: (tmpl: TransactionTemplate) => TransactionTemplate,
): {
  readonly next: Readonly<Record<string, TransactionTemplate>> | undefined;
  readonly changed: boolean;
} {
  if (!templates) return { next: templates, changed: false };
  let changed = false;
  const next: Record<string, TransactionTemplate> = {};
  for (const [id, tmpl] of Object.entries(templates)) {
    const updated = transform(tmpl);
    if (updated !== tmpl) changed = true;
    next[id] = updated;
  }
  return { next: changed ? next : templates, changed };
}

function updateCounter(
  state: LedgerState,
  key: keyof EntityIdCounters,
  nextVal: number,
): LedgerState['fileMeta'] {
  if (state.fileMeta.nextCounters[key] === nextVal) {
    return state.fileMeta;
  }
  return {
    ...state.fileMeta,
    nextCounters: { ...state.fileMeta.nextCounters, [key]: nextVal },
  };
}

export function applyEntityAtomicCommand(
  state: LedgerState,
  command: ResolvedAtomicCommand,
): LedgerState | null {
  switch (command.type) {
    case 'upsert-account': {
      const { entity: acct, nextCounter } = resolveReplaySafeEntityId(
        state.accounts,
        command.account,
        command.isInsert,
        state.fileMeta.nextCounters.account,
        'A',
      );
      if (!acct.currencyId) {
        throw new Error(`Account "${acct.name}" must specify a currencyId`);
      }
      if (hasAccountParentCycle(state.accounts, acct.id, acct.parentId)) {
        throw new Error(
          `Account "${acct.name}" (${acct.id}) cannot be reparented under ${acct.parentId} (cycle detected)`,
        );
      }
      return {
        ...state,
        fileMeta: updateCounter(state, 'account', nextCounter),
        accounts: { ...state.accounts, [acct.id]: acct },
      };
    }

    case 'delete-account': {
      const { accountId } = command;
      if (isStandardRootAccountId(accountId) || !state.accounts[accountId]) {
        return state;
      }
      const hasChildren = Object.values(state.accounts).some((acct) => acct.parentId === accountId);
      if (hasChildren) {
        throw new Error(`Cannot delete account ${accountId} while it has child sub-accounts`);
      }
      const referencedInTx = Object.values(state.transactions).some((tx) =>
        tx.splits.some((sp) => sp.accountId === accountId),
      );
      if (referencedInTx) {
        throw new Error(`Cannot delete account ${accountId} while transactions reference it`);
      }
      const referencedInSchedule = Object.values(state.schedules).some((sch) =>
        sch.templateTransaction.splits.some((sp) => sp.accountId === accountId),
      );
      if (referencedInSchedule) {
        throw new Error(
          `Cannot delete account ${accountId} while scheduled transactions reference it`,
        );
      }
      const referencedInTemplate = Object.values(state.transactionTemplates ?? {}).some((tmpl) =>
        tmpl.splits.some((sp) => sp.accountId === accountId),
      );
      if (referencedInTemplate) {
        throw new Error(
          `Cannot delete account ${accountId} while transaction templates reference it`,
        );
      }
      const referencedByOtherAccount = Object.values(state.accounts).some(
        (acct) =>
          acct.id !== accountId &&
          (acct.brokerageAccountId === accountId || acct.loan?.interestCategoryId === accountId),
      );
      if (referencedByOtherAccount) {
        throw new Error(
          `Cannot delete account ${accountId} while linked as a brokerage or loan interest account`,
        );
      }

      const nextAccounts = { ...state.accounts };
      delete nextAccounts[accountId];

      let payeesChanged = false;
      const nextPayees = { ...state.payees };
      for (const [pId, payee] of Object.entries(state.payees)) {
        if (payee.defaultAccountId === accountId) {
          payeesChanged = true;
          nextPayees[pId] = stripUndefinedProps({ ...payee, defaultAccountId: undefined });
        }
      }

      let reportsChanged = false;
      const nextReports: Record<string, SavedReportConfig> = { ...state.reports };
      for (const [rId, rep] of Object.entries(state.reports)) {
        const hasAcct = rep.accountIds?.includes(accountId) ?? false;
        const hasCat = rep.categoryIds?.includes(accountId) ?? false;
        const hasFilterAcct = rep.filter?.accountIds?.includes(accountId) ?? false;
        const hasFilterCat = rep.filter?.categoryIds?.includes(accountId) ?? false;
        if (hasAcct || hasCat || hasFilterAcct || hasFilterCat) {
          reportsChanged = true;
          const nextFilter =
            rep.filter && (hasFilterAcct || hasFilterCat)
              ? stripUndefinedProps({
                  ...rep.filter,
                  accountIds: rep.filter.accountIds?.filter((id) => id !== accountId),
                  categoryIds: rep.filter.categoryIds?.filter((id) => id !== accountId),
                })
              : rep.filter;
          nextReports[rId] = stripUndefinedProps({
            ...rep,
            accountIds: rep.accountIds?.filter((id) => id !== accountId),
            categoryIds: rep.categoryIds?.filter((id) => id !== accountId),
            filter: nextFilter,
          });
        }
      }

      let budgetsChanged = false;
      const nextBudgets = { ...state.budgets };
      for (const [bId, bud] of Object.entries(state.budgets)) {
        if (bud.allocations[accountId]) {
          budgetsChanged = true;
          const nextAllocations = { ...bud.allocations };
          delete nextAllocations[accountId];
          nextBudgets[bId] = { ...bud, allocations: nextAllocations };
        }
      }

      const { next: nextTemplates } = mapTransactionTemplates(state.transactionTemplates, (tmpl) =>
        tmpl.defaultAccountId === accountId
          ? stripUndefinedProps({ ...tmpl, defaultAccountId: undefined })
          : tmpl,
      );

      return {
        ...state,
        accounts: nextAccounts,
        payees: payeesChanged ? nextPayees : state.payees,
        reports: reportsChanged ? nextReports : state.reports,
        budgets: budgetsChanged ? nextBudgets : state.budgets,
        ...(nextTemplates !== undefined ? { transactionTemplates: nextTemplates } : {}),
      };
    }

    case 'toggle-account-favorite': {
      const existing = state.accounts[command.accountId];
      if (!existing) return state;
      return {
        ...state,
        accounts: {
          ...state.accounts,
          [existing.id]: {
            ...existing,
            favorite: !existing.favorite,
          },
        },
      };
    }

    case 'upsert-institution': {
      const { entity: inst, nextCounter } = resolveReplaySafeEntityId(
        state.institutions,
        command.institution,
        command.isInsert,
        state.fileMeta.nextCounters.institution,
        'I',
      );
      return {
        ...state,
        fileMeta: updateCounter(state, 'institution', nextCounter),
        institutions: { ...state.institutions, [inst.id]: inst },
      };
    }

    case 'delete-institution': {
      if (!state.institutions[command.institutionId]) return state;
      const nextInstitutions = { ...state.institutions };
      delete nextInstitutions[command.institutionId];
      const nextAccounts: Record<string, Account> = {};
      for (const [id, acct] of Object.entries(state.accounts)) {
        nextAccounts[id] =
          acct.institutionId === command.institutionId ? { ...acct, institutionId: null } : acct;
      }
      return { ...state, institutions: nextInstitutions, accounts: nextAccounts };
    }

    case 'upsert-payee': {
      const { entity: payee, nextCounter } = resolveReplaySafeEntityId(
        state.payees,
        command.payee,
        command.isInsert,
        state.fileMeta.nextCounters.payee,
        'P',
      );
      return {
        ...state,
        fileMeta: updateCounter(state, 'payee', nextCounter),
        payees: { ...state.payees, [payee.id]: payee },
      };
    }

    case 'delete-payee': {
      const { payeeId } = command;
      if (!state.payees[payeeId]) return state;
      const nextPayees = { ...state.payees };
      delete nextPayees[payeeId];

      const stripPayeeFromTx = (tx: Transaction): Transaction => {
        if (!tx.splits.some((sp) => sp.payeeId === payeeId)) return tx;
        return {
          ...tx,
          splits: tx.splits.map((sp) =>
            sp.payeeId === payeeId ? stripUndefinedProps({ ...sp, payeeId: undefined }) : sp,
          ),
        };
      };

      const nextTransactions: Record<string, Transaction> = {};
      for (const [txId, tx] of Object.entries(state.transactions)) {
        nextTransactions[txId] = stripPayeeFromTx(tx);
      }

      const nextSchedules: Record<string, ScheduledTransaction> = {};
      for (const [schId, sch] of Object.entries(state.schedules)) {
        const updatedTmpl = stripPayeeFromTx(sch.templateTransaction);
        nextSchedules[schId] =
          updatedTmpl === sch.templateTransaction
            ? sch
            : { ...sch, templateTransaction: updatedTmpl };
      }

      let reportsChanged = false;
      const nextReports: Record<string, SavedReportConfig> = { ...state.reports };
      for (const [rId, rep] of Object.entries(state.reports)) {
        if (rep.filter?.payeeIds?.includes(payeeId)) {
          reportsChanged = true;
          nextReports[rId] = {
            ...rep,
            filter: {
              ...rep.filter,
              payeeIds: rep.filter.payeeIds.filter((id) => id !== payeeId),
            },
          };
        }
      }

      const { next: nextTemplates } = mapTransactionTemplates(state.transactionTemplates, (tmpl) =>
        tmpl.splits.some((sp) => sp.payeeId === payeeId)
          ? {
              ...tmpl,
              splits: tmpl.splits.map((sp): TransactionTemplateSplit =>
                sp.payeeId === payeeId ? stripUndefinedProps({ ...sp, payeeId: undefined }) : sp,
              ),
            }
          : tmpl,
      );

      return {
        ...state,
        payees: nextPayees,
        transactions: nextTransactions,
        schedules: nextSchedules,
        reports: reportsChanged ? nextReports : state.reports,
        ...(nextTemplates !== undefined ? { transactionTemplates: nextTemplates } : {}),
      };
    }

    case 'merge-payees': {
      const { targetPayeeId, sourcePayeeIds } = command;
      const targetPayee = state.payees[targetPayeeId];
      if (!targetPayee) return state;
      const sourceSet = new Set(sourcePayeeIds.filter((id) => id !== targetPayeeId));
      if (sourceSet.size === 0) return state;

      const sourceEntities = Array.from(sourceSet)
        .map((id) => state.payees[id])
        .filter((p): p is Payee => Boolean(p));
      const nextPayees: Record<string, Payee> = {
        ...state.payees,
        [targetPayeeId]: mergePayeeMatchRules(targetPayee, sourceEntities),
      };
      for (const srcId of sourceSet) {
        delete nextPayees[srcId];
      }

      const rewriteTx = (tx: Transaction): Transaction => {
        if (!tx.splits.some((sp) => sp.payeeId && sourceSet.has(sp.payeeId))) {
          return tx;
        }
        return {
          ...tx,
          splits: tx.splits.map((sp) =>
            sp.payeeId && sourceSet.has(sp.payeeId) ? { ...sp, payeeId: targetPayeeId } : sp,
          ),
        };
      };

      const nextTransactions: Record<string, Transaction> = {};
      for (const [id, tx] of Object.entries(state.transactions)) {
        nextTransactions[id] = rewriteTx(tx);
      }
      const nextSchedules: Record<string, ScheduledTransaction> = {};
      for (const [id, sch] of Object.entries(state.schedules)) {
        const updatedTmpl = rewriteTx(sch.templateTransaction);
        nextSchedules[id] =
          updatedTmpl === sch.templateTransaction
            ? sch
            : { ...sch, templateTransaction: updatedTmpl };
      }

      let reportsChanged = false;
      const nextReports: Record<string, SavedReportConfig> = { ...state.reports };
      for (const [rId, rep] of Object.entries(state.reports)) {
        if (rep.filter?.payeeIds?.some((id) => sourceSet.has(id))) {
          reportsChanged = true;
          const remapped = Array.from(
            new Set(rep.filter.payeeIds.map((id) => (sourceSet.has(id) ? targetPayeeId : id))),
          );
          nextReports[rId] = {
            ...rep,
            filter: {
              ...rep.filter,
              payeeIds: remapped,
            },
          };
        }
      }

      const { next: nextTemplates } = mapTransactionTemplates(state.transactionTemplates, (tmpl) =>
        tmpl.splits.some((sp) => sp.payeeId && sourceSet.has(sp.payeeId))
          ? {
              ...tmpl,
              splits: tmpl.splits.map((sp) =>
                sp.payeeId && sourceSet.has(sp.payeeId) ? { ...sp, payeeId: targetPayeeId } : sp,
              ),
            }
          : tmpl,
      );

      return {
        ...state,
        payees: nextPayees,
        transactions: nextTransactions,
        schedules: nextSchedules,
        reports: reportsChanged ? nextReports : state.reports,
        ...(nextTemplates !== undefined ? { transactionTemplates: nextTemplates } : {}),
      };
    }

    default:
      return applyMarketOrBudgetAtomicCommand(
        state,
        command,
        resolveReplaySafeEntityId,
        updateCounter,
      );
  }
}
