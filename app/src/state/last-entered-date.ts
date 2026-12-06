// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Per-account, idle-expiring session tracker for the last created transaction date.
 *
 * Precedence (`resolveDefaultDate`):
 * 1. Most recently created transaction `postDate` in `accountId` if recorded within the
 *    last 30 minutes (`IDLE_EXPIRY_MS`),
 * 2. Active in-progress reconciliation `statementDate` (when reconciling and nothing was
 *    entered in this account within the last 30 minutes),
 * 3. `referenceDate` (Today).
 */

import { isValidIsoDate, type IsoDate } from '@twinentry/core';

export const LAST_ENTERED_DATE_IDLE_MS = 30 * 60 * 1000;

interface RecordedAccountDate {
  readonly postDate: IsoDate;
  readonly recordedAtMs: number;
}

/** In-memory per-account sticky transaction date store with a 30-minute expiration window. */
export class LastEnteredDateStore {
  private readonly byAccount = new Map<string, RecordedAccountDate>();
  private readonly nowMs: () => number;
  private readonly idleExpiryMs: number;

  constructor(options?: { readonly nowMs?: () => number; readonly idleExpiryMs?: number }) {
    this.nowMs = options?.nowMs ?? (() => Date.now());
    this.idleExpiryMs = options?.idleExpiryMs ?? LAST_ENTERED_DATE_IDLE_MS;
  }

  public record(accountId: string, postDate: IsoDate): void {
    if (!accountId || !isValidIsoDate(postDate)) return;
    this.byAccount.set(accountId, {
      postDate,
      recordedAtMs: this.nowMs(),
    });
  }

  public resolveDefaultDate(
    accountId: string,
    activeStatementDate: IsoDate | undefined,
    referenceDate: IsoDate,
  ): IsoDate {
    const entry = accountId ? this.byAccount.get(accountId) : undefined;
    if (entry) {
      const elapsed = this.nowMs() - entry.recordedAtMs;
      if (elapsed >= 0 && elapsed <= this.idleExpiryMs) {
        return entry.postDate;
      }
      this.byAccount.delete(accountId);
    }
    if (activeStatementDate && isValidIsoDate(activeStatementDate)) {
      return activeStatementDate;
    }
    return referenceDate;
  }

  public clearAll(): void {
    this.byAccount.clear();
  }
}
