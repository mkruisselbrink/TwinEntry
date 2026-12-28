// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Lit `ReactiveController` extracting global command-event dispatch, keyboard shortcut
 * handling, schedule-occurrence entry, statement-import navigation, and reconciliation
 * milestone backup triggering from `<te-app>` to keep the root shell compact.
 */

import {
  isResolvedLedgerCommand,
  type IsoDate,
  type LedgerCommand,
  type LedgerState,
  type ScheduledCalendarOccurrence,
  type UpcomingScheduleOccurrence,
} from '@twinentry/core';
import { dispatchKeyboardShortcut } from '@twinentry/ui';
import type { ReactiveController, ReactiveControllerHost } from 'lit';
import type { TeWorkspaceOutlet } from '../routing/te-workspace-outlet.js';
import type { WorkspaceRouterController } from '../routing/workspace-router-controller.js';
import {
  isLedgerCommandEnvelope,
  type ConfirmActionRequest,
  type LedgerCommandEnvelope,
} from '../state/command-event.js';
import type { FilePersistenceController } from './file-persistence-controller.js';
import type { TeGlobalDialogs } from './te-global-dialogs.js';

/** Host dependencies required by {@link AppCommandController}. */
export interface AppCommandHostDeps {
  readonly persistence: FilePersistenceController;
  readonly router: WorkspaceRouterController;
  readonly getLedgerState: () => LedgerState;
  readonly getGlobalDialogs: () => TeGlobalDialogs | null;
  readonly getWorkspaceOutlet: () => TeWorkspaceOutlet | null;
  readonly showToast: (message: string, tone?: 'info' | 'error') => void;
}

/**
 * Shell `ReactiveController` coordinating child `ledger-command` events, confirmation
 * requests, global keyboard shortcuts, and milestone snapshot triggers.
 */
export class AppCommandController implements ReactiveController {
  private readonly host: ReactiveControllerHost & HTMLElement;
  private readonly deps: AppCommandHostDeps;

  constructor(host: ReactiveControllerHost & HTMLElement, deps: AppCommandHostDeps) {
    this.host = host;
    this.deps = deps;
    this.host.addController(this);
  }

  public hostConnected(): void {
    this.host.addEventListener('ledger-command', this.handleChildLedgerCommand as EventListener);
    this.host.addEventListener('request-confirm', this.handleRequestConfirm as EventListener);
    this.host.addEventListener(
      'open-reconciliation-report',
      this.handleOpenReconciliationReport as EventListener,
    );
  }

  public hostDisconnected(): void {
    this.host.removeEventListener('ledger-command', this.handleChildLedgerCommand as EventListener);
    this.host.removeEventListener('request-confirm', this.handleRequestConfirm as EventListener);
    this.host.removeEventListener(
      'open-reconciliation-report',
      this.handleOpenReconciliationReport as EventListener,
    );
  }

  private handleChildLedgerCommand = (
    ev: CustomEvent<LedgerCommandEnvelope | LedgerCommand>,
  ): void => {
    ev.stopPropagation();
    const detail = ev.detail;
    if (isLedgerCommandEnvelope(detail)) {
      detail.outcome = this.deps.persistence.dispatchCommand(detail.command, detail.txKey);
      if (
        detail.outcome.ok &&
        !isResolvedLedgerCommand(detail.command) &&
        detail.command.type === 'finish-reconciliation'
      ) {
        void this.deps.persistence.handleReconciliationFinished(detail.command.statementDate);
      }
      return;
    }
    const outcome = this.deps.persistence.dispatchCommand(detail);
    if (outcome.ok && !isResolvedLedgerCommand(detail) && detail.type === 'finish-reconciliation') {
      void this.deps.persistence.handleReconciliationFinished(detail.statementDate);
    }
  };

  private handleRequestConfirm = (ev: CustomEvent<ConfirmActionRequest>): void => {
    ev.stopPropagation();
    this.deps.getGlobalDialogs()?.openConfirm(ev.detail);
  };

  private handleOpenReconciliationReport = (
    ev: CustomEvent<{ accountId: string; statementDate: IsoDate }>,
  ): void => {
    ev.stopPropagation();
    this.deps.router.openReconciliationReport(ev.detail.accountId, ev.detail.statementDate);
  };

  /** Executes a single `LedgerCommand` through `FilePersistenceController`. */
  public executeCommand(command: LedgerCommand): boolean {
    const outcome = this.deps.persistence.dispatchCommand(command);
    if (
      outcome.ok &&
      !isResolvedLedgerCommand(command) &&
      command.type === 'finish-reconciliation'
    ) {
      void this.deps.persistence.handleReconciliationFinished(command.statementDate);
    }
    return outcome.ok;
  }

  /** Global `keydown` handler wired into `ShellWindowController`. */
  public handleGlobalKeyDown = (ev: KeyboardEvent): void => {
    dispatchKeyboardShortcut(ev, {
      onSave: () => {
        if (this.deps.persistence.hasActiveBook) {
          void this.deps.persistence.saveOrExportBook();
        }
      },
      onQuickSwitch: () => this.deps.getGlobalDialogs()?.toggleQuickSwitcher(),
      onFindTransactions: () => this.deps.getGlobalDialogs()?.toggleFindTransactions(),
      onUndo: () => this.deps.persistence.undo(),
      onRedo: () => this.deps.persistence.redo(),
      onEscape: () => this.deps.getGlobalDialogs()?.closeQuickSwitcherIfOpen() ?? false,
      bindings: {
        n: () => {
          if (this.deps.persistence.hasActiveBook && this.deps.router.activeView === 'ledgers') {
            this.deps.getWorkspaceOutlet()?.openNewTransactionModal();
          }
        },
      },
    });
  };

  /** Enters a scheduled transaction occurrence directly or via `<te-enter-schedule-dialog>`. */
  public handleEnterScheduleOccurrence(
    occ: Pick<
      UpcomingScheduleOccurrence | ScheduledCalendarOccurrence,
      'scheduleId' | 'name' | 'rawDueDate' | 'adjustedDueDate'
    >,
    forceEditDialog: boolean = false,
  ): void {
    const sch = this.deps.getLedgerState().schedules[occ.scheduleId];
    if (forceEditDialog || (sch && !sch.fixed)) {
      void this.deps.getGlobalDialogs()?.openEnterScheduleOccurrence({
        scheduleId: occ.scheduleId,
        rawDueDate: occ.rawDueDate,
        adjustedDueDate: occ.adjustedDueDate,
      });
      return;
    }

    if (
      this.executeCommand({
        type: 'enter-schedule-occurrence',
        scheduleId: occ.scheduleId,
        rawDueDate: occ.rawDueDate,
        postDate: occ.adjustedDueDate,
      })
    ) {
      this.deps.showToast(`Entered scheduled transaction "${occ.name}"`);
    }
  }

  /** Enters all overdue auto-enter schedule occurrences in one undoable batch. */
  public handleBatchEnterOverdueAutoSchedules(
    overdue: readonly ScheduledCalendarOccurrence[],
  ): void {
    if (overdue.length === 0) return;
    const ok = this.executeCommand({
      type: 'batch',
      label: `Auto-enter ${overdue.length} overdue scheduled transactions`,
      commands: overdue.map((occ) => ({
        type: 'enter-schedule-occurrence' as const,
        scheduleId: occ.scheduleId,
        rawDueDate: occ.rawDueDate,
        postDate: occ.adjustedDueDate,
      })),
    });
    if (ok) {
      const noun = overdue.length === 1 ? 'scheduled transaction' : 'scheduled transactions';
      this.deps.showToast(`Entered ${overdue.length} overdue ${noun} (Undo available)`);
    }
  }

  /** Handles statement-import completion by showing a toast and navigating to the register. */
  public handleStatementImported = (e: CustomEvent<{ count: number; accountId: string }>): void => {
    const { count, accountId } = e.detail;
    this.deps.showToast(
      `Imported ${count} statement ${count === 1 ? 'transaction' : 'transactions'} (Undo available)`,
    );
    if (accountId && this.deps.router.activeView !== 'ledgers') {
      this.deps.router.navigateTo('ledgers', accountId);
    }
  };
}
