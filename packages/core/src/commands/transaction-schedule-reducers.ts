// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure deterministic reducers for double-entry transactions, statement reconciliation,
 * and scheduled recurring transaction progression.
 */

import type { IsoDate } from '../calendar.js';
import { formatKmyId } from '../defaults.js';
import type { LedgerState, ScheduledTransaction, Transaction } from '../entities.js';
import {
  applySplitToShareBalance,
  sortTransactionsChronologically,
  tryPatchLedgerIndexForSplitReconcile,
} from '../index-cache.js';
import { smallestFractionForCommodity } from '../lookup.js';
import { ZERO_RATIONAL, eqRational, formatMoney, subRational, type Rational } from '../rational.js';
import { computeAccountReconciliationEntries } from '../reconciliation.js';
import { computeNextScheduleDueDate } from '../schedules.js';
import { tryPatchVoidStatusLookupForSplitReconcile } from '../voiding.js';
import {
  advanceCounterIfInserted,
  stripUndefinedProps,
  validateTransactionSplits,
} from './split-normalization.js';
import type { ResolvedAtomicCommand } from './types.js';

function upsertResolvedTransaction(
  state: LedgerState,
  incoming: Transaction,
  isInsert: boolean,
): LedgerState {
  const check = validateTransactionSplits(incoming.splits);
  if (!check.valid) {
    throw new Error(check.reason ?? 'Invalid transaction splits');
  }

  for (const sp of incoming.splits) {
    if (!state.accounts[sp.accountId]) {
      throw new Error(`Transaction references non-existent account ${sp.accountId}`);
    }
  }

  const byUuid = Object.values(state.transactions).find((t) => t.uuid === incoming.uuid);
  if (byUuid) {
    const merged: Transaction =
      incoming.kmyMeta === undefined && byUuid.kmyMeta !== undefined
        ? { ...incoming, id: byUuid.id, kmyMeta: byUuid.kmyMeta }
        : { ...incoming, id: byUuid.id };
    return {
      ...state,
      transactions: { ...state.transactions, [byUuid.id]: merged },
    };
  }

  let targetId = incoming.id;
  let nextCounter = state.fileMeta.nextCounters.transaction;
  const colliding = state.transactions[targetId];

  if (colliding && isInsert && colliding.uuid !== incoming.uuid) {
    while (state.transactions[formatKmyId('T', nextCounter, 18)]) {
      nextCounter++;
    }
    targetId = formatKmyId('T', nextCounter, 18);
    nextCounter += 1;
  } else {
    nextCounter = advanceCounterIfInserted(nextCounter, targetId, !colliding);
  }

  const stored: Transaction =
    colliding && !isInsert && incoming.kmyMeta === undefined && colliding.kmyMeta !== undefined
      ? { ...incoming, id: targetId, kmyMeta: colliding.kmyMeta }
      : { ...incoming, id: targetId };

  return {
    ...state,
    fileMeta:
      nextCounter === state.fileMeta.nextCounters.transaction
        ? state.fileMeta
        : {
            ...state.fileMeta,
            nextCounters: { ...state.fileMeta.nextCounters, transaction: nextCounter },
          },
    transactions: { ...state.transactions, [targetId]: stored },
  };
}

function advanceSchedulePastRecorded(
  sch: ScheduledTransaction,
  newlyRecordedRawDate: IsoDate,
): {
  readonly nextDueDate: IsoDate;
  readonly finished: boolean;
  readonly recordedDates: readonly IsoDate[];
} {
  const recordedSet = new Set<IsoDate>(sch.recordedDates);
  recordedSet.add(newlyRecordedRawDate);

  let cursor = sch.nextDueDate;
  let finished = sch.finished;
  let guard = 0;

  while (!finished && recordedSet.has(cursor) && guard++ < 2000) {
    const step = computeNextScheduleDueDate(sch, cursor);
    cursor = step.nextDueDate;
    finished = step.finished;
    if (finished) break;
  }

  const recordedDates = Array.from(recordedSet).sort();
  return { nextDueDate: cursor, finished, recordedDates };
}

export function applyTransactionOrScheduleAtomicCommand(
  state: LedgerState,
  command: ResolvedAtomicCommand,
): LedgerState {
  switch (command.type) {
    case 'upsert-transaction':
      return upsertResolvedTransaction(state, command.transaction, command.isInsert);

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
      if (target.reconcileState === 'frozen') {
        throw new Error('Cannot alter reconcile state of a frozen split');
      }
      if (target.reconcileState === 'reconciled') {
        throw new Error('Cannot un-reconcile a split directly; delete the reconciliation instead');
      }
      if (command.reconcileState === 'reconciled') {
        throw new Error(
          'Cannot mark a split reconciled directly; use statement reconciliation instead',
        );
      }
      if (target.reconcileState === command.reconcileState) {
        return state;
      }
      const updatedSplit = stripUndefinedProps({
        ...target,
        reconcileState: command.reconcileState,
        reconcileDate: undefined,
      });
      const nextSplits = tx.splits.map((s, i) => (i === idx ? updatedSplit : s));
      const nextTx: Transaction = { ...tx, splits: nextSplits };
      const nextState: LedgerState = {
        ...state,
        transactions: {
          ...state.transactions,
          [tx.id]: nextTx,
        },
      };
      tryPatchLedgerIndexForSplitReconcile(state, nextState, tx, nextTx, target, updatedSplit);
      tryPatchVoidStatusLookupForSplitReconcile(state, nextState, tx, nextTx);
      return nextState;
    }

    case 'finish-reconciliation': {
      const { accountId, statementDate, endingBalance } = command;
      const account = state.accounts[accountId];
      if (!account) {
        throw new Error(`Cannot reconcile non-existent account ${accountId}`);
      }
      if (account.lastReconciledDate && statementDate <= account.lastReconciledDate) {
        throw new Error(
          `Statement date (${statementDate}) must be after the last reconciled date (${account.lastReconciledDate}). Delete the latest reconciliation first to redo an earlier statement.`,
        );
      }

      // Verify cleared + reconciled + frozen balance as of statementDate matches endingBalance
      const ordered = sortTransactionsChronologically(Object.values(state.transactions));
      let clearedAsOfStatement = ZERO_RATIONAL;
      for (const tx of ordered) {
        if (tx.postDate > statementDate) break;
        for (const sp of tx.splits) {
          if (sp.accountId !== accountId) continue;
          if (
            sp.action === 'split-shares' ||
            sp.reconcileState === 'cleared' ||
            sp.reconcileState === 'reconciled' ||
            sp.reconcileState === 'frozen'
          ) {
            clearedAsOfStatement = applySplitToShareBalance(clearedAsOfStatement, sp);
          }
        }
      }

      if (!eqRational(clearedAsOfStatement, endingBalance)) {
        const sf = smallestFractionForCommodity(state, account.currencyId);
        const diff = subRational(endingBalance, clearedAsOfStatement);
        throw new Error(
          `Cannot finish reconciliation: cleared balance (${formatMoney(clearedAsOfStatement, account.currencyId, sf)}) differs from statement ending balance (${formatMoney(endingBalance, account.currencyId, sf)}) by ${formatMoney(diff, account.currencyId, sf)}`,
        );
      }

      const nextTransactions: Record<string, Transaction> = {};
      for (const [txId, tx] of Object.entries(state.transactions)) {
        if (tx.postDate > statementDate) {
          nextTransactions[txId] = tx;
          continue;
        }
        const hasClearedTarget = tx.splits.some(
          (sp) => sp.accountId === accountId && sp.reconcileState === 'cleared',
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
                  : sp,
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

    case 'delete-latest-reconciliation': {
      const { accountId } = command;
      const account = state.accounts[accountId];
      if (!account) {
        throw new Error(`Cannot modify non-existent account ${accountId}`);
      }

      const entries = computeAccountReconciliationEntries(state, accountId);
      if (entries.length === 0) {
        return state;
      }

      const latest = entries[0];
      const keysToRevert = new Set<string>(latest.splitKeys);

      const nextTransactions: Record<string, Transaction> = {};
      for (const [txId, tx] of Object.entries(state.transactions)) {
        const hasTarget = tx.splits.some((sp) => keysToRevert.has(`${txId}:${sp.id}`));
        nextTransactions[txId] = hasTarget
          ? {
              ...tx,
              splits: tx.splits.map((sp) =>
                keysToRevert.has(`${txId}:${sp.id}`)
                  ? stripUndefinedProps({
                      ...sp,
                      reconcileState: 'cleared',
                      reconcileDate: undefined,
                    })
                  : sp,
              ),
            }
          : tx;
      }

      const nextHistory: Record<IsoDate, Rational> = {
        ...(account.reconciliationHistory ?? {}),
      };
      if (latest.statementDate) {
        delete nextHistory[latest.statementDate];
      }

      // Remaining dated entries after popping latest (entries is newest-first)
      const remainingDated = entries
        .slice(1)
        .map((e) => e.statementDate)
        .filter((d): d is IsoDate => Boolean(d));
      const nextLastReconciledDate = remainingDated[0];

      const updatedAccount = stripUndefinedProps({
        ...account,
        lastReconciledDate: nextLastReconciledDate,
        reconciliationHistory: Object.keys(nextHistory).length > 0 ? nextHistory : undefined,
      });

      return {
        ...state,
        accounts: {
          ...state.accounts,
          [accountId]: updatedAccount,
        },
        transactions: nextTransactions,
      };
    }

    case 'upsert-schedule': {
      const byUuid = Object.values(state.schedules).find((s) => s.uuid === command.schedule.uuid);
      let targetId = byUuid ? byUuid.id : command.schedule.id;
      let nextCounter = state.fileMeta.nextCounters.schedule;
      const colliding = state.schedules[targetId];

      if (!byUuid && colliding && command.isInsert && colliding.uuid !== command.schedule.uuid) {
        while (state.schedules[formatKmyId('SCH', nextCounter)]) {
          nextCounter++;
        }
        targetId = formatKmyId('SCH', nextCounter);
        nextCounter += 1;
      } else if (!byUuid) {
        nextCounter = advanceCounterIfInserted(nextCounter, targetId, !colliding);
      }

      const stored: ScheduledTransaction = {
        ...command.schedule,
        id: targetId,
        kmyMeta: command.schedule.kmyMeta ?? colliding?.kmyMeta,
      };

      return {
        ...state,
        fileMeta:
          nextCounter === state.fileMeta.nextCounters.schedule
            ? state.fileMeta
            : {
                ...state.fileMeta,
                nextCounters: { ...state.fileMeta.nextCounters, schedule: nextCounter },
              },
        schedules: { ...state.schedules, [targetId]: stripUndefinedProps(stored) },
      };
    }

    case 'delete-schedule': {
      if (!state.schedules[command.scheduleId]) return state;
      const nextSchedules = { ...state.schedules };
      delete nextSchedules[command.scheduleId];
      let accountsChanged = false;
      const nextAccounts = { ...state.accounts };
      for (const [acctId, acct] of Object.entries(state.accounts)) {
        if (acct.loan?.scheduleId === command.scheduleId) {
          accountsChanged = true;
          nextAccounts[acctId] = {
            ...acct,
            loan: stripUndefinedProps({ ...acct.loan, scheduleId: undefined }),
          };
        }
      }
      return {
        ...state,
        schedules: nextSchedules,
        accounts: accountsChanged ? nextAccounts : state.accounts,
      };
    }

    case 'enter-schedule-occurrence': {
      const sch = state.schedules[command.scheduleId];
      if (!sch) return state;

      // Idempotency guard: if this rawDueDate was already recorded or transaction UUID already exists, skip duplicate insert
      const alreadyRecorded = sch.recordedDates.includes(command.rawDueDate);
      const txAlreadyExists = Object.values(state.transactions).some(
        (t) => t.uuid === command.transaction.uuid,
      );

      const withTx =
        alreadyRecorded || txAlreadyExists
          ? state
          : upsertResolvedTransaction(state, command.transaction, true);

      const { nextDueDate, finished, recordedDates } = advanceSchedulePastRecorded(
        sch,
        command.rawDueDate,
      );

      return {
        ...withTx,
        schedules: {
          ...withTx.schedules,
          [sch.id]: {
            ...sch,
            lastPaymentDate:
              !sch.lastPaymentDate || command.postDate >= sch.lastPaymentDate
                ? command.postDate
                : sch.lastPaymentDate,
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

      const { nextDueDate, finished, recordedDates } = advanceSchedulePastRecorded(
        sch,
        command.rawDueDate,
      );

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

    default:
      throw new Error(`Unhandled command type: ${(command as { type: string }).type}`);
  }
}
