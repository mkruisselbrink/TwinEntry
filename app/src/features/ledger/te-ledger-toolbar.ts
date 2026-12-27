// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Filter, balance-summary, and action toolbar (`<te-ledger-toolbar>`) for `<te-ledger-pane>`.
 */

import {
  DEFAULT_REGISTER_SORT,
  ZERO_RATIONAL,
  computeAccountBalances,
  currencySpecForCommodity,
  evaluateAccountBalanceLimits,
  formatMoney,
  isCategoryAccountType,
  isDepositEligibleAccountType,
  isLiabilityAccountType,
  smallestFractionForCommodity,
  toDisplayAccountBalance,
  type Account,
  type IsoDate,
  type LedgerState,
  type RegisterSortCriterion,
  type RegisterStatusFilter,
} from '@twinentry/core';
import '@twinentry/ui/define/te-account-picker';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, html, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { buildLedgerRegisterPickerOptions } from './ledger-display-slice.js';
import { teLedgerToolbarCss } from './te-ledger-toolbar.css.js';
import './te-register-sort-popover.js';

/**
 * Register toolbar (`<te-ledger-toolbar>`) hosting the account switcher, search & status
 * filters, multi-key sort popover, toggle checkboxes, live balance & limit summary,
 * reconciliation/import/CSV actions, single-row ergonomics, and + New transaction button.
 *
 * @fires select-account - Emitted with `{ accountId }` when switching accounts via the toolbar picker.
 * @fires search-change - Emitted with `{ query }` when the search filter text changes.
 * @fires status-change - Emitted with `{ status }` when the register status filter changes.
 * @fires register-sort-change - Emitted with `{ criteria }` when the register sort order changes.
 * @fires toggle-all-accounts - Emitted with `{ checked }` when the "All accounts" toggle changes.
 * @fires toggle-dividers - Emitted with `{ checked }` when the "Statements" divider toggle changes.
 * @fires toggle-upcoming - Emitted with `{ checked }` when the "Upcoming" schedules toggle changes.
 * @fires toggle-needs-review - Emitted with `{ checked }` when the "Needs review" filter chip toggles.
 * @fires clear-drilldown - Emitted when the user clears an active report/payee/category drilldown filter.
 * @fires open-loan-details - Emitted when the user opens Loan Details for a loan account.
 * @fires open-statement-import - Emitted when the user opens bank statement import for the account.
 * @fires open-reconciliations - Emitted when the user opens statement reconciliation history.
 * @fires open-reconcile-setup - Emitted when the user starts or edits statement reconciliation.
 * @fires export-csv - Emitted when the user requests CSV export of the visible register rows.
 * @fires edit-selected - Emitted when the user clicks Edit for the selected transaction.
 * @fires duplicate-selected - Emitted when the user clicks Duplicate for the selected transaction.
 * @fires move-selected - Emitted when the user clicks Move… for the selected transaction.
 * @fires schedule-selected - Emitted when the user clicks Schedule… for the selected transaction.
 * @fires save-template-selected - Emitted when the user clicks Save Template… for the selected transaction.
 * @fires void-selected - Emitted when the user clicks Void… for the selected transaction.
 * @fires unvoid-selected - Emitted when the user clicks Unvoid for the selected voided/reversal transaction.
 * @fires new-deposit-slip - Emitted when the user clicks + Deposit Slip on a deposit-eligible account.
 * @fires new-transaction - Emitted when the user clicks + New to record a transaction.
 */
@customElement('te-ledger-toolbar')
export class TeLedgerToolbar extends LitElement {
  static styles = [teTokensCss, teLedgerToolbarCss];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ attribute: false })
  public account!: Account;

  @property({ type: String })
  public referenceDate: IsoDate = '';

  @property({ type: String })
  public searchQuery = '';

  @property({ type: String })
  public statusFilter: RegisterStatusFilter = 'all';

  @property({ type: Boolean })
  public searchAllAccounts = false;

  @property({ type: Boolean })
  public showReconciliationDividers = true;

  @property({ type: Boolean })
  public showUpcomingSchedules = false;

  @property({ type: Boolean })
  public hasActiveDrilldown = false;

  @property({ type: Boolean })
  public isReconciling = false;

  @property({ type: Boolean })
  public canEditSelected = false;

  @property({ type: Boolean })
  public selectedIsInvestment = false;

  @property({ type: String })
  public selectedVoidMode: 'none' | 'void' | 'unvoid' = 'none';

  @property({ type: Boolean })
  public canVoidSelected = false;

  @property({ type: String })
  public voidDisabledReason = '';

  @property({ type: Boolean })
  public needsReviewOnly = false;

  @property({ type: Number })
  public needsReviewCount = 0;

  @property({ attribute: false })
  public sortCriteria: readonly RegisterSortCriterion[] = DEFAULT_REGISTER_SORT;

  private emit<T>(name: string, detail?: T): void {
    this.dispatchEvent(
      new CustomEvent(name, {
        detail,
        bubbles: true,
        composed: false,
      }),
    );
  }

  protected override render() {
    if (!this.ledgerState || !this.account) return nothing;
    const acct = this.account;
    const switcherOptions = buildLedgerRegisterPickerOptions(this.ledgerState, acct);
    const summary = computeAccountBalances(this.ledgerState, this.referenceDate);
    const acctBal = summary.byAccount[acct.id];
    const ccySpec = currencySpecForCommodity(this.ledgerState, acct.currencyId);
    const sf = smallestFractionForCommodity(this.ledgerState, acct.currencyId);
    const baseSpec = currencySpecForCommodity(this.ledgerState, summary.baseCurrencyId);
    const baseSf = smallestFractionForCommodity(this.ledgerState, summary.baseCurrencyId);

    const isCategoryLedger = isCategoryAccountType(acct.type);
    const isPortfolioContainer = acct.type === 'investment';
    const isLiability = isLiabilityAccountType(acct.type);
    const displayCleared = toDisplayAccountBalance(
      acct.type,
      acctBal?.nativeCleared ?? ZERO_RATIONAL,
    );
    const displayTotal = toDisplayAccountBalance(acct.type, acctBal?.nativeTotal ?? ZERO_RATIONAL);
    const limitEval =
      !isCategoryLedger && !isPortfolioContainer && acct.type !== 'stock'
        ? evaluateAccountBalanceLimits(acct, acctBal?.nativeTotal ?? ZERO_RATIONAL)
        : { level: 'ok' as const };
    const canMoveRow =
      this.canEditSelected && !isCategoryLedger && !isPortfolioContainer && acct.type !== 'stock';
    const canStandardRowAction = this.canEditSelected && !this.selectedIsInvestment;

    return html`
      <div class="toolbar">
        <te-account-picker
          class="acct-select"
          ariaLabel="Active ledger account"
          inputTestId="ledger-account-select"
          .options=${switcherOptions}
          .value=${acct.id}
          @account-pick=${(e: CustomEvent<{ value: string }>) => {
            e.stopPropagation();
            this.emit('select-account', { accountId: e.detail.value });
          }}
        ></te-account-picker>

        <input
          type="search"
          class="te-input search-input"
          placeholder="Search payee, category, memo, #…"
          aria-label="Filter transactions"
          .value=${this.searchQuery}
          @input=${(e: Event) =>
            this.emit('search-change', { query: (e.currentTarget as HTMLInputElement).value })}
        />

        <select
          class="te-select status-select"
          aria-label="Status filter"
          .value=${this.statusFilter}
          @change=${(e: Event) =>
            this.emit('status-change', {
              status: (e.currentTarget as HTMLSelectElement).value as RegisterStatusFilter,
            })}
        >
          <option value="all" ?selected=${this.statusFilter === 'all'}>All Statuses</option>
          <option value="unreconciled" ?selected=${this.statusFilter === 'unreconciled'}>
            Unreconciled & Cleared
          </option>
          <option value="cleared" ?selected=${this.statusFilter === 'cleared'}>Cleared Only</option>
        </select>

        <te-register-sort-popover
          .criteria=${this.sortCriteria}
          @register-sort-change=${(
            e: CustomEvent<{ criteria: readonly RegisterSortCriterion[] }>,
          ) => {
            e.stopPropagation();
            this.emit('register-sort-change', e.detail);
          }}
        ></te-register-sort-popover>

        <label class="secondary-toggle">
          <input
            type="checkbox"
            .checked=${this.searchAllAccounts}
            @change=${(e: Event) =>
              this.emit('toggle-all-accounts', {
                checked: (e.currentTarget as HTMLInputElement).checked,
              })}
          />
          All accounts
        </label>

        ${
          !isCategoryLedger && !isPortfolioContainer && acct.type !== 'stock'
            ? html`
                <label
                  class="secondary-toggle"
                  title="Show statement reconciliation divider rows in the register"
                >
                  <input
                    type="checkbox"
                    data-testid="toggle-rec-dividers-checkbox"
                    .checked=${this.showReconciliationDividers}
                    @change=${(e: Event) =>
                      this.emit('toggle-dividers', {
                        checked: (e.currentTarget as HTMLInputElement).checked,
                      })}
                  />
                  Statements
                </label>
                <label
                  class="secondary-toggle"
                  title="Preview upcoming scheduled transactions touching this account (next 30 days)"
                >
                  <input
                    type="checkbox"
                    data-testid="toggle-upcoming-schedules-checkbox"
                    .checked=${this.showUpcomingSchedules}
                    @change=${(e: Event) =>
                      this.emit('toggle-upcoming', {
                        checked: (e.currentTarget as HTMLInputElement).checked,
                      })}
                  />
                  Upcoming
                </label>
              `
            : nothing
        }
        ${
          !isCategoryLedger &&
          acct.type !== 'stock' &&
          (this.needsReviewCount > 0 || this.needsReviewOnly)
            ? html`<button
                type="button"
                class="review-chip ${this.needsReviewOnly ? 'active' : ''}"
                aria-pressed=${this.needsReviewOnly ? 'true' : 'false'}
                data-testid="ledger-needs-review-chip"
                title="Show only imported transactions awaiting review"
                @click=${() => this.emit('toggle-needs-review', { checked: !this.needsReviewOnly })}
              >
                Needs review (${this.needsReviewCount})
              </button>`
            : nothing
        }
        ${
          this.hasActiveDrilldown
            ? html`<button
                type="button"
                class="te-btn te-btn-sm toolbar-btn"
                @click=${() => this.emit('clear-drilldown')}
              >
                Clear Filter ×
              </button>`
            : nothing
        }

        <div class="toolbar-spacer"></div>

        <span class="bal-summary">
          ${
            isPortfolioContainer
              ? html`
                  Market Value:
                  <strong class="te-num">
                    ${formatMoney(acctBal?.rollupBaseTotal ?? ZERO_RATIONAL, baseSpec, baseSf)}
                  </strong>
                `
              : html`
                  <span class="cleared-part">
                    ${isLiability ? 'Cleared Owed:' : 'Cleared:'}
                    <strong class="te-num"> ${formatMoney(displayCleared, ccySpec, sf)} </strong>
                    ·
                  </span>
                  ${isLiability ? 'Balance Owed:' : 'Balance:'}
                  <strong class="te-num"> ${formatMoney(displayTotal, ccySpec, sf)} </strong>
                `
          }
        </span>

        ${
          limitEval.level !== 'ok'
            ? html`<span
                class="te-badge ${
                  limitEval.level === 'absolute' ? 'te-badge-danger' : 'te-badge-warn'
                }"
                data-testid="ledger-limit-badge"
                role="status"
                aria-label=${limitEval.message ?? 'Balance limit warning'}
                title=${limitEval.message ?? 'Balance limit warning'}
              >
                ${limitEval.level === 'absolute' ? 'Limit Exceeded' : 'Near Limit'}
              </span>`
            : nothing
        }
        ${
          acct.type === 'loan' || acct.type === 'asset-loan'
            ? html`
                <button
                  type="button"
                  class="te-btn toolbar-btn"
                  data-testid="ledger-loan-details-btn"
                  title="Edit loan terms, record rate changes, or inspect amortization schedule"
                  @click=${() => this.emit('open-loan-details')}
                >
                  Loan Details…
                </button>
              `
            : nothing
        }
        ${
          !isCategoryLedger && !isPortfolioContainer && acct.type !== 'stock'
            ? html`
                <button
                  type="button"
                  class="te-btn secondary-toolbar-btn toolbar-btn"
                  data-testid="ledger-import-statement-btn"
                  title="Import OFX/QFX or CSV bank statement into this account"
                  @click=${() => this.emit('open-statement-import')}
                >
                  Import…
                </button>
                <button
                  type="button"
                  class="te-btn history-toolbar-btn toolbar-btn"
                  data-testid="open-reconciliations-btn"
                  title="View previous statement reconciliations"
                  @click=${() => this.emit('open-reconciliations')}
                >
                  History
                </button>
                <button
                  type="button"
                  class="te-btn toolbar-btn"
                  data-testid="start-reconcile-btn"
                  @click=${() => this.emit('open-reconcile-setup')}
                >
                  ${this.isReconciling ? 'Statement Info…' : 'Reconcile…'}
                </button>
              `
            : nothing
        }

        <button
          type="button"
          class="te-btn secondary-toolbar-btn toolbar-btn"
          data-testid="ledger-export-csv-btn"
          title="Export currently visible register rows as CSV"
          @click=${() => this.emit('export-csv')}
        >
          Export CSV
        </button>

        <button
          type="button"
          class="te-btn toolbar-btn"
          data-testid="edit-selected-tx-btn"
          title="Edit selected transaction (Enter)"
          ?disabled=${!this.canEditSelected}
          @click=${() => this.emit('edit-selected')}
        >
          Edit
        </button>

        <button
          type="button"
          class="te-btn toolbar-btn"
          data-testid="duplicate-selected-tx-btn"
          title="Duplicate selected transaction (Cmd/Ctrl+D)"
          ?disabled=${!this.canEditSelected}
          @click=${() => this.emit('duplicate-selected')}
        >
          Duplicate
        </button>

        <button
          type="button"
          class="te-btn toolbar-btn"
          data-testid="move-selected-tx-btn"
          title="Move selected transaction to another account"
          ?disabled=${!canMoveRow}
          @click=${() => this.emit('move-selected')}
        >
          Move…
        </button>

        <button
          type="button"
          class="te-btn toolbar-btn"
          data-testid="schedule-selected-tx-btn"
          title=${
            this.selectedIsInvestment
              ? 'Investment transactions cannot be turned into schedules'
              : 'Create a recurring schedule from selected transaction'
          }
          ?disabled=${!canStandardRowAction}
          @click=${() => this.emit('schedule-selected')}
        >
          Schedule…
        </button>

        <button
          type="button"
          class="te-btn toolbar-btn"
          data-testid="save-template-selected-tx-btn"
          title=${
            this.selectedIsInvestment
              ? 'Investment transactions cannot be saved as templates'
              : 'Save selected transaction as a memorized template'
          }
          ?disabled=${!canStandardRowAction}
          @click=${() => this.emit('save-template-selected')}
        >
          Save Template…
        </button>

        ${
          this.selectedVoidMode === 'unvoid'
            ? html`
                <button
                  type="button"
                  class="te-btn toolbar-btn"
                  data-testid="unvoid-selected-tx-btn"
                  title="Unvoid selected transaction"
                  @click=${() => this.emit('unvoid-selected')}
                >
                  Unvoid
                </button>
              `
            : html`
                <button
                  type="button"
                  class="te-btn toolbar-btn"
                  data-testid="void-selected-tx-btn"
                  title=${this.voidDisabledReason || 'Void selected transaction'}
                  ?disabled=${!this.canVoidSelected}
                  @click=${() => this.emit('void-selected')}
                >
                  Void…
                </button>
              `
        }
        ${
          isDepositEligibleAccountType(acct.type)
            ? html`
                <button
                  type="button"
                  class="te-btn toolbar-btn"
                  data-testid="deposit-slip-btn"
                  title=${
                    acct.closed
                      ? 'Closed account cannot receive deposit slips'
                      : 'Record a multi-item batch deposit slip'
                  }
                  ?disabled=${acct.closed}
                  @click=${() => this.emit('new-deposit-slip')}
                >
                  + Deposit Slip
                </button>
              `
            : nothing
        }

        <button
          type="button"
          class="te-btn te-btn-primary toolbar-btn"
          data-testid="new-transaction-btn"
          title="Record a new transaction (N)"
          @click=${() => this.emit('new-transaction')}
        >
          + New
        </button>
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-ledger-toolbar': TeLedgerToolbar;
  }
}
