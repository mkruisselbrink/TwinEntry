// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Payee last-transaction autofill and historical memo suggestion lookups backed by `LedgerIndex`.
 */

import type { IsoDate } from './calendar.js';
import {
  isCategoryAccountType,
  type LedgerState,
  type Split,
  type Transaction,
} from './entities.js';
import { getLedgerIndex } from './index-cache.js';
import { ONE_RATIONAL, divRational, type Rational } from './rational.js';
import { KVP_VOIDED, KVP_VOIDED_YES, KVP_VOID_OF } from './voiding.js';

export interface PayeeAutofillTemplate {
  readonly payeeId: string;
  readonly defaultCategoryOrAccountId: string;
  readonly lastAmountInCurrentAccount: Rational | null;
  readonly lastMemo: string;
  readonly counterSplits: ReadonlyArray<{
    readonly accountId: string;
    readonly valueRatio: Rational;
    readonly memo: string;
    readonly tagIds: readonly string[];
  }>;
}

export function findPayeeAutofillTemplate(
  state: LedgerState,
  payeeId: string,
  currentAccountId?: string,
): PayeeAutofillTemplate | null {
  const payee = state.payees[payeeId];
  if (!payee) return null;

  const index = getLedgerIndex(state);
  let matchedTx: Transaction | undefined;
  let primarySplit: Split | undefined;

  if (currentAccountId) {
    const accountEntries = index.accountEntries.get(currentAccountId) ?? [];
    for (let i = accountEntries.length - 1; i >= 0; i--) {
      const { transaction, split } = accountEntries[i];
      if (transaction.splits.some((s) => s.payeeId === payeeId)) {
        matchedTx = transaction;
        primarySplit = split;
        break;
      }
    }
  }

  if (!matchedTx) {
    const { sortedTransactions } = index;
    for (let i = sortedTransactions.length - 1; i >= 0; i--) {
      const tx = sortedTransactions[i];
      const withPayee = tx.splits.find((s) => s.payeeId === payeeId);
      if (withPayee) {
        matchedTx = tx;
        // Prefer a non-category (payment) split as primarySplit so sign & suggested category aren't inverted
        primarySplit =
          tx.splits.find((s) => {
            const acct = state.accounts[s.accountId];
            return Boolean(acct && !isCategoryAccountType(acct.type));
          }) ?? withPayee;
        break;
      }
    }
  }

  if (!matchedTx || !primarySplit) {
    return payee.defaultAccountId
      ? {
          payeeId,
          defaultCategoryOrAccountId: payee.defaultAccountId,
          lastAmountInCurrentAccount: null,
          lastMemo: '',
          counterSplits: [],
        }
      : null;
  }

  const others = matchedTx.splits.filter((s) => s.id !== primarySplit!.id);
  const firstCounterId = payee.defaultAccountId ?? others[0]?.accountId ?? '';
  const totalBase = primarySplit.value.num !== 0n ? primarySplit.value : ONE_RATIONAL;

  return {
    payeeId,
    defaultCategoryOrAccountId: firstCounterId,
    lastAmountInCurrentAccount: primarySplit.shares,
    lastMemo: primarySplit.memo || matchedTx.memo || '',
    counterSplits: others.map((o) => ({
      accountId: o.accountId,
      valueRatio: divRational(o.value, totalBase),
      memo: o.memo ?? '',
      tagIds: o.tagIds,
    })),
  };
}

/** Match scope tier for a historical transaction memo suggestion. */
export type MemoSuggestionMatchKind = 'payee-category' | 'payee' | 'category';

/** Context used to rank historical memo suggestions for a transaction or split row. */
export interface MemoSuggestionContext {
  /** Resolved payee ID (when a known payee is selected or matched by name). */
  readonly payeeId?: string;
  /** Counter-account or category ID (single-category entry or split row target). */
  readonly categoryOrAccountId?: string;
  /** Maximum number of distinct suggestions to return (defaults to 12). */
  readonly limit?: number;
}

/** Ranked memo suggestion derived from previous transactions for the same payee/category. */
export interface MemoSuggestion {
  /** Canonical trimmed memo text (using most recent casing). */
  readonly memo: string;
  /** Highest ranking tier matched across history: `'payee-category'`, `'payee'`, or `'category'`. */
  readonly matchKind: MemoSuggestionMatchKind;
  /** Number of matching transactions that used this memo (case-insensitive). */
  readonly count: number;
  /** Most recent `postDate` on which this memo appeared. */
  readonly lastUsedDate: IsoDate;
}

const MATCH_KIND_RANK: Readonly<Record<MemoSuggestionMatchKind, number>> = {
  'payee-category': 3,
  payee: 2,
  category: 1,
};

function isVoidAuditTransaction(tx: Transaction): boolean {
  const kvp = tx.kmyMeta?.kvp;
  return Boolean(kvp && (kvp[KVP_VOIDED] === KVP_VOIDED_YES || kvp[KVP_VOID_OF]));
}

interface MemoSuggestionAccumulator {
  memo: string;
  matchKind: MemoSuggestionMatchKind;
  count: number;
  lastUsedDate: IsoDate;
  lastOrder: number;
}

/**
 * Returns distinct historical memos ranked by match relevance (`payee-category` > `payee` > `category`)
 * and recency (most recent transaction first, frequency tie-break), excluding voided audit rows.
 */
export function suggestTransactionMemos(
  state: LedgerState,
  context: MemoSuggestionContext,
): MemoSuggestion[] {
  const payeeId = context.payeeId?.trim() || '';
  const categoryOrAccountId = context.categoryOrAccountId?.trim() || '';
  if (!payeeId && !categoryOrAccountId) return [];

  const rawLimit =
    typeof context.limit === 'number' && Number.isFinite(context.limit) ? context.limit : 12;
  const limit = Math.max(1, Math.floor(rawLimit));
  const index = getLedgerIndex(state);
  const byNorm = new Map<string, MemoSuggestionAccumulator>();

  const recordTx = (tx: Transaction, order: number): void => {
    if (isVoidAuditTransaction(tx)) return;

    const txHasPayee = Boolean(payeeId && tx.splits.some((s) => s.payeeId === payeeId));
    const catSplits = categoryOrAccountId
      ? tx.splits.filter((s) => s.accountId === categoryOrAccountId)
      : [];
    const txHasCategory = catSplits.length > 0;
    if (!txHasPayee && !txHasCategory) return;

    const perTx = new Map<
      string,
      { readonly memo: string; readonly kind: MemoSuggestionMatchKind }
    >();
    const addCandidate = (raw: string | undefined, kind: MemoSuggestionMatchKind): void => {
      const trimmed = raw?.trim();
      if (!trimmed) return;
      const norm = trimmed.toLowerCase();
      const prev = perTx.get(norm);
      if (!prev || MATCH_KIND_RANK[kind] > MATCH_KIND_RANK[prev.kind]) {
        perTx.set(norm, { memo: trimmed, kind });
      }
    };

    const splitMatchesPayee = (sp: Split): boolean => !sp.payeeId || sp.payeeId === payeeId;

    if (txHasCategory) {
      const catSplitMatchesPayee = txHasPayee && catSplits.some(splitMatchesPayee);
      for (const sp of catSplits) {
        const spKind: MemoSuggestionMatchKind =
          txHasPayee && splitMatchesPayee(sp) ? 'payee-category' : 'category';
        addCandidate(sp.memo, spKind);
      }
      const txMemoKind: MemoSuggestionMatchKind = catSplitMatchesPayee
        ? 'payee-category'
        : txHasPayee
          ? 'payee'
          : 'category';
      addCandidate(tx.memo, txMemoKind);
      if (tx.splits.length <= 2) {
        for (const sp of tx.splits) {
          const spKind: MemoSuggestionMatchKind =
            catSplitMatchesPayee && splitMatchesPayee(sp)
              ? 'payee-category'
              : txHasPayee && splitMatchesPayee(sp)
                ? 'payee'
                : 'category';
          addCandidate(sp.memo, spKind);
        }
      }
    } else {
      addCandidate(tx.memo, 'payee');
      for (const sp of tx.splits) {
        if (sp.payeeId && sp.payeeId !== payeeId) continue;
        addCandidate(sp.memo, 'payee');
      }
    }

    for (const [norm, { memo, kind }] of perTx) {
      const existing = byNorm.get(norm);
      if (!existing) {
        byNorm.set(norm, {
          memo,
          matchKind: kind,
          count: 1,
          lastUsedDate: tx.postDate,
          lastOrder: order,
        });
      } else {
        existing.count += 1;
        if (MATCH_KIND_RANK[kind] > MATCH_KIND_RANK[existing.matchKind]) {
          existing.matchKind = kind;
        }
      }
    }
  };

  if (!payeeId && categoryOrAccountId) {
    const entries = index.accountEntries.get(categoryOrAccountId) ?? [];
    let lastTxId = '';
    for (let i = entries.length - 1; i >= 0; i--) {
      const tx = entries[i].transaction;
      if (tx.id === lastTxId) continue;
      lastTxId = tx.id;
      recordTx(tx, i);
    }
  } else {
    const { sortedTransactions } = index;
    for (let i = sortedTransactions.length - 1; i >= 0; i--) {
      recordTx(sortedTransactions[i], i);
    }
  }

  return Array.from(byNorm.values())
    .sort((a, b) => {
      const rankDiff = MATCH_KIND_RANK[b.matchKind] - MATCH_KIND_RANK[a.matchKind];
      if (rankDiff !== 0) return rankDiff;
      if (b.lastOrder !== a.lastOrder) return b.lastOrder - a.lastOrder;
      return b.count - a.count;
    })
    .slice(0, limit)
    .map(({ memo, matchKind, count, lastUsedDate }) => ({
      memo,
      matchKind,
      count,
      lastUsedDate,
    }));
}
