// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure Lit toolbar renderer for `<te-ledger-pane>`.
 */

import {
  ZERO_RATIONAL,
  formatMoney,
  isCategoryAccountType,
  isLiabilityAccountType,
  toDisplayAccountBalance,
  type Account,
  type AccountBalanceSummary,
  type LedgerState,
  type RegisterRow,
  type RegisterStatusFilter,
  type currencySpecForCommodity,
  type smallestFractionForCommodity,
} from '@twinentry/core';
import type { AccountPickerOption } from '@twinentry/ui';
import { html, nothing, type TemplateResult } from 'lit';
import { downloadFilteredRegisterCsv } from './ledger-toolbar-helpers.js';

export interface LedgerPaneToolbarParams {
  readonly ledgerState: LedgerState;
  readonly account: Account;
  readonly switcherOptions: readonly AccountPickerOption[];
  readonly acctBal: AccountBalanceSummary | undefined;
  readonly ccySpec: ReturnType<typeof currencySpecForCommodity>;
  readonly sf: ReturnType<typeof smallestFractionForCommodity>;
  readonly baseSpec: ReturnType<typeof currencySpecForCommodity>;
  readonly baseSf: ReturnType<typeof smallestFractionForCommodity>;
  readonly searchQuery: string;
  readonly statusFilter: RegisterStatusFilter;
  readonly searchAllAccounts: boolean;
  readonly showReconciliationDividers: boolean;
  readonly showUpcomingSchedules: boolean;
  readonly hasActiveDrilldown: boolean;
  readonly isReconciling: boolean;
  readonly selectedTransactionId: string;
  readonly cachedRows: readonly RegisterRow[];
  readonly onAccountPick: (accountId: string) => void;
  readonly onSearchInput: (query: string) => void;
  readonly onStatusChange: (status: RegisterStatusFilter) => void;
  readonly onToggleAllAccounts: (checked: boolean) => void;
  readonly onToggleDividers: (checked: boolean) => void;
  readonly onToggleUpcoming: (checked: boolean) => void;
  readonly onClearDrilldown: () => void;
  readonly onOpenLoanDetails: () => void;
  readonly onOpenStatementImport: () => void;
  readonly onOpenReconciliations: () => void;
  readonly onOpenReconcileSetup: () => void;
  readonly onEditSelected: () => void;
  readonly onNewTransaction: () => void;
}

export function renderLedgerPaneToolbar(p: LedgerPaneToolbarParams): TemplateResult {
  const { account: acct } = p;
  const isCategoryLedger = isCategoryAccountType(acct.type);
  const isPortfolioContainer = acct.type === 'investment';
  const isLiability = isLiabilityAccountType(acct.type);
  const displayCleared = toDisplayAccountBalance(
    acct.type,
    p.acctBal?.nativeCleared ?? ZERO_RATIONAL,
  );
  const displayTotal = toDisplayAccountBalance(acct.type, p.acctBal?.nativeTotal ?? ZERO_RATIONAL);

  return html`
    <div class="toolbar">
      <te-account-picker
        class="acct-select"
        ariaLabel="Active ledger account"
        inputTestId="ledger-account-select"
        .options=${p.switcherOptions}
        .value=${acct.id}
        @account-pick=${(e: CustomEvent<{ value: string }>) => p.onAccountPick(e.detail.value)}
      ></te-account-picker>

      <input
        type="search"
        class="te-input search-input"
        placeholder="Search payee, category, memo, #…"
        aria-label="Filter transactions"
        .value=${p.searchQuery}
        @input=${(e: Event) => p.onSearchInput((e.currentTarget as HTMLInputElement).value)}
      />

      <select
        class="te-select status-select"
        aria-label="Status filter"
        .value=${p.statusFilter}
        @change=${(e: Event) =>
          p.onStatusChange((e.currentTarget as HTMLSelectElement).value as RegisterStatusFilter)}
      >
        <option value="all" ?selected=${p.statusFilter === 'all'}>All Statuses</option>
        <option value="unreconciled" ?selected=${p.statusFilter === 'unreconciled'}>
          Unreconciled & Cleared
        </option>
        <option value="cleared" ?selected=${p.statusFilter === 'cleared'}>Cleared Only</option>
      </select>

      <label
        class="secondary-toggle"
        style="display:inline-flex;align-items:center;gap:4px;font-size:12px;flex-shrink:0"
      >
        <input
          type="checkbox"
          .checked=${p.searchAllAccounts}
          @change=${(e: Event) =>
            p.onToggleAllAccounts((e.currentTarget as HTMLInputElement).checked)}
        />
        All accounts
      </label>

      ${
        !isCategoryLedger && !isPortfolioContainer && acct.type !== 'stock'
          ? html`
              <label
                class="secondary-toggle"
                style="display:inline-flex;align-items:center;gap:4px;font-size:12px;flex-shrink:0"
                title="Show statement reconciliation divider rows in the register"
              >
                <input
                  type="checkbox"
                  data-testid="toggle-rec-dividers-checkbox"
                  .checked=${p.showReconciliationDividers}
                  @change=${(e: Event) =>
                    p.onToggleDividers((e.currentTarget as HTMLInputElement).checked)}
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
                  .checked=${p.showUpcomingSchedules}
                  @change=${(e: Event) =>
                    p.onToggleUpcoming((e.currentTarget as HTMLInputElement).checked)}
                />
                Upcoming
              </label>
            `
          : nothing
      }
      ${
        p.hasActiveDrilldown
          ? html`<button
              type="button"
              class="te-btn te-btn-sm"
              style="flex-shrink:0"
              @click=${p.onClearDrilldown}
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
                  ${formatMoney(p.acctBal?.rollupBaseTotal ?? ZERO_RATIONAL, p.baseSpec, p.baseSf)}
                </strong>
              `
            : html`
                <span class="cleared-part">
                  ${isLiability ? 'Cleared Owed:' : 'Cleared:'}
                  <strong class="te-num"> ${formatMoney(displayCleared, p.ccySpec, p.sf)} </strong>
                  ·
                </span>
                ${isLiability ? 'Balance Owed:' : 'Balance:'}
                <strong class="te-num"> ${formatMoney(displayTotal, p.ccySpec, p.sf)} </strong>
              `
        }
      </span>

      ${
        acct.type === 'loan' || acct.type === 'asset-loan'
          ? html`
              <button
                type="button"
                class="te-btn"
                style="flex-shrink:0"
                data-testid="ledger-loan-details-btn"
                title="Edit loan terms, record rate changes, or inspect amortization schedule"
                @click=${p.onOpenLoanDetails}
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
                class="te-btn secondary-toolbar-btn"
                style="flex-shrink:0"
                data-testid="ledger-import-statement-btn"
                title="Import OFX/QFX or CSV bank statement into this account"
                @click=${p.onOpenStatementImport}
              >
                Import…
              </button>
              <button
                type="button"
                class="te-btn history-toolbar-btn"
                style="flex-shrink:0"
                data-testid="open-reconciliations-btn"
                title="View previous statement reconciliations"
                @click=${p.onOpenReconciliations}
              >
                History
              </button>
              <button
                type="button"
                class="te-btn"
                style="flex-shrink:0"
                data-testid="start-reconcile-btn"
                @click=${p.onOpenReconcileSetup}
              >
                ${p.isReconciling ? 'Statement Info…' : 'Reconcile…'}
              </button>
            `
          : nothing
      }

      <button
        type="button"
        class="te-btn secondary-toolbar-btn"
        style="flex-shrink:0"
        data-testid="ledger-export-csv-btn"
        title="Export currently visible register rows as CSV"
        @click=${() =>
          downloadFilteredRegisterCsv(p.ledgerState, acct, p.cachedRows, p.searchAllAccounts)}
      >
        Export CSV
      </button>

      <button
        type="button"
        class="te-btn"
        style="flex-shrink:0"
        data-testid="edit-selected-tx-btn"
        title="Edit selected transaction (Enter)"
        ?disabled=${!p.selectedTransactionId}
        @click=${p.onEditSelected}
      >
        Edit
      </button>

      <button
        type="button"
        class="te-btn te-btn-primary"
        style="flex-shrink:0"
        data-testid="new-transaction-btn"
        title="Record a new transaction (N)"
        @click=${p.onNewTransaction}
      >
        + New
      </button>
    </div>
  `;
}
