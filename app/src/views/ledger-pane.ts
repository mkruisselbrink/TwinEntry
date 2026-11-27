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
  STANDARD_ACCOUNT_IDS,
  ZERO_RATIONAL,
  addDaysIso,
  buildAccountHierarchyRows,
  computeAccountBalances,
  currencySpecForCommodity,
  formatMoney,
  getScheduleOccurrencesInRange,
  interleaveReconciliationDividers,
  isCategoryAccountType,
  isInvestmentTransaction,
  isNegativeRational,
  smallestFractionForCommodity,
  todayIsoDate,
  type Account,
  type IsoDate,
  type LedgerState,
  type ReconcileState,
  type RegisterDisplayItem,
  type RegisterRow,
} from '@twinentry/core';
import '@twinentry/ui';
import { teTokensCss, type TeVirtualLedger } from '@twinentry/ui';
import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { emitLedgerCommand } from '../state/command-event.js';
import type { LedgerFilterSpec } from '../state/workspace-state.js';
import './investments/te-investment-transaction-dialog.js';
import type { TeInvestmentTransactionDialog } from './investments/te-investment-transaction-dialog.js';
import {
  computeFilteredRegisterRows,
  type RegisterStatusFilter,
} from './ledger/register-query.js';
import './ledger/te-reconcile-bar.js';
import './ledger/te-reconcile-setup-dialog.js';
import type {
  ReconcileSetupConfirmedDetail,
  TeReconcileSetupDialog,
} from './ledger/te-reconcile-setup-dialog.js';
import './ledger/te-reconciliations-dialog.js';
import type { TeReconciliationsDialog } from './ledger/te-reconciliations-dialog.js';
import './ledger/te-transaction-entry-form.js';
import type { TeTransactionEntryForm } from './ledger/te-transaction-entry-form.js';
import './schedules/te-loan-dialog.js';
import type { TeLoanDialog } from './schedules/te-loan-dialog.js';

@customElement('te-ledger-pane')
export class TeLedgerPane extends LitElement {
  static styles = [
    teTokensCss,
    css`
      :host {
        display: flex;
        flex-direction: column;
        container-type: inline-size;
        height: 100%;
        min-width: 0;
        gap: 8px;
        padding: 10px 12px;
      }

      .toolbar {
        display: flex;
        flex-wrap: nowrap;
        align-items: center;
        gap: 6px;
        min-height: 32px;
        overflow-x: auto;
        white-space: nowrap;
      }

      .acct-select {
        max-width: 220px;
        min-width: 130px;
      }

      .search-input {
        flex: 1 1 150px;
        min-width: 110px;
        max-width: 240px;
      }

      .toolbar-spacer {
        flex: 1 0 0;
      }

      .bal-summary {
        font-size: 12px;
        color: var(--_te-text-muted);
        white-space: nowrap;
        flex-shrink: 0;
      }

      @container (width < 1040px) {
        .cleared-part {
          display: none;
        }
      }

      @container (width < 880px) {
        .secondary-toggle,
        .history-toolbar-btn,
        .bal-summary {
          display: none !important;
        }
        .acct-select {
          max-width: 140px;
          min-width: 100px;
        }
        .search-input {
          max-width: 130px;
          min-width: 75px;
        }
        .status-select {
          max-width: 106px;
        }
      }

      .ledger-wrap {
        flex: 1;
        min-height: 180px;
      }

      .upcoming-strip {
        border: 1px dashed var(--_te-border-strong);
        border-radius: var(--_te-radius-sm);
        background: var(--_te-bg-subtle);
        max-height: 170px;
        overflow-y: auto;
        flex-shrink: 0;
      }

      .upcoming-strip-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 5px 10px;
        font-size: 11px;
        font-weight: 700;
        color: var(--_te-text-muted);
        border-bottom: 1px solid var(--_te-border);
      }

      .upcoming-strip-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 5px 10px;
        font-size: 12px;
        border-bottom: 1px solid var(--_te-border);
        opacity: 0.92;
      }

      .upcoming-strip-row:last-child {
        border-bottom: none;
      }

      .upcoming-strip-actions {
        display: flex;
        align-items: center;
        gap: 5px;
        flex-shrink: 0;
      }
    `,
  ];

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

  @state()
  private searchQuery = '';

  @state()
  private statusFilter: RegisterStatusFilter = 'all';

  @state()
  private searchAllAccounts = false;

  @state()
  private showUpcomingSchedules = false;

  @state()
  private selectedTransactionId = '';

  @state()
  private selectedSplitId = '';

  @state()
  private activeReconciliation: ReconcileSetupConfirmedDetail | null = null;

  @state()
  private hideReconciledDuringReconcile = false;

  private cachedRows: RegisterRow[] = [];

  private displayItems: readonly RegisterDisplayItem[] = [];

  protected willUpdate(changed: PropertyValues): void {
    if (changed.has('accountId')) {
      this.activeReconciliation = null;
      this.hideReconciledDuringReconcile = false;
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
    if (
      this.ledgerState &&
      (changed.has('ledgerState') ||
        changed.has('accountId') ||
        changed.has('externalFilter') ||
        changed.has('searchQuery') ||
        changed.has('statusFilter') ||
        changed.has('searchAllAccounts') ||
        changed.has('activeReconciliation') ||
        changed.has('hideReconciledDuringReconcile') ||
        changed.has('showReconciliationDividers'))
    ) {
      const effectiveStatusFilter: RegisterStatusFilter =
        this.activeReconciliation &&
        this.hideReconciledDuringReconcile &&
        this.statusFilter === 'all'
          ? 'unreconciled'
          : this.statusFilter;
      this.cachedRows = computeFilteredRegisterRows(this.ledgerState, {
        accountId: this.accountId,
        searchAllAccounts: this.searchAllAccounts,
        statusFilter: effectiveStatusFilter,
        query: this.searchQuery,
        categoryId: this.externalFilter.categoryId,
        payeeId: this.externalFilter.payeeId,
        tagId: this.externalFilter.tagId,
        startDate: this.externalFilter.startDate,
        endDate: this.externalFilter.endDate,
        reconcileStatementFilter: this.externalFilter.reconcileStatementFilter,
      });

      const acct = this.ledgerState.accounts[this.accountId];
      const hasAnyFilter =
        this.searchAllAccounts ||
        Boolean(this.activeReconciliation) ||
        effectiveStatusFilter !== 'all' ||
        Boolean(this.searchQuery.trim()) ||
        Boolean(this.externalFilter.categoryId) ||
        Boolean(this.externalFilter.payeeId) ||
        Boolean(this.externalFilter.tagId) ||
        Boolean(this.externalFilter.startDate) ||
        Boolean(this.externalFilter.endDate) ||
        Boolean(this.externalFilter.reconcileStatementFilter);

      this.displayItems =
        acct && this.showReconciliationDividers && !hasAnyFilter
          ? interleaveReconciliationDividers(this.ledgerState, acct, this.cachedRows)
          : this.cachedRows;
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
      })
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
    return this.renderRoot.querySelector<TeReconcileSetupDialog>(
      'te-reconcile-setup-dialog'
    );
  }

  private get reconciliationsDialog(): TeReconciliationsDialog | null {
    return this.renderRoot.querySelector<TeReconciliationsDialog>(
      'te-reconciliations-dialog'
    );
  }

  private get transactionForm(): TeTransactionEntryForm | null {
    return this.renderRoot.querySelector<TeTransactionEntryForm>(
      'te-transaction-entry-form'
    );
  }

  private get investmentDialog(): TeInvestmentTransactionDialog | null {
    return this.renderRoot.querySelector<TeInvestmentTransactionDialog>(
      'te-investment-transaction-dialog'
    );
  }

  public openNewTransactionModal(): void {
    const acct = this.currentAccount;
    if (acct?.type === 'investment') {
      this.investmentDialog?.openNew({ investmentAccountId: acct.id });
      return;
    }
    if (acct?.type === 'stock') {
      this.investmentDialog?.openNew({
        investmentAccountId: acct.parentId ?? undefined,
        securityId: acct.currencyId,
      });
      return;
    }
    this.transactionForm?.openNew();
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

    const accountTreeNodes = buildAccountHierarchyRows(this.ledgerState, {
      rootIds: [
        STANDARD_ACCOUNT_IDS.asset,
        STANDARD_ACCOUNT_IDS.liability,
        STANDARD_ACCOUNT_IDS.equity,
      ],
      includeRootNodes: false,
      includeClosed: acct.closed,
    });

    const categoryTreeNodes = buildAccountHierarchyRows(this.ledgerState, {
      rootIds: [STANDARD_ACCOUNT_IDS.expense, STANDARD_ACCOUNT_IDS.income],
      includeRootNodes: false,
      includeClosed: acct.closed,
    });

    const summary = computeAccountBalances(this.ledgerState, this.referenceDate);
    const acctBal = summary.byAccount[acct.id];
    const baseSpec = currencySpecForCommodity(this.ledgerState, summary.baseCurrencyId);
    const baseSf = smallestFractionForCommodity(this.ledgerState, summary.baseCurrencyId);
    const isCategoryLedger = isCategoryAccountType(acct.type);
    const isPortfolioContainer = acct.type === 'investment';

    const hasActiveDrilldown = Boolean(
      this.externalFilter.categoryId ||
        this.externalFilter.payeeId ||
        this.externalFilter.tagId ||
        this.externalFilter.startDate ||
        this.externalFilter.endDate ||
        this.externalFilter.reconcileStatementFilter
    );

    return html`
      <div class="toolbar">
        <select
          class="te-select acct-select"
          aria-label="Active ledger account"
          .value=${acct.id}
          @change=${(e: Event) =>
            this.emitAccountChange((e.currentTarget as HTMLSelectElement).value)}
        >
          <optgroup label="Accounts">
            ${accountTreeNodes.map(
              (node) =>
                html`<option value=${node.account.id} ?selected=${node.account.id === acct.id}>
                  ${'\u00A0\u00A0'.repeat(node.depth)}${node.account.name}
                  (${node.account.currencyId})
                </option>`
            )}
          </optgroup>
          <optgroup label="Categories">
            ${categoryTreeNodes.map(
              (node) =>
                html`<option value=${node.account.id} ?selected=${node.account.id === acct.id}>
                  ${'\u00A0\u00A0'.repeat(node.depth)}${node.account.name}
                  (${node.account.currencyId})
                </option>`
            )}
          </optgroup>
        </select>

        <input
          type="search"
          class="te-input search-input"
          placeholder="Search payee, category, memo, #…"
          aria-label="Filter transactions"
          .value=${this.searchQuery}
          @input=${(e: Event) => {
            this.searchQuery = (e.currentTarget as HTMLInputElement).value;
          }}
        />

        <select
          class="te-select status-select"
          aria-label="Status filter"
          .value=${this.statusFilter}
          @change=${(e: Event) => {
            this.statusFilter = (e.currentTarget as HTMLSelectElement)
              .value as RegisterStatusFilter;
          }}
        >
          <option value="all" ?selected=${this.statusFilter === 'all'}>
            All Statuses
          </option>
          <option
            value="unreconciled"
            ?selected=${this.statusFilter === 'unreconciled'}
          >
            Unreconciled & Cleared
          </option>
          <option value="cleared" ?selected=${this.statusFilter === 'cleared'}>
            Cleared Only
          </option>
        </select>

        <label
          class="secondary-toggle"
          style="display:inline-flex;align-items:center;gap:4px;font-size:12px;flex-shrink:0"
        >
          <input
            type="checkbox"
            .checked=${this.searchAllAccounts}
            @change=${(e: Event) => {
              this.searchAllAccounts = (e.currentTarget as HTMLInputElement).checked;
            }}
          />
          All accounts
        </label>

        ${!isCategoryLedger && !isPortfolioContainer && acct.type !== 'stock'
          ? html`
              <label
                class="secondary-toggle"
                style="display:inline-flex;align-items:center;gap:4px;font-size:12px;flex-shrink:0"
                title="Show statement reconciliation divider rows in the register"
              >
                <input
                  type="checkbox"
                  data-testid="toggle-rec-dividers-checkbox"
                  .checked=${this.showReconciliationDividers}
                  @change=${(e: Event) => {
                    this.dispatchEvent(
                      new CustomEvent('toggle-reconciliation-dividers', {
                        detail: {
                          checked: (e.currentTarget as HTMLInputElement).checked,
                        },
                        bubbles: true,
                        composed: true,
                      })
                    );
                  }}
                />
                Statements
              </label>
              <label
                class="secondary-toggle"
                style="display:inline-flex;align-items:center;gap:4px;font-size:12px;flex-shrink:0"
                title="Preview upcoming scheduled transactions touching this account (next 30 days)"
              >
                <input
                  type="checkbox"
                  data-testid="toggle-upcoming-schedules-checkbox"
                  .checked=${this.showUpcomingSchedules}
                  @change=${(e: Event) => {
                    this.showUpcomingSchedules = (
                      e.currentTarget as HTMLInputElement
                    ).checked;
                  }}
                />
                Upcoming
              </label>
            `
          : nothing}

        ${hasActiveDrilldown
          ? html`<button
              type="button"
              class="te-btn te-btn-sm"
              style="flex-shrink:0"
              @click=${() =>
                this.dispatchEvent(
                  new CustomEvent('clear-drilldown-filter', {
                    bubbles: true,
                    composed: true,
                  })
                )}
            >
              Clear Filter ×
            </button>`
          : nothing}

        <div class="toolbar-spacer"></div>

        <span class="bal-summary">
          ${isPortfolioContainer
            ? html`
                Market Value:
                <strong class="te-num">
                  ${formatMoney(
                    acctBal?.rollupBaseTotal ?? ZERO_RATIONAL,
                    baseSpec,
                    baseSf
                  )}
                </strong>
              `
            : html`
                <span class="cleared-part">
                  Cleared:
                  <strong class="te-num">
                    ${formatMoney(acctBal?.nativeCleared ?? ZERO_RATIONAL, ccySpec, sf)}
                  </strong>
                  ·
                </span>
                Balance:
                <strong class="te-num">
                  ${formatMoney(acctBal?.nativeTotal ?? ZERO_RATIONAL, ccySpec, sf)}
                </strong>
              `}
        </span>

        ${acct.type === 'loan' || acct.type === 'asset-loan'
          ? html`
              <button
                type="button"
                class="te-btn"
                style="flex-shrink:0"
                data-testid="ledger-loan-details-btn"
                title="Edit loan terms, record rate changes, or inspect amortization schedule"
                @click=${() => {
                  this.renderRoot
                    .querySelector<TeLoanDialog>('te-loan-dialog')
                    ?.openEdit(acct.id);
                }}
              >
                Loan Details…
              </button>
            `
          : nothing}

        ${!isCategoryLedger && !isPortfolioContainer && acct.type !== 'stock'
          ? html`
              <button
                type="button"
                class="te-btn history-toolbar-btn"
                style="flex-shrink:0"
                data-testid="open-reconciliations-btn"
                title="View previous statement reconciliations"
                @click=${() => this.reconciliationsDialog?.openForAccount(acct.id)}
              >
                History
              </button>
              <button
                type="button"
                class="te-btn"
                style="flex-shrink:0"
                data-testid="start-reconcile-btn"
                @click=${() => {
                  this.reconcileSetupDialog?.openSetup(
                    this.activeReconciliation ?? undefined
                  );
                }}
              >
                ${this.activeReconciliation ? 'Statement Info…' : 'Reconcile…'}
              </button>
            `
          : nothing}

        <button
          type="button"
          class="te-btn"
          style="flex-shrink:0"
          data-testid="edit-selected-tx-btn"
          title="Edit selected transaction (Enter)"
          ?disabled=${!this.selectedTransactionId}
          @click=${() => {
            if (!this.selectedTransactionId) return;
            this.openEditForTransaction(this.selectedTransactionId);
          }}
        >
          Edit
        </button>

        <button
          type="button"
          class="te-btn te-btn-primary"
          style="flex-shrink:0"
          data-testid="new-transaction-btn"
          title="Record a new transaction (N)"
          @click=${() => this.openNewTransactionModal()}
        >
          + New
        </button>
      </div>

      ${this.activeReconciliation
        ? html`
            <te-reconcile-bar
              .ledgerState=${this.ledgerState}
              .account=${acct}
              .statementDate=${this.activeReconciliation.statementDate}
              .endingBalance=${this.activeReconciliation.endingBalance}
              .hideReconciled=${this.hideReconciledDuringReconcile}
              @toggle-hide-reconciled=${(e: CustomEvent<{ checked: boolean }>) => {
                this.hideReconciledDuringReconcile = e.detail.checked;
              }}
              @edit-reconcile-setup=${() => {
                this.reconcileSetupDialog?.openSetup(
                  this.activeReconciliation ?? undefined
                );
              }}
              @close-reconcile=${() => {
                this.activeReconciliation = null;
                this.hideReconciledDuringReconcile = false;
              }}
            ></te-reconcile-bar>
          `
        : nothing}

      <div class="ledger-wrap" data-doc-region="ledger-grid">
        <te-virtual-ledger
          .rows=${this.displayItems}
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
          @edit-row=${(e: CustomEvent<RegisterRow>) => {
            this.handleEditRow(e.detail);
          }}
          @toggle-reconcile=${(e: CustomEvent<RegisterRow>) => {
            this.handleToggleRowReconcile(e.detail);
          }}
          @navigate-counter-account=${(
            e: CustomEvent<{ accountId: string; transactionId: string; splitId: string }>
          ) => {
            this.dispatchEvent(
              new CustomEvent('open-account-ledger', {
                detail: e.detail,
                bubbles: true,
                composed: true,
              })
            );
          }}
          @navigate-payee=${(
            e: CustomEvent<{ payeeId: string; transactionId: string }>
          ) => {
            this.dispatchEvent(
              new CustomEvent('open-payee', {
                detail: e.detail,
                bubbles: true,
                composed: true,
              })
            );
          }}
          @select-reconcile-divider=${(
            e: CustomEvent<{ statementDate: IsoDate }>
          ) => {
            this.dispatchEvent(
              new CustomEvent('open-reconciliation-report', {
                detail: {
                  accountId: acct.id,
                  statementDate: e.detail.statementDate,
                },
                bubbles: true,
                composed: true,
              })
            );
          }}
        ></te-virtual-ledger>
      </div>

      ${this.showUpcomingSchedules
        ? (() => {
            const ref = this.referenceDate || todayIsoDate();
            const acctUpcoming = getScheduleOccurrencesInRange(
              this.ledgerState,
              addDaysIso(ref, -365),
              addDaysIso(ref, 30),
              ref
            ).filter((o) => o.touchedAccountIds.includes(acct.id));
            return html`
              <div class="upcoming-strip" data-testid="ledger-upcoming-strip">
                <div class="upcoming-strip-head">
                  <span>
                    Upcoming Scheduled Transactions for ${acct.name} (Through +30d ·
                    ${acctUpcoming.length})
                  </span>
                </div>
                ${acctUpcoming.length === 0
                  ? html`<div class="upcoming-strip-row" style="color:var(--_te-text-muted)">
                      No upcoming scheduled occurrences in the next 30 days.
                    </div>`
                  : acctUpcoming.map((occ) => {
                      const oSpec = currencySpecForCommodity(
                        this.ledgerState,
                        occ.currencyId
                      );
                      const oSf = smallestFractionForCommodity(
                        this.ledgerState,
                        occ.currencyId
                      );
                      return html`
                        <div class="upcoming-strip-row">
                          <span>
                            <span class="te-num" style="margin-right:8px">
                              ${occ.adjustedDueDate}
                            </span>
                            <strong>${occ.name}</strong>
                            ${occ.isOverdue
                              ? html`<span
                                  class="te-badge te-badge-danger"
                                  style="margin-left:6px"
                                >
                                  Overdue
                                </span>`
                              : html`<span class="te-badge" style="margin-left:6px">
                                  Scheduled
                                </span>`}
                          </span>
                          <div class="upcoming-strip-actions">
                            <span
                              class="te-num ${isNegativeRational(occ.amount)
                                ? 'te-neg'
                                : 'te-pos'}"
                              style="font-weight:600;margin-right:4px"
                            >
                              ${formatMoney(occ.amount, oSpec, oSf)}
                            </span>
                            <button
                              type="button"
                              class="te-btn te-btn-primary te-btn-sm"
                              data-testid="ledger-enter-sched-${occ.scheduleId}"
                              @click=${() =>
                                this.dispatchEvent(
                                  new CustomEvent('enter-schedule', {
                                    detail: occ,
                                    bubbles: true,
                                    composed: true,
                                  })
                                )}
                            >
                              ${occ.fixed ? 'Enter' : 'Enter…'}
                            </button>
                            ${occ.fixed
                              ? html`
                                  <button
                                    type="button"
                                    class="te-btn te-btn-sm"
                                    @click=${() =>
                                      this.dispatchEvent(
                                        new CustomEvent('enter-schedule-edit', {
                                          detail: occ,
                                          bubbles: true,
                                          composed: true,
                                        })
                                      )}
                                  >
                                    Edit…
                                  </button>
                                `
                              : nothing}
                            <button
                              type="button"
                              class="te-btn te-btn-sm"
                              @click=${() =>
                                this.dispatchEvent(
                                  new CustomEvent('skip-schedule', {
                                    detail: occ,
                                    bubbles: true,
                                    composed: true,
                                  })
                                )}
                            >
                              Skip
                            </button>
                          </div>
                        </div>
                      `;
                    })}
              </div>
            `;
          })()
        : nothing}

      <te-transaction-entry-form
        .ledgerState=${this.ledgerState}
        .account=${acct}
        .referenceDate=${this.referenceDate}
      ></te-transaction-entry-form>

      <te-investment-transaction-dialog
        .ledgerState=${this.ledgerState}
        .defaultInvestmentAccountId=${acct.type === 'investment'
          ? acct.id
          : acct.type === 'stock' && acct.parentId
            ? acct.parentId
            : ''}
        .preferredSecurityId=${acct.type === 'stock' ? acct.currencyId : ''}
        .referenceDate=${this.referenceDate}
      ></te-investment-transaction-dialog>
      <te-reconcile-setup-dialog
        .ledgerState=${this.ledgerState}
        .account=${acct}
        .referenceDate=${this.referenceDate}
        @reconcile-setup-confirmed=${(e: CustomEvent<ReconcileSetupConfirmedDetail>) => {
          this.activeReconciliation = e.detail;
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
