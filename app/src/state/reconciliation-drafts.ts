// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Per-account in-progress statement reconciliation session store so switching between
 * open account tabs, 2-pane split ledgers, or other workspace views preserves each
 * account's active statement date, target ending balance, and `Hide reconciled` toggle.
 */

import { eqRational, type IsoDate, type LedgerState, type Rational } from '@twinentry/core';

export interface InProgressReconciliation {
  readonly statementDate: IsoDate;
  readonly endingBalance: Rational;
  readonly hideReconciled: boolean;
}

export type ReconciliationDraftMap = Readonly<Record<string, InProgressReconciliation>>;

export function upsertReconciliationDraft(
  drafts: ReconciliationDraftMap,
  accountId: string,
  draft: InProgressReconciliation,
): ReconciliationDraftMap {
  const prev = drafts[accountId];
  if (
    prev &&
    prev.statementDate === draft.statementDate &&
    eqRational(prev.endingBalance, draft.endingBalance) &&
    prev.hideReconciled === draft.hideReconciled
  ) {
    return drafts;
  }
  return { ...drafts, [accountId]: draft };
}

export function clearReconciliationDraft(
  drafts: ReconciliationDraftMap,
  accountId: string,
): ReconciliationDraftMap {
  if (!(accountId in drafts)) return drafts;
  const next = { ...drafts };
  delete next[accountId];
  return next;
}

/**
 * Prunes in-progress reconciliation drafts whose account was deleted or closed, or whose
 * `lastReconciledDate` has caught up to or passed `draft.statementDate`.
 */
export function pruneStaleReconciliationDrafts(
  drafts: ReconciliationDraftMap,
  state: LedgerState,
): ReconciliationDraftMap {
  const keys = Object.keys(drafts);
  if (keys.length === 0) return drafts;
  let changed = false;
  const kept: Record<string, InProgressReconciliation> = {};
  for (const accountId of keys) {
    const acct = state.accounts[accountId];
    const draft = drafts[accountId]!;
    if (
      !acct ||
      acct.closed ||
      (acct.lastReconciledDate && acct.lastReconciledDate >= draft.statementDate)
    ) {
      changed = true;
      continue;
    }
    kept[accountId] = draft;
  }
  return changed ? kept : drafts;
}

/** In-memory store tracking active in-progress statement reconciliation drafts per account. */
export class ReconciliationDraftStore {
  private map: ReconciliationDraftMap = {};
  private readonly listeners = new Set<() => void>();

  public get snapshot(): ReconciliationDraftMap {
    return this.map;
  }

  public get(accountId: string): InProgressReconciliation | null {
    return this.map[accountId] ?? null;
  }

  public set(accountId: string, draft: InProgressReconciliation): void {
    const next = upsertReconciliationDraft(this.map, accountId, draft);
    if (next !== this.map) {
      this.map = next;
      this.notify();
    }
  }

  public clear(accountId: string): void {
    const next = clearReconciliationDraft(this.map, accountId);
    if (next !== this.map) {
      this.map = next;
      this.notify();
    }
  }

  public clearAll(): void {
    if (Object.keys(this.map).length === 0) return;
    this.map = {};
    this.notify();
  }

  public pruneStale(state: LedgerState): void {
    const next = pruneStaleReconciliationDrafts(this.map, state);
    if (next !== this.map) {
      this.map = next;
      this.notify();
    }
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}
