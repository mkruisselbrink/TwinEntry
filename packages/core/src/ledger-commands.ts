// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure, JSON-serializable `LedgerCommand` event reducers powering undo/redo,
 * offline journal persistence, optimistic cloud `.kmy` conflict replay, and future
 * multi-client server synchronization.
 */

import type { IsoDate } from './calendar.js';
import { formatKmyId, generateEntityUuid } from './defaults.js';
import {
  isStandardRootAccountId,
  type Account,
  type CurrencyDef,
  type Institution,
  type LedgerState,
  type Payee,
  type PriceEntry,
  type ReconcileState,
  type SavedReportConfig,
  type ScheduledTransaction,
  type SecurityDef,
  type Split,
  type Tag,
  type Transaction,
} from './entities.js';
import { computeNextScheduleDueDate } from './schedules.js';
import {
  ZERO_RATIONAL,
  addRational,
  formatRational,
  parseRational,
  type Rational,
} from './rational.js';

export type LedgerCommand =
  | { readonly type: 'upsert-account'; readonly account: Omit<Account, 'id' | 'uuid'> & { readonly id?: string; readonly uuid?: string } }
  | { readonly type: 'delete-account'; readonly accountId: string }
  | { readonly type: 'toggle-account-favorite'; readonly accountId: string }
  | { readonly type: 'upsert-institution'; readonly institution: Omit<Institution, 'id' | 'uuid'> & { readonly id?: string; readonly uuid?: string } }
  | { readonly type: 'delete-institution'; readonly institutionId: string }
  | { readonly type: 'upsert-payee'; readonly payee: Omit<Payee, 'id' | 'uuid'> & { readonly id?: string; readonly uuid?: string } }
  | { readonly type: 'delete-payee'; readonly payeeId: string }
  | { readonly type: 'merge-payees'; readonly targetPayeeId: string; readonly sourcePayeeIds: readonly string[] }
  | { readonly type: 'upsert-tag'; readonly tag: Omit<Tag, 'id' | 'uuid'> & { readonly id?: string; readonly uuid?: string } }
  | { readonly type: 'delete-tag'; readonly tagId: string }
  | { readonly type: 'upsert-currency'; readonly currency: CurrencyDef }
  | { readonly type: 'upsert-security'; readonly security: Omit<SecurityDef, 'id' | 'uuid'> & { readonly id?: string; readonly uuid?: string } }
  | { readonly type: 'upsert-price'; readonly price: PriceEntry }
  | { readonly type: 'delete-price'; readonly fromId: string; readonly toId: string; readonly date: IsoDate }
  | { readonly type: 'upsert-transaction'; readonly transaction: Omit<Transaction, 'id' | 'uuid' | 'splits'> & { readonly id?: string; readonly uuid?: string; readonly splits: ReadonlyArray<Omit<Split, 'id'> & { readonly id?: string }> } }
  | { readonly type: 'delete-transaction'; readonly transactionId: string }
  | { readonly type: 'set-split-reconcile-state'; readonly transactionId: string; readonly splitId: string; readonly reconcileState: ReconcileState; readonly reconcileDate?: IsoDate }
  | { readonly type: 'finish-reconciliation'; readonly accountId: string; readonly statementDate: IsoDate; readonly endingBalance: Rational }
  | { readonly type: 'upsert-schedule'; readonly schedule: Omit<ScheduledTransaction, 'id' | 'uuid'> & { readonly id?: string; readonly uuid?: string } }
  | { readonly type: 'delete-schedule'; readonly scheduleId: string }
  | {
      readonly type: 'enter-schedule-occurrence';
      readonly scheduleId: string;
      readonly rawDueDate: IsoDate;
      readonly postDate: IsoDate;
      readonly overrideSplits?: ReadonlyArray<Omit<Split, 'id'> & { readonly id?: string }>;
      readonly overrideMemo?: string;
    }
  | { readonly type: 'skip-schedule-occurrence'; readonly scheduleId: string; readonly rawDueDate: IsoDate }
  | { readonly type: 'upsert-report'; readonly report: Omit<SavedReportConfig, 'id' | 'uuid'> & { readonly id?: string; readonly uuid?: string } }
  | { readonly type: 'delete-report'; readonly reportId: string };

export function validateTransactionSplits(
  splits: ReadonlyArray<{ readonly value: Rational; readonly action?: string }>
): { readonly valid: boolean; readonly imbalance: Rational; readonly reason?: string } {
  if (splits.length === 0) {
    return { valid: false, imbalance: ZERO_RATIONAL, reason: 'Transaction must have at least one split' };
  }
  if (splits.length === 1 && splits[0].action === 'split-shares') {
    return { valid: true, imbalance: ZERO_RATIONAL };
  }
  let sum = ZERO_RATIONAL;
  for (const sp of splits) {
    sum = addRational(sum, sp.value);
  }
  if (sum.num !== 0n) {
    return {
      valid: false,
      imbalance: sum,
      reason: `Transaction splits do not balance to zero (imbalance: ${formatRational(sum)})`,
    };
  }
  return { valid: true, imbalance: ZERO_RATIONAL };
}

function normalizeSplits(
  rawSplits: ReadonlyArray<Omit<Split, 'id'> & { readonly id?: string }>
): Split[] {
  return rawSplits.map((sp, idx) => ({
    ...sp,
    id: sp.id && sp.id.length > 0 ? sp.id : formatKmyId('S', idx + 1, 4),
    tagIds: [...sp.tagIds],
  }));
}

export function applyLedgerCommand(state: LedgerState, command: LedgerCommand): LedgerState {
  switch (command.type) {
    case 'upsert-account': {
      let nextCounter = state.fileMeta.nextCounters.account;
      let id = command.account.id;
      if (!id) {
        while (state.accounts[formatKmyId('A', nextCounter)]) {
          nextCounter++;
        }
        id = formatKmyId('A', nextCounter++);
      }
      const existing = state.accounts[id];
      const nextAcct: Account = {
        ...existing,
        ...command.account,
        id,
        uuid: command.account.uuid ?? existing?.uuid ?? generateEntityUuid(),
      };
      return {
        ...state,
        fileMeta: {
          ...state.fileMeta,
          nextCounters: { ...state.fileMeta.nextCounters, account: nextCounter },
        },
        accounts: { ...state.accounts, [id]: nextAcct },
      };
    }

    case 'delete-account': {
      const { accountId } = command;
      if (isStandardRootAccountId(accountId) || !state.accounts[accountId]) {
        return state;
      }
      const referencedInTx = Object.values(state.transactions).some((tx) =>
        tx.splits.some((sp) => sp.accountId === accountId)
      );
      const hasChildren = Object.values(state.accounts).some(
        (acct) => acct.parentId === accountId
      );
      if (referencedInTx || hasChildren) {
        throw new Error(
          `Cannot delete account ${accountId} while it has child accounts or transactions`
        );
      }
      const nextAccounts = { ...state.accounts };
      delete nextAccounts[accountId];
      return { ...state, accounts: nextAccounts };
    }

    case 'toggle-account-favorite': {
      const existing = state.accounts[command.accountId];
      if (!existing) return state;
      const kvp = { ...(existing.kmyMeta?.kvp ?? {}) };
      if (!existing.favorite) {
        kvp['PreferredAccount'] = 'Yes';
      } else {
        delete kvp['PreferredAccount'];
      }
      return {
        ...state,
        accounts: {
          ...state.accounts,
          [existing.id]: {
            ...existing,
            favorite: !existing.favorite,
            kmyMeta: { ...existing.kmyMeta, kvp },
          },
        },
      };
    }

    case 'upsert-institution': {
      let nextCounter = state.fileMeta.nextCounters.institution;
      let id = command.institution.id;
      if (!id) {
        while (state.institutions[formatKmyId('I', nextCounter)]) {
          nextCounter++;
        }
        id = formatKmyId('I', nextCounter++);
      }
      const existing = state.institutions[id];
      const nextInst: Institution = {
        ...existing,
        ...command.institution,
        id,
        uuid: command.institution.uuid ?? existing?.uuid ?? generateEntityUuid(),
      };
      return {
        ...state,
        fileMeta: {
          ...state.fileMeta,
          nextCounters: { ...state.fileMeta.nextCounters, institution: nextCounter },
        },
        institutions: { ...state.institutions, [id]: nextInst },
      };
    }

    case 'delete-institution': {
      if (!state.institutions[command.institutionId]) return state;
      const nextInstitutions = { ...state.institutions };
      delete nextInstitutions[command.institutionId];
      const nextAccounts: Record<string, Account> = {};
      for (const [id, acct] of Object.entries(state.accounts)) {
        nextAccounts[id] =
          acct.institutionId === command.institutionId
            ? { ...acct, institutionId: null }
            : acct;
      }
      return { ...state, institutions: nextInstitutions, accounts: nextAccounts };
    }

    case 'upsert-payee': {
      let nextCounter = state.fileMeta.nextCounters.payee;
      let id = command.payee.id;
      if (!id) {
        while (state.payees[formatKmyId('P', nextCounter)]) {
          nextCounter++;
        }
        id = formatKmyId('P', nextCounter++);
      }
      const existing = state.payees[id];
      const nextPayee: Payee = {
        ...existing,
        ...command.payee,
        id,
        uuid: command.payee.uuid ?? existing?.uuid ?? generateEntityUuid(),
      };
      return {
        ...state,
        fileMeta: {
          ...state.fileMeta,
          nextCounters: { ...state.fileMeta.nextCounters, payee: nextCounter },
        },
        payees: { ...state.payees, [id]: nextPayee },
      };
    }

    case 'delete-payee': {
      if (!state.payees[command.payeeId]) return state;
      const nextPayees = { ...state.payees };
      delete nextPayees[command.payeeId];
      const nextTransactions: Record<string, Transaction> = {};
      for (const [txId, tx] of Object.entries(state.transactions)) {
        const touched = tx.splits.some((sp) => sp.payeeId === command.payeeId);
        nextTransactions[txId] = touched
          ? {
              ...tx,
              splits: tx.splits.map((sp) =>
                sp.payeeId === command.payeeId ? { ...sp, payeeId: undefined } : sp
              ),
            }
          : tx;
      }
      return { ...state, payees: nextPayees, transactions: nextTransactions };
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
            sp.payeeId && sourceSet.has(sp.payeeId)
              ? { ...sp, payeeId: targetPayeeId }
              : sp
          ),
        };
      };

      const nextTransactions: Record<string, Transaction> = {};
      for (const [id, tx] of Object.entries(state.transactions)) {
        nextTransactions[id] = rewriteTx(tx);
      }
      const nextSchedules: Record<string, ScheduledTransaction> = {};
      for (const [id, sch] of Object.entries(state.schedules)) {
        nextSchedules[id] = {
          ...sch,
          templateTransaction: rewriteTx(sch.templateTransaction),
        };
      }

      return {
        ...state,
        payees: nextPayees,
        transactions: nextTransactions,
        schedules: nextSchedules,
      };
    }

    case 'upsert-tag': {
      let nextCounter = state.fileMeta.nextCounters.tag;
      let id = command.tag.id;
      if (!id) {
        while (state.tags[formatKmyId('G', nextCounter)]) {
          nextCounter++;
        }
        id = formatKmyId('G', nextCounter++);
      }
      const existing = state.tags[id];
      const nextTag: Tag = {
        ...existing,
        ...command.tag,
        id,
        uuid: command.tag.uuid ?? existing?.uuid ?? generateEntityUuid(),
      };
      return {
        ...state,
        fileMeta: {
          ...state.fileMeta,
          nextCounters: { ...state.fileMeta.nextCounters, tag: nextCounter },
        },
        tags: { ...state.tags, [id]: nextTag },
      };
    }

    case 'delete-tag': {
      if (!state.tags[command.tagId]) return state;
      const nextTags = { ...state.tags };
      delete nextTags[command.tagId];
      const nextTransactions: Record<string, Transaction> = {};
      for (const [txId, tx] of Object.entries(state.transactions)) {
        const touched = tx.splits.some((sp) => sp.tagIds.includes(command.tagId));
        nextTransactions[txId] = touched
          ? {
              ...tx,
              splits: tx.splits.map((sp) =>
                sp.tagIds.includes(command.tagId)
                  ? { ...sp, tagIds: sp.tagIds.filter((t) => t !== command.tagId) }
                  : sp
              ),
            }
          : tx;
      }
      return { ...state, tags: nextTags, transactions: nextTransactions };
    }

    case 'upsert-currency': {
      return {
        ...state,
        currencies: {
          ...state.currencies,
          [command.currency.id]: command.currency,
        },
      };
    }

    case 'upsert-security': {
      let nextCounter = state.fileMeta.nextCounters.security;
      let id = command.security.id;
      if (!id) {
        while (state.securities[formatKmyId('E', nextCounter)]) {
          nextCounter++;
        }
        id = formatKmyId('E', nextCounter++);
      }
      const existing = state.securities[id];
      const nextSec: SecurityDef = {
        ...existing,
        ...command.security,
        id,
        uuid: command.security.uuid ?? existing?.uuid ?? generateEntityUuid(),
      };
      return {
        ...state,
        fileMeta: {
          ...state.fileMeta,
          nextCounters: { ...state.fileMeta.nextCounters, security: nextCounter },
        },
        securities: { ...state.securities, [id]: nextSec },
      };
    }

    case 'upsert-price': {
      const p = command.price;
      const filtered = state.prices.filter(
        (item) => !(item.fromId === p.fromId && item.toId === p.toId && item.date === p.date)
      );
      const nextPrices = [...filtered, p].sort((a, b) =>
        a.fromId !== b.fromId
          ? a.fromId.localeCompare(b.fromId)
          : a.toId !== b.toId
            ? a.toId.localeCompare(b.toId)
            : a.date.localeCompare(b.date)
      );
      return { ...state, prices: nextPrices };
    }

    case 'delete-price': {
      const nextPrices = state.prices.filter(
        (p) =>
          !(
            p.fromId === command.fromId &&
            p.toId === command.toId &&
            p.date === command.date
          )
      );
      return nextPrices.length === state.prices.length
        ? state
        : { ...state, prices: nextPrices };
    }

    case 'upsert-transaction': {
      const check = validateTransactionSplits(command.transaction.splits);
      if (!check.valid) {
        throw new Error(check.reason ?? 'Invalid transaction splits');
      }

      let nextCounter = state.fileMeta.nextCounters.transaction;
      let id = command.transaction.id;
      if (!id) {
        // Support idempotent replay by matching existing UUID if replaying pendingCommands
        if (command.transaction.uuid) {
          const byUuid = Object.values(state.transactions).find(
            (t) => t.uuid === command.transaction.uuid
          );
          if (byUuid) id = byUuid.id;
        }
        if (!id) {
          while (state.transactions[formatKmyId('T', nextCounter, 18)]) {
            nextCounter++;
          }
          id = formatKmyId('T', nextCounter++, 18);
        }
      }

      const existing = state.transactions[id];
      const nextTx: Transaction = {
        ...existing,
        ...command.transaction,
        id,
        uuid: command.transaction.uuid ?? existing?.uuid ?? generateEntityUuid(),
        entryDate:
          command.transaction.entryDate ??
          existing?.entryDate ??
          command.transaction.postDate,
        splits: normalizeSplits(command.transaction.splits),
      };

      return {
        ...state,
        fileMeta: {
          ...state.fileMeta,
          nextCounters: { ...state.fileMeta.nextCounters, transaction: nextCounter },
        },
        transactions: { ...state.transactions, [id]: nextTx },
      };
    }

    case 'delete-transaction': {
      if (!state.transactions[command.transactionId]) return state;
      const nextTransactions = { ...state.transactions };
      delete nextTransactions[command.transactionId];
      return { ...state, transactions: nextTransactions };
    }

    case 'set-split-reconcile-state': {
      const tx = state.transactions[command.transactionId];
      if (!tx) return state;
      const idx = tx.splits.findIndex((s) => s.id === command.splitId);
      if (idx < 0) return state;
      const target = tx.splits[idx];
      if (
        target.reconcileState === command.reconcileState &&
        target.reconcileDate === command.reconcileDate
      ) {
        return state;
      }
      const nextSplits = tx.splits.map((s, i) =>
        i === idx
          ? {
              ...s,
              reconcileState: command.reconcileState,
              reconcileDate:
                command.reconcileState === 'reconciled'
                  ? (command.reconcileDate ?? s.reconcileDate)
                  : undefined,
            }
          : s
      );
      return {
        ...state,
        transactions: {
          ...state.transactions,
          [tx.id]: { ...tx, splits: nextSplits },
        },
      };
    }

    case 'finish-reconciliation': {
      const { accountId, statementDate, endingBalance } = command;
      const account = state.accounts[accountId];
      if (!account) return state;

      const nextTransactions: Record<string, Transaction> = {};
      for (const [txId, tx] of Object.entries(state.transactions)) {
        if (tx.postDate > statementDate) {
          nextTransactions[txId] = tx;
          continue;
        }
        const hasClearedTarget = tx.splits.some(
          (sp) => sp.accountId === accountId && sp.reconcileState === 'cleared'
        );
        nextTransactions[txId] = hasClearedTarget
          ? {
              ...tx,
              splits: tx.splits.map((sp) =>
                sp.accountId === accountId && sp.reconcileState === 'cleared'
                  ? {
                      ...sp,
                      reconcileState: 'reconciled',
                      reconcileDate: statementDate,
                    }
                  : sp
              ),
            }
          : tx;
      }

      const nextHistory: Record<IsoDate, Rational> = {
        ...(account.reconciliationHistory ?? {}),
        [statementDate]: endingBalance,
      };

      return {
        ...state,
        accounts: {
          ...state.accounts,
          [accountId]: {
            ...account,
            lastReconciledDate: statementDate,
            reconciliationHistory: nextHistory,
          },
        },
        transactions: nextTransactions,
      };
    }

    case 'upsert-schedule': {
      let nextCounter = state.fileMeta.nextCounters.schedule;
      let id = command.schedule.id;
      if (!id) {
        while (state.schedules[formatKmyId('SCH', nextCounter)]) {
          nextCounter++;
        }
        id = formatKmyId('SCH', nextCounter++);
      }
      const existing = state.schedules[id];
      const nextSchedule: ScheduledTransaction = {
        ...existing,
        ...command.schedule,
        id,
        uuid: command.schedule.uuid ?? existing?.uuid ?? generateEntityUuid(),
      };
      return {
        ...state,
        fileMeta: {
          ...state.fileMeta,
          nextCounters: { ...state.fileMeta.nextCounters, schedule: nextCounter },
        },
        schedules: { ...state.schedules, [id]: nextSchedule },
      };
    }

    case 'delete-schedule': {
      if (!state.schedules[command.scheduleId]) return state;
      const nextSchedules = { ...state.schedules };
      delete nextSchedules[command.scheduleId];
      return { ...state, schedules: nextSchedules };
    }

    case 'enter-schedule-occurrence': {
      const sch = state.schedules[command.scheduleId];
      if (!sch) return state;

      const splitsToEnter = command.overrideSplits ?? sch.templateTransaction.splits;
      const withTx = applyLedgerCommand(state, {
        type: 'upsert-transaction',
        transaction: {
          postDate: command.postDate,
          entryDate: command.postDate,
          commodity: sch.templateTransaction.commodity,
          memo: command.overrideMemo ?? sch.templateTransaction.memo,
          splits: splitsToEnter,
        },
      });

      const baseDate =
        command.rawDueDate > sch.nextDueDate ? command.rawDueDate : sch.nextDueDate;
      const { nextDueDate, finished } = computeNextScheduleDueDate(sch, baseDate);
      const recordedDates = sch.recordedDates.includes(command.rawDueDate)
        ? sch.recordedDates
        : [...sch.recordedDates, command.rawDueDate];

      return {
        ...withTx,
        schedules: {
          ...withTx.schedules,
          [sch.id]: {
            ...sch,
            lastPaymentDate: command.postDate,
            nextDueDate,
            finished,
            recordedDates,
          },
        },
      };
    }

    case 'skip-schedule-occurrence': {
      const sch = state.schedules[command.scheduleId];
      if (!sch) return state;
      const baseDate =
        command.rawDueDate > sch.nextDueDate ? command.rawDueDate : sch.nextDueDate;
      const { nextDueDate, finished } = computeNextScheduleDueDate(sch, baseDate);
      const recordedDates = sch.recordedDates.includes(command.rawDueDate)
        ? sch.recordedDates
        : [...sch.recordedDates, command.rawDueDate];
      return {
        ...state,
        schedules: {
          ...state.schedules,
          [sch.id]: {
            ...sch,
            nextDueDate,
            finished,
            recordedDates,
          },
        },
      };
    }

    case 'upsert-report': {
      let nextCounter = state.fileMeta.nextCounters.report;
      let id = command.report.id;
      if (!id) {
        while (state.reports[formatKmyId('R', nextCounter)]) {
          nextCounter++;
        }
        id = formatKmyId('R', nextCounter++);
      }
      const existing = state.reports[id];
      const nextReport: SavedReportConfig = {
        ...existing,
        ...command.report,
        id,
        uuid: command.report.uuid ?? existing?.uuid ?? generateEntityUuid(),
      };
      return {
        ...state,
        fileMeta: {
          ...state.fileMeta,
          nextCounters: { ...state.fileMeta.nextCounters, report: nextCounter },
        },
        reports: { ...state.reports, [id]: nextReport },
      };
    }

    case 'delete-report': {
      if (!state.reports[command.reportId]) return state;
      const nextReports = { ...state.reports };
      delete nextReports[command.reportId];
      return { ...state, reports: nextReports };
    }
  }
}

const RATIONAL_JSON_TAG = '__teRational';

export function serializeWithRationals(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) => {
    if (
      v &&
      typeof v === 'object' &&
      'num' in v &&
      'denom' in v &&
      typeof (v as { num: unknown }).num === 'bigint' &&
      typeof (v as { denom: unknown }).denom === 'bigint'
    ) {
      return { [RATIONAL_JSON_TAG]: formatRational(v as Rational) };
    }
    if (typeof v === 'bigint') {
      return { __teBigInt: v.toString() };
    }
    return v;
  });
}

export function deserializeWithRationals<T>(json: string): T {
  return JSON.parse(json, (_key, v: unknown) => {
    if (v && typeof v === 'object') {
      if (RATIONAL_JSON_TAG in v && typeof (v as Record<string, unknown>)[RATIONAL_JSON_TAG] === 'string') {
        return parseRational((v as Record<string, string>)[RATIONAL_JSON_TAG]);
      }
      if ('__teBigInt' in v && typeof (v as Record<string, unknown>).__teBigInt === 'string') {
        return BigInt((v as Record<string, string>).__teBigInt);
      }
    }
    return v;
  }) as T;
}
