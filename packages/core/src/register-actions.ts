// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure single-row register ergonomics (`buildDuplicateTransactionCommand`,
 * `normalizeMoveTransactionAccount`, `buildScheduleDraftFromTransaction`) and memorized
 * transaction template helpers (`buildTemplateDraftFromTransaction`,
 * `buildTransactionDraftFromTemplate`).
 */

import { addMonthsIso, isValidIsoDate, type IsoDate } from './calendar.js';
import {
  allocateEntityId,
  stripUndefinedProps,
  validateTransactionSplits,
} from './commands/split-normalization.js';
import type {
  LedgerCommandInput,
  ResolvedAtomicCommand,
  SplitInput,
  TransactionInput,
} from './commands/types.js';
import {
  isCategoryAccountType,
  isStandardRootAccountId,
  type KmyPassthroughMeta,
  type LedgerState,
  type ScheduleType,
  type ScheduledTransaction,
  type Split,
  type Transaction,
  type TransactionTemplate,
  type TransactionTemplateSplit,
} from './entities.js';
import { parseNumericIdSuffix } from './defaults.js';
import { convertCounterSplitAmount } from './import-matching.js';
import { isInvestmentTransaction } from './investments-parse.js';
import { isLiabilityAccountType } from './liability-display.js';
import { ZERO_RATIONAL, formatRational, tryParseRational } from './rational.js';

const TRANSIENT_TE_KVP_KEYS = new Set([
  'te-import-review',
  'te-matched-import',
  'te-check-print-status',
]);

function isTransientTeKvpKey(key: string): boolean {
  return TRANSIENT_TE_KVP_KEYS.has(key) || key.startsWith('te-void');
}

function stripTransientKmyMeta(
  meta: KmyPassthroughMeta | undefined,
): KmyPassthroughMeta | undefined {
  if (!meta) return undefined;
  let nextKvp: Record<string, string> | undefined;
  if (meta.kvp) {
    const filtered: Record<string, string> = {};
    for (const [k, v] of Object.entries(meta.kvp)) {
      if (!isTransientTeKvpKey(k)) {
        filtered[k] = v;
      }
    }
    if (Object.keys(filtered).length > 0) {
      nextKvp = filtered;
    }
  }
  const cleaned = stripUndefinedProps<KmyPassthroughMeta>({
    rawAttrs: meta.rawAttrs,
    kvp: nextKvp,
    extraChildren: meta.extraChildren,
    codecHints: meta.codecHints,
  });
  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
}

function cloneSplitsWithoutTransientFields(splits: readonly Split[]): SplitInput[] {
  return splits.map((sp) =>
    stripUndefinedProps<SplitInput>({
      accountId: sp.accountId,
      payeeId: sp.payeeId,
      tagIds: [...sp.tagIds],
      reconcileState: 'not-reconciled',
      value: sp.value,
      shares: sp.shares,
      price: sp.price,
      memo: sp.memo,
      number: sp.number,
      action: sp.action,
      kmyMeta: stripTransientKmyMeta(sp.kmyMeta),
    }),
  );
}

/**
 * Builds an `upsert-transaction` command duplicating `transactionId` with
 * `reconcileState: 'not-reconciled'` and stripped IDs, UUIDs, bank IDs, reconcile dates,
 * and transient `te-*` KVPs.
 */
export function buildDuplicateTransactionCommand(
  state: LedgerState,
  transactionId: string,
  postDateOverride?: IsoDate,
): LedgerCommandInput {
  const tx = state.transactions[transactionId];
  if (!tx) {
    throw new Error(`Transaction ${transactionId} does not exist.`);
  }
  if (postDateOverride !== undefined && !isValidIsoDate(postDateOverride)) {
    throw new Error(`Invalid duplicate post date "${postDateOverride}".`);
  }
  const targetDate = postDateOverride ?? tx.postDate;

  const transaction: TransactionInput = stripUndefinedProps<TransactionInput>({
    postDate: targetDate,
    entryDate: targetDate,
    commodity: tx.commodity,
    memo: tx.memo,
    splits: cloneSplitsWithoutTransientFields(tx.splits),
    kmyMeta: stripTransientKmyMeta(tx.kmyMeta),
  });

  return { type: 'upsert-transaction', transaction };
}

/**
 * Normalizes `move-transaction-account` into a deterministic `upsert-transaction` atomic
 * command while enforcing investment, reconciliation, account-type, duplicate-split, and FX guards.
 */
export function normalizeMoveTransactionAccount(
  cmd: Extract<LedgerCommandInput, { readonly type: 'move-transaction-account' }>,
  ctx: {
    readonly getState: () => LedgerState;
    readonly pushAndApply: (action: ResolvedAtomicCommand) => void;
  },
): void {
  const state = ctx.getState();
  const tx = state.transactions[cmd.transactionId];
  if (!tx) {
    throw new Error(`Transaction ${cmd.transactionId} does not exist.`);
  }
  if (isInvestmentTransaction(state, tx)) {
    throw new Error('Cannot move an investment transaction to another account.');
  }

  const fromSplits = tx.splits.filter((sp) => sp.accountId === cmd.fromAccountId);
  if (fromSplits.length === 0) {
    throw new Error(
      `Transaction ${cmd.transactionId} has no split on account ${cmd.fromAccountId}.`,
    );
  }
  if (
    fromSplits.some((sp) => sp.reconcileState === 'reconciled' || sp.reconcileState === 'frozen')
  ) {
    throw new Error('Cannot move a reconciled or frozen transaction to another account.');
  }

  const toAccount = state.accounts[cmd.toAccountId];
  if (
    !toAccount ||
    toAccount.closed ||
    isStandardRootAccountId(toAccount.id) ||
    isCategoryAccountType(toAccount.type) ||
    toAccount.type === 'investment' ||
    toAccount.type === 'stock'
  ) {
    throw new Error('Destination must be an open non-category, non-investment account.');
  }
  if (
    cmd.fromAccountId === cmd.toAccountId ||
    tx.splits.some((sp) => sp.accountId === cmd.toAccountId)
  ) {
    throw new Error('Transaction already has a split on the destination account.');
  }

  const fromAccount = state.accounts[cmd.fromAccountId];
  if (!fromAccount) {
    throw new Error(`Source account ${cmd.fromAccountId} does not exist.`);
  }

  const sameCurrency = fromAccount.currencyId === toAccount.currencyId;
  const nextSplits: Split[] = tx.splits.map((sp) => {
    if (sp.accountId !== cmd.fromAccountId) return sp;
    if (sameCurrency) {
      return { ...sp, accountId: cmd.toAccountId };
    }
    if (toAccount.currencyId === tx.commodity || sp.value.num === 0n) {
      return stripUndefinedProps<Split>({
        ...sp,
        accountId: cmd.toAccountId,
        shares: sp.value.num === 0n ? ZERO_RATIONAL : sp.value,
        price: undefined,
      });
    }
    const conv = convertCounterSplitAmount(state, tx.commodity, toAccount, sp.value, tx.postDate);
    if (!conv.ok) {
      throw new Error(
        `Cannot move transaction from ${fromAccount.currencyId} to ${toAccount.currencyId} without a valid exchange rate on ${tx.postDate}.`,
      );
    }
    return stripUndefinedProps<Split>({
      ...sp,
      accountId: cmd.toAccountId,
      shares: conv.shares,
      price: conv.price,
    });
  });

  ctx.pushAndApply({
    type: 'upsert-transaction',
    transaction: { ...tx, splits: nextSplits },
    isInsert: false,
  });
}

/**
 * Normalizes `upsert-transaction-template` into a deterministic atomic command.
 */
export function normalizeUpsertTransactionTemplate(
  cmd: Extract<LedgerCommandInput, { readonly type: 'upsert-transaction-template' }>,
  ctx: {
    readonly getState: () => LedgerState;
    readonly nextUuid: () => string;
    readonly pushAndApply: (action: ResolvedAtomicCommand) => void;
    readonly recordTemplateId: (id: string) => void;
  },
): void {
  const workingState = ctx.getState();
  const trimmedName = cmd.template.name.trim();
  if (!trimmedName) throw new Error('Transaction template name is required.');
  const check = validateTransactionSplits(cmd.template.splits);
  if (!check.valid) throw new Error(check.reason ?? 'Invalid transaction template splits');
  for (const sp of cmd.template.splits) {
    if (!workingState.accounts[sp.accountId]) {
      throw new Error(`Transaction template references non-existent account ${sp.accountId}`);
    }
  }
  const alloc = allocateEntityId(
    workingState.transactionTemplates ?? {},
    workingState.fileMeta.nextCounters.transactionTemplate ?? 1,
    'TMPL',
    cmd.template.id,
    cmd.template.uuid,
  );
  const resolved = stripUndefinedProps<TransactionTemplate>({
    ...alloc.existing,
    ...cmd.template,
    id: alloc.id,
    uuid: cmd.template.uuid ?? alloc.existing?.uuid ?? ctx.nextUuid(),
    name: trimmedName,
    splits: cmd.template.splits.map((sp) => stripUndefinedProps({ ...sp, tagIds: [...sp.tagIds] })),
  });
  ctx.pushAndApply({
    type: 'upsert-transaction-template',
    template: resolved,
    isInsert: alloc.isInsert,
  });
  ctx.recordTemplateId(resolved.id);
}

function inferScheduleType(
  state: LedgerState,
  tx: Transaction,
  primaryAccountId: string,
): ScheduleType {
  const primarySplit = tx.splits.find((sp) => sp.accountId === primaryAccountId) ?? tx.splits[0];
  const counterSplits = tx.splits.filter((sp) => sp !== primarySplit);
  if (
    counterSplits.length > 0 &&
    counterSplits.every((sp) => {
      const acct = state.accounts[sp.accountId];
      return acct !== undefined && !isCategoryAccountType(acct.type);
    })
  ) {
    return 'transfer';
  }
  const primaryAcct = primarySplit ? state.accounts[primarySplit.accountId] : undefined;
  if (primarySplit && primarySplit.shares.num > 0n && !isLiabilityAccountType(primaryAcct?.type)) {
    return 'deposit';
  }
  return 'bill';
}

/**
 * Builds an unsaved `ScheduledTransaction` draft (default `'monthly'`, next due date 1 month
 * after `tx.postDate`) with stripped reconcile state, bank IDs, and transient `te-*` KVPs.
 */
export function buildScheduleDraftFromTransaction(
  state: LedgerState,
  transactionId: string,
  primaryAccountId: string,
): Omit<ScheduledTransaction, 'id' | 'uuid'> {
  const tx = state.transactions[transactionId];
  if (!tx) {
    throw new Error(`Transaction ${transactionId} does not exist.`);
  }
  const nextDueDate = addMonthsIso(tx.postDate, 1);
  const primarySplit = tx.splits.find((sp) => sp.accountId === primaryAccountId) ?? tx.splits[0];
  const orderedSplits = primarySplit
    ? [primarySplit, ...tx.splits.filter((sp) => sp !== primarySplit)]
    : tx.splits;

  const templateSplits: Split[] = cloneSplitsWithoutTransientFields(orderedSplits).map(
    (sp, idx) => ({
      ...sp,
      id: `S${String(idx + 1).padStart(4, '0')}`,
    }),
  );

  const payeeId =
    primarySplit?.payeeId || tx.splits.find((sp) => Boolean(sp.payeeId))?.payeeId || '';
  const payeeName = payeeId ? (state.payees[payeeId]?.name ?? '') : '';
  const counterSplit = orderedSplits.find((sp) => sp !== orderedSplits[0]);
  const counterName = counterSplit ? (state.accounts[counterSplit.accountId]?.name ?? '') : '';
  const name = payeeName || tx.memo?.trim() || counterName || 'Scheduled Transaction';

  const templateTransaction: Transaction = stripUndefinedProps<Transaction>({
    id: '',
    uuid: '',
    postDate: nextDueDate,
    commodity: tx.commodity,
    memo: tx.memo,
    splits: templateSplits,
    kmyMeta: stripTransientKmyMeta(tx.kmyMeta),
  });

  return {
    name,
    type: inferScheduleType(state, tx, primaryAccountId),
    occurrence: 'monthly',
    occurrenceMultiplier: 1,
    startDate: tx.postDate,
    nextDueDate,
    weekendOption: 'move-nothing',
    fixed: true,
    autoEnter: false,
    finished: false,
    recordedDates: [],
    templateTransaction,
  };
}

/**
 * Builds an unsaved `TransactionTemplate` draft from an existing transaction.
 */
export function buildTemplateDraftFromTransaction(
  state: LedgerState,
  transactionId: string,
  name: string,
  defaultAccountId?: string,
): Omit<TransactionTemplate, 'id' | 'uuid'> {
  const tx = state.transactions[transactionId];
  if (!tx) {
    throw new Error(`Transaction ${transactionId} does not exist.`);
  }
  const trimmedName = name.trim();
  if (!trimmedName) {
    throw new Error('Template name is required.');
  }
  let resolvedDefaultAccountId: string | undefined;
  if (defaultAccountId !== undefined) {
    const trimmedAcct = defaultAccountId.trim();
    if (trimmedAcct) {
      if (!state.accounts[trimmedAcct]) {
        throw new Error(`Account ${trimmedAcct} does not exist.`);
      }
      resolvedDefaultAccountId = trimmedAcct;
    }
  } else {
    resolvedDefaultAccountId = tx.splits.find((sp) => {
      const acct = state.accounts[sp.accountId];
      return acct !== undefined && !isCategoryAccountType(acct.type);
    })?.accountId;
  }

  const splits: TransactionTemplateSplit[] = tx.splits.map((sp) =>
    stripUndefinedProps<TransactionTemplateSplit>({
      accountId: sp.accountId,
      payeeId: sp.payeeId,
      tagIds: [...sp.tagIds],
      value: sp.value,
      shares: sp.shares,
      memo: sp.memo,
      action: sp.action,
    }),
  );

  return stripUndefinedProps<Omit<TransactionTemplate, 'id' | 'uuid'>>({
    name: trimmedName,
    defaultAccountId: resolvedDefaultAccountId,
    commodity: tx.commodity,
    memo: tx.memo,
    splits,
  });
}

/**
 * Materializes a `TransactionInput` draft from a saved `TransactionTemplate`, scrubbing
 * deleted payees/tags and rewiring the primary split to `accountId` when recalled from
 * another register account.
 */
export function buildTransactionDraftFromTemplate(
  state: LedgerState,
  templateId: string,
  accountId: string,
  postDate: IsoDate,
): TransactionInput {
  const tmpl = state.transactionTemplates?.[templateId];
  if (!tmpl) {
    throw new Error(`Transaction template ${templateId} does not exist.`);
  }
  const targetAccount = state.accounts[accountId];
  if (!targetAccount) {
    throw new Error(`Account ${accountId} does not exist.`);
  }
  if (!isValidIsoDate(postDate)) {
    throw new Error(`Invalid post date "${postDate}".`);
  }

  const hasTargetAccount = tmpl.splits.some((sp) => sp.accountId === accountId);
  const anchorIndex = hasTargetAccount
    ? -1
    : (() => {
        if (tmpl.defaultAccountId) {
          const defIdx = tmpl.splits.findIndex((sp) => sp.accountId === tmpl.defaultAccountId);
          if (defIdx >= 0) return defIdx;
        }
        const nonCatIdx = tmpl.splits.findIndex((sp) => {
          const acct = state.accounts[sp.accountId];
          return acct !== undefined && !isCategoryAccountType(acct.type);
        });
        return nonCatIdx >= 0 ? nonCatIdx : 0;
      })();

  const splits: SplitInput[] = tmpl.splits.map((sp, idx) => {
    const resolvedAccountId = idx === anchorIndex ? accountId : sp.accountId;
    const splitAcct = state.accounts[resolvedAccountId];
    let shares = sp.shares;
    let price = undefined;
    if (splitAcct && splitAcct.currencyId !== tmpl.commodity && sp.value.num !== 0n) {
      const conv = convertCounterSplitAmount(state, tmpl.commodity, splitAcct, sp.value, postDate);
      if (conv.ok) {
        shares = conv.shares;
        price = conv.price;
      }
    } else if (splitAcct && splitAcct.currencyId === tmpl.commodity) {
      shares = sp.value;
    }

    return stripUndefinedProps<SplitInput>({
      accountId: resolvedAccountId,
      payeeId: sp.payeeId && state.payees[sp.payeeId] ? sp.payeeId : undefined,
      tagIds: sp.tagIds.filter((tId) => Boolean(state.tags[tId])),
      reconcileState: 'not-reconciled',
      value: sp.value,
      shares,
      price,
      memo: sp.memo,
      action: sp.action,
    });
  });

  return stripUndefinedProps<TransactionInput>({
    postDate,
    entryDate: postDate,
    commodity: tmpl.commodity,
    memo: tmpl.memo,
    splits,
  });
}

/** Parses `'te-tx-templates'` JSON payload into `TransactionTemplate` records and max ID suffix. */
export function parseTransactionTemplatesJson(raw: string | undefined): {
  readonly transactionTemplates: Record<string, TransactionTemplate>;
  readonly maxTemplate: number;
} {
  const transactionTemplates: Record<string, TransactionTemplate> = {};
  let maxTemplate = 0;
  if (!raw?.trim()) return { transactionTemplates, maxTemplate };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { transactionTemplates, maxTemplate };
  }
  if (!Array.isArray(parsed)) return { transactionTemplates, maxTemplate };

  const strOpt = (v: unknown): string | undefined =>
    typeof v === 'string' && v.length > 0 ? v : undefined;

  for (const item of parsed) {
    if (!item || typeof item !== 'object') continue;
    const o = item as Record<string, unknown>;
    if (
      typeof o.id !== 'string' ||
      !o.id ||
      typeof o.uuid !== 'string' ||
      typeof o.name !== 'string' ||
      typeof o.commodity !== 'string' ||
      !Array.isArray(o.splits)
    ) {
      continue;
    }
    const splits = o.splits
      .map((spItem): TransactionTemplateSplit | null => {
        if (!spItem || typeof spItem !== 'object') return null;
        const sp = spItem as Record<string, unknown>;
        const value = typeof sp.value === 'string' ? tryParseRational(sp.value) : null;
        const shares = typeof sp.shares === 'string' ? tryParseRational(sp.shares) : null;
        if (typeof sp.accountId !== 'string' || !value || !shares) return null;
        return stripUndefinedProps<TransactionTemplateSplit>({
          accountId: sp.accountId,
          payeeId: strOpt(sp.payeeId),
          tagIds: Array.isArray(sp.tagIds)
            ? sp.tagIds.filter((t): t is string => typeof t === 'string')
            : [],
          value,
          shares,
          memo: strOpt(sp.memo),
          action: strOpt(sp.action),
        });
      })
      .filter((sp): sp is TransactionTemplateSplit => sp !== null);
    if (splits.length !== o.splits.length || splits.length === 0) continue;
    if (/^TMPL\d+$/.test(o.id)) {
      maxTemplate = Math.max(maxTemplate, parseNumericIdSuffix(o.id));
    }
    transactionTemplates[o.id] = stripUndefinedProps<TransactionTemplate>({
      id: o.id,
      uuid: o.uuid,
      name: o.name,
      defaultAccountId: strOpt(o.defaultAccountId),
      commodity: o.commodity,
      memo: strOpt(o.memo),
      splits,
    });
  }
  return { transactionTemplates, maxTemplate };
}

/** Serializes `TransactionTemplate[]` into JSON with exact `formatRational` strings. */
export function serializeTransactionTemplatesJson(
  templates: readonly TransactionTemplate[],
): string {
  return JSON.stringify(
    templates.map((t) =>
      stripUndefinedProps({
        id: t.id,
        uuid: t.uuid,
        name: t.name,
        defaultAccountId: t.defaultAccountId,
        commodity: t.commodity,
        memo: t.memo,
        splits: t.splits.map((sp) =>
          stripUndefinedProps({
            accountId: sp.accountId,
            payeeId: sp.payeeId,
            tagIds: [...sp.tagIds],
            value: formatRational(sp.value),
            shares: formatRational(sp.shares),
            memo: sp.memo,
            action: sp.action,
          }),
        ),
      }),
    ),
  );
}
