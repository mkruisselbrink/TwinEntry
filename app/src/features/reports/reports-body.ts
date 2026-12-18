// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure report-body dispatcher (`renderReportCanvasBody`) routing `<te-reports-view>`'s
 * active `ReportKind` to its dedicated Web Component or summary/pivot panel renderer.
 */

import type {
  AccountBalanceGroupBy,
  IsoDate,
  LedgerState,
  ReportDetailLevel,
  ReportKind,
  SavedReportConfig,
  TransactionFilterSpec,
  TransactionReportGroupBy,
} from '@twinentry/core';
import { html } from 'lit';
import {
  renderCategoriesPanel,
  renderIncomeExpensePanel,
  renderInvestmentReportPanel,
  renderNetWorthPanel,
  renderPayeeSummaryPanel,
  renderTagSummaryPanel,
  type ReportPanelContext,
} from './report-panels.js';
import './te-account-balances-report.js';
import './te-budget-vs-actual-report.js';
import './te-capital-gains-report.js';
import './te-reconciliation-report.js';
import './te-transaction-report.js';

export interface ReportCanvasBodyParams {
  readonly reportKind: ReportKind;
  readonly ledgerState: LedgerState;
  readonly referenceDate: IsoDate;
  readonly startDate: IsoDate;
  readonly endDate: IsoDate;
  readonly safeEndDate: IsoDate;
  readonly effectiveTransactionFilter: TransactionFilterSpec;
  readonly nonDateFilter?: TransactionFilterSpec;
  readonly groupBy: TransactionReportGroupBy;
  readonly accountBalanceGroupBy: AccountBalanceGroupBy;
  readonly detailLevel: ReportDetailLevel;
  readonly hideTransactions: boolean;
  readonly convertCurrency: boolean;
  readonly includeUnused: boolean;
  readonly skipZero: boolean;
  readonly showColumnTotals: boolean;
  readonly saved?: SavedReportConfig;
  readonly reconciliationAccountId?: string;
  readonly reconciliationStatementDate?: IsoDate;
  readonly reconciliationSeq?: number;
  readonly budgetTargetId?: string;
  readonly budgetTargetSeq?: number;
  readonly buildPanelContext: () => ReportPanelContext;
  readonly onGroupByChange: (groupBy: TransactionReportGroupBy) => void;
  readonly onAccountBalanceGroupChange: (groupBy: AccountBalanceGroupBy) => void;
}

export function renderReportCanvasBody(p: ReportCanvasBodyParams) {
  if (p.reportKind === 'transactions') {
    return html`
      <te-transaction-report
        .ledgerState=${p.ledgerState}
        .filter=${p.effectiveTransactionFilter}
        .groupBy=${p.groupBy}
        .detailLevel=${p.detailLevel}
        .hideTransactions=${p.hideTransactions}
        @group-by-change=${(e: CustomEvent<{ groupBy: TransactionReportGroupBy }>) => {
          p.onGroupByChange(e.detail.groupBy);
        }}
      ></te-transaction-report>
    `;
  }
  if (p.reportKind === 'account-balances') {
    return html`
      <te-account-balances-report
        .ledgerState=${p.ledgerState}
        asOfDate=${p.safeEndDate}
        .groupBy=${p.accountBalanceGroupBy}
        .convertCurrency=${p.convertCurrency}
        .includeUnused=${p.includeUnused}
        .skipZero=${p.skipZero}
        .showColumnTotals=${p.showColumnTotals}
        .filter=${p.nonDateFilter}
        @account-balance-group-change=${(e: CustomEvent<{ groupBy: AccountBalanceGroupBy }>) => {
          p.onAccountBalanceGroupChange(e.detail.groupBy);
        }}
      ></te-account-balances-report>
    `;
  }
  if (p.reportKind === 'reconciliation') {
    return html`
      <te-reconciliation-report
        .ledgerState=${p.ledgerState}
        .initialAccountId=${p.reconciliationAccountId ?? ''}
        .initialStatementDate=${p.reconciliationStatementDate ?? ''}
        .targetSeq=${p.reconciliationSeq ?? 0}
      ></te-reconciliation-report>
    `;
  }
  if (p.reportKind === 'budget-vs-actual') {
    return html`
      <te-budget-vs-actual-report
        .ledgerState=${p.ledgerState}
        .referenceDate=${p.referenceDate}
        .initialBudgetId=${p.saved?.budgetId ?? p.budgetTargetId ?? ''}
        .targetSeq=${p.budgetTargetSeq ?? 0}
      ></te-budget-vs-actual-report>
    `;
  }
  if (p.reportKind === 'capital-gains') {
    return html`
      <te-capital-gains-report
        .ledgerState=${p.ledgerState}
        startDate=${p.startDate}
        endDate=${p.endDate}
      ></te-capital-gains-report>
    `;
  }
  const ctx = p.buildPanelContext();
  switch (p.reportKind) {
    case 'income-expense':
      return renderIncomeExpensePanel(ctx);
    case 'net-worth':
      return renderNetWorthPanel(ctx);
    case 'category-breakdown':
      return renderCategoriesPanel(ctx);
    case 'payee-summary':
      return renderPayeeSummaryPanel(ctx);
    case 'tag-summary':
      return renderTagSummaryPanel(ctx);
    default:
      return renderInvestmentReportPanel(ctx);
  }
}
