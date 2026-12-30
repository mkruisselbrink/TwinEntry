// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure state-delta synthesis and offline command-replay helpers for `LedgerSessionStore`.
 */

import {
  applyLedgerCommand,
  eqRational,
  generateEntityUuid,
  isResolvedLedgerCommand,
  isStandardRootAccountId,
  normalizeLedgerCommand,
  serializeWithRationals,
  type Account,
  type LedgerCommand,
  type LedgerState,
  type ResolvedAtomicCommand,
  type ResolvedLedgerCommand,
  type TransactionTemplate,
} from '@twinentry/core';
import type { FailedReplayCommand, ReplayCommandsResult } from './session-types.js';

function areTemplatesEqual(a: TransactionTemplate | undefined, b: TransactionTemplate): boolean {
  if (a === b) return true;
  if (!a) return false;
  if (
    a.id !== b.id ||
    a.uuid !== b.uuid ||
    a.name !== b.name ||
    a.defaultAccountId !== b.defaultAccountId ||
    a.commodity !== b.commodity ||
    a.memo !== b.memo ||
    a.splits.length !== b.splits.length
  ) {
    return false;
  }
  for (let i = 0; i < a.splits.length; i++) {
    const sa = a.splits[i]!;
    const sb = b.splits[i]!;
    if (
      sa.accountId !== sb.accountId ||
      sa.payeeId !== sb.payeeId ||
      sa.memo !== sb.memo ||
      sa.action !== sb.action ||
      !eqRational(sa.value, sb.value) ||
      !eqRational(sa.shares, sb.shares) ||
      sa.tagIds.length !== sb.tagIds.length ||
      sa.tagIds.some((t, idx) => t !== sb.tagIds[idx])
    ) {
      return false;
    }
  }
  return true;
}

function sortAccountsParentFirst(accounts: readonly Account[]): Account[] {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const depthOf = (acct: Account): number => {
    let depth = 0;
    let cur: Account | undefined = acct;
    const seen = new Set<string>();
    while (cur?.parentId && byId.has(cur.parentId) && !seen.has(cur.id)) {
      seen.add(cur.id);
      depth++;
      cur = byId.get(cur.parentId);
    }
    return depth;
  };
  return [...accounts].sort((a, b) => depthOf(a) - depthOf(b));
}

/**
 * Computes a deterministic compensating `ResolvedLedgerCommand` transforming `fromState`
 * into `toState` when `undo()` crosses an earlier `markSynced` boundary.
 */
export function computeStateDeltaCommand(
  fromState: LedgerState,
  toState: LedgerState,
): ResolvedLedgerCommand | null {
  if (fromState === toState) return null;
  const actions: ResolvedAtomicCommand[] = [];

  for (const [id, ccy] of Object.entries(toState.currencies)) {
    if (fromState.currencies[id] !== ccy) {
      actions.push({ type: 'upsert-currency', currency: ccy });
    }
  }
  for (const [id, sec] of Object.entries(toState.securities)) {
    if (fromState.securities[id] !== sec) {
      actions.push({
        type: 'upsert-security',
        security: sec,
        isInsert: !fromState.securities[id],
      });
    }
  }
  for (const [id, inst] of Object.entries(toState.institutions)) {
    if (fromState.institutions[id] !== inst) {
      actions.push({
        type: 'upsert-institution',
        institution: inst,
        isInsert: !fromState.institutions[id],
      });
    }
  }
  const changedAccounts = Object.values(toState.accounts).filter(
    (acct) => !isStandardRootAccountId(acct.id) && fromState.accounts[acct.id] !== acct,
  );
  for (const acct of sortAccountsParentFirst(changedAccounts)) {
    actions.push({
      type: 'upsert-account',
      account: acct,
      isInsert: !fromState.accounts[acct.id],
    });
  }
  for (const [id, payee] of Object.entries(toState.payees)) {
    if (fromState.payees[id] !== payee) {
      actions.push({
        type: 'upsert-payee',
        payee,
        isInsert: !fromState.payees[id],
      });
    }
  }
  for (const [id, tag] of Object.entries(toState.tags)) {
    if (fromState.tags[id] !== tag) {
      actions.push({
        type: 'upsert-tag',
        tag,
        isInsert: !fromState.tags[id],
      });
    }
  }

  // Prices diff
  if (fromState.prices !== toState.prices) {
    const toKeyMap = new Map(
      toState.prices.map((p) => [`${p.fromId}\u0000${p.toId}\u0000${p.date}`, p]),
    );
    for (const oldP of fromState.prices) {
      const k = `${oldP.fromId}\u0000${oldP.toId}\u0000${oldP.date}`;
      if (!toKeyMap.has(k)) {
        actions.push({
          type: 'delete-price',
          fromId: oldP.fromId,
          toId: oldP.toId,
          date: oldP.date,
        });
      }
    }
    const changedPrices = toState.prices.filter((p) => {
      const match = fromState.prices.find(
        (fp) => fp.fromId === p.fromId && fp.toId === p.toId && fp.date === p.date,
      );
      return match !== p;
    });
    if (changedPrices.length > 0) {
      actions.push({ type: 'import-prices', prices: changedPrices });
    }
  }

  // Delete removed schedules, transactions, & templates BEFORE deleting accounts they referenced
  for (const id of Object.keys(fromState.schedules)) {
    if (!toState.schedules[id]) {
      actions.push({ type: 'delete-schedule', scheduleId: id });
    }
  }
  for (const id of Object.keys(fromState.transactions)) {
    if (!toState.transactions[id]) {
      actions.push({ type: 'delete-transaction', transactionId: id });
    }
  }
  for (const id of Object.keys(fromState.transactionTemplates ?? {})) {
    if (!toState.transactionTemplates?.[id]) {
      actions.push({ type: 'delete-transaction-template', templateId: id });
    }
  }

  // Upsert added/modified transactions, schedules, templates, reports, budgets
  for (const [id, tx] of Object.entries(toState.transactions)) {
    if (fromState.transactions[id] !== tx) {
      actions.push({
        type: 'upsert-transaction',
        transaction: tx,
        isInsert: !fromState.transactions[id],
      });
    }
  }
  for (const [id, sch] of Object.entries(toState.schedules)) {
    if (fromState.schedules[id] !== sch) {
      actions.push({
        type: 'upsert-schedule',
        schedule: sch,
        isInsert: !fromState.schedules[id],
      });
    }
  }
  for (const [id, tmpl] of Object.entries(toState.transactionTemplates ?? {})) {
    if (!areTemplatesEqual(fromState.transactionTemplates?.[id], tmpl)) {
      actions.push({
        type: 'upsert-transaction-template',
        template: tmpl,
        isInsert: !fromState.transactionTemplates?.[id],
      });
    }
  }
  for (const [id, rep] of Object.entries(toState.reports)) {
    if (fromState.reports[id] !== rep) {
      actions.push({
        type: 'upsert-report',
        report: rep,
        isInsert: !fromState.reports[id],
      });
    }
  }
  for (const [id, bud] of Object.entries(toState.budgets ?? {})) {
    if (fromState.budgets?.[id] !== bud) {
      actions.push({
        type: 'upsert-budget',
        budget: bud,
        isInsert: !fromState.budgets?.[id],
      });
    }
  }

  // Delete removed budgets, reports, tags, payees, accounts (children before parents), institutions
  for (const id of Object.keys(fromState.budgets ?? {})) {
    if (!toState.budgets?.[id]) {
      actions.push({ type: 'delete-budget', budgetId: id });
    }
  }
  for (const id of Object.keys(fromState.reports)) {
    if (!toState.reports[id]) {
      actions.push({ type: 'delete-report', reportId: id });
    }
  }
  for (const id of Object.keys(fromState.tags)) {
    if (!toState.tags[id]) {
      actions.push({ type: 'delete-tag', tagId: id });
    }
  }
  for (const id of Object.keys(fromState.payees)) {
    if (!toState.payees[id]) {
      actions.push({ type: 'delete-payee', payeeId: id });
    }
  }
  const removedAccounts = Object.values(fromState.accounts).filter(
    (acct) => !isStandardRootAccountId(acct.id) && !toState.accounts[acct.id],
  );
  // Delete dependents before targets via post-order DFS over { parentId, brokerageAccountId,
  // loan.interestCategoryId } so children and referencing accounts (investment/loan) always
  // delete before their parent, brokerage, or interest-category accounts regardless of depth.
  const removedById = new Map(removedAccounts.map((a) => [a.id, a]));
  const dependents = new Map<string, string[]>();
  for (const acct of removedAccounts) {
    const refs = [acct.parentId, acct.brokerageAccountId, acct.loan?.interestCategoryId];
    for (const ref of refs) {
      if (!ref || ref === acct.id || !removedById.has(ref)) continue;
      let list = dependents.get(ref);
      if (!list) {
        list = [];
        dependents.set(ref, list);
      }
      list.push(acct.id);
    }
  }
  const visited = new Set<string>();
  const orderedRemovals: typeof removedAccounts = [];
  const visitRemoval = (id: string): void => {
    if (visited.has(id)) return;
    visited.add(id);
    for (const depId of dependents.get(id) ?? []) {
      visitRemoval(depId);
    }
    const acct = removedById.get(id);
    if (acct) orderedRemovals.push(acct);
  };
  for (const acct of sortAccountsParentFirst(removedAccounts).reverse()) {
    visitRemoval(acct.id);
  }
  for (const acct of orderedRemovals) {
    actions.push({ type: 'delete-account', accountId: acct.id });
  }
  for (const id of Object.keys(fromState.securities)) {
    if (!toState.securities[id]) {
      actions.push({ type: 'delete-security', securityId: id });
    }
  }
  for (const id of Object.keys(fromState.institutions)) {
    if (!toState.institutions[id]) {
      actions.push({ type: 'delete-institution', institutionId: id });
    }
  }

  if (actions.length === 0) return null;
  return {
    __resolved: true,
    commandId: generateEntityUuid(),
    actions,
  };
}

/**
 * Replays `commands` sequentially onto `baseState`, collecting any commands that fail
 * validation against the target state rather than aborting the entire merge.
 */
export function replayLedgerCommands(
  baseState: LedgerState,
  commands: readonly LedgerCommand[],
): ReplayCommandsResult {
  let state = baseState;
  let appliedCount = 0;
  const failedCommands: FailedReplayCommand[] = [];

  for (const rawCmd of commands) {
    const resolved = isResolvedLedgerCommand(rawCmd)
      ? rawCmd
      : normalizeLedgerCommand(state, rawCmd);
    try {
      state = applyLedgerCommand(state, resolved);
      appliedCount++;
    } catch (err) {
      failedCommands.push({
        command: resolved,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return { state, appliedCount, failedCommands };
}

const SERIALIZED_COMMAND_CACHE = new WeakMap<ResolvedLedgerCommand, string>();

/**
 * Serializes `commands` into a JSON array string while caching each immutable
 * `ResolvedLedgerCommand`'s serialized representation by identity so repeated edits
 * after a large batch import do not re-serialize earlier commands on every click.
 */
export function serializePendingLedgerCommands(commands: readonly ResolvedLedgerCommand[]): string {
  if (commands.length === 0) return '[]';
  const parts = new Array<string>(commands.length);
  for (let i = 0; i < commands.length; i++) {
    const cmd = commands[i];
    let encoded = SERIALIZED_COMMAND_CACHE.get(cmd);
    if (encoded === undefined) {
      encoded = serializeWithRationals(cmd);
      SERIALIZED_COMMAND_CACHE.set(cmd, encoded);
    }
    parts[i] = encoded;
  }
  return `[${parts.join(',')}]`;
}
