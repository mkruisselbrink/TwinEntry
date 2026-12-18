// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure viewport scroll-anchor capture and restoration math for `<te-virtual-ledger>`.
 *
 * Preserves the exact screen Y position of visible transactions and statement divider bars
 * when historical reconciled rows are prepended or hidden above the viewport (e.g. toggling
 * "Hide reconciled" or clicking "Finish Reconciliation" / "Postpone").
 */

import {
  isRegisterDataRow,
  isRegisterReconciliationDivider,
  isRegisterScheduledRow,
  type RegisterDisplayItem,
  type RegisterRow,
} from '@twinentry/core';

export interface ScrollAnchorCandidate {
  readonly primaryKey: string;
  readonly fallbackKey?: string;
  readonly oldIndex: number;
  readonly screenOffsetPx: number;
}

export interface CapturedScrollAnchor {
  readonly candidates: readonly ScrollAnchorCandidate[];
  readonly prevPinnedToBottom: boolean;
  readonly prevScrollTop: number;
}

export type ResolvedScrollAction =
  | { readonly mode: 'pin-bottom' }
  | { readonly mode: 'none' }
  | {
      readonly mode: 'scroll-top';
      readonly scrollTop: number;
      readonly pinnedToBottom: boolean;
    };

export function getDisplayItemAnchorKey(item: RegisterDisplayItem): string {
  if (isRegisterReconciliationDivider(item) || isRegisterScheduledRow(item)) {
    return item.key;
  }
  return `${item.transactionId}:${item.splitId}`;
}

export function isRegisterRowSelected(
  row: RegisterRow,
  selectedTransactionId: string,
  selectedSplitId: string,
): boolean {
  if (!selectedTransactionId) return false;
  if (selectedSplitId) {
    return row.transactionId === selectedTransactionId && row.splitId === selectedSplitId;
  }
  return row.transactionId === selectedTransactionId;
}

export function findSelectedRegisterRowIndex(
  rows: readonly RegisterDisplayItem[],
  selectedTransactionId: string,
  selectedSplitId: string,
): number {
  if (!selectedTransactionId) return -1;
  if (selectedSplitId) {
    const exact = rows.findIndex(
      (r) =>
        isRegisterDataRow(r) &&
        r.transactionId === selectedTransactionId &&
        r.splitId === selectedSplitId,
    );
    if (exact >= 0) return exact;
  }
  return rows.findIndex((r) => isRegisterDataRow(r) && r.transactionId === selectedTransactionId);
}

export function findAdjacentRegisterDataRowIndex(
  rows: readonly RegisterDisplayItem[],
  fromIdx: number,
  delta: 1 | -1,
): number {
  if (rows.length === 0) return -1;
  let cursor = fromIdx < 0 ? (delta > 0 ? 0 : rows.length - 1) : fromIdx + delta;
  while (cursor >= 0 && cursor < rows.length) {
    if (isRegisterDataRow(rows[cursor])) {
      return cursor;
    }
    cursor += delta;
  }
  return fromIdx;
}

export function captureVirtualScrollAnchor(params: {
  readonly prevRows: readonly RegisterDisplayItem[];
  readonly prevScrollTop: number;
  readonly viewportClientHeight: number;
  readonly prevPinnedToBottom: boolean;
  readonly rowHeightPx: number;
  readonly headerHeightPx: number;
}): CapturedScrollAnchor | null {
  const {
    prevRows,
    prevScrollTop,
    viewportClientHeight,
    prevPinnedToBottom,
    rowHeightPx,
    headerHeightPx,
  } = params;
  if (prevRows.length === 0) return null;

  const bodyHeight = Math.max(rowHeightPx, viewportClientHeight - headerHeightPx);
  const firstVisIdx = Math.min(
    prevRows.length - 1,
    Math.max(0, Math.floor(prevScrollTop / rowHeightPx)),
  );
  const lastVisIdx = Math.min(
    prevRows.length - 1,
    Math.max(firstVisIdx, Math.ceil((prevScrollTop + bodyHeight) / rowHeightPx)),
  );

  const candidates: ScrollAnchorCandidate[] = [];
  for (let idx = firstVisIdx; idx <= lastVisIdx; idx++) {
    const item = prevRows[idx];
    const primaryKey = getDisplayItemAnchorKey(item);
    const fallbackKey =
      isRegisterReconciliationDivider(item) && item.key === 'rec-div:in-progress'
        ? `rec-div:${item.statementDate}`
        : undefined;
    candidates.push({
      primaryKey,
      fallbackKey,
      oldIndex: idx,
      screenOffsetPx: idx * rowHeightPx - prevScrollTop,
    });
  }

  return {
    candidates,
    prevPinnedToBottom,
    prevScrollTop,
  };
}

export function resolveAnchoredScrollTop(params: {
  readonly anchor: CapturedScrollAnchor | null;
  readonly newRows: readonly RegisterDisplayItem[];
  readonly viewportClientHeight: number;
  readonly currentPinnedToBottom: boolean;
  readonly rowHeightPx: number;
  readonly headerHeightPx: number;
}): ResolvedScrollAction {
  const {
    anchor,
    newRows,
    viewportClientHeight,
    currentPinnedToBottom,
    rowHeightPx,
    headerHeightPx,
  } = params;

  if (newRows.length === 0) {
    return { mode: 'scroll-top', scrollTop: 0, pinnedToBottom: true };
  }

  if (!anchor) {
    return currentPinnedToBottom ? { mode: 'pin-bottom' } : { mode: 'none' };
  }

  const keyToNewIndex = new Map<string, number>();
  for (let i = 0; i < newRows.length; i++) {
    keyToNewIndex.set(getDisplayItemAnchorKey(newRows[i]), i);
  }

  let matched: { cand: ScrollAnchorCandidate; newIndex: number } | null = null;
  for (const cand of anchor.candidates) {
    const direct = keyToNewIndex.get(cand.primaryKey);
    if (direct !== undefined) {
      matched = { cand, newIndex: direct };
      break;
    }
    if (cand.fallbackKey !== undefined) {
      const fb = keyToNewIndex.get(cand.fallbackKey);
      if (fb !== undefined) {
        matched = { cand, newIndex: fb };
        break;
      }
    }
  }

  const bodyHeight = Math.max(rowHeightPx, viewportClientHeight - headerHeightPx);
  const maxScrollTop = Math.max(0, newRows.length * rowHeightPx - bodyHeight);

  if (!matched) {
    if (anchor.prevPinnedToBottom) {
      return { mode: 'pin-bottom' };
    }
    const clampedPrev = Math.min(maxScrollTop, Math.max(0, anchor.prevScrollTop));
    return {
      mode: 'scroll-top',
      scrollTop: clampedPrev,
      pinnedToBottom: maxScrollTop - clampedPrev <= 2,
    };
  }

  // If the user was pinned to the bottom and no rows were inserted/removed above the anchor
  // (e.g. a new transaction was simply appended at the bottom), stay pinned to the bottom.
  if (anchor.prevPinnedToBottom && matched.newIndex === matched.cand.oldIndex) {
    return { mode: 'pin-bottom' };
  }

  const rawTop = matched.newIndex * rowHeightPx - matched.cand.screenOffsetPx;
  const clampedTop = Math.min(maxScrollTop, Math.max(0, rawTop));
  const pinnedToBottom = maxScrollTop - clampedTop <= 2;

  return {
    mode: 'scroll-top',
    scrollTop: clampedTop,
    pinnedToBottom,
  };
}
