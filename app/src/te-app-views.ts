// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure Lit workspace-view router renderer for `<te-app>`.
 */

import type { IsoDate, LedgerState, TransactionFilterSpec } from '@twinentry/core';
import { html, type TemplateResult } from 'lit';
import type { LedgerFilterSpec, NavSection } from './state/workspace-state.js';
import type {
  BudgetReportTarget,
  PendingReportFilterTarget,
  ReconciliationReportTarget,
} from './views/reports-view.js';

export interface MainWorkspaceViewParams {
  readonly activeView: NavSection;
  readonly ledgerState: LedgerState;
  readonly referenceDate: IsoDate;
  readonly activeAccountId: string;
  readonly splitAccountId: string | null;
  readonly focusedPayeeId: string;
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
  const handleOpenAccount = (
    e: CustomEvent<{ accountId: string; transactionId?: string; splitId?: string }>,
  ) => p.onOpenAccountLedgerAt(e.detail.accountId, e.detail.transactionId, e.detail.splitId);

  switch (p.activeView) {
    case 'home':
      return html`
        <te-home-view
          .ledgerState=${p.ledgerState}
          .referenceDate=${p.referenceDate}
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

export type { TransactionFilterSpec };
