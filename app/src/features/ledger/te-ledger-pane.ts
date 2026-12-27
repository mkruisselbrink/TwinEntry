// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Self-contained Account Register Pane (`<te-ledger-pane>`) coordinating:
 * - Register filter toolbar (`<te-ledger-toolbar>`),
 * - Statement Reconciliation bar (`<te-reconcile-bar>`),
 * - Virtualized 50k+ row ledger (`<te-virtual-ledger>`), and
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
  type ReconcileState,
  type RegisterDisplayItem,
  type RegisterRow,
  type RegisterStatusFilter,
} from '@twinentry/core';
import '@twinentry/ui/define/te-toast';
import '@twinentry/ui/define/te-virtual-ledger';
import { teTokensCss, type TeVirtualLedger } from '@twinentry/ui';
import { LitElement, html, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { emitLedgerCommand } from '../../state/command-event.js';
import { LastEnteredDateStore } from '../../state/last-entered-date.js';
import {
  ReconciliationDraftStore,
  type InProgressReconciliation,
  type ReconciliationDraftMap,
} from '../../state/reconciliation-drafts.js';
import type { LedgerFilterSpec } from '../../state/workspace-state.js';
import {
  computeLedgerDisplaySlice,
  countNeedsReviewRows,
  downloadFilteredRegisterCsv,
} from './ledger-display-slice.js';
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

  @state() private searchQuery = '';
  @state() private statusFilter: RegisterStatusFilter = 'all';
  @state() private searchAllAccounts = false;
  @state() private needsReviewOnly = false;
  @state() private showUpcomingSchedules = false;
  @state() private selectedTransactionId = '';
  @state() private selectedSplitId = '';
  @state() private selectedRowKeys: ReadonlySet<string> = new Set();
  @state() private draftRevision = 0;
  @state() private toastMessage = '';
  @state() private toastTone: 'info' | 'error' = 'info';
  @state() private toastSeq = 0;

  private unsubDrafts?: () => void;
  private observedDraftStore?: ReconciliationDraftStore;
  private cachedRows: RegisterRow[] = [];
  private displayItems: readonly RegisterDisplayItem[] = [];
  private cachedNeedsReviewCount = 0;

  private get activeReconciliation(): InProgressReconciliation | null {
    return this.reconciliationDraftsSnapshot !== undefined
      ? (this.reconciliationDraftsSnapshot[this.accountId] ?? null)
      : this.reconciliationDrafts.get(this.accountId);
  }

  private get dialogsEl(): TeLedgerDialogs | null {
    return this.renderRoot.querySelector<TeLedgerDialogs>('te-ledger-dialogs');
  }

  private bindDraftStore(): void {
    if (this.reconciliationDraftsSnapshot !== undefined) {
      this.unsubDrafts?.();
      this.unsubDrafts = undefined;
      this.observedDraftStore = undefined;
      return;
    }
    if (this.observedDraftStore === this.reconciliationDrafts) return;
    this.unsubDrafts?.();
    this.observedDraftStore = this.reconciliationDrafts;
    this.unsubDrafts = this.reconciliationDrafts.subscribe(() => (this.draftRevision += 1));
  }

  public override connectedCallback(): void {
    super.connectedCallback();
    this.bindDraftStore();
  }

  public override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.unsubDrafts?.();
    this.unsubDrafts = undefined;
    this.observedDraftStore = undefined;
  }

  protected override willUpdate(changed: PropertyValues): void {
    if (changed.has('reconciliationDrafts') || changed.has('reconciliationDraftsSnapshot')) {
      this.bindDraftStore();
    }
    if (changed.has('accountId')) {
      this.selectedTransactionId = '';
      this.selectedSplitId = '';
      this.selectedRowKeys = new Set();
      this.needsReviewOnly = false;
    } else if (
      this.ledgerState &&
      this.selectedTransactionId &&
      !this.ledgerState.transactions[this.selectedTransactionId]
    ) {
      this.selectedTransactionId = '';
      this.selectedSplitId = '';
    }
    if (changed.has('externalFilter') && this.externalFilter) {
      this.applyExternalFilter(this.externalFilter);
    }
    const activeRec = this.activeReconciliation;
    if (
      this.ledgerState &&
      (changed.has('ledgerState') ||
        changed.has('accountId') ||
        changed.has('referenceDate') ||
        changed.has('externalFilter') ||
        changed.has('searchQuery') ||
        changed.has('statusFilter') ||
        changed.has('searchAllAccounts') ||
        changed.has('needsReviewOnly') ||
        changed.has('reconciliationDrafts') ||
        changed.has('reconciliationDraftsSnapshot') ||
        changed.has('draftRevision') ||
        changed.has('showReconciliationDividers'))
    ) {
      const slice = computeLedgerDisplaySlice({
        state: this.ledgerState,
        accountId: this.accountId,
        referenceDate: this.referenceDate,
        searchAllAccounts: this.searchAllAccounts,
        statusFilter: this.statusFilter,
        searchQuery: this.searchQuery,
        externalFilter: this.externalFilter,
        isReconciling: Boolean(activeRec),
        activeReconciliation: activeRec,
        hideReconciledDuringReconcile: Boolean(activeRec?.hideReconciled),
        showReconciliationDividers: this.showReconciliationDividers,
        needsReviewOnly: this.needsReviewOnly,
      });
      this.cachedRows = slice.rows;
      this.displayItems = slice.displayItems;
      this.cachedNeedsReviewCount = countNeedsReviewRows(
        this.ledgerState,
        this.accountId,
        this.searchAllAccounts,
      );
      if (this.selectedRowKeys.size > 0) {
        const validKeys = new Set(this.cachedRows.map((r) => `${r.transactionId}:${r.splitId}`));
        const nextSel = new Set<string>();
        let pruned = false;
        for (const k of this.selectedRowKeys) {
          if (validKeys.has(k)) nextSel.add(k);
          else pruned = true;
        }
        if (pruned) this.selectedRowKeys = nextSel;
      }
    }
  }

  private applyExternalFilter(filter: LedgerFilterSpec): void {
    if (filter.query !== undefined) {
      this.searchQuery = filter.query;
    } else if (filter.focusTransactionId || filter.reconcileStatementFilter) {
      this.searchQuery = '';
    }
    if (filter.globalAllAccounts !== undefined) {
      this.searchAllAccounts = filter.globalAllAccounts;
    } else if (filter.focusTransactionId || filter.reconcileStatementFilter) {
      this.searchAllAccounts = false;
      this.statusFilter = 'all';
    }
    if (filter.focusTransactionId) {
      this.selectedTransactionId = filter.focusTransactionId;
      this.selectedSplitId = filter.focusSplitId ?? '';
    }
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

  private get currentAccount(): Account | undefined {
    return this.ledgerState?.accounts[this.accountId];
  }

  private emitPaneEvent<T>(name: string, detail?: T): void {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }

  private handleToggleRowReconcile(row: RegisterRow): void {
    if (row.reconcileState === 'frozen' || row.reconcileState === 'reconciled') return;
    const nextState: ReconcileState =
      row.reconcileState === 'not-reconciled' ? 'cleared' : 'not-reconciled';

    emitLedgerCommand(this, {
      type: 'set-split-reconcile-state',
      transactionId: row.transactionId,
      splitId: row.splitId,
      reconcileState: nextState,
    });
  }

  /** Opens the new-transaction dialog (standard or investment) for the active register account. */
  public openNewTransactionModal(): void {
    this.dialogsEl?.openNewTransaction();
  }

  private handleEditRow(row: RegisterRow): void {
    this.selectedTransactionId = row.transactionId;
    this.selectedSplitId = row.splitId;
    this.dialogsEl?.openEditTransaction(row.transactionId);
  }

  private showFeedback(message: string, tone: 'info' | 'error' = 'info'): void {
    this.toastMessage = message;
    this.toastTone = tone;
    this.toastSeq += 1;
  }

  private handleAcceptRowImport(transactionId: string): void {
    const outcome = emitLedgerCommand(this, {
      type: 'accept-imported-transactions',
      transactionIds: [transactionId],
    });
    if (outcome.ok) {
      this.showFeedback('Accepted imported transaction (Undo available)');
    } else {
      this.showFeedback(outcome.error ?? 'Could not accept imported transaction.', 'error');
    }
  }

  private handleUnmatchRowImport(transactionId: string, accountId: string): void {
    const outcome = emitLedgerCommand(this, {
      type: 'unmatch-transaction',
      transactionId,
      accountId: accountId || this.accountId,
    });
    if (outcome.ok) {
      this.showFeedback('Unmatched imported transaction (Undo available)');
    } else {
      this.showFeedback(outcome.error ?? 'Could not unmatch imported transaction.', 'error');
    }
  }

  protected override render() {
    if (!this.ledgerState) return nothing;
    const acct = this.currentAccount;
    if (!acct) {
      return html`<div class="empty-ledger">Select an open account to view its register.</div>`;
    }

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
    const selectedTx = this.selectedTransactionId
      ? this.ledgerState.transactions[this.selectedTransactionId]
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
        .searchQuery=${this.searchQuery}
        .statusFilter=${this.statusFilter}
        .searchAllAccounts=${this.searchAllAccounts}
        .showReconciliationDividers=${this.showReconciliationDividers}
        .showUpcomingSchedules=${this.showUpcomingSchedules}
        .hasActiveDrilldown=${hasActiveDrilldown}
        .isReconciling=${Boolean(this.activeReconciliation)}
        .canEditSelected=${Boolean(selectedTx)}
        .selectedVoidMode=${selectedVoidMode}
        .canVoidSelected=${Boolean(selectedTx && !selectedIsInvestment && !selectedIsVoidOrReversal)}
        .voidDisabledReason=${selectedIsInvestment ? 'Investment transactions cannot be voided' : ''}
        .needsReviewOnly=${this.needsReviewOnly}
        .needsReviewCount=${this.cachedNeedsReviewCount}
        @select-account=${(e: CustomEvent<{ accountId: string }>) =>
          this.emitPaneEvent('account-change', { accountId: e.detail.accountId })}
        @search-change=${(e: CustomEvent<{ query: string }>) => {
          this.searchQuery = e.detail.query;
        }}
        @status-change=${(e: CustomEvent<{ status: RegisterStatusFilter }>) => {
          this.statusFilter = e.detail.status;
        }}
        @toggle-all-accounts=${(e: CustomEvent<{ checked: boolean }>) => {
          this.searchAllAccounts = e.detail.checked;
        }}
        @toggle-needs-review=${(e: CustomEvent<{ checked: boolean }>) => {
          this.needsReviewOnly = e.detail.checked;
        }}
        @toggle-dividers=${(e: CustomEvent<{ checked: boolean }>) =>
          this.emitPaneEvent('toggle-reconciliation-dividers', { checked: e.detail.checked })}
        @toggle-upcoming=${(e: CustomEvent<{ checked: boolean }>) => {
          this.showUpcomingSchedules = e.detail.checked;
        }}
        @clear-drilldown=${() => this.emitPaneEvent('clear-drilldown-filter')}
        @open-loan-details=${() => this.dialogsEl?.openLoanDetails(acct.id)}
        @open-statement-import=${() =>
          this.emitPaneEvent('open-statement-import', { accountId: acct.id })}
        @open-reconciliations=${() => this.dialogsEl?.openReconciliations(acct.id)}
        @open-reconcile-setup=${() => this.dialogsEl?.openReconcileSetup()}
        @export-csv=${() =>
          downloadFilteredRegisterCsv(
            this.ledgerState,
            acct,
            this.cachedRows,
            this.searchAllAccounts,
          )}
        @edit-selected=${() => {
          if (this.selectedTransactionId) {
            this.dialogsEl?.openEditTransaction(this.selectedTransactionId);
          }
        }}
        @void-selected=${() => {
          if (this.selectedTransactionId) {
            this.dialogsEl?.requestVoidTransaction(this.selectedTransactionId);
          }
        }}
        @unvoid-selected=${() => {
          if (this.selectedTransactionId) {
            this.dialogsEl?.unvoidTransaction(this.selectedTransactionId);
          }
        }}
        @new-deposit-slip=${() => this.dialogsEl?.openDepositSlip()}
        @new-transaction=${() => this.openNewTransactionModal()}
      ></te-ledger-toolbar>
      ${
        this.activeReconciliation
          ? html`
              <te-reconcile-bar
                .ledgerState=${this.ledgerState}
                .account=${acct}
                .statementDate=${this.activeReconciliation.statementDate}
                .endingBalance=${this.activeReconciliation.endingBalance}
                .hideReconciled=${this.activeReconciliation.hideReconciled}
                @toggle-hide-reconciled=${(e: CustomEvent<{ checked: boolean }>) => {
                  const cur = this.activeReconciliation;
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
        this.selectedRowKeys.size > 0
          ? html`
              <te-ledger-bulk-bar
                .ledgerState=${this.ledgerState}
                .account=${acct}
                .selectedRowKeys=${this.selectedRowKeys}
                @clear-selection=${() => {
                  this.selectedRowKeys = new Set();
                }}
                @bulk-feedback=${(e: CustomEvent<{ message: string; tone: 'info' | 'error' }>) =>
                  this.showFeedback(e.detail.message, e.detail.tone)}
              ></te-ledger-bulk-bar>
            `
          : nothing
      }

      <div class="ledger-wrap" data-doc-region="ledger-grid">
        <te-virtual-ledger
          .rows=${this.displayItems}
          .accountType=${acct.type}
          .activeReconcileStatementDate=${this.activeReconciliation?.statementDate ?? ''}
          .currencyId=${ccy}
          .currencySpec=${ccySpec}
          .smallestFraction=${sf}
          .selectedTransactionId=${this.selectedTransactionId}
          .selectedSplitId=${this.selectedSplitId}
          .selectedRowKeys=${this.selectedRowKeys}
          .tagsById=${this.ledgerState.tags}
          ariaLabel="${acct.name} register"
          @select-row=${(e: CustomEvent<RegisterRow>) => {
            this.selectedTransactionId = e.detail.transactionId;
            this.selectedSplitId = e.detail.splitId;
          }}
          @bulk-selection-change=${(e: CustomEvent<{ selectedKeys: readonly string[] }>) => {
            this.selectedRowKeys = new Set(e.detail.selectedKeys);
          }}
          @accept-row-import=${(e: CustomEvent<{ transactionId: string }>) =>
            this.handleAcceptRowImport(e.detail.transactionId)}
          @unmatch-row-import=${(e: CustomEvent<{ transactionId: string; accountId: string }>) =>
            this.handleUnmatchRowImport(e.detail.transactionId, e.detail.accountId)}
          @edit-row=${(e: CustomEvent<RegisterRow>) => this.handleEditRow(e.detail)}
          @toggle-reconcile=${(e: CustomEvent<RegisterRow>) =>
            this.handleToggleRowReconcile(e.detail)}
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
        this.showUpcomingSchedules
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
        .activeReconciliation=${this.activeReconciliation}
        .lastEnteredDates=${this.lastEnteredDates}
        @ledger-feedback=${(e: CustomEvent<{ message: string; tone: 'info' | 'error' }>) =>
          this.showFeedback(e.detail.message, e.detail.tone)}
        @reconcile-setup-confirmed=${(e: CustomEvent<ReconcileSetupConfirmedDetail>) => {
          this.reconciliationDrafts.set(acct.id, {
            ...e.detail,
            hideReconciled: this.activeReconciliation?.hideReconciled ?? true,
          });
        }}
      ></te-ledger-dialogs>

      <te-toast
        .message=${this.toastMessage}
        .tone=${this.toastTone}
        .seq=${this.toastSeq}
        @dismiss-toast=${() => {
          this.toastMessage = '';
        }}
      ></te-toast>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-ledger-pane': TeLedgerPane;
  }
}
