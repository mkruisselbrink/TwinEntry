// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Self-contained Account Register Pane (`<te-ledger-pane>`) coordinating:
 * - Register filter & action toolbar (`<te-ledger-toolbar>`),
 * - Statement Reconciliation bar (`<te-reconcile-bar>`),
 * - Virtualized 50k+ row ledger (`<te-virtual-ledger>`),
 * - Bulk edit bar (`<te-ledger-bulk-bar>`), and
 * - Register-scoped modal dialogs (`<te-ledger-dialogs>`).
 */

import {
  currencySpecForCommodity,
  isInvestmentTransaction,
  isTransactionVoided,
  isVoidReversalTransaction,
  smallestFractionForCommodity,
  type Account,
  type IsoDate,
  type LedgerState,
  type RegisterRow,
  type RegisterSortCriterion,
  type RegisterStatusFilter,
} from '@twinentry/core';
import '@twinentry/ui/define/te-toast';
import '@twinentry/ui/define/te-virtual-ledger';
import { teTokensCss, type TeVirtualLedger } from '@twinentry/ui';
import { LitElement, html, nothing, type PropertyValues } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { loadAppSettings } from '../../state/app-settings.js';
import { LastEnteredDateStore } from '../../state/last-entered-date.js';
import {
  ReconciliationDraftStore,
  type ReconciliationDraftMap,
} from '../../state/reconciliation-drafts.js';
import type { LedgerFilterSpec } from '../../state/workspace-state.js';
import { downloadFilteredRegisterCsv } from './ledger-display-slice.js';
import { LedgerViewController } from './ledger-view-controller.js';
import './te-ledger-bulk-bar.js';
import './te-ledger-dialogs.js';
import type { TeLedgerDialogs } from './te-ledger-dialogs.js';
import { teLedgerPaneCss } from './te-ledger-pane.css.js';
import './te-ledger-toolbar.js';
import './te-ledger-upcoming-strip.js';
import './te-reconcile-bar.js';
import type { ReconcileSetupConfirmedDetail } from './te-reconcile-setup-dialog.js';

/**
 * Single-account ledger workspace pane (`<te-ledger-pane>`) combining toolbar, reconciliation bar, virtual register, and entry dialogs.
 *
 * @fires filter-account-reconciliation - Bubbled from `<te-reconciliations-dialog>` when filtering by a reconciliation statement.
 */
@customElement('te-ledger-pane')
export class TeLedgerPane extends LitElement {
  static styles = [teTokensCss, teLedgerPaneCss];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ type: String })
  public accountId = 'A000001';

  @property({ type: String })
  public referenceDate: IsoDate = '';

  @property({ attribute: false })
  public externalFilter: LedgerFilterSpec = {};

  @property({ type: Boolean })
  public showReconciliationDividers = true;

  @property({ attribute: false })
  public reconciliationDrafts: ReconciliationDraftStore = new ReconciliationDraftStore();

  @property({ attribute: false })
  public reconciliationDraftsSnapshot?: ReconciliationDraftMap;

  @property({ attribute: false })
  public lastEnteredDates: LastEnteredDateStore = new LastEnteredDateStore();

  private readonly viewCtrl = new LedgerViewController(this);

  private get dialogsEl(): TeLedgerDialogs | null {
    return this.renderRoot.querySelector<TeLedgerDialogs>('te-ledger-dialogs');
  }

  private get currentAccount(): Account | undefined {
    return this.ledgerState?.accounts[this.accountId];
  }

  protected override willUpdate(changed: PropertyValues): void {
    this.viewCtrl.syncOnWillUpdate(changed);
  }

  protected override updated(changed: PropertyValues): void {
    super.updated(changed);
    const virtualLedger = this.renderRoot.querySelector<TeVirtualLedger>('te-virtual-ledger');
    if (!virtualLedger) return;

    if (changed.has('externalFilter') && this.externalFilter?.focusTransactionId) {
      queueMicrotask(() => virtualLedger.scrollToSelectedRow());
    } else if (changed.has('accountId')) {
      queueMicrotask(() => virtualLedger.scrollToBottom());
    }
  }

  /** Opens the new-transaction dialog (standard or investment) for the active register account. */
  public openNewTransactionModal(): void {
    this.dialogsEl?.openNewTransaction();
  }

  private emitPaneEvent<T>(name: string, detail?: T): void {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }

  private handleEditRow(row: RegisterRow): void {
    this.viewCtrl.setSelectedRow(row.transactionId, row.splitId);
    this.dialogsEl?.openEditTransaction(row.transactionId);
  }

  protected override render() {
    if (!this.ledgerState) return nothing;
    const acct = this.currentAccount;
    if (!acct) {
      return html`<div class="empty-ledger">Select an open account to view its register.</div>`;
    }

    const vc = this.viewCtrl;
    const activeRec = vc.activeReconciliation;
    const ccy = acct.currencyId;
    const ccySpec = currencySpecForCommodity(this.ledgerState, ccy);
    const sf = smallestFractionForCommodity(this.ledgerState, ccy);
    const hasActiveDrilldown = Boolean(
      this.externalFilter.categoryId ||
      this.externalFilter.payeeId ||
      this.externalFilter.tagId ||
      this.externalFilter.startDate ||
      this.externalFilter.endDate ||
      this.externalFilter.reconcileStatementFilter,
    );
    const selectedTx = vc.selectedTransactionId
      ? this.ledgerState.transactions[vc.selectedTransactionId]
      : undefined;
    const selectedIsVoidOrReversal = Boolean(
      selectedTx &&
      (isTransactionVoided(this.ledgerState, selectedTx) || isVoidReversalTransaction(selectedTx)),
    );
    const selectedIsInvestment = Boolean(
      selectedTx && isInvestmentTransaction(this.ledgerState, selectedTx),
    );
    const selectedVoidMode = !selectedTx ? 'none' : selectedIsVoidOrReversal ? 'unvoid' : 'void';

    return html`
      <te-ledger-toolbar
        .ledgerState=${this.ledgerState}
        .account=${acct}
        .referenceDate=${this.referenceDate}
        .searchQuery=${vc.searchQuery}
        .statusFilter=${vc.statusFilter}
        .searchAllAccounts=${vc.searchAllAccounts}
        .showReconciliationDividers=${this.showReconciliationDividers}
        .showUpcomingSchedules=${vc.showUpcomingSchedules}
        .hasActiveDrilldown=${hasActiveDrilldown}
        .isReconciling=${Boolean(activeRec)}
        .canEditSelected=${Boolean(selectedTx)}
        .selectedIsInvestment=${selectedIsInvestment}
        .selectedVoidMode=${selectedVoidMode}
        .canVoidSelected=${Boolean(selectedTx && !selectedIsInvestment && !selectedIsVoidOrReversal)}
        .voidDisabledReason=${selectedIsInvestment ? 'Investment transactions cannot be voided' : ''}
        .needsReviewOnly=${vc.needsReviewOnly}
        .needsReviewCount=${vc.cachedNeedsReviewCount}
        .sortCriteria=${vc.sortCriteria}
        @select-account=${(e: CustomEvent<{ accountId: string }>) =>
          this.emitPaneEvent('account-change', { accountId: e.detail.accountId })}
        @search-change=${(e: CustomEvent<{ query: string }>) => vc.setSearchQuery(e.detail.query)}
        @status-change=${(e: CustomEvent<{ status: RegisterStatusFilter }>) =>
          vc.setStatusFilter(e.detail.status)}
        @register-sort-change=${(
          e: CustomEvent<{ criteria: readonly RegisterSortCriterion[] }>,
        ) => {
          e.stopPropagation();
          vc.setSortCriteria(e.detail.criteria);
        }}
        @toggle-all-accounts=${(e: CustomEvent<{ checked: boolean }>) =>
          vc.setSearchAllAccounts(e.detail.checked)}
        @toggle-needs-review=${(e: CustomEvent<{ checked: boolean }>) =>
          vc.setNeedsReviewOnly(e.detail.checked)}
        @toggle-dividers=${(e: CustomEvent<{ checked: boolean }>) =>
          this.emitPaneEvent('toggle-reconciliation-dividers', { checked: e.detail.checked })}
        @toggle-upcoming=${(e: CustomEvent<{ checked: boolean }>) =>
          vc.setShowUpcomingSchedules(e.detail.checked)}
        @clear-drilldown=${() => this.emitPaneEvent('clear-drilldown-filter')}
        @open-loan-details=${() => this.dialogsEl?.openLoanDetails(acct.id)}
        @open-statement-import=${() =>
          this.emitPaneEvent('open-statement-import', { accountId: acct.id })}
        @open-reconciliations=${() => this.dialogsEl?.openReconciliations(acct.id)}
        @open-reconcile-setup=${() => this.dialogsEl?.openReconcileSetup()}
        @export-csv=${() =>
          downloadFilteredRegisterCsv(this.ledgerState, acct, vc.cachedRows, vc.searchAllAccounts)}
        @edit-selected=${() => {
          if (vc.selectedTransactionId) {
            this.dialogsEl?.openEditTransaction(vc.selectedTransactionId);
          }
        }}
        @duplicate-selected=${() => vc.duplicateSelectedTransaction()}
        @move-selected=${() => {
          if (vc.selectedTransactionId) {
            this.dialogsEl?.openMoveAccount(vc.selectedTransactionId);
          }
        }}
        @schedule-selected=${() => {
          if (vc.selectedTransactionId) {
            this.dialogsEl?.openScheduleFromTransaction(vc.selectedTransactionId);
          }
        }}
        @save-template-selected=${() => {
          if (vc.selectedTransactionId) {
            this.dialogsEl?.openSaveTemplate(vc.selectedTransactionId);
          }
        }}
        @void-selected=${() => {
          if (vc.selectedTransactionId) {
            this.dialogsEl?.requestVoidTransaction(vc.selectedTransactionId);
          }
        }}
        @unvoid-selected=${() => {
          if (vc.selectedTransactionId) {
            this.dialogsEl?.unvoidTransaction(vc.selectedTransactionId);
          }
        }}
        @new-deposit-slip=${() => this.dialogsEl?.openDepositSlip()}
        @new-transaction=${() => this.openNewTransactionModal()}
      ></te-ledger-toolbar>
      ${
        activeRec
          ? html`
              <te-reconcile-bar
                .ledgerState=${this.ledgerState}
                .account=${acct}
                .statementDate=${activeRec.statementDate}
                .endingBalance=${activeRec.endingBalance}
                .hideReconciled=${activeRec.hideReconciled}
                @toggle-hide-reconciled=${(e: CustomEvent<{ checked: boolean }>) => {
                  const cur = vc.activeReconciliation;
                  if (cur) {
                    this.reconciliationDrafts.set(acct.id, {
                      ...cur,
                      hideReconciled: e.detail.checked,
                    });
                  }
                }}
                @edit-reconcile-setup=${() => this.dialogsEl?.openReconcileSetup()}
                @close-reconcile=${() => this.reconciliationDrafts.clear(acct.id)}
              ></te-reconcile-bar>
            `
          : nothing
      }
      ${
        vc.selectedRowKeys.size > 0
          ? html`
              <te-ledger-bulk-bar
                .ledgerState=${this.ledgerState}
                .account=${acct}
                .selectedRowKeys=${vc.selectedRowKeys}
                @clear-selection=${() => vc.clearBulkSelection()}
                @bulk-feedback=${(e: CustomEvent<{ message: string; tone: 'info' | 'error' }>) =>
                  vc.showFeedback(e.detail.message, e.detail.tone)}
              ></te-ledger-bulk-bar>
            `
          : nothing
      }

      <div class="ledger-wrap" data-doc-region="ledger-grid">
        <te-virtual-ledger
          .rows=${vc.displayItems}
          .accountType=${acct.type}
          .activeReconcileStatementDate=${activeRec?.statementDate ?? ''}
          .currencyId=${ccy}
          .currencySpec=${ccySpec}
          .smallestFraction=${sf}
          .selectedTransactionId=${vc.selectedTransactionId}
          .selectedSplitId=${vc.selectedSplitId}
          .selectedRowKeys=${vc.selectedRowKeys}
          .tagsById=${this.ledgerState.tags}
          .payeesById=${this.ledgerState.payees}
          ariaLabel="${acct.name} register"
          @select-row=${(e: CustomEvent<RegisterRow>) =>
            vc.setSelectedRow(e.detail.transactionId, e.detail.splitId)}
          @bulk-selection-change=${(e: CustomEvent<{ selectedKeys: readonly string[] }>) =>
            vc.setSelectedRowKeys(e.detail.selectedKeys)}
          @accept-row-import=${(e: CustomEvent<{ transactionId: string }>) =>
            vc.acceptRowImport(e.detail.transactionId)}
          @unmatch-row-import=${(e: CustomEvent<{ transactionId: string; accountId: string }>) =>
            vc.unmatchRowImport(e.detail.transactionId, e.detail.accountId)}
          @edit-row=${(e: CustomEvent<RegisterRow>) => this.handleEditRow(e.detail)}
          @toggle-reconcile=${(e: CustomEvent<RegisterRow>) => vc.toggleRowReconcile(e.detail)}
          @navigate-counter-account=${(
            e: CustomEvent<{ accountId: string; transactionId: string; splitId: string }>,
          ) => this.emitPaneEvent('open-account-ledger', e.detail)}
          @navigate-payee=${(e: CustomEvent<{ payeeId: string; transactionId: string }>) =>
            this.emitPaneEvent('open-payee', e.detail)}
          @select-reconcile-divider=${(e: CustomEvent<{ statementDate: IsoDate }>) =>
            this.emitPaneEvent('open-reconciliation-report', {
              accountId: acct.id,
              statementDate: e.detail.statementDate,
            })}
        ></te-virtual-ledger>
      </div>

      ${
        vc.showUpcomingSchedules
          ? html`
              <te-ledger-upcoming-strip
                .ledgerState=${this.ledgerState}
                .account=${acct}
                .referenceDate=${this.referenceDate}
              ></te-ledger-upcoming-strip>
            `
          : nothing
      }

      <te-ledger-dialogs
        .ledgerState=${this.ledgerState}
        .account=${acct}
        .referenceDate=${this.referenceDate}
        .activeReconciliation=${activeRec}
        .lastEnteredDates=${this.lastEnteredDates}
        @ledger-feedback=${(e: CustomEvent<{ message: string; tone: 'info' | 'error' }>) =>
          vc.showFeedback(e.detail.message, e.detail.tone)}
        @reconcile-setup-confirmed=${(e: CustomEvent<ReconcileSetupConfirmedDetail>) => {
          this.reconciliationDrafts.set(acct.id, {
            statementDate: e.detail.statementDate,
            endingBalance: e.detail.endingBalance,
            hideReconciled:
              vc.activeReconciliation?.hideReconciled ??
              e.detail.hideReconciled ??
              loadAppSettings().defaultHideReconciled,
          });
        }}
      ></te-ledger-dialogs>

      <te-toast
        .message=${vc.toastMessage}
        .tone=${vc.toastTone}
        .seq=${vc.toastSeq}
        @dismiss-toast=${() => vc.dismissToast()}
      ></te-toast>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-ledger-pane': TeLedgerPane;
  }
}
