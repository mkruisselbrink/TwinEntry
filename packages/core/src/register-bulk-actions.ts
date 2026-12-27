// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure bulk register edit command builders and guard summaries (`summarizeBulkSelection`,
 * `buildBulkSetCategoryCommand`, `buildBulkSetPayeeCommand`, `buildBulkTagCommand`,
 * `buildBulkSetReconcileStateCommand`, `buildBulkDeleteTransactionsCommand`) for `<te-ledger-bulk-bar>`.
 */

import { stripUndefinedProps } from './commands/split-normalization.js';
import type { LedgerCommandInput } from './commands/types.js';
import {
  isCategoryAccountType,
  isStandardRootAccountId,
  type LedgerState,
  type Split,
  type Transaction,
} from './entities.js';
import {
  canManualMatchTransactions,
  convertCounterSplitAmount,
  isSplitMatchedImport,
  isTransactionImportPending,
} from './import-matching.js';
import { isInvestmentTransaction } from './investments-parse.js';

/** Composite `(transactionId, splitId)` target parsed from register selection keys. */
export interface BulkSelectionTarget {
  readonly transactionId: string;
  readonly splitId: string;
}

/** Tag mutation requested by bulk editing. */
export interface BulkTagOperation {
  readonly mode: 'add' | 'remove';
  readonly tagId: string;
}

/** Outcome of building a bulk register edit command with guard diagnostics. */
export interface BulkCommandBuildResult {
  readonly command: LedgerCommandInput | null;
  readonly affectedCount: number;
  readonly skippedMultiSplitCount: number;
  readonly skippedInvestmentCount: number;
  readonly skippedLockedCount: number;
  readonly hasFrozen: boolean;
  readonly hasReconciled: boolean;
  readonly blockedReason?: string;
}

/** Summary of capabilities and guards for the current register selection. */
export interface BulkSelectionSummary {
  readonly selectedCount: number;
  readonly distinctTransactionIds: readonly string[];
  readonly hasFrozen: boolean;
  readonly hasReconciled: boolean;
  readonly importPendingCount: number;
  readonly matchedImportCount: number;
  readonly canMatch: boolean;
  readonly canUnmatch: boolean;
}

/** Parses a composite `${transactionId}:${splitId}` key into a `BulkSelectionTarget`. */
export function parseBulkRowKey(key: string): BulkSelectionTarget | null {
  const sep = key.indexOf(':');
  return sep > 0 && sep < key.length - 1
    ? { transactionId: key.slice(0, sep), splitId: key.slice(sep + 1) }
    : null;
}

/** Summarizes guard flags, import flags, and match/unmatch eligibility for selected register rows. */
export function summarizeBulkSelection(
  state: LedgerState,
  accountId: string,
  targets: readonly BulkSelectionTarget[],
): BulkSelectionSummary {
  const distinctTxIds: string[] = [];
  const seenTx = new Set<string>();
  const seenMatchedSplits = new Set<string>();
  let hasFrozen = false;
  let hasReconciled = false;
  let importPendingCount = 0;
  let matchedImportCount = 0;

  for (const t of targets) {
    const tx = state.transactions[t.transactionId];
    if (!tx) continue;
    const sp = tx.splits.find((s) => s.id === t.splitId);
    if (sp?.reconcileState === 'frozen' || tx.splits.some((s) => s.reconcileState === 'frozen')) {
      hasFrozen = true;
    }
    if (
      sp?.reconcileState === 'reconciled' ||
      tx.splits.some((s) => s.reconcileState === 'reconciled')
    ) {
      hasReconciled = true;
    }
    if (sp && !seenMatchedSplits.has(`${tx.id}:${sp.id}`)) {
      seenMatchedSplits.add(`${tx.id}:${sp.id}`);
      if (isSplitMatchedImport(tx, sp.accountId, sp.id)) {
        matchedImportCount++;
      }
    }
    if (!seenTx.has(tx.id)) {
      seenTx.add(tx.id);
      distinctTxIds.push(tx.id);
      if (isTransactionImportPending(tx)) importPendingCount++;
    }
  }
  return {
    selectedCount: targets.length,
    distinctTransactionIds: distinctTxIds,
    hasFrozen,
    hasReconciled,
    importPendingCount,
    matchedImportCount,
    canMatch:
      distinctTxIds.length === 2 &&
      canManualMatchTransactions(state, accountId, distinctTxIds).eligible,
    canUnmatch: matchedImportCount > 0,
  };
}

function bulkResult(
  commands: readonly LedgerCommandInput[],
  label: string,
  extra: Partial<Omit<BulkCommandBuildResult, 'command'>> = {},
): BulkCommandBuildResult {
  return {
    command:
      commands.length === 0
        ? null
        : commands.length === 1
          ? commands[0]
          : { type: 'batch', label, commands },
    affectedCount: extra.affectedCount ?? commands.length,
    skippedMultiSplitCount: extra.skippedMultiSplitCount ?? 0,
    skippedInvestmentCount: extra.skippedInvestmentCount ?? 0,
    skippedLockedCount: extra.skippedLockedCount ?? 0,
    hasFrozen: extra.hasFrozen ?? false,
    hasReconciled: extra.hasReconciled ?? false,
    ...(extra.blockedReason ? { blockedReason: extra.blockedReason } : {}),
  };
}

/** Builds an atomic `batch` updating counter-split category on 2-split transactions (skipping multi-splits). */
export function buildBulkSetCategoryCommand(
  state: LedgerState,
  targets: readonly BulkSelectionTarget[],
  categoryId: string,
): BulkCommandBuildResult {
  const categoryAcct = state.accounts[categoryId];
  if (
    !categoryAcct ||
    categoryAcct.closed ||
    isStandardRootAccountId(categoryId) ||
    categoryAcct.type === 'investment' ||
    categoryAcct.type === 'stock'
  ) {
    return bulkResult([], '', { blockedReason: 'Select an open category or transfer account.' });
  }
  const uniqueTxs: Array<{ readonly tx: Transaction; readonly splitId: string }> = [];
  const seen = new Set<string>();
  let hasFrozen = false;
  let hasReconciled = false;
  for (const t of targets) {
    if (seen.has(t.transactionId)) continue;
    seen.add(t.transactionId);
    const tx = state.transactions[t.transactionId];
    if (!tx) continue;
    if (tx.splits.some((s) => s.reconcileState === 'frozen')) hasFrozen = true;
    if (tx.splits.some((s) => s.reconcileState === 'reconciled')) hasReconciled = true;
    uniqueTxs.push({ tx, splitId: t.splitId });
  }
  if (hasFrozen) {
    return bulkResult([], '', {
      hasFrozen: true,
      hasReconciled,
      blockedReason: 'Frozen (F) transactions cannot be recategorized.',
    });
  }

  let skippedMultiSplitCount = 0;
  let skippedInvestmentCount = 0;
  const commands: LedgerCommandInput[] = [];
  for (const { tx, splitId } of uniqueTxs) {
    if (isInvestmentTransaction(state, tx)) {
      skippedInvestmentCount++;
      continue;
    }
    if (tx.splits.length !== 2) {
      skippedMultiSplitCount++;
      continue;
    }
    const selSplit = tx.splits.find((s) => s.id === splitId) ?? tx.splits[0];
    const counterSplit = tx.splits.find((s) => s.id !== selSplit.id);
    if (
      !counterSplit ||
      counterSplit.accountId === categoryId ||
      selSplit.accountId === categoryId
    ) {
      continue;
    }
    const conv = convertCounterSplitAmount(
      state,
      tx.commodity,
      categoryAcct,
      counterSplit.value,
      tx.postDate,
    );
    if (!conv.ok) {
      return bulkResult([], '', {
        skippedMultiSplitCount,
        skippedInvestmentCount,
        hasReconciled,
        blockedReason: `Missing exchange rate from ${tx.commodity} to ${categoryAcct.currencyId} on ${tx.postDate}.`,
      });
    }
    const nextAction = !isCategoryAccountType(categoryAcct.type)
      ? 'transfer'
      : counterSplit.action === 'transfer'
        ? undefined
        : counterSplit.action;
    commands.push({
      type: 'upsert-transaction',
      transaction: {
        ...tx,
        splits: tx.splits.map((s) =>
          s.id !== counterSplit.id
            ? s
            : stripUndefinedProps<Split>({
                ...s,
                accountId: categoryId,
                shares: conv.shares,
                price: conv.price,
                action: nextAction,
              }),
        ),
      },
    });
  }
  const blockedReason =
    commands.length === 0 && (skippedInvestmentCount > 0 || skippedMultiSplitCount > 0)
      ? skippedInvestmentCount > 0
        ? 'Investment and multi-split transactions cannot be recategorized in bulk.'
        : 'Multi-split transactions cannot be recategorized in bulk.'
      : undefined;
  return bulkResult(commands, `Set category on ${commands.length} transaction(s)`, {
    skippedMultiSplitCount,
    skippedInvestmentCount,
    hasReconciled,
    blockedReason,
  });
}

/** Builds an atomic `batch` updating `payeeId` on selected `(transactionId, splitId)` splits. */
export function buildBulkSetPayeeCommand(
  state: LedgerState,
  targets: readonly BulkSelectionTarget[],
  payeeId: string | undefined,
): BulkCommandBuildResult {
  const id = payeeId?.trim() || undefined;
  if (id && !state.payees[id]) {
    return bulkResult([], '', { blockedReason: 'Selected payee does not exist.' });
  }
  return buildBulkSplitPatch(state, targets, 'Set payee on selection', (sp) =>
    sp.payeeId === id ? sp : stripUndefinedProps<Split>({ ...sp, payeeId: id }),
  );
}

/** Builds an atomic `batch` adding or removing `tagId` on selected `(transactionId, splitId)` splits. */
export function buildBulkTagCommand(
  state: LedgerState,
  targets: readonly BulkSelectionTarget[],
  op: BulkTagOperation,
): BulkCommandBuildResult {
  if (op.mode === 'add' && !state.tags[op.tagId]) {
    return bulkResult([], '', { blockedReason: 'Selected tag does not exist.' });
  }
  return buildBulkSplitPatch(
    state,
    targets,
    op.mode === 'add' ? 'Add tag to selection' : 'Remove tag from selection',
    (sp) => {
      const has = sp.tagIds.includes(op.tagId);
      if (op.mode === 'add') return has ? sp : { ...sp, tagIds: [...sp.tagIds, op.tagId] };
      return has ? { ...sp, tagIds: sp.tagIds.filter((id) => id !== op.tagId) } : sp;
    },
  );
}

function buildBulkSplitPatch(
  state: LedgerState,
  targets: readonly BulkSelectionTarget[],
  label: string,
  patchSplit: (sp: Split) => Split,
): BulkCommandBuildResult {
  const splitIdsByTx = new Map<string, Set<string>>();
  let hasFrozen = false;
  let hasReconciled = false;
  for (const t of targets) {
    const sp = state.transactions[t.transactionId]?.splits.find((s) => s.id === t.splitId);
    if (!sp) continue;
    if (sp.reconcileState === 'frozen') hasFrozen = true;
    if (sp.reconcileState === 'reconciled') hasReconciled = true;
    const set = splitIdsByTx.get(t.transactionId) ?? new Set<string>();
    set.add(sp.id);
    splitIdsByTx.set(t.transactionId, set);
  }
  if (hasFrozen) {
    return bulkResult([], '', {
      hasFrozen: true,
      hasReconciled,
      blockedReason: 'Frozen (F) splits cannot be modified.',
    });
  }
  const commands: LedgerCommandInput[] = [];
  let affectedCount = 0;
  for (const [txId, splitIds] of splitIdsByTx) {
    const tx = state.transactions[txId];
    if (!tx) continue;
    let changed = false;
    const nextSplits = tx.splits.map((sp) => {
      if (!splitIds.has(sp.id)) return sp;
      const updated = patchSplit(sp);
      if (updated !== sp) {
        changed = true;
        affectedCount++;
      }
      return updated;
    });
    if (changed) {
      commands.push({ type: 'upsert-transaction', transaction: { ...tx, splits: nextSplits } });
    }
  }
  return bulkResult(commands, label, { affectedCount, hasReconciled });
}

/** Builds an atomic `batch` toggling `not-reconciled` / `cleared` while skipping `reconciled` / `frozen` splits. */
export function buildBulkSetReconcileStateCommand(
  state: LedgerState,
  targets: readonly BulkSelectionTarget[],
  reconcileState: 'not-reconciled' | 'cleared',
): BulkCommandBuildResult {
  const seen = new Set<string>();
  const commands: LedgerCommandInput[] = [];
  let skippedLockedCount = 0;
  let hasFrozen = false;
  let hasReconciled = false;
  for (const t of targets) {
    const key = `${t.transactionId}:${t.splitId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const sp = state.transactions[t.transactionId]?.splits.find((s) => s.id === t.splitId);
    if (!sp) continue;
    if (sp.reconcileState === 'frozen' || sp.reconcileState === 'reconciled') {
      if (sp.reconcileState === 'frozen') hasFrozen = true;
      else hasReconciled = true;
      skippedLockedCount++;
      continue;
    }
    if (sp.reconcileState !== reconcileState) {
      commands.push({
        type: 'set-split-reconcile-state',
        transactionId: t.transactionId,
        splitId: t.splitId,
        reconcileState,
      });
    }
  }
  return bulkResult(
    commands,
    `Set status ${reconcileState === 'cleared' ? 'Cleared' : 'Not reconciled'} on ${commands.length} split(s)`,
    {
      skippedLockedCount,
      hasFrozen,
      hasReconciled,
      blockedReason:
        commands.length === 0 && skippedLockedCount > 0
          ? 'Reconciled (R) and frozen (F) splits cannot have their status changed.'
          : undefined,
    },
  );
}

/** Builds an atomic `batch` deleting distinct selected transactions, blocking `frozen` and flagging `reconciled`. */
export function buildBulkDeleteTransactionsCommand(
  state: LedgerState,
  targets: readonly BulkSelectionTarget[],
): BulkCommandBuildResult {
  const distinctTxIds: string[] = [];
  const seen = new Set<string>();
  let hasFrozen = false;
  let hasReconciled = false;
  for (const t of targets) {
    if (seen.has(t.transactionId)) continue;
    seen.add(t.transactionId);
    const tx = state.transactions[t.transactionId];
    if (!tx) continue;
    if (tx.splits.some((s) => s.reconcileState === 'frozen')) hasFrozen = true;
    if (tx.splits.some((s) => s.reconcileState === 'reconciled')) hasReconciled = true;
    distinctTxIds.push(tx.id);
  }
  if (hasFrozen) {
    return bulkResult([], '', {
      hasFrozen: true,
      hasReconciled,
      blockedReason: 'Transactions with frozen (F) splits cannot be deleted.',
    });
  }
  return bulkResult(
    distinctTxIds.map((transactionId) => ({ type: 'delete-transaction', transactionId })),
    `Delete ${distinctTxIds.length} transaction(s)`,
    { hasReconciled },
  );
}
