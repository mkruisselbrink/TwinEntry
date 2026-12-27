// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure import-review KVP helpers, manual-match / unmatch planners, and bulk register
 * edit command builders (`accept-imported-transactions`, `manual-match-transactions`,
 * `unmatch-transaction`, and `<te-ledger-bulk-bar>` batch helpers).
 */

import { isValidIsoDate, type IsoDate } from './calendar.js';
import { stripUndefinedProps } from './commands/split-normalization.js';
import type {
  LedgerCommandInput,
  ResolvedAtomicCommand,
  TransactionInput,
} from './commands/types.js';
import {
  isCategoryAccountType,
  isStandardRootAccountId,
  type Account,
  type KmyPassthroughMeta,
  type LedgerState,
  type MatchedImportRecord,
  type Split,
  type Transaction,
} from './entities.js';
import { findPayeeByName, formatAccountPath, smallestFractionForCommodity } from './lookup.js';
import { matchPayeeForImportedText } from './payee-matching.js';
import { findExchangeRate } from './prices.js';
import {
  ZERO_RATIONAL,
  absRational,
  divRational,
  eqRational,
  formatRational,
  mulRational,
  negRational,
  quantizeRational,
  tryParseRational,
  type Rational,
} from './rational.js';

/** Transaction KVP key marking imported or newly matched transactions awaiting review. */
export const KVP_IMPORT_REVIEW = 'te-import-review';

/** Transaction KVP value for `te-import-review` when review is pending. */
export const KVP_IMPORT_REVIEW_PENDING = 'pending';

/** Transaction KVP key storing JSON array of `MatchedImportRecord` snapshots. */
export const KVP_MATCHED_IMPORT = 'te-matched-import';

/** Result of validating whether two transactions can be manually matched on an account. */
export type ManualMatchResolution =
  | {
      readonly eligible: true;
      readonly importedTx: Transaction;
      readonly importedSplit: Split;
      readonly targetTx: Transaction;
      readonly targetSplit: Split;
    }
  | { readonly eligible: false; readonly reason: string };

/** Returns `true` when the transaction carries `te-import-review = 'pending'`. */
export function isTransactionImportPending(tx: Transaction): boolean {
  return tx.kmyMeta?.kvp?.[KVP_IMPORT_REVIEW] === KVP_IMPORT_REVIEW_PENDING;
}

/** Returns `true` when the transaction has at least one `te-matched-import` record. */
export function isTransactionMatchedImport(tx: Transaction): boolean {
  return readMatchedImportRecords(tx).length > 0;
}

/** Returns `true` when the specific `(accountId, splitId)` split has a `te-matched-import` record. */
export function isSplitMatchedImport(tx: Transaction, accountId: string, splitId: string): boolean {
  return readMatchedImportRecords(tx).some(
    (r) => r.targetAccountId === accountId && r.matchedSplitId === splitId,
  );
}

/** Serializes `MatchedImportRecord[]` into JSON with exact `"num/denom"` rationals. */
export function serializeMatchedImportRecords(records: readonly MatchedImportRecord[]): string {
  return JSON.stringify(
    records.map((rec) =>
      stripUndefinedProps({ ...rec, version: 1 as const, amount: formatRational(rec.amount) }),
    ),
  );
}

/** Parses `te-matched-import` JSON string into validated `MatchedImportRecord[]`. */
export function parseMatchedImportRecords(raw: string | undefined): MatchedImportRecord[] {
  if (!raw?.trim()) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const out: MatchedImportRecord[] = [];
  for (const item of parsed) {
    if (!item || typeof item !== 'object') continue;
    const o = item as Record<string, unknown>;
    const amt = typeof o.amount === 'string' ? tryParseRational(o.amount) : null;
    if (
      o.version !== 1 ||
      typeof o.targetAccountId !== 'string' ||
      typeof o.matchedSplitId !== 'string' ||
      typeof o.postDate !== 'string' ||
      !isValidIsoDate(o.postDate) ||
      typeof o.bankId !== 'string' ||
      !amt
    ) {
      continue;
    }
    const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
    out.push(
      stripUndefinedProps<MatchedImportRecord>({
        version: 1,
        targetAccountId: o.targetAccountId,
        matchedSplitId: o.matchedSplitId,
        postDate: o.postDate as IsoDate,
        amount: amt,
        rawPayee: str(o.rawPayee) ?? '',
        rawMemo: str(o.rawMemo) ?? '',
        number: str(o.number) ?? '',
        bankId: o.bankId,
        action: str(o.action),
        counterAccountId: str(o.counterAccountId),
        previousTxMemo: str(o.previousTxMemo),
        previousSplitNumber: str(o.previousSplitNumber),
        previousSplitMemo: str(o.previousSplitMemo),
        previousSplitPayeeId: str(o.previousSplitPayeeId),
      }),
    );
  }
  return out;
}

/** Reads `MatchedImportRecord[]` from `tx.kmyMeta.kvp['te-matched-import']`. */
export function readMatchedImportRecords(tx: Transaction): readonly MatchedImportRecord[] {
  return parseMatchedImportRecords(tx.kmyMeta?.kvp?.[KVP_MATCHED_IMPORT]);
}

/** Updates `tx.kmyMeta.kvp` via `mutator`, clearing `kmyMeta.kvp` to `undefined` when empty. */
export function withUpdatedTransactionKvp(
  tx: Transaction,
  mutator: (kvp: Record<string, string>) => void,
  options: { readonly forExistingUpsert?: boolean } = {},
): Transaction {
  const nextKvp: Record<string, string> = { ...(tx.kmyMeta?.kvp ?? {}) };
  mutator(nextKvp);
  const prevMeta = tx.kmyMeta;
  const nextMeta = stripUndefinedProps<KmyPassthroughMeta>({
    rawAttrs: prevMeta?.rawAttrs,
    extraChildren: prevMeta?.extraChildren,
    codecHints: prevMeta?.codecHints,
    kvp: Object.keys(nextKvp).length > 0 ? nextKvp : undefined,
  });
  if (Object.keys(nextMeta).length > 0) return { ...tx, kmyMeta: nextMeta };
  if (options.forExistingUpsert && prevMeta !== undefined) return { ...tx, kmyMeta: {} };
  return stripUndefinedProps<Transaction>({ ...tx, kmyMeta: undefined });
}

/** Strips `te-import-review` from a transaction, or returns `null` if not pending review. */
export function buildAcceptedImportedTransaction(tx: Transaction): Transaction | null {
  if (tx.kmyMeta?.kvp?.[KVP_IMPORT_REVIEW] === undefined) return null;
  return withUpdatedTransactionKvp(
    tx,
    (kvp) => {
      delete kvp[KVP_IMPORT_REVIEW];
    },
    { forExistingUpsert: true },
  );
}

/** Validates whether two transactions can be manually matched on `accountId`. */
export function canManualMatchTransactions(
  state: LedgerState,
  accountId: string,
  transactionIds: readonly string[],
): ManualMatchResolution {
  if (transactionIds.length !== 2 || !transactionIds[0] || !transactionIds[1]) {
    return { eligible: false, reason: 'Manual match requires exactly 2 transactions.' };
  }
  const [idA, idB] = transactionIds;
  if (idA === idB) {
    return { eligible: false, reason: 'Manual match requires 2 distinct transactions.' };
  }
  const txA = state.transactions[idA];
  const txB = state.transactions[idB];
  if (!txA || !txB) {
    return { eligible: false, reason: 'One or both selected transactions do not exist.' };
  }
  const splitsA = txA.splits.filter((s) => s.accountId === accountId);
  const splitsB = txB.splits.filter((s) => s.accountId === accountId);
  if (splitsA.length === 0 || splitsB.length === 0) {
    return { eligible: false, reason: 'Both transactions must belong to the selected account.' };
  }
  const isLocked = (s: Split) => s.reconcileState === 'reconciled' || s.reconcileState === 'frozen';
  if (splitsA.some(isLocked) || splitsB.some(isLocked)) {
    return { eligible: false, reason: 'Cannot match reconciled or frozen transactions.' };
  }
  if (isTransactionMatchedImport(txA) || isTransactionMatchedImport(txB)) {
    return {
      eligible: false,
      reason: 'Cannot match a transaction that is already matched to an imported entry.',
    };
  }
  const [splitA, splitB] = [splitsA[0], splitsB[0]];
  const aBank = Boolean(splitA.bankId || txA.bankId);
  const bBank = Boolean(splitB.bankId || txB.bankId);
  const aImp = aBank || isTransactionImportPending(txA);
  const bImp = bBank || isTransactionImportPending(txB);

  let pair: readonly [Transaction, Split, Transaction, Split];
  if (!aImp && !bImp) {
    return {
      eligible: false,
      reason: 'One selected transaction must be an imported entry (bankId or pending review).',
    };
  } else if (aImp && bImp) {
    if (aBank && !bBank) pair = [txA, splitA, txB, splitB];
    else if (bBank && !aBank) pair = [txB, splitB, txA, splitA];
    else {
      return {
        eligible: false,
        reason: 'Cannot match two imported transactions; select one imported and one manual entry.',
      };
    }
  } else {
    pair = aImp ? [txA, splitA, txB, splitB] : [txB, splitB, txA, splitA];
  }
  const [importedTx, importedSplit, targetTx, targetSplit] = pair;
  if (!eqRational(importedSplit.shares, targetSplit.shares)) {
    return {
      eligible: false,
      reason: 'Cannot match transactions with different amounts on this account.',
    };
  }
  return { eligible: true, importedTx, importedSplit, targetTx, targetSplit };
}

/** Builds the target `Transaction` update and deleted source ID for `manual-match-transactions`. */
export function buildManualMatchTransactionPair(
  state: LedgerState,
  accountId: string,
  transactionIds: readonly [string, string],
): { readonly updatedTargetTx: Transaction; readonly deleteSourceTransactionId: string } {
  const res = canManualMatchTransactions(state, accountId, transactionIds);
  if (!res.eligible) throw new Error(res.reason);
  const { importedTx, importedSplit, targetTx, targetSplit } = res;
  const importedBankId = importedSplit.bankId ?? importedTx.bankId ?? '';
  const importedPayeeId =
    importedSplit.payeeId || importedTx.splits.find((s) => Boolean(s.payeeId))?.payeeId;
  const rawPayee = importedPayeeId ? (state.payees[importedPayeeId]?.name ?? '') : '';
  const counterSplit = importedTx.splits.find((s) => s.id !== importedSplit.id);

  const record: MatchedImportRecord = stripUndefinedProps<MatchedImportRecord>({
    version: 1,
    targetAccountId: accountId,
    matchedSplitId: targetSplit.id,
    postDate: importedTx.postDate,
    amount: importedSplit.shares,
    rawPayee,
    rawMemo: importedSplit.memo ?? importedTx.memo ?? '',
    number: importedSplit.number ?? '',
    bankId: importedBankId,
    action: importedSplit.action,
    counterAccountId: counterSplit?.accountId,
    previousTxMemo: targetTx.memo,
    previousSplitNumber: targetSplit.number,
    previousSplitMemo: targetSplit.memo,
    previousSplitPayeeId: targetSplit.payeeId,
  });

  const nextRecords = [...readMatchedImportRecords(targetTx), record];
  const mergedTarget: Transaction = stripUndefinedProps<Transaction>({
    ...targetTx,
    memo: targetTx.memo || importedTx.memo || importedSplit.memo || undefined,
    bankId: targetTx.bankId || importedTx.bankId || undefined,
    splits: targetTx.splits.map((sp) =>
      sp.id !== targetSplit.id
        ? sp
        : stripUndefinedProps<Split>({
            ...sp,
            reconcileState: 'cleared',
            reconcileDate: undefined,
            bankId: importedBankId || sp.bankId || undefined,
            number: sp.number || importedSplit.number || undefined,
            memo: sp.memo || importedSplit.memo || importedTx.memo || undefined,
            payeeId: sp.payeeId || importedPayeeId || undefined,
          }),
    ),
  });

  return {
    updatedTargetTx: withUpdatedTransactionKvp(mergedTarget, (kvp) => {
      kvp[KVP_MATCHED_IMPORT] = serializeMatchedImportRecords(nextRecords);
      kvp[KVP_IMPORT_REVIEW] = KVP_IMPORT_REVIEW_PENDING;
    }),
    deleteSourceTransactionId: importedTx.id,
  };
}

function isValidCounterAcct(state: LedgerState, id: string | undefined, targetId: string): boolean {
  if (!id || id === targetId || isStandardRootAccountId(id)) return false;
  const acct = state.accounts[id];
  return Boolean(acct && !acct.closed && acct.type !== 'investment' && acct.type !== 'stock');
}

/** Converts a counter split value into target account currency shares and optional FX price. */
export function convertCounterSplitAmount(
  state: LedgerState,
  txCommodity: string,
  counterAcct: Account,
  counterValue: Rational,
  postDate: IsoDate,
):
  | { readonly ok: true; readonly shares: Rational; readonly price?: Rational }
  | { readonly ok: false } {
  if (counterAcct.currencyId === txCommodity || counterValue.num === 0n) {
    return { ok: true, shares: counterValue };
  }
  const rate = findExchangeRate(state, txCommodity, counterAcct.currencyId, postDate);
  if (!rate || rate.num === 0n) return { ok: false };
  const sf = smallestFractionForCommodity(state, counterAcct.currencyId);
  const q = quantizeRational(mulRational(counterValue, rate), sf);
  if (q.num === 0n) return { ok: true, shares: ZERO_RATIONAL };
  return {
    ok: true,
    shares: q,
    price: divRational(absRational(counterValue), absRational(q)),
  };
}

function resolveUnmatchCounterAccount(
  state: LedgerState,
  rec: MatchedImportRecord,
  targetCurrency: string,
): Account {
  const hasRate = (acct: Account) =>
    acct.currencyId === targetCurrency ||
    rec.amount.num === 0n ||
    Boolean(findExchangeRate(state, targetCurrency, acct.currencyId, rec.postDate));

  if (isValidCounterAcct(state, rec.counterAccountId, rec.targetAccountId)) {
    const cand = state.accounts[rec.counterAccountId!];
    if (cand && hasRate(cand)) return cand;
  }

  const desiredType = rec.amount.num < 0n ? 'expense' : 'income';
  const pick = (filter: 'expense' | 'income' | 'any') =>
    Object.values(state.accounts)
      .filter(
        (a) =>
          !isStandardRootAccountId(a.id) &&
          !a.closed &&
          a.id !== rec.targetAccountId &&
          (filter === 'any' ? isCategoryAccountType(a.type) : a.type === filter),
      )
      .sort((a, b) => {
        const diff =
          (a.currencyId === targetCurrency ? 0 : 1) - (b.currencyId === targetCurrency ? 0 : 1);
        return diff !== 0
          ? diff
          : formatAccountPath(state.accounts, a.id).localeCompare(
              formatAccountPath(state.accounts, b.id),
            );
      })
      .find(hasRate);

  const resolved = pick(desiredType) ?? pick('any');
  if (!resolved) {
    throw new Error('No open expense or income category available for unmatched imported entry.');
  }
  return resolved;
}

/** Builds the target `Transaction` restore and split-out imported `TransactionInput` for `unmatch-transaction`. */
export function buildUnmatchTransactionPlan(
  state: LedgerState,
  transactionId: string,
  accountId?: string,
): { readonly updatedTargetTx: Transaction; readonly importedTxInput: TransactionInput } {
  const tx = state.transactions[transactionId];
  if (!tx) throw new Error(`Transaction ${transactionId} does not exist.`);
  const records = readMatchedImportRecords(tx);
  if (records.length === 0) {
    throw new Error(`Transaction ${transactionId} does not have any matched import records.`);
  }
  const recIdx = accountId
    ? records.findIndex((r) => r.targetAccountId === accountId)
    : records.length === 1
      ? 0
      : -1;
  if (recIdx < 0) {
    throw new Error(
      accountId
        ? `No matched import record found on account ${accountId}.`
        : 'Multiple matched import records exist; specify accountId to unmatch.',
    );
  }
  const rec = records[recIdx];
  const targetSplit =
    tx.splits.find((s) => s.id === rec.matchedSplitId && s.accountId === rec.targetAccountId) ??
    tx.splits.find((s) => s.accountId === rec.targetAccountId);
  if (!targetSplit) {
    throw new Error(`Matched split ${rec.matchedSplitId} no longer exists on ${transactionId}.`);
  }
  if (targetSplit.reconcileState === 'reconciled' || targetSplit.reconcileState === 'frozen') {
    throw new Error('Cannot unmatch a reconciled or frozen split.');
  }

  const remaining = records.filter((_, i) => i !== recIdx);
  const restoredBase = stripUndefinedProps<Transaction>({
    ...tx,
    memo: rec.previousTxMemo,
    bankId: remaining.length === 0 || tx.bankId === rec.bankId ? undefined : tx.bankId,
    splits: tx.splits.map((sp) =>
      sp.id !== targetSplit.id
        ? sp
        : stripUndefinedProps<Split>({
            ...sp,
            reconcileState: 'not-reconciled',
            reconcileDate: undefined,
            bankId: undefined,
            number: rec.previousSplitNumber,
            memo: rec.previousSplitMemo,
            payeeId:
              rec.previousSplitPayeeId && state.payees[rec.previousSplitPayeeId]
                ? rec.previousSplitPayeeId
                : undefined,
          }),
    ),
  });
  const updatedTargetTx = withUpdatedTransactionKvp(
    restoredBase,
    (kvp) => {
      if (remaining.length === 0) {
        delete kvp[KVP_MATCHED_IMPORT];
        delete kvp[KVP_IMPORT_REVIEW];
      } else {
        kvp[KVP_MATCHED_IMPORT] = serializeMatchedImportRecords(remaining);
      }
    },
    { forExistingUpsert: true },
  );

  const txCommodity =
    state.accounts[rec.targetAccountId]?.currencyId ?? state.fileMeta.baseCurrencyId;
  const counterAcct = resolveUnmatchCounterAccount(state, rec, txCommodity);
  const counterVal = negRational(rec.amount);
  const conv = convertCounterSplitAmount(state, txCommodity, counterAcct, counterVal, rec.postDate);
  const counterShares = conv.ok ? conv.shares : counterVal;
  const counterPrice = conv.ok ? conv.price : undefined;
  const matchedPayeeId = rec.rawPayee
    ? (findPayeeByName(state, rec.rawPayee)?.id ??
      matchPayeeForImportedText(state, rec.rawPayee, rec.rawMemo)?.payee.id)
    : undefined;
  const isTransfer = !isCategoryAccountType(counterAcct.type);
  const memoText = rec.rawMemo || undefined;

  return {
    updatedTargetTx,
    importedTxInput: stripUndefinedProps<TransactionInput>({
      postDate: rec.postDate,
      commodity: txCommodity,
      memo: memoText,
      kmyMeta: { kvp: { [KVP_IMPORT_REVIEW]: KVP_IMPORT_REVIEW_PENDING } },
      splits: [
        stripUndefinedProps({
          accountId: rec.targetAccountId,
          payeeId: matchedPayeeId,
          tagIds: [],
          reconcileState: 'cleared',
          value: rec.amount,
          shares: rec.amount,
          number: rec.number || undefined,
          action: isTransfer ? 'transfer' : rec.action,
          bankId: rec.bankId || undefined,
          memo: memoText,
        }),
        stripUndefinedProps({
          accountId: counterAcct.id,
          payeeId: matchedPayeeId,
          tagIds: [],
          reconcileState: 'not-reconciled',
          value: counterVal,
          shares: counterShares,
          price: counterPrice,
          action: isTransfer ? 'transfer' : undefined,
          memo: memoText,
        }),
      ],
    }),
  };
}

/** Normalizes `accept-imported-transactions`, `manual-match-transactions`, and `unmatch-transaction`. */
export function normalizeImportMatchCommand(
  cmd: Extract<
    LedgerCommandInput,
    {
      readonly type:
        'accept-imported-transactions' | 'manual-match-transactions' | 'unmatch-transaction';
    }
  >,
  ctx: {
    readonly getState: () => LedgerState;
    readonly pushAndApply: (action: ResolvedAtomicCommand) => void;
    readonly normalizeSubCommand: (sub: LedgerCommandInput) => void;
  },
): void {
  if (cmd.type === 'accept-imported-transactions') {
    const seen = new Set<string>();
    for (const txId of cmd.transactionIds) {
      if (!txId || seen.has(txId)) continue;
      seen.add(txId);
      const tx = ctx.getState().transactions[txId];
      const accepted = tx ? buildAcceptedImportedTransaction(tx) : null;
      if (accepted)
        ctx.pushAndApply({ type: 'upsert-transaction', transaction: accepted, isInsert: false });
    }
    return;
  }
  if (cmd.type === 'manual-match-transactions') {
    const { updatedTargetTx, deleteSourceTransactionId } = buildManualMatchTransactionPair(
      ctx.getState(),
      cmd.accountId,
      cmd.transactionIds,
    );
    ctx.pushAndApply({ type: 'upsert-transaction', transaction: updatedTargetTx, isInsert: false });
    ctx.pushAndApply({ type: 'delete-transaction', transactionId: deleteSourceTransactionId });
    return;
  }
  const { updatedTargetTx, importedTxInput } = buildUnmatchTransactionPlan(
    ctx.getState(),
    cmd.transactionId,
    cmd.accountId,
  );
  ctx.pushAndApply({ type: 'upsert-transaction', transaction: updatedTargetTx, isInsert: false });
  ctx.normalizeSubCommand({ type: 'upsert-transaction', transaction: importedTxInput });
}
