// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure Lit workspace-view router renderer for `<te-app>`.
 */

import type {
  Account,
  ConsistencyNavigationTarget,
  IsoDate,
  LedgerState,
  TransactionFilterSpec,
} from '@twinentry/core';
import { html, nothing, type TemplateResult } from 'lit';
import type { AppDialogId } from './routes.js';
import type { ConfirmActionRequest } from '../state/command-event.js';
import type { LedgerFilterSpec, NavSection } from '../state/workspace-state.js';
import type {
  BudgetReportTarget,
  PendingReportFilterTarget,
  ReconciliationReportTarget,
} from '../features/reports/te-reports-view.js';

export interface MainWorkspaceViewParams {
  readonly activeView: NavSection;
  readonly routeLoaded: boolean;
  readonly ledgerState: LedgerState;
  readonly referenceDate: IsoDate;
  readonly activeAccountId: string;
  readonly splitAccountId: string | null;
  readonly focusedPayeeId: string;
  readonly inProgressReconciliationAccountIds: ReadonlySet<string>;
  readonly reconciliationReportTarget: ReconciliationReportTarget | undefined;
  readonly budgetReportTarget: BudgetReportTarget | undefined;
  readonly pendingReportFilter: PendingReportFilterTarget | undefined;
  readonly renderLedgerPane: (accountId: string, isSplitPane: boolean) => TemplateResult;
  readonly onOpenAccountLedgerAt: (
    accountId: string,
    transactionId?: string,
    splitId?: string,
  ) => void;
  readonly onNavigateTo: (view: NavSection, accountId?: string, clearDrilldown?: boolean) => void;
  readonly onApplyDrilldown: (filter: LedgerFilterSpec, accountId: string) => void;
  readonly onOpenBudgetVsActual: (budgetId: string) => void;
}

export function renderMainWorkspaceView(p: MainWorkspaceViewParams): TemplateResult {
  if (!p.routeLoaded) {
    return html`<div class="workspace-loading" aria-busy="true"></div>`;
  }

  const handleOpenAccount = (
    e: CustomEvent<{ accountId: string; transactionId?: string; splitId?: string }>,
  ) => p.onOpenAccountLedgerAt(e.detail.accountId, e.detail.transactionId, e.detail.splitId);

  switch (p.activeView) {
    case 'home':
      return html`
        <te-home-view
          .ledgerState=${p.ledgerState}
          .referenceDate=${p.referenceDate}
          .inProgressReconciliationAccountIds=${p.inProgressReconciliationAccountIds}
          @open-account-ledger=${handleOpenAccount}
          @navigate-view=${(e: CustomEvent<{ view: NavSection }>) => p.onNavigateTo(e.detail.view)}
        ></te-home-view>
      `;

    case 'ledgers':
      return p.splitAccountId
        ? html`
            <div class="split-ledgers">
              ${p.renderLedgerPane(p.activeAccountId, false)}
              ${p.renderLedgerPane(p.splitAccountId, true)}
            </div>
          `
        : p.renderLedgerPane(p.activeAccountId, false);

    case 'accounts':
      return html`
        <te-accounts-view
          .ledgerState=${p.ledgerState}
          .referenceDate=${p.referenceDate}
          .inProgressReconciliationAccountIds=${p.inProgressReconciliationAccountIds}
          @open-account-ledger=${handleOpenAccount}
          @filter-account-reconciliation=${(
            e: CustomEvent<{
              accountId: string;
              filterToken: LedgerFilterSpec['reconcileStatementFilter'];
            }>,
          ) =>
            p.onApplyDrilldown(
              { reconcileStatementFilter: e.detail.filterToken },
              e.detail.accountId,
            )}
        ></te-accounts-view>
      `;

    case 'institutions':
      return html`<te-institutions-view .ledgerState=${p.ledgerState}></te-institutions-view>`;

    case 'categories':
      return html`
        <te-categories-view
          .ledgerState=${p.ledgerState}
          .referenceDate=${p.referenceDate}
          @open-account-ledger=${handleOpenAccount}
        ></te-categories-view>
      `;

    case 'payees':
      return html`
        <te-payees-view
          .ledgerState=${p.ledgerState}
          .initialPayeeId=${p.focusedPayeeId}
          @open-account-ledger=${handleOpenAccount}
        ></te-payees-view>
      `;

    case 'tags':
      return html`
        <te-tags-view
          .ledgerState=${p.ledgerState}
          @open-account-ledger=${handleOpenAccount}
        ></te-tags-view>
      `;

    case 'scheduled':
      return html`
        <te-schedules-view
          .ledgerState=${p.ledgerState}
          .referenceDate=${p.referenceDate}
        ></te-schedules-view>
      `;

    case 'investments':
      return html`
        <te-investments-view
          .ledgerState=${p.ledgerState}
          .referenceDate=${p.referenceDate}
        ></te-investments-view>
      `;

    case 'prices':
      return html`
        <te-prices-view
          .ledgerState=${p.ledgerState}
          .referenceDate=${p.referenceDate}
        ></te-prices-view>
      `;

    case 'budgets':
      return html`
        <te-budgets-view
          .ledgerState=${p.ledgerState}
          .referenceDate=${p.referenceDate}
          @open-budget-vs-actual=${(e: CustomEvent<{ budgetId: string }>) =>
            p.onOpenBudgetVsActual(e.detail.budgetId)}
        ></te-budgets-view>
      `;

    case 'reports':
      return html`
        <te-reports-view
          .ledgerState=${p.ledgerState}
          .referenceDate=${p.referenceDate}
          .reconciliationTarget=${p.reconciliationReportTarget}
          .budgetTarget=${p.budgetReportTarget}
          .pendingFilterTarget=${p.pendingReportFilter}
          @report-drilldown=${(e: CustomEvent<LedgerFilterSpec>) =>
            p.onApplyDrilldown(e.detail, p.activeAccountId)}
          @jump-to-transaction=${(
            e: CustomEvent<{ accountId: string; transactionId: string; splitId?: string }>,
          ) =>
            p.onOpenAccountLedgerAt(e.detail.accountId, e.detail.transactionId, e.detail.splitId)}
          @open-account-ledger=${handleOpenAccount}
          @filter-account-reconciliation=${(
            e: CustomEvent<{
              accountId: string;
              filterToken: LedgerFilterSpec['reconcileStatementFilter'];
            }>,
          ) =>
            p.onApplyDrilldown(
              { reconcileStatementFilter: e.detail.filterToken },
              e.detail.accountId,
            )}
        ></te-reports-view>
      `;
  }
}

export interface GlobalAppDialogsParams {
  readonly ledgerState: LedgerState;
  readonly referenceDate: IsoDate;
  readonly hasActiveBook: boolean;
  readonly isDialogLoaded: (id: AppDialogId) => boolean;
  readonly dialogBusy: boolean;
  readonly quickSwitchOpen: boolean;
  readonly findTransactionsOpen: boolean;
  readonly consistencyCheckOpen: boolean;
  readonly statementImportOpen: boolean;
  readonly statementImportAccountId: string;
  readonly conflictModalOpen: boolean;
  readonly conflictMessage: string;
  readonly confirmRequest: ConfirmActionRequest | null;
  readonly toastMessage: string;
  readonly toastTone: 'info' | 'error';
  readonly toastSeq: number;
  readonly onDismissToast: () => void;
  readonly onCloseQuickSwitch: () => void;
  readonly onOpenFindTransactions: () => void;
  readonly onCloseFindTransactions: () => void;
  readonly onOpenConsistencyCheck: () => void;
  readonly onCloseConsistencyCheck: () => void;
  readonly onOpenStatementImport: (accountId?: string) => void;
  readonly onCloseStatementImport: () => void;
  readonly onStatementImported: (count: number, accountId: string) => void;
  readonly onQuickSelectAccount: (account: Account) => void;
  readonly onJumpToTransaction: (
    accountId: string,
    transactionId: string,
    splitId?: string,
  ) => void;
  readonly onSaveFilterAsReport: (filter: TransactionFilterSpec) => void;
  readonly onOpenConsistencyTarget: (target: ConsistencyNavigationTarget) => void;
  readonly onConsistencyRepaired: (count: number) => void;
  readonly onCloseConflict: () => void;
  readonly onMergeConflict: () => void;
  readonly onOverwriteConflict: () => void;
  readonly onCancelConfirm: () => void;
  readonly onAcceptConfirm: () => void;
}

export function renderGlobalAppDialogs(p: GlobalAppDialogsParams): TemplateResult {
  return html`
    ${p.dialogBusy ? html`<div class="dialog-loading" aria-busy="true"></div>` : nothing}
    ${
      p.isDialogLoaded('quick-switcher')
        ? html`
            <te-quick-switcher
              .open=${p.quickSwitchOpen}
              .accounts=${p.ledgerState.accounts}
              @close-quick-switch=${p.onCloseQuickSwitch}
              @open-find-transactions=${p.onOpenFindTransactions}
              @open-consistency-check=${p.onOpenConsistencyCheck}
              @open-statement-import=${() => p.onOpenStatementImport()}
              @quick-select-account=${(e: CustomEvent<{ account: Account }>) =>
                p.onQuickSelectAccount(e.detail.account)}
            ></te-quick-switcher>
          `
        : nothing
    }
    ${
      p.isDialogLoaded('find-transactions')
        ? html`
            <te-find-transactions-dialog
              .open=${p.findTransactionsOpen}
              .ledgerState=${p.ledgerState}
              .referenceDate=${p.referenceDate}
              @close-find-transactions=${p.onCloseFindTransactions}
              @jump-to-transaction=${(
                e: CustomEvent<{ accountId: string; transactionId: string; splitId?: string }>,
              ) =>
                p.onJumpToTransaction(e.detail.accountId, e.detail.transactionId, e.detail.splitId)}
              @save-filter-as-report=${(e: CustomEvent<{ filter: TransactionFilterSpec }>) =>
                p.onSaveFilterAsReport(e.detail.filter)}
            ></te-find-transactions-dialog>
          `
        : nothing
    }
    ${
      p.isDialogLoaded('consistency-check')
        ? html`
            <te-consistency-check-dialog
              .open=${p.consistencyCheckOpen}
              .ledgerState=${p.ledgerState}
              .referenceDate=${p.referenceDate}
              @close-consistency-check=${p.onCloseConsistencyCheck}
              @open-consistency-target=${(
                e: CustomEvent<{ target: ConsistencyNavigationTarget }>,
              ) => p.onOpenConsistencyTarget(e.detail.target)}
              @consistency-repaired=${(e: CustomEvent<{ count: number }>) =>
                p.onConsistencyRepaired(e.detail.count)}
            ></te-consistency-check-dialog>
          `
        : nothing
    }
    ${
      p.isDialogLoaded('statement-import')
        ? html`
            <te-statement-import-dialog
              .open=${p.statementImportOpen}
              .ledgerState=${p.ledgerState}
              .initialAccountId=${p.statementImportAccountId}
              @close-statement-import=${p.onCloseStatementImport}
              @statement-imported=${(e: CustomEvent<{ count: number; accountId: string }>) =>
                p.onStatementImported(e.detail.count, e.detail.accountId)}
            ></te-statement-import-dialog>
          `
        : nothing
    }
    ${
      p.isDialogLoaded('conflict')
        ? html`
            <te-conflict-dialog
              .open=${p.conflictModalOpen}
              .message=${p.conflictMessage}
              @close-conflict=${p.onCloseConflict}
              @merge-conflict=${p.onMergeConflict}
              @overwrite-conflict=${p.onOverwriteConflict}
            ></te-conflict-dialog>
          `
        : nothing
    }
    ${
      p.isDialogLoaded('confirm')
        ? html`
            <te-confirm-dialog
              .open=${p.confirmRequest !== null}
              .modalTitle=${p.confirmRequest?.title ?? 'Confirm Action'}
              .message=${p.confirmRequest?.message ?? ''}
              .confirmLabel=${p.confirmRequest?.confirmLabel ?? 'Confirm'}
              @cancel-confirm=${p.onCancelConfirm}
              @accept-confirm=${p.onAcceptConfirm}
            ></te-confirm-dialog>
          `
        : nothing
    }
    ${
      p.isDialogLoaded('enter-schedule')
        ? html`<te-enter-schedule-dialog .ledgerState=${p.ledgerState}></te-enter-schedule-dialog>`
        : nothing
    }

    <te-toast
      .message=${p.toastMessage}
      .tone=${p.toastTone}
      .seq=${p.toastSeq}
      @dismiss-toast=${p.onDismissToast}
    ></te-toast>
  `;
}

export type { TransactionFilterSpec };
