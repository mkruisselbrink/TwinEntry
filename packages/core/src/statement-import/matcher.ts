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
import { formatAccountPath } from '../lookup.js';
import { matchPayeeForImportedText } from '../payee-matching.js';
import { eqRational, negRational } from '../rational.js';
import {
  normalizeCheckNumber,
  type EvaluatedImportRow,
  type ImportedStatementCandidate,
  type StatementImportPlan,
  type StatementImportRowOverride,
  type StatementMatchDisposition,
} from './types.js';

export {
  buildStatementImportBatchCommand,
  type BuildStatementImportCommandResult,
} from './command-builder.js';

export interface EvaluateStatementImportOptions {
  readonly targetAccountId: string;
  readonly candidates: readonly ImportedStatementCandidate[];
  /** Date window in days for matching uncleared splits & cross-account transfers (default `4`). */
  readonly matchDayWindow?: number;
  readonly defaultExpenseCategoryId?: string;
  readonly defaultIncomeCategoryId?: string;
  readonly overrides?: ReadonlyMap<number, StatementImportRowOverride>;
}

function findFirstOpenCategoryId(state: LedgerState, type: 'expense' | 'income'): string {
  const candidates = Object.values(state.accounts)
    .filter((a) => !isStandardRootAccountId(a.id) && !a.closed && a.type === type)
    .sort((a, b) =>
      formatAccountPath(state.accounts, a.id).localeCompare(
        formatAccountPath(state.accounts, b.id),
      ),
    );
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
  const openAccounts = Object.values(state.accounts).filter(
    (a) =>
      !isStandardRootAccountId(a.id) &&
      a.id !== targetAccountId &&
      !a.closed &&
      a.type !== 'investment' &&
      a.type !== 'stock',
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
    if (!eqRational(sp.shares, cand.amount)) continue;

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
  readonly dayDiff: number;
}

function findOppositeSignTransferCandidate(
  state: LedgerState,
  targetAcct: Account,
  cand: ImportedStatementCandidate,
  matchDayWindow: number,
  claimedTransferTxIds: ReadonlySet<string>,
): TransferCandidateMatch | null {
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

  const expectedPeerShares = negRational(cand.amount);
  let best: TransferCandidateMatch | null = null;

  for (const peerAcct of peerAccounts) {
    for (const { transaction: tx, split: peerSplit } of index.accountEntries.get(peerAcct.id) ??
      []) {
      if (claimedTransferTxIds.has(tx.id)) continue;
      if (tx.splits.length !== 2) continue;
      if (tx.splits.some((s) => s.accountId === targetAcct.id)) continue;
      if (peerSplit.reconcileState === 'reconciled' || peerSplit.reconcileState === 'frozen') {
        continue;
      }
      if (!eqRational(peerSplit.shares, expectedPeerShares)) continue;

      const dayDiff = Math.abs(daysBetweenIso(tx.postDate, cand.postDate));
      if (dayDiff > matchDayWindow) continue;

      const otherSplit = tx.splits.find((s) => s.id !== peerSplit.id);
      if (!otherSplit) continue;
      if (otherSplit.reconcileState === 'reconciled' || otherSplit.reconcileState === 'frozen') {
        continue;
      }
      const otherSplitAcct = state.accounts[otherSplit.accountId];
      if (!otherSplitAcct || !isCategoryAccountType(otherSplitAcct.type)) continue;

      if (!best || dayDiff < best.dayDiff) {
        best = {
          transaction: tx,
          otherAccount: peerAcct,
          otherSplit: peerSplit,
          placeholderSplit: otherSplit,
          dayDiff,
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

  const fallbackExpenseId =
    options.defaultExpenseCategoryId ?? findFirstOpenCategoryId(state, 'expense');
  const fallbackIncomeId =
    options.defaultIncomeCategoryId ?? findFirstOpenCategoryId(state, 'income');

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

    let counterAccountId = ov?.counterAccountId ?? '';
    if (!counterAccountId) {
      counterAccountId = resolveAccountFromCategoryHint(
        state,
        cand.rawCategoryHint,
        targetAccountId,
      );
    }
    if (!counterAccountId && resolvedPayeeId) {
      const pObj = state.payees[resolvedPayeeId];
      if (
        pObj?.defaultAccountId &&
        pObj.defaultAccountId !== targetAccountId &&
        state.accounts[pObj.defaultAccountId]
      ) {
        counterAccountId = pObj.defaultAccountId;
      } else {
        const tmpl = findPayeeAutofillTemplate(state, resolvedPayeeId, targetAccountId);
        if (
          tmpl?.defaultCategoryOrAccountId &&
          tmpl.defaultCategoryOrAccountId !== targetAccountId &&
          state.accounts[tmpl.defaultCategoryOrAccountId] &&
          !state.accounts[tmpl.defaultCategoryOrAccountId].closed
        ) {
          counterAccountId = tmpl.defaultCategoryOrAccountId;
        }
      }
    }
    if (!counterAccountId) {
      counterAccountId = cand.amount.num < 0n ? fallbackExpenseId : fallbackIncomeId;
    }

    let defaultDisposition: Exclude<StatementMatchDisposition, 'skip'> = 'new';
    let matchedTransactionId: string | undefined;
    let matchedSplitId: string | undefined;
    let matchedTransferAccountId: string | undefined;
    let matchedSummary: string | undefined;

    if (isDuplicateBankId) {
      defaultDisposition = 'duplicate';
      matchedSummary = `Already imported (bankId ${cand.bankId})`;
    } else {
      const existingHit = findBestExistingSplitMatch(
        state,
        targetAccountId,
        cand,
        resolvedPayeeId,
        matchDayWindow,
        claimedSplitKeys,
      );
      if (existingHit) {
        defaultDisposition = 'match-existing';
        matchedTransactionId = existingHit.transaction.id;
        matchedSplitId = existingHit.split.id;
        const pLabel = existingHit.split.payeeId
          ? state.payees[existingHit.split.payeeId]?.name
          : undefined;
        matchedSummary = `${existingHit.transaction.postDate}${pLabel ? ` · ${pLabel}` : ''}${existingHit.split.number ? ` #${existingHit.split.number}` : ''}`;
      } else if (targetAcct) {
        const transferHit = findOppositeSignTransferCandidate(
          state,
          targetAcct,
          cand,
          matchDayWindow,
          claimedTransferTxIds,
        );
        if (transferHit) {
          defaultDisposition = 'link-transfer';
          matchedTransactionId = transferHit.transaction.id;
          matchedSplitId = transferHit.placeholderSplit.id;
          matchedTransferAccountId = transferHit.otherAccount.id;
          matchedSummary = `Transfer ↔ ${transferHit.otherAccount.name} (${transferHit.transaction.postDate})`;
        }
      }
    }

    let disposition: StatementMatchDisposition = ov?.disposition ?? defaultDisposition;
    if (
      (disposition === 'match-existing' || disposition === 'link-transfer') &&
      (!matchedTransactionId || !matchedSplitId)
    ) {
      disposition = 'new';
    }

    if (disposition === 'match-existing' && matchedTransactionId && matchedSplitId) {
      claimedSplitKeys.add(`${matchedTransactionId}:${matchedSplitId}`);
      matchedExistingCount++;
    } else if (disposition === 'link-transfer' && matchedTransactionId) {
      claimedTransferTxIds.add(matchedTransactionId);
      linkedTransferCount++;
    } else if (disposition === 'duplicate') {
      duplicateCount++;
    } else if (disposition === 'skip') {
      skippedCount++;
    } else {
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
