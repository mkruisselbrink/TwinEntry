// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Payee MatchType & captured-length matching semantics verified against KMyMoney
// mymoneypayee.cpp and mymoneystatementreader.cpp (GPL-2.0-or-later).

/**
 * Pure KMyMoney-compatible `<PAYEE>` matching rule normalization, merge propagation,
 * and imported bank text evaluation (`matchPayeeForImportedText`).
 */

import { stripUndefinedProps } from './commands/split-normalization.js';
import type { LedgerState, Payee, PayeeMatchType } from './entities.js';
import { findPayeeByName } from './lookup.js';

export interface ResolvedPayeeMatchConfig {
  readonly matchType: PayeeMatchType;
  readonly matchIgnoreCase: boolean;
  readonly matchKeys: readonly string[];
}

export interface PayeeMatchHit {
  readonly payee: Payee;
  readonly matchedBy: 'match-rule' | 'exact-name';
  readonly matchedPattern?: string;
  readonly capturedLength: number;
}

export interface MatchPayeeOptions {
  /**
   * When `true` (default), falls back to exact case-insensitive `Payee.name` lookup if
   * no active `<PAYEE>` matching rule matches `rawPayee`, preventing duplicate payees on
   * bank import while keeping explicit `<PAYEE>` rules authoritative.
   */
  readonly allowExactNameFallback?: boolean;
}

export function escapePayeeMatchRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function sanitizePayeeMatchKeys(keys: readonly string[] | undefined): readonly string[] {
  if (!keys || keys.length === 0) return [];
  const cleaned: string[] = [];
  const seen = new Set<string>();
  for (const raw of keys) {
    const line = raw.replace(/\r$/, '');
    if (!/\S/.test(line)) continue;
    if (!seen.has(line)) {
      seen.add(line);
      cleaned.push(line);
    }
  }
  return cleaned;
}

/**
 * Resolves a `Payee` into canonical KMyMoney `eMyMoney::Payee::MatchType` settings,
 * supporting both explicit `payee.matchType` and legacy `{ matchingEnabled, usingMatchKey, matchKeys }`.
 */
export function resolvePayeeMatchConfig(payee: Partial<Payee>): ResolvedPayeeMatchConfig {
  const cleanedKeys = sanitizePayeeMatchKeys(payee.matchKeys);
  const rawExactSentinel =
    payee.matchKeys?.length === 1 && payee.matchKeys[0].replace(/\r$/, '') === '^$';

  let matchType: PayeeMatchType;
  if (payee.matchType) {
    matchType = payee.matchType;
  } else if (!payee.matchingEnabled) {
    matchType = 'disabled';
  } else if (payee.usingMatchKey === true) {
    matchType = 'keys';
  } else if (payee.usingMatchKey === false) {
    matchType = rawExactSentinel ? 'name-exact' : 'name';
  } else if (rawExactSentinel) {
    matchType = 'name-exact';
  } else if (cleanedKeys.length > 0) {
    matchType = 'keys';
  } else {
    matchType = 'name';
  }

  const defaultIgnoreCase =
    matchType === 'disabled' ? true : Boolean(payee.matchIgnoreCase ?? true);
  const matchIgnoreCase = payee.matchIgnoreCase ?? defaultIgnoreCase;

  return {
    matchType,
    matchIgnoreCase,
    matchKeys: matchType === 'keys' ? cleanedKeys : [],
  };
}

/**
 * Synchronizes `matchType`, `matchingEnabled`, `usingMatchKey`, `matchIgnoreCase`,
 * `matchKeys`, and `defaultAccountId` when normalizing an `upsert-payee` command.
 */
export function normalizePayeeUpsertFields(
  draft: Partial<Payee> & { readonly name: string },
  existing: Payee | undefined,
  id: string,
  uuid: string,
): Payee {
  const mergedBase: Partial<Payee> = {
    ...existing,
    ...draft,
  };

  // Explicit empty string or explicit `undefined` key on `draft` clears `defaultAccountId`.
  const hasExplicitDefaultAcct = Object.prototype.hasOwnProperty.call(draft, 'defaultAccountId');
  const nextDefaultAccountId = hasExplicitDefaultAcct
    ? draft.defaultAccountId || undefined
    : existing?.defaultAccountId || undefined;

  const touchedMatchConfig =
    draft.matchType !== undefined ||
    draft.matchingEnabled !== undefined ||
    draft.usingMatchKey !== undefined ||
    draft.matchIgnoreCase !== undefined ||
    draft.matchKeys !== undefined;

  if (!touchedMatchConfig && existing) {
    return stripUndefinedProps<Payee>({
      ...existing,
      ...draft,
      id,
      uuid,
      defaultAccountId: nextDefaultAccountId,
    });
  }

  // Determine effective matchType giving `draft.matchType` priority over `existing.matchType`
  let effectiveSource: Partial<Payee> = mergedBase;
  if (
    draft.matchType === undefined &&
    (draft.matchingEnabled !== undefined ||
      draft.usingMatchKey !== undefined ||
      draft.matchKeys !== undefined)
  ) {
    effectiveSource = { ...mergedBase, matchType: undefined };
  }

  const cfg = resolvePayeeMatchConfig(effectiveSource);
  if (cfg.matchType === 'disabled') {
    return stripUndefinedProps<Payee>({
      ...mergedBase,
      id,
      uuid,
      name: draft.name,
      defaultAccountId: nextDefaultAccountId,
      matchingEnabled: false,
      usingMatchKey: undefined,
      matchIgnoreCase: draft.matchIgnoreCase ?? existing?.matchIgnoreCase,
      matchKeys: undefined,
      matchType: 'disabled',
    });
  }

  return stripUndefinedProps<Payee>({
    ...mergedBase,
    id,
    uuid,
    name: draft.name,
    defaultAccountId: nextDefaultAccountId,
    matchingEnabled: true,
    usingMatchKey: cfg.matchType === 'keys',
    matchIgnoreCase: cfg.matchIgnoreCase,
    matchKeys: cfg.matchType === 'keys' && cfg.matchKeys.length > 0 ? cfg.matchKeys : undefined,
    matchType: cfg.matchType,
  });
}

function activePatternsForPayee(payee: Payee): readonly string[] {
  const cfg = resolvePayeeMatchConfig(payee);
  switch (cfg.matchType) {
    case 'disabled':
      return [];
    case 'name':
      return payee.name.trim() ? [escapePayeeMatchRegExp(payee.name.trim())] : [];
    case 'name-exact':
      return payee.name.trim() ? [`^${escapePayeeMatchRegExp(payee.name.trim())}$`] : [];
    case 'keys':
      return cfg.matchKeys;
  }
}

/**
 * Folds `defaultAccountId` and any active `<PAYEE>` matching patterns from `sources`
 * into `target` during `merge-payees` so future bank imports continue matching merged aliases.
 */
export function mergePayeeMatchRules(target: Payee, sources: readonly Payee[]): Payee {
  const inheritedDefaultAcct =
    target.defaultAccountId ?? sources.find((s) => Boolean(s.defaultAccountId))?.defaultAccountId;
  const sourcePatterns = sources.flatMap((s) => activePatternsForPayee(s));

  if (sourcePatterns.length === 0) {
    return inheritedDefaultAcct !== target.defaultAccountId
      ? stripUndefinedProps<Payee>({ ...target, defaultAccountId: inheritedDefaultAcct })
      : target;
  }

  const targetCfg = resolvePayeeMatchConfig(target);
  const targetBasePatterns =
    targetCfg.matchType === 'disabled'
      ? target.name.trim()
        ? [`^${escapePayeeMatchRegExp(target.name.trim())}$`]
        : []
      : activePatternsForPayee(target);

  const combinedKeys = sanitizePayeeMatchKeys([...targetBasePatterns, ...sourcePatterns]);
  const activeSourceCfgs = sources
    .map((s) => resolvePayeeMatchConfig(s))
    .filter((c) => c.matchType !== 'disabled');
  const ignoreCase =
    targetCfg.matchType !== 'disabled'
      ? targetCfg.matchIgnoreCase
      : activeSourceCfgs.some((c) => c.matchIgnoreCase);

  return stripUndefinedProps<Payee>({
    ...target,
    defaultAccountId: inheritedDefaultAcct,
    matchingEnabled: true,
    usingMatchKey: true,
    matchIgnoreCase: ignoreCase,
    matchKeys: combinedKeys,
    matchType: 'keys',
  });
}

function evaluatePatternMatchLength(
  pattern: string,
  candidateText: string,
  ignoreCase: boolean,
): number {
  if (!pattern || !candidateText) return 0;
  try {
    const rx = new RegExp(pattern, ignoreCase ? 'i' : '');
    const m = rx.exec(candidateText);
    return m && m[0].length > 0 ? m[0].length : 0;
  } catch {
    // Graceful literal substring fallback if a user enters an invalid regex (e.g. unclosed `[`)
    const hay = ignoreCase ? candidateText.toLowerCase() : candidateText;
    const needle = ignoreCase ? pattern.toLowerCase() : pattern;
    return hay.includes(needle) ? needle.length : 0;
  }
}

function findBestRuleMatchOnText(
  sortedPayees: readonly Payee[],
  candidateText: string,
  allowExactNameMode: boolean,
): PayeeMatchHit | null {
  const trimmed = candidateText.trim();
  if (!trimmed) return null;

  let bestHit: PayeeMatchHit | null = null;
  for (const payee of sortedPayees) {
    const cfg = resolvePayeeMatchConfig(payee);
    if (cfg.matchType === 'disabled') continue;
    if (cfg.matchType === 'name-exact' && !allowExactNameMode) continue;

    const patterns = activePatternsForPayee(payee);
    for (const pat of patterns) {
      const len =
        cfg.matchType === 'name-exact'
          ? evaluatePatternMatchLength(pat, trimmed, cfg.matchIgnoreCase)
          : Math.max(
              evaluatePatternMatchLength(pat, candidateText, cfg.matchIgnoreCase),
              candidateText !== trimmed
                ? evaluatePatternMatchLength(pat, trimmed, cfg.matchIgnoreCase)
                : 0,
            );
      if (len > 0 && (!bestHit || len >= bestHit.capturedLength)) {
        bestHit = {
          payee,
          matchedBy: 'match-rule',
          matchedPattern: pat,
          capturedLength: len,
        };
      }
    }
  }
  return bestHit;
}

/**
 * Matches imported bank payee/memo text against `state.payees` using KMyMoney's
 * longest-captured-match rule across `name`, `name-exact`, and `keys` patterns.
 */
export function matchPayeeForImportedText(
  state: LedgerState,
  rawPayee: string,
  rawMemo: string = '',
  options: MatchPayeeOptions = {},
): PayeeMatchHit | null {
  const sortedPayees = Object.values(state.payees).sort((a, b) => a.id.localeCompare(b.id));

  const payeeRuleHit = findBestRuleMatchOnText(sortedPayees, rawPayee, true);
  if (payeeRuleHit) return payeeRuleHit;

  if (options.allowExactNameFallback !== false && rawPayee.trim()) {
    const exact = findPayeeByName(state, rawPayee.trim());
    if (exact) {
      return {
        payee: exact,
        matchedBy: 'exact-name',
        capturedLength: exact.name.trim().length,
      };
    }
  }

  if (rawMemo.trim()) {
    const memoRuleHit = findBestRuleMatchOnText(sortedPayees, rawMemo, false);
    if (memoRuleHit) return memoRuleHit;
  }

  return null;
}
