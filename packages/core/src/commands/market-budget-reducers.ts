// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure deterministic reducers for currencies, securities, commodity prices, saved report
 * configurations, and budgets.
 */

import type { KmyEntityPrefix } from '../defaults.js';
import type {
  EntityIdCounters,
  LedgerState,
  PriceEntry,
  SavedReportConfig,
  ScheduledTransaction,
  Transaction,
  TransactionTemplate,
} from '../entities.js';
import { stripUndefinedProps } from './split-normalization.js';
import type { ResolvedAtomicCommand } from './types.js';

export type ReplaySafeEntityResolver = <T extends { readonly id: string; readonly uuid: string }>(
  existingMap: Readonly<Record<string, T>>,
  incoming: T,
  isInsert: boolean,
  currentCounter: number,
  prefix: KmyEntityPrefix,
) => { readonly entity: T; readonly nextCounter: number };

export type CounterUpdater = (
  state: LedgerState,
  key: keyof EntityIdCounters,
  nextVal: number,
) => LedgerState['fileMeta'];

function sortPricesCanonically(prices: readonly PriceEntry[]): PriceEntry[] {
  return [...prices].sort((a, b) =>
    a.fromId !== b.fromId
      ? a.fromId.localeCompare(b.fromId)
      : a.toId !== b.toId
        ? a.toId.localeCompare(b.toId)
        : a.date.localeCompare(b.date),
  );
}

export function applyMarketOrBudgetAtomicCommand(
  state: LedgerState,
  command: ResolvedAtomicCommand,
  resolveEntityId: ReplaySafeEntityResolver,
  updateCounter: CounterUpdater,
): LedgerState | null {
  switch (command.type) {
    case 'upsert-tag': {
      const { entity: tag, nextCounter } = resolveEntityId(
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
      const { tagId, reassignToTagId } = command;
      if (!state.tags[tagId]) return state;
      const trimmedReassign = reassignToTagId?.trim();
      if (trimmedReassign) {
        if (trimmedReassign === tagId || !state.tags[trimmedReassign]) {
          throw new Error(`Invalid tag reassignment target ${trimmedReassign}`);
        }
      }
      const nextTags = { ...state.tags };
      delete nextTags[tagId];

      const remapTagIds = (tagIds: readonly string[]): string[] =>
        trimmedReassign
          ? Array.from(new Set(tagIds.map((t) => (t === tagId ? trimmedReassign : t))))
          : tagIds.filter((t) => t !== tagId);

      const stripTagFromTx = (tx: Transaction): Transaction => {
        if (!tx.splits.some((sp) => sp.tagIds.includes(tagId))) return tx;
        return {
          ...tx,
          splits: tx.splits.map((sp) =>
            sp.tagIds.includes(tagId) ? { ...sp, tagIds: remapTagIds(sp.tagIds) } : sp,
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

      let templatesChanged = false;
      const nextTemplates: Record<string, TransactionTemplate> = {
        ...(state.transactionTemplates ?? {}),
      };
      for (const [tId, tmpl] of Object.entries(nextTemplates)) {
        if (tmpl.splits.some((sp) => sp.tagIds.includes(tagId))) {
          templatesChanged = true;
          nextTemplates[tId] = {
            ...tmpl,
            splits: tmpl.splits.map((sp) =>
              sp.tagIds.includes(tagId) ? { ...sp, tagIds: remapTagIds(sp.tagIds) } : sp,
            ),
          };
        }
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
              tagIds: remapTagIds(rep.filter.tagIds),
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
        ...(templatesChanged ? { transactionTemplates: nextTemplates } : {}),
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
      const { entity: sec, nextCounter } = resolveEntityId(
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
      const { entity: rep, nextCounter } = resolveEntityId(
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
      const { entity: bud, nextCounter } = resolveEntityId(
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

    case 'upsert-transaction-template': {
      const existingTemplates = state.transactionTemplates ?? {};
      const { entity: tmpl, nextCounter } = resolveEntityId<TransactionTemplate>(
        existingTemplates,
        command.template,
        command.isInsert,
        state.fileMeta.nextCounters.transactionTemplate ?? 1,
        'TMPL',
      );
      return {
        ...state,
        fileMeta: updateCounter(state, 'transactionTemplate', nextCounter),
        transactionTemplates: { ...existingTemplates, [tmpl.id]: tmpl },
      };
    }

    case 'delete-transaction-template': {
      const existingTemplates = state.transactionTemplates;
      if (!existingTemplates?.[command.templateId]) return state;
      const nextTemplates = { ...existingTemplates };
      delete nextTemplates[command.templateId];
      return {
        ...state,
        transactionTemplates: nextTemplates,
      };
    }

    default:
      return null;
  }
}
