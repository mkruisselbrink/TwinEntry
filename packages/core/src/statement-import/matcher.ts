// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// BankID deduplication and match-window split matching verified against KMyMoney
// mymoneystatementreader.cpp (GPL-2.0-or-later).

/**
 * KMyMoney-style statement transaction matching engine (`evaluateStatementImport`)
 * evaluating `Split.bankId` deduplication, ±4-day / check-number uncleared split matching,
 * Payee `<MATCH>` categorization, and opposite-sign cross-account transfer detection.
 */

import { findPayeeAutofillTemplate } from '../autofill.js';
import { daysBetweenIso } from '../calendar.js';
import {
  isCategoryAccountType,
  isStandardRootAccountId,
  type Account,
  type LedgerState,
  type Split,
  type Transaction,
} from '../entities.js';
import { getLedgerIndex } from '../index-cache.js';
import { formatAccountPath, smallestFractionForCommodity } from '../lookup.js';
import { matchPayeeForImportedText } from '../payee-matching.js';
import { eqRational, negRational, quantizeRational } from '../rational.js';
import {
  normalizeCheckNumber,
  type CounterAccountSource,
  type EvaluatedImportRow,
  type ImportedStatementCandidate,
  type StatementImportPlan,
  type StatementImportRowOverride,
  type StatementMatchDisposition,
} from './types.js';

export {
  buildStatementImportBatchCommand,
  isValidImportCounterAccount,
  type BuildStatementImportCommandResult,
} from './command-builder.js';
import { isValidImportCounterAccount } from './command-builder.js';

export interface EvaluateStatementImportOptions {
  readonly targetAccountId: string;
  readonly candidates: readonly ImportedStatementCandidate[];
  /** Date window in days for matching uncleared splits & cross-account transfers (default `4`). */
  readonly matchDayWindow?: number;
  readonly defaultExpenseCategoryId?: string;
  readonly defaultIncomeCategoryId?: string;
  readonly overrides?: ReadonlyMap<number, StatementImportRowOverride>;
}

function findFirstOpenCategoryId(
  state: LedgerState,
  type: 'expense' | 'income',
  preferredCurrencyId?: string,
): string {
  const candidates = Object.values(state.accounts)
    .filter((a) => !isStandardRootAccountId(a.id) && !a.closed && a.type === type)
    .sort((a, b) => {
      const aSameCcy = preferredCurrencyId && a.currencyId === preferredCurrencyId ? 0 : 1;
      const bSameCcy = preferredCurrencyId && b.currencyId === preferredCurrencyId ? 0 : 1;
      if (aSameCcy !== bSameCcy) return aSameCcy - bSameCcy;
      return formatAccountPath(state.accounts, a.id).localeCompare(
        formatAccountPath(state.accounts, b.id),
      );
    });
  return candidates[0]?.id ?? '';
}

function resolveAccountFromCategoryHint(
  state: LedgerState,
  hint: string | undefined,
  targetAccountId: string,
): string {
  const rawNeedle = hint?.trim().toLowerCase();
  if (!rawNeedle) return '';
  const strippedNeedle = rawNeedle.replace(
    /^(?:expense|income|asset|liability|equity)\s*:\s*/i,
    '',
  );
  const openAccounts = Object.values(state.accounts).filter((a) =>
    isValidImportCounterAccount(state, a.id, targetAccountId),
  );
  const byPath = openAccounts.find((a) => {
    const p = formatAccountPath(state.accounts, a.id).toLowerCase();
    return p === rawNeedle || p === strippedNeedle;
  });
  if (byPath) return byPath.id;
  const byName = openAccounts.find((a) => {
    const n = a.name.trim().toLowerCase();
    return n === rawNeedle || n === strippedNeedle;
  });
  return byName?.id ?? '';
}

interface ExistingSplitMatch {
  readonly transaction: Transaction;
  readonly split: Split;
  readonly score: number;
}

function findBestExistingSplitMatch(
  state: LedgerState,
  targetAccountId: string,
  cand: ImportedStatementCandidate,
  quantizedCandAmount: ImportedStatementCandidate['amount'],
  matchedPayeeId: string | undefined,
  matchDayWindow: number,
  claimedSplitKeys: ReadonlySet<string>,
): ExistingSplitMatch | null {
  const entries = getLedgerIndex(state).accountEntries.get(targetAccountId) ?? [];
  const normCandNum = normalizeCheckNumber(cand.number);
  const checkWindowDays = Math.max(matchDayWindow, 45);
  let best: ExistingSplitMatch | null = null;

  for (const { transaction: tx, split: sp } of entries) {
    const splitKey = `${tx.id}:${sp.id}`;
    if (claimedSplitKeys.has(splitKey)) continue;
    if (sp.reconcileState !== 'not-reconciled') continue;
    if (sp.bankId) continue;
    if (!eqRational(sp.shares, quantizedCandAmount)) continue;

    const normSpNum = normalizeCheckNumber(sp.number);
    if (normSpNum && normCandNum && normSpNum !== normCandNum) {
      continue;
    }

    const exactCheckMatch = Boolean(normCandNum && normSpNum && normCandNum === normSpNum);
    const dayDiff = Math.abs(daysBetweenIso(tx.postDate, cand.postDate));
    const maxAllowedDays = exactCheckMatch ? checkWindowDays : matchDayWindow;
    if (dayDiff > maxAllowedDays) continue;

    let score = exactCheckMatch ? 1000 : 100;
    if (matchedPayeeId && sp.payeeId === matchedPayeeId) {
      score += 50;
    }
    score -= dayDiff;

    if (!best || score > best.score) {
      best = { transaction: tx, split: sp, score };
    }
  }

  return best;
}

interface TransferCandidateMatch {
  readonly transaction: Transaction;
  readonly otherAccount: Account;
  readonly otherSplit: Split;
  readonly placeholderSplit: Split;
  readonly score: number;
}

function findOppositeSignTransferCandidate(
  state: LedgerState,
  targetAcct: Account,
  cand: ImportedStatementCandidate,
  quantizedCandAmount: ImportedStatementCandidate['amount'],
  candCounterAccountId: string,
  candCounterSource: CounterAccountSource,
  matchDayWindow: number,
  claimedTransferTxIds: ReadonlySet<string>,
): TransferCandidateMatch | null {
  // If `cand` explicitly matched an Income/Expense category via Payee rule or CSV hint, do NOT overwrite another account's tx
  const candCounterAcct = state.accounts[candCounterAccountId];
  if (
    (candCounterSource === 'payee' || candCounterSource === 'csv-hint') &&
    candCounterAcct &&
    isCategoryAccountType(candCounterAcct.type)
  ) {
    return null;
  }

  const index = getLedgerIndex(state);
  const peerAccounts = Object.values(state.accounts)
    .filter(
      (a) =>
        !isStandardRootAccountId(a.id) &&
        a.id !== targetAcct.id &&
        !a.closed &&
        !isCategoryAccountType(a.type) &&
        a.type !== 'investment' &&
        a.type !== 'stock' &&
        a.currencyId === targetAcct.currencyId,
    )
    .sort((a, b) => a.id.localeCompare(b.id));

  const expectedPeerShares = negRational(quantizedCandAmount);
  const normCandNum = normalizeCheckNumber(cand.number);
  let best: TransferCandidateMatch | null = null;

  for (const peerAcct of peerAccounts) {
    for (const { transaction: tx, split: peerSplit } of index.accountEntries.get(peerAcct.id) ??
      []) {
      if (claimedTransferTxIds.has(tx.id)) continue;
      if (tx.splits.length !== 2) continue;
      if (tx.splits.some((s) => s.accountId === targetAcct.id)) continue;
      // Only link previously imported peer legs (`bankId` present), never unrelated hand-entered expenses
      if (!peerSplit.bankId && !tx.bankId) continue;
      if (peerSplit.reconcileState === 'reconciled' || peerSplit.reconcileState === 'frozen') {
        continue;
      }
      if (!eqRational(peerSplit.shares, expectedPeerShares)) continue;

      const normPeerNum = normalizeCheckNumber(peerSplit.number);
      if (normPeerNum && normCandNum && normPeerNum !== normCandNum) continue;

      const dayDiff = Math.abs(daysBetweenIso(tx.postDate, cand.postDate));
      if (dayDiff > matchDayWindow) continue;

      const otherSplit = tx.splits.find((s) => s.id !== peerSplit.id);
      if (!otherSplit) continue;
      if (otherSplit.reconcileState === 'reconciled' || otherSplit.reconcileState === 'frozen') {
        continue;
      }
      const otherSplitAcct = state.accounts[otherSplit.accountId];
      if (!otherSplitAcct || !isCategoryAccountType(otherSplitAcct.type)) continue;

      // Skip if the peer leg's payee explicitly assigns `otherSplit.accountId` as its merchant category
      const peerPayeeId = peerSplit.payeeId || otherSplit.payeeId;
      const peerPayee = peerPayeeId ? state.payees[peerPayeeId] : undefined;
      if (peerPayee?.defaultAccountId === otherSplit.accountId) {
        continue;
      }

      let score = 100 - dayDiff;
      if (candCounterAccountId === peerAcct.id) {
        score += 200;
      }
      if (!best || score > best.score) {
        best = {
          transaction: tx,
          otherAccount: peerAcct,
          otherSplit: peerSplit,
          placeholderSplit: otherSplit,
          score,
        };
      }
    }
  }

  return best;
}

export function evaluateStatementImport(
  state: LedgerState,
  options: EvaluateStatementImportOptions,
): StatementImportPlan {
  const { targetAccountId, candidates, overrides } = options;
  const matchDayWindow = options.matchDayWindow ?? 4;
  const targetAcct = state.accounts[targetAccountId];
  const targetSf = targetAcct ? smallestFractionForCommodity(state, targetAcct.currencyId) : 100;

  const fallbackExpenseId =
    options.defaultExpenseCategoryId ??
    findFirstOpenCategoryId(state, 'expense', targetAcct?.currencyId);
  const fallbackIncomeId =
    options.defaultIncomeCategoryId ??
    findFirstOpenCategoryId(state, 'income', targetAcct?.currencyId);

  const existingBankIds = new Set<string>();
  for (const { transaction: tx, split: sp } of getLedgerIndex(state).accountEntries.get(
    targetAccountId,
  ) ?? []) {
    if (sp.bankId) existingBankIds.add(sp.bankId);
    if (tx.bankId) existingBankIds.add(tx.bankId);
  }

  const seenBatchBankIds = new Set<string>();
  const claimedSplitKeys = new Set<string>();
  const claimedTransferTxIds = new Set<string>();
  const rows: EvaluatedImportRow[] = [];

  let duplicateCount = 0;
  let matchedExistingCount = 0;
  let linkedTransferCount = 0;
  let newCount = 0;
  let skippedCount = 0;

  for (const cand of candidates) {
    const quantizedCandAmount = quantizeRational(cand.amount, targetSf);
    const ov = overrides?.get(cand.index);
    const isDuplicateBankId =
      Boolean(cand.bankId) &&
      (existingBankIds.has(cand.bankId) || seenBatchBankIds.has(cand.bankId));
    if (cand.bankId) {
      seenBatchBankIds.add(cand.bankId);
    }

    const payeeHit = matchPayeeForImportedText(state, cand.rawPayee, cand.rawMemo);
    const resolvedPayeeId =
      ov?.payeeId !== undefined ? ov.payeeId || undefined : payeeHit?.payee.id;
    const resolvedNewPayeeName =
      ov?.newPayeeName !== undefined
        ? ov.newPayeeName.trim() || undefined
        : !resolvedPayeeId && cand.rawPayee.trim()
          ? cand.rawPayee.trim()
          : undefined;
    const payeeMatchKind: EvaluatedImportRow['payeeMatchKind'] = resolvedPayeeId
      ? payeeHit?.payee.id === resolvedPayeeId
        ? payeeHit.matchedBy
        : 'exact-name'
      : resolvedNewPayeeName
        ? 'new-payee'
        : 'none';

    let counterAccountId = '';
    let counterAccountSource: CounterAccountSource = 'fallback';

    if (
      ov?.counterAccountId &&
      isValidImportCounterAccount(state, ov.counterAccountId, targetAccountId)
    ) {
      counterAccountId = ov.counterAccountId;
      counterAccountSource = 'override';
    }
    if (!counterAccountId) {
      const hintId = resolveAccountFromCategoryHint(state, cand.rawCategoryHint, targetAccountId);
      if (hintId) {
        counterAccountId = hintId;
        counterAccountSource = 'csv-hint';
      }
    }
    if (!counterAccountId && resolvedPayeeId) {
      const pObj = state.payees[resolvedPayeeId];
      if (
        pObj?.defaultAccountId &&
        isValidImportCounterAccount(state, pObj.defaultAccountId, targetAccountId)
      ) {
        counterAccountId = pObj.defaultAccountId;
        counterAccountSource = 'payee';
      } else {
        const tmpl = findPayeeAutofillTemplate(state, resolvedPayeeId, targetAccountId);
        if (
          tmpl?.defaultCategoryOrAccountId &&
          isValidImportCounterAccount(state, tmpl.defaultCategoryOrAccountId, targetAccountId)
        ) {
          counterAccountId = tmpl.defaultCategoryOrAccountId;
          counterAccountSource = 'payee';
        }
      }
    }
    if (!counterAccountId) {
      counterAccountId = quantizedCandAmount.num < 0n ? fallbackExpenseId : fallbackIncomeId;
      counterAccountSource = 'fallback';
    }

    const existingHit = !isDuplicateBankId
      ? findBestExistingSplitMatch(
          state,
          targetAccountId,
          cand,
          quantizedCandAmount,
          resolvedPayeeId,
          matchDayWindow,
          claimedSplitKeys,
        )
      : null;

    const transferHit =
      !isDuplicateBankId && targetAcct
        ? findOppositeSignTransferCandidate(
            state,
            targetAcct,
            cand,
            quantizedCandAmount,
            counterAccountId,
            counterAccountSource,
            matchDayWindow,
            claimedTransferTxIds,
          )
        : null;

    let defaultDisposition: Exclude<StatementMatchDisposition, 'skip'> = 'new';
    if (isDuplicateBankId) {
      defaultDisposition = 'duplicate';
    } else if (existingHit) {
      defaultDisposition = 'match-existing';
    } else if (transferHit) {
      defaultDisposition = 'link-transfer';
    }

    let disposition: StatementMatchDisposition = ov?.disposition ?? defaultDisposition;
    if (disposition === 'match-existing' && !existingHit) {
      disposition = 'new';
    } else if (disposition === 'link-transfer' && !transferHit) {
      disposition = 'new';
    }

    let matchedTransactionId: string | undefined;
    let matchedSplitId: string | undefined;
    let matchedTransferAccountId: string | undefined;
    let matchedSummary: string | undefined;

    if (disposition === 'match-existing' && existingHit) {
      matchedTransactionId = existingHit.transaction.id;
      matchedSplitId = existingHit.split.id;
      const pLabel = existingHit.split.payeeId
        ? state.payees[existingHit.split.payeeId]?.name
        : undefined;
      matchedSummary = `${existingHit.transaction.postDate}${pLabel ? ` · ${pLabel}` : ''}${existingHit.split.number ? ` #${existingHit.split.number}` : ''}`;
      claimedSplitKeys.add(`${matchedTransactionId}:${matchedSplitId}`);
      matchedExistingCount++;
    } else if (disposition === 'link-transfer' && transferHit) {
      matchedTransactionId = transferHit.transaction.id;
      matchedSplitId = transferHit.placeholderSplit.id;
      matchedTransferAccountId = transferHit.otherAccount.id;
      matchedSummary = `Transfer ↔ ${transferHit.otherAccount.name} (${transferHit.transaction.postDate})`;
      claimedTransferTxIds.add(matchedTransactionId);
      linkedTransferCount++;
    } else if (disposition === 'duplicate') {
      matchedSummary = isDuplicateBankId
        ? `Already imported (bankId ${cand.bankId})`
        : existingHit
          ? `${existingHit.transaction.postDate}`
          : undefined;
      duplicateCount++;
    } else if (disposition === 'skip') {
      skippedCount++;
    } else {
      if (existingHit) {
        matchedSummary = `Unmatched from ${existingHit.transaction.postDate}`;
      } else if (transferHit) {
        matchedSummary = `Unlinked from ${transferHit.otherAccount.name}`;
      }
      newCount++;
    }

    rows.push({
      candidate: cand,
      disposition,
      defaultDisposition,
      matchedTransactionId,
      matchedSplitId,
      matchedTransferAccountId,
      matchedSummary,
      payeeId: resolvedPayeeId,
      newPayeeName: resolvedNewPayeeName,
      payeeMatchKind,
      counterAccountId,
      counterAccountSource,
    });
  }

  return {
    targetAccountId,
    rows,
    duplicateCount,
    matchedExistingCount,
    linkedTransferCount,
    newCount,
    skippedCount,
  };
}
