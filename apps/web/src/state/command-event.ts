// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Synchronous, error-aware DOM command event bridge between child Lit views and `<te-app>`.
 *
 * Because `HTMLElement.dispatchEvent` invokes ancestor event listeners synchronously,
 * `<te-app>` populates `envelope.outcome` before `emitLedgerCommand` returns — giving
 * forms immediate access to `createdIds` and preventing form resets on validation errors.
 */

import type { LedgerCommand } from '@twinentry/core';
import type { DispatchResult } from '@twinentry/state';

export type CommandDispatchOutcome =
  | { readonly ok: true; readonly result: DispatchResult }
  | { readonly ok: false; readonly error: string };

export interface LedgerCommandEnvelope {
  readonly __teCommandEnvelope: true;
  readonly command: LedgerCommand;
  readonly txKey?: string;
  outcome?: CommandDispatchOutcome;
}

export function isLedgerCommandEnvelope(
  detail: unknown
): detail is LedgerCommandEnvelope {
  return Boolean(
    detail &&
      typeof detail === 'object' &&
      '__teCommandEnvelope' in detail &&
      (detail as LedgerCommandEnvelope).__teCommandEnvelope === true
  );
}

export function emitLedgerCommand(
  host: EventTarget & HTMLElement,
  command: LedgerCommand,
  txKey?: string
): CommandDispatchOutcome {
  const envelope: LedgerCommandEnvelope = {
    __teCommandEnvelope: true,
    command,
    txKey,
  };
  host.dispatchEvent(
    new CustomEvent<LedgerCommandEnvelope>('ledger-command', {
      detail: envelope,
      bubbles: true,
      composed: true,
    })
  );
  return (
    envelope.outcome ?? {
      ok: false,
      error: 'Command was not handled by an active ledger session.',
    }
  );
}

export interface ConfirmActionRequest {
  readonly title: string;
  readonly message: string;
  readonly confirmLabel?: string;
  readonly onConfirm: () => void;
}

export function requestActionConfirmation(
  host: EventTarget & HTMLElement,
  request: ConfirmActionRequest
): void {
  host.dispatchEvent(
    new CustomEvent<ConfirmActionRequest>('request-confirm', {
      detail: request,
      bubbles: true,
      composed: true,
    })
  );
}
