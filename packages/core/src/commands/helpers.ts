// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Shared pure helpers for entity ID allocation, collision-free split ID assignment,
 * double-entry split validation, and JSON-canonical property stripping.
 */

import {
  formatKmyId,
  parseNumericIdSuffix,
  type KmyEntityPrefix,
} from '../defaults.js';
import type { Split } from '../entities.js';
import {
  ZERO_RATIONAL,
  addRational,
  formatRational,
  type Rational,
} from '../rational.js';
import type { SplitInput } from './types.js';

export function stripUndefinedProps<T extends object>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      out[key] = value;
    }
  }
  return out as T;
}

export function allocateEntityId<T extends { readonly id: string; readonly uuid: string }>(
  existingMap: Readonly<Record<string, T>>,
  currentCounter: number,
  prefix: KmyEntityPrefix,
  requestedId: string | undefined,
  requestedUuid: string | undefined,
  padWidth?: number
): {
  readonly id: string;
  readonly existing: T | undefined;
  readonly isInsert: boolean;
  readonly nextCounter: number;
} {
  let counter = Math.max(1, Math.trunc(currentCounter));
  let resolvedId = requestedId && requestedId.length > 0 ? requestedId : undefined;

  if (!resolvedId && requestedUuid) {
    const byUuid = Object.values(existingMap).find((e) => e.uuid === requestedUuid);
    if (byUuid) {
      resolvedId = byUuid.id;
    }
  }

  if (!resolvedId) {
    while (existingMap[formatKmyId(prefix, counter, padWidth)]) {
      counter++;
    }
    resolvedId = formatKmyId(prefix, counter, padWidth);
    return {
      id: resolvedId,
      existing: undefined,
      isInsert: true,
      nextCounter: counter + 1,
    };
  }

  const existing = existingMap[resolvedId];
  if (existing) {
    return {
      id: resolvedId,
      existing,
      isInsert: false,
      nextCounter: counter,
    };
  }

  const numericSuffix = parseNumericIdSuffix(resolvedId);
  return {
    id: resolvedId,
    existing: undefined,
    isInsert: true,
    nextCounter: numericSuffix >= counter ? numericSuffix + 1 : counter,
  };
}

export function advanceCounterIfInserted(
  currentCounter: number,
  id: string,
  isInsert: boolean
): number {
  if (!isInsert) return currentCounter;
  const numericSuffix = parseNumericIdSuffix(id);
  return numericSuffix >= currentCounter ? numericSuffix + 1 : currentCounter;
}

/**
 * Assigns unique KMyMoney `S0001`-style split IDs without colliding when earlier splits
 * were deleted (`['S0002']` + new split -> `['S0002', 'S0003']`, never duplicate `'S0002'`).
 */
export function normalizeSplits(rawSplits: readonly SplitInput[]): Split[] {
  let maxSuffix = 0;
  for (const sp of rawSplits) {
    if (sp.id) {
      const n = parseNumericIdSuffix(sp.id);
      if (n > maxSuffix) maxSuffix = n;
    }
  }

  const usedIds = new Set<string>();
  let nextIdx = maxSuffix + 1;
  let sequentialFallback = 1;

  return rawSplits.map((sp) => {
    let id = sp.id && sp.id.length > 0 && !usedIds.has(sp.id) ? sp.id : '';
    if (!id) {
      // If no pre-existing split IDs were present, start at S0001; otherwise start past maxSuffix
      let candidateIdx = maxSuffix === 0 ? sequentialFallback++ : nextIdx++;
      while (usedIds.has(formatKmyId('S', candidateIdx, 4))) {
        candidateIdx++;
      }
      id = formatKmyId('S', candidateIdx, 4);
    }
    usedIds.add(id);

    return stripUndefinedProps<Split>({
      ...sp,
      id,
      tagIds: [...sp.tagIds],
    });
  });
}

export function validateTransactionSplits(
  splits: ReadonlyArray<{ readonly value: Rational; readonly action?: string }>
): { readonly valid: boolean; readonly imbalance: Rational; readonly reason?: string } {
  if (splits.length === 0) {
    return {
      valid: false,
      imbalance: ZERO_RATIONAL,
      reason: 'Transaction must have at least one split',
    };
  }
  if (
    splits.length === 1 &&
    (splits[0].action === 'split-shares' || splits[0].action === 'add-shares') &&
    splits[0].value.num === 0n
  ) {
    return { valid: true, imbalance: ZERO_RATIONAL };
  }
  let sum = ZERO_RATIONAL;
  for (const sp of splits) {
    sum = addRational(sum, sp.value);
  }
  if (sum.num !== 0n) {
    return {
      valid: false,
      imbalance: sum,
      reason: `Transaction splits do not balance to zero (imbalance: ${formatRational(sum)})`,
    };
  }
  return { valid: true, imbalance: ZERO_RATIONAL };
}
