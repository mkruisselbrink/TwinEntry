// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Self-contained Account Register Pane (`<te-ledger-pane>`) coordinating:
 * - Register filter toolbar,
 * - Statement Reconciliation bar (`<te-reconcile-bar>`),
 * - Virtualized 50k+ row ledger (`<te-virtual-ledger>`), and
 * - Inline Double-Entry Transaction Form (`<te-transaction-entry-form>`).
 */

import {
  computeAccountBalances,
  currencySpecForCommodity,
  isInvestmentTransaction,
  smallestFractionForCommodity,
  type Account,
  type IsoDate,
  type LedgerState,
  type ReconcileState,
  type RegisterDisplayItem,
  type RegisterRow,
  type RegisterStatusFilter,
} from '@twinentry/core';
import '@twinentry/ui';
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
import '../../shared/te-investment-transaction-dialog.js';
import type { TeInvestmentTransactionDialog } from '../../shared/te-investment-transaction-dialog.js';
import { teLedgerPaneCss } from './te-ledger-pane.css.js';
import { renderLedgerPaneToolbar } from './ledger-pane-toolbar.js';
import {
  buildLedgerRegisterPickerOptions,
  computeLedgerDisplaySlice,
} from './ledger-display-slice.js';
import './te-ledger-upcoming-strip.js';
import './te-reconcile-bar.js';
import './te-reconcile-setup-dialog.js';
import type {
  ReconcileSetupConfirmedDetail,
  TeReconcileSetupDialog,
} from './te-reconcile-setup-dialog.js';
import '../../shared/te-reconciliations-dialog.js';
import type { TeReconciliationsDialog } from '../../shared/te-reconciliations-dialog.js';
import './te-transaction-entry-form.js';
import type { TeTransactionEntryForm } from './te-transaction-entry-form.js';
import '../../shared/te-loan-dialog.js';
import type { TeLoanDialog } from '../../shared/te-loan-dialog.js';

/**
 * Single-account ledger workspace pane (`<te-ledger-pane>`) combining toolbar, reconciliation bar, virtual register, and entry dialog.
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
  @state() private showUpcomingSchedules = false;
  @state() private selectedTransactionId = '';
  @state() private selectedSplitId = '';
  @state() private draftRevision = 0;

  private unsubDrafts?: () => void;
  private observedDraftStore?: ReconciliationDraftStore;
  private cachedRows: RegisterRow[] = [];
  private displayItems: readonly RegisterDisplayItem[] = [];

  private get activeReconciliation(): InProgressReconciliation | null {
    return this.reconciliationDraftsSnapshot !== undefined
      ? (this.reconciliationDraftsSnapshot[this.accountId] ?? null)
      : this.reconciliationDrafts.get(this.accountId);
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

  protected willUpdate(changed: PropertyValues): void {
    if (changed.has('reconciliationDrafts') || changed.has('reconciliationDraftsSnapshot')) {
      this.bindDraftStore();
    }
    if (changed.has('accountId')) {
      this.selectedTransactionId = '';
      this.selectedSplitId = '';
    }
    if (changed.has('externalFilter') && this.externalFilter) {
      if (this.externalFilter.query !== undefined) {
        this.searchQuery = this.externalFilter.query;
      } else if (
        this.externalFilter.focusTransactionId ||
        this.externalFilter.reconcileStatementFilter
      ) {
        this.searchQuery = '';
      }
      if (this.externalFilter.globalAllAccounts !== undefined) {
        this.searchAllAccounts = this.externalFilter.globalAllAccounts;
      } else if (
        this.externalFilter.focusTransactionId ||
        this.externalFilter.reconcileStatementFilter
      ) {
        this.searchAllAccounts = false;
        this.statusFilter = 'all';
      }
      if (this.externalFilter.focusTransactionId) {
        this.selectedTransactionId = this.externalFilter.focusTransactionId;
        this.selectedSplitId = this.externalFilter.focusSplitId ?? '';
      }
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
      });
      this.cachedRows = slice.rows;
      this.displayItems = slice.displayItems;
    }
  }

  protected updated(changed: PropertyValues): void {
    super.updated(changed);
    const virtualLedger = this.renderRoot.querySelector<TeVirtualLedger>('te-virtual-ledger');
    if (!virtualLedger) return;

    if (changed.has('externalFilter') && this.externalFilter?.focusTransactionId) {
      queueMicrotask(() => {
        virtualLedger.scrollToSelectedRow();
      });
    } else if (changed.has('accountId')) {
      queueMicrotask(() => {
        virtualLedger.scrollToBottom();
      });
    }
  }

  private get currentAccount(): Account | undefined {
    return this.ledgerState?.accounts[this.accountId];
  }

  private emitAccountChange(nextAccountId: string): void {
    this.dispatchEvent(
      new CustomEvent('account-change', {
        detail: { accountId: nextAccountId },
        bubbles: true,
        composed: true,
      }),
    );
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

  private get reconcileSetupDialog(): TeReconcileSetupDialog | null {
    return this.renderRoot.querySelector<TeReconcileSetupDialog>('te-reconcile-setup-dialog');
  }

  private get reconciliationsDialog(): TeReconciliationsDialog | null {
    return this.renderRoot.querySelector<TeReconciliationsDialog>('te-reconciliations-dialog');
  }

  private get transactionForm(): TeTransactionEntryForm | null {
    return this.renderRoot.querySelector<TeTransactionEntryForm>('te-transaction-entry-form');
  }

  private get investmentDialog(): TeInvestmentTransactionDialog | null {
    return this.renderRoot.querySelector<TeInvestmentTransactionDialog>(
      'te-investment-transaction-dialog',
    );
  }

  public openNewTransactionModal(): void {
    const acct = this.currentAccount;
    const resolvedDate = acct
      ? this.lastEnteredDates.resolveDefaultDate(
          acct.id,
          this.activeReconciliation?.statementDate,
          this.referenceDate,
        )
      : this.referenceDate;
    if (acct?.type === 'investment') {
      this.investmentDialog?.openNew({ investmentAccountId: acct.id, initialDate: resolvedDate });
      return;
    }
    if (acct?.type === 'stock') {
      this.investmentDialog?.openNew({
        investmentAccountId: acct.parentId ?? undefined,
        securityId: acct.currencyId,
        initialDate: resolvedDate,
      });
      return;
    }
    this.transactionForm?.openNew(resolvedDate);
  }

  private openEditForTransaction(transactionId: string): void {
    const tx = this.ledgerState?.transactions[transactionId];
    if (!tx) return;
    if (isInvestmentTransaction(this.ledgerState, tx)) {
      this.investmentDialog?.openEdit(transactionId);
      return;
    }
    this.transactionForm?.openEdit(transactionId);
  }

  private handleEditRow(row: RegisterRow): void {
    this.selectedTransactionId = row.transactionId;
    this.selectedSplitId = row.splitId;
    this.openEditForTransaction(row.transactionId);
  }

  protected render() {
    if (!this.ledgerState) return nothing;
    const acct = this.currentAccount;
    if (!acct) {
      return html`<div style="padding:20px;color:var(--_te-text-muted)">
        Select an open account to view its register.
      </div>`;
    }

    const ccy = acct.currencyId;
    const ccySpec = currencySpecForCommodity(this.ledgerState, ccy);
    const sf = smallestFractionForCommodity(this.ledgerState, ccy);
    const switcherOptions = buildLedgerRegisterPickerOptions(this.ledgerState, acct);

    const summary = computeAccountBalances(this.ledgerState, this.referenceDate);
    const acctBal = summary.byAccount[acct.id];
    const baseSpec = currencySpecForCommodity(this.ledgerState, summary.baseCurrencyId);
    const baseSf = smallestFractionForCommodity(this.ledgerState, summary.baseCurrencyId);

    const hasActiveDrilldown = Boolean(
      this.externalFilter.categoryId ||
      this.externalFilter.payeeId ||
      this.externalFilter.tagId ||
      this.externalFilter.startDate ||
      this.externalFilter.endDate ||
      this.externalFilter.reconcileStatementFilter,
    );

    return html`
      ${renderLedgerPaneToolbar({
        ledgerState: this.ledgerState,
        account: acct,
        switcherOptions,
        acctBal,
        ccySpec,
        sf,
        baseSpec,
        baseSf,
        searchQuery: this.searchQuery,
        statusFilter: this.statusFilter,
        searchAllAccounts: this.searchAllAccounts,
        showReconciliationDividers: this.showReconciliationDividers,
        showUpcomingSchedules: this.showUpcomingSchedules,
        hasActiveDrilldown,
        isReconciling: Boolean(this.activeReconciliation),
        selectedTransactionId: this.selectedTransactionId,
        cachedRows: this.cachedRows,
        onAccountPick: (accountId) => this.emitAccountChange(accountId),
        onSearchInput: (query) => {
          this.searchQuery = query;
        },
        onStatusChange: (status) => {
          this.statusFilter = status;
        },
        onToggleAllAccounts: (checked) => {
          this.searchAllAccounts = checked;
        },
        onToggleDividers: (checked) =>
          this.dispatchEvent(
            new CustomEvent('toggle-reconciliation-dividers', {
              detail: { checked },
              bubbles: true,
              composed: true,
            }),
          ),
        onToggleUpcoming: (checked) => {
          this.showUpcomingSchedules = checked;
        },
        onClearDrilldown: () =>
          this.dispatchEvent(
            new CustomEvent('clear-drilldown-filter', {
              bubbles: true,
              composed: true,
            }),
          ),
        onOpenLoanDetails: () => {
          this.renderRoot.querySelector<TeLoanDialog>('te-loan-dialog')?.openEdit(acct.id);
        },
        onOpenStatementImport: () =>
          this.dispatchEvent(
            new CustomEvent('open-statement-import', {
              detail: { accountId: acct.id },
              bubbles: true,
              composed: true,
            }),
          ),
        onOpenReconciliations: () => this.reconciliationsDialog?.openForAccount(acct.id),
        onOpenReconcileSetup: () =>
          this.reconcileSetupDialog?.openSetup(this.activeReconciliation ?? undefined),
        onEditSelected: () => {
          if (this.selectedTransactionId) this.openEditForTransaction(this.selectedTransactionId);
        },
        onNewTransaction: () => this.openNewTransactionModal(),
      })}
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
                @edit-reconcile-setup=${() => {
                  this.reconcileSetupDialog?.openSetup(this.activeReconciliation ?? undefined);
                }}
                @close-reconcile=${() => {
                  this.reconciliationDrafts.clear(acct.id);
                }}
              ></te-reconcile-bar>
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
          .tagsById=${this.ledgerState.tags}
          ariaLabel="${acct.name} register"
          @select-row=${(e: CustomEvent<RegisterRow>) => {
            this.selectedTransactionId = e.detail.transactionId;
            this.selectedSplitId = e.detail.splitId;
          }}
          @edit-row=${(e: CustomEvent<RegisterRow>) => this.handleEditRow(e.detail)}
          @toggle-reconcile=${(e: CustomEvent<RegisterRow>) =>
            this.handleToggleRowReconcile(e.detail)}
          @navigate-counter-account=${(
            e: CustomEvent<{ accountId: string; transactionId: string; splitId: string }>,
          ) => {
            this.dispatchEvent(
              new CustomEvent('open-account-ledger', {
                detail: e.detail,
                bubbles: true,
                composed: true,
              }),
            );
          }}
          @navigate-payee=${(e: CustomEvent<{ payeeId: string; transactionId: string }>) => {
            this.dispatchEvent(
              new CustomEvent('open-payee', {
                detail: e.detail,
                bubbles: true,
                composed: true,
              }),
            );
          }}
          @select-reconcile-divider=${(e: CustomEvent<{ statementDate: IsoDate }>) => {
            this.dispatchEvent(
              new CustomEvent('open-reconciliation-report', {
                detail: {
                  accountId: acct.id,
                  statementDate: e.detail.statementDate,
                },
                bubbles: true,
                composed: true,
              }),
            );
          }}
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

      <te-transaction-entry-form
        .ledgerState=${this.ledgerState}
        .account=${acct}
        .referenceDate=${this.referenceDate}
        .defaultDate=${this.lastEnteredDates.resolveDefaultDate(
          acct.id,
          this.activeReconciliation?.statementDate,
          this.referenceDate,
        )}
        @transaction-created=${(e: CustomEvent<{ postDate: IsoDate }>) => {
          this.lastEnteredDates.record(acct.id, e.detail.postDate);
        }}
      ></te-transaction-entry-form>

      <te-investment-transaction-dialog
        .ledgerState=${this.ledgerState}
        .defaultInvestmentAccountId=${
          acct.type === 'investment'
            ? acct.id
            : acct.type === 'stock' && acct.parentId
              ? acct.parentId
              : ''
        }
        .preferredSecurityId=${acct.type === 'stock' ? acct.currencyId : ''}
        .referenceDate=${this.referenceDate}
        .defaultDate=${this.lastEnteredDates.resolveDefaultDate(
          acct.id,
          this.activeReconciliation?.statementDate,
          this.referenceDate,
        )}
        @transaction-created=${(e: CustomEvent<{ postDate: IsoDate }>) => {
          this.lastEnteredDates.record(acct.id, e.detail.postDate);
        }}
      ></te-investment-transaction-dialog>
      <te-reconcile-setup-dialog
        .ledgerState=${this.ledgerState}
        .account=${acct}
        .referenceDate=${this.referenceDate}
        @reconcile-setup-confirmed=${(e: CustomEvent<ReconcileSetupConfirmedDetail>) => {
          this.reconciliationDrafts.set(acct.id, {
            ...e.detail,
            hideReconciled: this.activeReconciliation?.hideReconciled ?? true,
          });
        }}
        @open-reconciliations-history=${() => {
          this.reconciliationsDialog?.openForAccount(acct.id);
        }}
      ></te-reconcile-setup-dialog>
      <te-reconciliations-dialog
        .ledgerState=${this.ledgerState}
        .account=${acct}
      ></te-reconciliations-dialog>
      <te-loan-dialog
        .ledgerState=${this.ledgerState}
        .referenceDate=${this.referenceDate}
      ></te-loan-dialog>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-ledger-pane': TeLedgerPane;
  }
}
