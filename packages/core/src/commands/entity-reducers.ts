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
  type PriceEntry,
  type SavedReportConfig,
  type ScheduledTransaction,
  type Transaction,
} from '../entities.js';
import { hasAccountParentCycle } from '../lookup.js';
import { advanceCounterIfInserted, stripUndefinedProps } from './helpers.js';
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

function sortPricesCanonically(prices: readonly PriceEntry[]): PriceEntry[] {
  return [...prices].sort((a, b) =>
    a.fromId !== b.fromId
      ? a.fromId.localeCompare(b.fromId)
      : a.toId !== b.toId
        ? a.toId.localeCompare(b.toId)
        : a.date.localeCompare(b.date),
  );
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

      return {
        ...state,
        accounts: nextAccounts,
        payees: payeesChanged ? nextPayees : state.payees,
        reports: reportsChanged ? nextReports : state.reports,
        budgets: budgetsChanged ? nextBudgets : state.budgets,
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

      return {
        ...state,
        payees: nextPayees,
        transactions: nextTransactions,
        schedules: nextSchedules,
        reports: reportsChanged ? nextReports : state.reports,
      };
    }

    case 'merge-payees': {
      const { targetPayeeId, sourcePayeeIds } = command;
      if (!state.payees[targetPayeeId]) return state;
      const sourceSet = new Set(sourcePayeeIds.filter((id) => id !== targetPayeeId));
      if (sourceSet.size === 0) return state;

      const nextPayees = { ...state.payees };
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

      return {
        ...state,
        payees: nextPayees,
        transactions: nextTransactions,
        schedules: nextSchedules,
        reports: reportsChanged ? nextReports : state.reports,
      };
    }

    case 'upsert-tag': {
      const { entity: tag, nextCounter } = resolveReplaySafeEntityId(
        state.tags,
        command.tag,
        command.isInsert,
        state.fileMeta.nextCounters.tag,
        'G',
      );
      return {
        ...state,
        fileMeta: updateCounter(state, 'tag', nextCounter),
        tags: { ...state.tags, [tag.id]: tag },
      };
    }

    case 'delete-tag': {
      const { tagId } = command;
      if (!state.tags[tagId]) return state;
      const nextTags = { ...state.tags };
      delete nextTags[tagId];

      const stripTagFromTx = (tx: Transaction): Transaction => {
        if (!tx.splits.some((sp) => sp.tagIds.includes(tagId))) return tx;
        return {
          ...tx,
          splits: tx.splits.map((sp) =>
            sp.tagIds.includes(tagId)
              ? { ...sp, tagIds: sp.tagIds.filter((t) => t !== tagId) }
              : sp,
          ),
        };
      };

      const nextTransactions: Record<string, Transaction> = {};
      for (const [txId, tx] of Object.entries(state.transactions)) {
        nextTransactions[txId] = stripTagFromTx(tx);
      }

      const nextSchedules: Record<string, ScheduledTransaction> = {};
      for (const [schId, sch] of Object.entries(state.schedules)) {
        const updatedTmpl = stripTagFromTx(sch.templateTransaction);
        nextSchedules[schId] =
          updatedTmpl === sch.templateTransaction
            ? sch
            : { ...sch, templateTransaction: updatedTmpl };
      }

      let reportsChanged = false;
      const nextReports: Record<string, SavedReportConfig> = { ...state.reports };
      for (const [rId, rep] of Object.entries(state.reports)) {
        if (rep.filter?.tagIds?.includes(tagId)) {
          reportsChanged = true;
          nextReports[rId] = {
            ...rep,
            filter: {
              ...rep.filter,
              tagIds: rep.filter.tagIds.filter((id) => id !== tagId),
            },
          };
        }
      }

      return {
        ...state,
        tags: nextTags,
        transactions: nextTransactions,
        schedules: nextSchedules,
        reports: reportsChanged ? nextReports : state.reports,
      };
    }

    case 'upsert-currency': {
      const existing = state.currencies[command.currency.id];
      const merged =
        existing && command.currency.kmyMeta === undefined && existing.kmyMeta !== undefined
          ? { ...command.currency, kmyMeta: existing.kmyMeta }
          : command.currency;
      return {
        ...state,
        currencies: {
          ...state.currencies,
          [merged.id]: merged,
        },
      };
    }

    case 'upsert-security': {
      const { entity: sec, nextCounter } = resolveReplaySafeEntityId(
        state.securities,
        command.security,
        command.isInsert,
        state.fileMeta.nextCounters.security,
        'E',
      );
      return {
        ...state,
        fileMeta: updateCounter(state, 'security', nextCounter),
        securities: { ...state.securities, [sec.id]: sec },
      };
    }

    case 'delete-security': {
      if (!state.securities[command.securityId]) return state;
      const inUse = Object.values(state.accounts).some((a) => a.currencyId === command.securityId);
      if (inUse) {
        throw new Error('Cannot delete a security referenced by an existing account.');
      }
      const nextSecurities = { ...state.securities };
      delete nextSecurities[command.securityId];
      return {
        ...state,
        securities: nextSecurities,
        prices: state.prices.filter(
          (p) => p.fromId !== command.securityId && p.toId !== command.securityId,
        ),
      };
    }

    case 'upsert-price': {
      const p = command.price;
      const filtered = state.prices.filter(
        (item) => !(item.fromId === p.fromId && item.toId === p.toId && item.date === p.date),
      );
      return {
        ...state,
        prices: sortPricesCanonically([...filtered, p]),
      };
    }

    case 'import-prices': {
      if (command.prices.length === 0) return state;
      const byKey = new Map<string, PriceEntry>();
      for (const p of state.prices) {
        byKey.set(`${p.fromId}\u0000${p.toId}\u0000${p.date}`, p);
      }
      for (const p of command.prices) {
        byKey.set(`${p.fromId}\u0000${p.toId}\u0000${p.date}`, p);
      }
      return {
        ...state,
        prices: sortPricesCanonically(Array.from(byKey.values())),
      };
    }

    case 'delete-price': {
      const nextPrices = state.prices.filter(
        (p) => !(p.fromId === command.fromId && p.toId === command.toId && p.date === command.date),
      );
      return nextPrices.length === state.prices.length ? state : { ...state, prices: nextPrices };
    }

    case 'upsert-report': {
      const { entity: rep, nextCounter } = resolveReplaySafeEntityId(
        state.reports,
        command.report,
        command.isInsert,
        state.fileMeta.nextCounters.report,
        'R',
      );
      return {
        ...state,
        fileMeta: updateCounter(state, 'report', nextCounter),
        reports: { ...state.reports, [rep.id]: rep },
      };
    }

    case 'delete-report': {
      if (!state.reports[command.reportId]) return state;
      const nextReports = { ...state.reports };
      delete nextReports[command.reportId];
      return { ...state, reports: nextReports };
    }

    case 'upsert-budget': {
      const { entity: bud, nextCounter } = resolveReplaySafeEntityId(
        state.budgets,
        command.budget,
        command.isInsert,
        state.fileMeta.nextCounters.budget,
        'B',
      );
      return {
        ...state,
        fileMeta: updateCounter(state, 'budget', nextCounter),
        budgets: { ...state.budgets, [bud.id]: bud },
      };
    }

    case 'delete-budget': {
      if (!state.budgets[command.budgetId]) return state;
      const nextBudgets = { ...state.budgets };
      delete nextBudgets[command.budgetId];
      let reportsChanged = false;
      const nextReports: Record<string, SavedReportConfig> = { ...state.reports };
      for (const [rId, rep] of Object.entries(state.reports)) {
        if (rep.budgetId === command.budgetId) {
          reportsChanged = true;
          nextReports[rId] = stripUndefinedProps({ ...rep, budgetId: undefined });
        }
      }
      return {
        ...state,
        budgets: nextBudgets,
        reports: reportsChanged ? nextReports : state.reports,
      };
    }

    default:
      return null;
  }
}
