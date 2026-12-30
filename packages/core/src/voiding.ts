// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Audit-safe transaction voiding and unvoiding (`void-transaction` / `unvoid-transaction`):
 * - Path A (all splits `not-reconciled` or `cleared`): converts the transaction in-place into
 *   a `$0.00` `VOID` audit row storing reversible KVP snapshots, and restores exact values on unvoid.
 * - Path B (any split `reconciled` or `frozen`): leaves the original transaction untouched and
 *   appends a linked reversing transaction (`te-void-of`), deleting it on unvoid if still unreconciled.
 */

import { isValidIsoDate, type IsoDate } from './calendar.js';
import { stripUndefinedProps } from './commands/split-normalization.js';
import type {
  LedgerCommandInput,
  ResolvedAtomicCommand,
  SplitInput,
  TransactionInput,
} from './commands/types.js';
import type { LedgerState, Split, Transaction } from './entities.js';
import { withUpdatedTransactionKvp } from './import-matching.js';
import { isInvestmentTransaction } from './investments-parse.js';
import {
  ZERO_RATIONAL,
  absRational,
  formatRational,
  negRational,
  tryParseRational,
} from './rational.js';

/** Transaction KVP key marking a Path A in-place voided transaction (`'yes'`). */
export const KVP_VOIDED = 'te-voided';

/** Transaction KVP value for `te-voided` when voided in-place. */
export const KVP_VOIDED_YES = 'yes';

/** Transaction KVP key storing the effective void `IsoDate` on voided or reversal transactions. */
export const KVP_VOID_DATE = 'te-void-date';

/** Transaction KVP key storing the pre-void `Transaction.memo` for Path A unvoid. */
export const KVP_VOID_ORIG_MEMO = 'te-void-orig-memo';

/** Transaction KVP key storing serialized original split amounts (`VoidOrigSplitSnapshot[]`). */
export const KVP_VOID_ORIG_SPLITS = 'te-void-orig-splits';

/** Transaction KVP key on a Path B reversing transaction pointing to `origTx.uuid`. */
export const KVP_VOID_OF = 'te-void-of';

/** Exact `Rational` split snapshot stored in `te-void-orig-splits` for Path A unvoid. */
export interface VoidOrigSplitSnapshot {
  readonly id: string;
  readonly value: string;
  readonly shares: string;
  readonly price?: string;
  readonly memo?: string;
}

/** Precomputed lookup tables for fast `RegisterRow` void status projection. */
export interface VoidStatusLookup {
  readonly reversalByOrigUuid: ReadonlyMap<string, Transaction>;
  readonly origByUuid: ReadonlyMap<string, Transaction>;
}

/** Void status projection for a single transaction in a ledger or register. */
export interface TransactionVoidStatus {
  readonly isVoided: boolean;
  readonly isVoidReversal: boolean;
  readonly linkedTransactionId?: string;
}

/** Returns `true` if any split on `tx` has `reconcileState` `'reconciled'` or `'frozen'`. */
export function hasReconciledOrFrozenSplit(tx: Transaction): boolean {
  return tx.splits.some(
    (sp) => sp.reconcileState === 'reconciled' || sp.reconcileState === 'frozen',
  );
}

/** Returns `true` when `tx` is itself a Path B void-reversal transaction (`te-void-of` present). */
export function isVoidReversalTransaction(tx: Transaction): boolean {
  return Boolean(tx.kmyMeta?.kvp?.[KVP_VOID_OF]);
}

/** Finds the active Path B reversing transaction linked to `origTx` (`te-void-of === origTx.uuid`). */
export function findVoidReversalTransaction(
  state: LedgerState,
  origTx: Transaction,
): Transaction | undefined {
  if (!origTx.uuid) return undefined;
  return Object.values(state.transactions).find(
    (t) => t.kmyMeta?.kvp?.[KVP_VOID_OF] === origTx.uuid,
  );
}

/** Finds the original transaction referenced by a Path B void-reversal (`te-void-of`). */
export function findVoidOriginalTransaction(
  state: LedgerState,
  reversalTx: Transaction,
): Transaction | undefined {
  const origUuid = reversalTx.kmyMeta?.kvp?.[KVP_VOID_OF];
  if (!origUuid) return undefined;
  return Object.values(state.transactions).find((t) => t.uuid === origUuid);
}

/**
 * Returns `true` when `tx` is voided (either Path A in-place `te-voided === 'yes'` or
 * Path B with an active linked `te-void-of` reversal). Returns `false` for a void reversal itself.
 */
export function isTransactionVoided(state: LedgerState, tx: Transaction): boolean {
  if (tx.kmyMeta?.kvp?.[KVP_VOIDED] === KVP_VOIDED_YES) return true;
  return Boolean(findVoidReversalTransaction(state, tx));
}

const VOID_LOOKUP_CACHE = new WeakMap<LedgerState, VoidStatusLookup>();

/** Builds and memoizes lookup maps linking original transactions and Path B reversals by UUID. */
export function buildVoidStatusLookup(state: LedgerState): VoidStatusLookup {
  const cached = VOID_LOOKUP_CACHE.get(state);
  if (cached) return cached;

  const reversalByOrigUuid = new Map<string, Transaction>();
  const origByUuid = new Map<string, Transaction>();
  for (const tx of Object.values(state.transactions)) {
    const voidOfUuid = tx.kmyMeta?.kvp?.[KVP_VOID_OF];
    if (voidOfUuid) {
      reversalByOrigUuid.set(voidOfUuid, tx);
    }
  }
  if (reversalByOrigUuid.size > 0) {
    for (const tx of Object.values(state.transactions)) {
      if (tx.uuid && reversalByOrigUuid.has(tx.uuid)) {
        origByUuid.set(tx.uuid, tx);
      }
    }
  }
  const lookup: VoidStatusLookup = { reversalByOrigUuid, origByUuid };
  VOID_LOOKUP_CACHE.set(state, lookup);
  return lookup;
}

/**
 * Incrementally carries a cached `VoidStatusLookup` from `prevState` to `nextState` when a
 * single transaction's split metadata (e.g. `reconcileState`) changes without altering its
 * `uuid` or `te-void-of` link.
 */
export function tryPatchVoidStatusLookupForSplitReconcile(
  prevState: LedgerState,
  nextState: LedgerState,
  prevTx: Transaction,
  nextTx: Transaction,
): void {
  const prevLookup = VOID_LOOKUP_CACHE.get(prevState);
  if (!prevLookup) return;
  const prevVoidOf = prevTx.kmyMeta?.kvp?.[KVP_VOID_OF];
  const nextVoidOf = nextTx.kmyMeta?.kvp?.[KVP_VOID_OF];
  if (prevTx.uuid !== nextTx.uuid || prevVoidOf !== nextVoidOf) return;

  const affectsReversal = Boolean(
    prevVoidOf && prevLookup.reversalByOrigUuid.get(prevVoidOf) === prevTx,
  );
  const affectsOrig = Boolean(prevTx.uuid && prevLookup.origByUuid.get(prevTx.uuid) === prevTx);
  if (!affectsReversal && !affectsOrig) {
    VOID_LOOKUP_CACHE.set(nextState, prevLookup);
    return;
  }

  const reversalByOrigUuid = affectsReversal
    ? new Map(prevLookup.reversalByOrigUuid)
    : prevLookup.reversalByOrigUuid;
  if (affectsReversal && prevVoidOf) {
    (reversalByOrigUuid as Map<string, Transaction>).set(prevVoidOf, nextTx);
  }
  const origByUuid = affectsOrig ? new Map(prevLookup.origByUuid) : prevLookup.origByUuid;
  if (affectsOrig && prevTx.uuid) {
    (origByUuid as Map<string, Transaction>).set(prevTx.uuid, nextTx);
  }
  VOID_LOOKUP_CACHE.set(nextState, { reversalByOrigUuid, origByUuid });
}

/** Resolves `TransactionVoidStatus` for `tx` using a precomputed `VoidStatusLookup`. */
export function resolveVoidStatusFromLookup(
  tx: Transaction,
  lookup: VoidStatusLookup,
): TransactionVoidStatus {
  const isPathAVoided = tx.kmyMeta?.kvp?.[KVP_VOIDED] === KVP_VOIDED_YES;
  const linkedReversal = tx.uuid ? lookup.reversalByOrigUuid.get(tx.uuid) : undefined;
  const voidOfUuid = tx.kmyMeta?.kvp?.[KVP_VOID_OF];
  const linkedOriginal = voidOfUuid ? lookup.origByUuid.get(voidOfUuid) : undefined;
  return {
    isVoided: isPathAVoided || Boolean(linkedReversal),
    isVoidReversal: Boolean(voidOfUuid),
    linkedTransactionId: linkedReversal?.id ?? linkedOriginal?.id,
  };
}

function parseVoidOrigSplits(raw: string | undefined): VoidOrigSplitSnapshot[] | null {
  if (!raw?.trim()) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed)) return null;
  const out: VoidOrigSplitSnapshot[] = [];
  for (const item of parsed) {
    if (!item || typeof item !== 'object') return null;
    const o = item as Record<string, unknown>;
    if (
      typeof o.id !== 'string' ||
      typeof o.value !== 'string' ||
      typeof o.shares !== 'string' ||
      (o.price !== undefined && typeof o.price !== 'string') ||
      (o.memo !== undefined && typeof o.memo !== 'string')
    ) {
      return null;
    }
    out.push(
      stripUndefinedProps<VoidOrigSplitSnapshot>({
        id: o.id,
        value: o.value,
        shares: o.shares,
        price: typeof o.price === 'string' ? o.price : undefined,
        memo: typeof o.memo === 'string' ? o.memo : undefined,
      }),
    );
  }
  return out;
}

/** Builds the Path A in-place `$0.00` void update for an unreconciled/cleared transaction. */
export function buildInPlaceVoidTransaction(
  tx: Transaction,
  voidDate?: IsoDate,
  customMemo?: string,
): Transaction {
  const effectiveVoidDate = voidDate ?? tx.postDate;
  const origMemo = tx.memo ?? '';
  const displayOrigMemo = origMemo || tx.splits.find((sp) => Boolean(sp.memo))?.memo || '';
  const origSplits: VoidOrigSplitSnapshot[] = tx.splits.map((sp) =>
    stripUndefinedProps<VoidOrigSplitSnapshot>({
      id: sp.id,
      value: formatRational(sp.value),
      shares: formatRational(sp.shares),
      price: sp.price ? formatRational(sp.price) : undefined,
      memo: sp.memo,
    }),
  );

  const trimmedCustom = customMemo?.trim();
  const nextMemo = trimmedCustom || (displayOrigMemo ? `VOID — ${displayOrigMemo}` : 'VOID');

  const voidedBase = stripUndefinedProps<Transaction>({
    ...tx,
    memo: nextMemo,
    splits: tx.splits.map((sp) =>
      stripUndefinedProps<Split>({
        ...sp,
        value: ZERO_RATIONAL,
        shares: ZERO_RATIONAL,
        price: undefined,
        memo: undefined,
      }),
    ),
  });

  return withUpdatedTransactionKvp(voidedBase, (kvp) => {
    kvp[KVP_VOIDED] = KVP_VOIDED_YES;
    kvp[KVP_VOID_DATE] = effectiveVoidDate;
    kvp[KVP_VOID_ORIG_MEMO] = origMemo;
    kvp[KVP_VOID_ORIG_SPLITS] = JSON.stringify(origSplits);
  });
}

/** Restores exact split amounts, original memo, and cleans `te-void*` KVPs on a Path A voided tx. */
export function buildInPlaceUnvoidTransaction(tx: Transaction): Transaction {
  const kvp = tx.kmyMeta?.kvp;
  if (kvp?.[KVP_VOIDED] !== KVP_VOIDED_YES) {
    throw new Error(`Transaction ${tx.id} is not voided in-place.`);
  }
  if (hasReconciledOrFrozenSplit(tx)) {
    throw new Error('Cannot unvoid: this voided transaction has reconciled or frozen splits.');
  }
  const snapshots = parseVoidOrigSplits(kvp[KVP_VOID_ORIG_SPLITS]);
  if (!snapshots) {
    throw new Error(`Transaction ${tx.id} is missing valid void split history.`);
  }
  const bySplitId = new Map<string, VoidOrigSplitSnapshot>(snapshots.map((s) => [s.id, s]));

  const restoredSplits = tx.splits.map((sp) => {
    const snap = bySplitId.get(sp.id);
    if (!snap) {
      throw new Error(`Split ${sp.id} on ${tx.id} is missing from void split history.`);
    }
    const value = tryParseRational(snap.value);
    const shares = tryParseRational(snap.shares);
    const price = snap.price !== undefined ? tryParseRational(snap.price) : undefined;
    if (!value || !shares || (snap.price !== undefined && !price)) {
      throw new Error(`Invalid rational snapshot for split ${sp.id} on ${tx.id}.`);
    }
    return stripUndefinedProps<Split>({
      ...sp,
      value,
      shares,
      price: price ?? undefined,
      memo: snap.memo,
    });
  });

  const origMemo = kvp[KVP_VOID_ORIG_MEMO];
  const restoredBase = stripUndefinedProps<Transaction>({
    ...tx,
    memo: origMemo && origMemo.length > 0 ? origMemo : undefined,
    splits: restoredSplits,
  });

  return withUpdatedTransactionKvp(
    restoredBase,
    (nextKvp) => {
      delete nextKvp[KVP_VOIDED];
      delete nextKvp[KVP_VOID_DATE];
      delete nextKvp[KVP_VOID_ORIG_MEMO];
      delete nextKvp[KVP_VOID_ORIG_SPLITS];
    },
    { forExistingUpsert: true },
  );
}

/** Builds a linked Path B reversing transaction input for a reconciled or frozen transaction. */
export function buildVoidReversalTransactionInput(
  tx: Transaction,
  voidDate?: IsoDate,
  customMemo?: string,
): TransactionInput {
  const effectiveVoidDate = voidDate ?? tx.postDate;
  const checkNum = tx.splits.map((sp) => sp.number?.trim()).find(Boolean) ?? '';
  const fallbackLabel = tx.memo || tx.splits.find((sp) => Boolean(sp.memo))?.memo || tx.postDate;
  const trimmedCustom = customMemo?.trim();
  const reversalMemo =
    trimmedCustom || (checkNum ? `Void of Check #${checkNum}` : `Void of ${fallbackLabel}`);

  const reversalSplits: SplitInput[] = tx.splits.map((sp) =>
    stripUndefinedProps<SplitInput>({
      accountId: sp.accountId,
      payeeId: sp.payeeId,
      tagIds: [...sp.tagIds],
      reconcileState: 'not-reconciled',
      reconcileDate: undefined,
      value: negRational(sp.value),
      shares: negRational(sp.shares),
      price: sp.price ? absRational(sp.price) : undefined,
      memo: undefined,
      number: sp.number,
      action: sp.action,
      bankId: undefined,
    }),
  );

  return stripUndefinedProps<TransactionInput>({
    postDate: effectiveVoidDate,
    entryDate: effectiveVoidDate,
    commodity: tx.commodity,
    memo: reversalMemo,
    bankId: undefined,
    splits: reversalSplits,
    kmyMeta: {
      kvp: {
        [KVP_VOID_OF]: tx.uuid,
        [KVP_VOID_DATE]: effectiveVoidDate,
      },
    },
  });
}

/** Normalizes `void-transaction` and `unvoid-transaction` into deterministic atomic commands. */
export function normalizeVoidCommand(
  cmd: Extract<LedgerCommandInput, { readonly type: 'void-transaction' | 'unvoid-transaction' }>,
  ctx: {
    readonly getState: () => LedgerState;
    readonly pushAndApply: (action: ResolvedAtomicCommand) => void;
    readonly normalizeSubCommand: (sub: LedgerCommandInput) => void;
  },
): void {
  const state = ctx.getState();
  const tx = state.transactions[cmd.transactionId];
  if (!tx) {
    throw new Error(`Transaction ${cmd.transactionId} does not exist.`);
  }

  if (cmd.type === 'void-transaction') {
    if (cmd.voidDate !== undefined && !isValidIsoDate(cmd.voidDate)) {
      throw new Error(`Invalid void date "${cmd.voidDate}".`);
    }
    if (isVoidReversalTransaction(tx)) {
      throw new Error('Cannot void a void-reversal transaction.');
    }
    if (isTransactionVoided(state, tx)) {
      throw new Error(`Transaction ${cmd.transactionId} is already voided.`);
    }
    if (isInvestmentTransaction(state, tx)) {
      throw new Error('Cannot void an investment transaction.');
    }

    if (hasReconciledOrFrozenSplit(tx)) {
      const reversalInput = buildVoidReversalTransactionInput(tx, cmd.voidDate, cmd.memo);
      ctx.normalizeSubCommand({ type: 'upsert-transaction', transaction: reversalInput });
      return;
    }

    const updated = buildInPlaceVoidTransaction(tx, cmd.voidDate, cmd.memo);
    ctx.pushAndApply({ type: 'upsert-transaction', transaction: updated, isInsert: false });
    return;
  }

  // unvoid-transaction
  if (isVoidReversalTransaction(tx)) {
    if (hasReconciledOrFrozenSplit(tx)) {
      throw new Error(
        'Cannot unvoid: the void-reversal transaction has reconciled or frozen splits.',
      );
    }
    ctx.pushAndApply({ type: 'delete-transaction', transactionId: tx.id });
    return;
  }

  if (tx.kmyMeta?.kvp?.[KVP_VOIDED] === KVP_VOIDED_YES) {
    if (hasReconciledOrFrozenSplit(tx)) {
      throw new Error('Cannot unvoid: this voided transaction has reconciled or frozen splits.');
    }
    const restored = buildInPlaceUnvoidTransaction(tx);
    ctx.pushAndApply({ type: 'upsert-transaction', transaction: restored, isInsert: false });
    return;
  }

  const linkedReversal = findVoidReversalTransaction(state, tx);
  if (!linkedReversal) {
    throw new Error(`Transaction ${cmd.transactionId} is not voided.`);
  }
  if (hasReconciledOrFrozenSplit(linkedReversal)) {
    throw new Error(
      'Cannot unvoid: the void-reversal transaction has reconciled or frozen splits.',
    );
  }
  ctx.pushAndApply({ type: 'delete-transaction', transactionId: linkedReversal.id });
}
