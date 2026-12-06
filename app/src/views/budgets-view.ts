// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Top-level Budgets workspace (`<te-budgets-view>`, `?view=budgets`).
 *
 * Manages 12-month personal or PTA/nonprofit fiscal budgets with hierarchical
 * Income & Expense category trees and exact `Rational` Monthly / Yearly /
 * Month-by-Month allocation editing.
 */

import {
  STANDARD_ACCOUNT_IDS,
  ZERO_RATIONAL,
  accountGroupForType,
  addRational,
  annualBudgetAmountForAllocation,
  budgetEndDate,
  buildAccountHierarchyRows,
  currencySpecForCommodity,
  formatAccountPath,
  formatMoney,
  subRational,
  type Budget,
  type BudgetAccountAllocation,
  type IsoDate,
  type LedgerState,
} from '@twinentry/core';
import { teDataTableCss, teSurfaceCss, teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { emitLedgerCommand, requestActionConfirmation } from '../state/command-event.js';
import './budgets/te-budget-allocation-editor.js';
import './budgets/te-new-budget-dialog.js';
import type { TeNewBudgetDialog } from './budgets/te-new-budget-dialog.js';

/** Top-level Budgets workspace view (`<te-budgets-view>`). */
@customElement('te-budgets-view')
export class TeBudgetsView extends LitElement {
  static styles = [
    teTokensCss,
    teSurfaceCss,
    teDataTableCss,
    css`
      :host {
        display: block;
        height: 100%;
        overflow-y: auto;
        padding: 16px 20px 28px;
      }

      .wrap {
        max-width: 1280px;
        margin: 0 auto;
        display: flex;
        flex-direction: column;
        gap: 14px;
      }

      .toolbar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 10px 14px;
        background: var(--_te-bg-surface);
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-md);
      }

      .tool-group {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
      }

      .kpi-row {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
        gap: 10px;
      }

      .kpi-card {
        background: var(--_te-bg-surface);
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-md);
        padding: 10px 14px;
      }

      .kpi-lbl {
        font-size: 11px;
        font-weight: 600;
        text-transform: uppercase;
        color: var(--_te-text-muted);
      }

      .kpi-val {
        margin-top: 4px;
        font-size: 17px;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
      }

      .split {
        display: grid;
        grid-template-columns: minmax(320px, 1.15fr) minmax(340px, 1fr);
        gap: 14px;
        align-items: start;
      }

      @media (max-width: 900px) {
        .split {
          grid-template-columns: 1fr;
        }
      }

      .tree-card {
        background: var(--_te-bg-surface);
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-md);
        overflow: hidden;
      }

      .tree-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 8px 12px;
        background: var(--_te-bg-subtle);
        border-bottom: 1px solid var(--_te-border);
      }

      .tree-head input {
        width: 200px;
      }

      table {
        width: 100%;
        border-collapse: collapse;
        font-size: 12px;
      }

      th {
        padding: 6px 12px;
        text-align: left;
        font-weight: 600;
        color: var(--_te-text-muted);
        background: var(--_te-bg-subtle);
        border-bottom: 1px solid var(--_te-border-strong);
      }

      th.te-num,
      td.te-num {
        text-align: right;
      }

      td {
        padding: 7px 12px;
        border-bottom: 1px solid var(--_te-border);
      }

      tr.group-row td {
        background: var(--_te-bg-subtle);
        font-weight: 700;
        font-size: 11px;
        text-transform: uppercase;
        color: var(--_te-text-muted);
        padding: 5px 12px;
      }

      tr.cat-row {
        cursor: pointer;
      }

      tr.cat-row:hover td {
        background: var(--_te-bg-hover);
      }

      tr.cat-row.selected td {
        background: var(--_te-bg-selected);
        font-weight: 600;
      }

      .badge {
        display: inline-block;
        padding: 1px 6px;
        border-radius: 999px;
        font-size: 10px;
        font-weight: 600;
        background: var(--_te-bg-subtle);
        border: 1px solid var(--_te-border);
        color: var(--_te-text-muted);
        margin-inline-start: 4px;
      }

      .rename-inline {
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }

      .empty-state {
        padding: 40px 24px;
        text-align: center;
        background: var(--_te-bg-surface);
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-md);
      }

      .empty-state h2 {
        margin: 0 0 8px;
        font-size: 16px;
      }

      .empty-state p {
        margin: 0 0 16px;
        font-size: 13px;
        color: var(--_te-text-muted);
      }
    `,
  ];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ type: String })
  public referenceDate: IsoDate = '2026-01-01';

  @state() private selectedBudgetId = '';
  @state() private selectedAccountId = '';
  @state() private filterQuery = '';
  @state() private renaming = false;
  @state() private renameDraft = '';

  protected willUpdate(changed: PropertyValues): void {
    if (changed.has('ledgerState') && this.ledgerState) {
      const budgetsMap = this.ledgerState.budgets ?? {};
      const budgets = Object.values(budgetsMap);
      if (!this.selectedBudgetId || !budgetsMap[this.selectedBudgetId]) {
        this.selectedBudgetId = budgets[0]?.id ?? '';
      }
      if (!this.selectedAccountId || !this.ledgerState.accounts[this.selectedAccountId]) {
        const firstCat = buildAccountHierarchyRows(this.ledgerState, {
          rootIds: [STANDARD_ACCOUNT_IDS.expense, STANDARD_ACCOUNT_IDS.income],
          includeRootNodes: false,
          includeClosed: false,
        })[0];
        this.selectedAccountId = firstCat?.account.id ?? '';
      }
    }
  }

  private openNewBudgetDialog(): void {
    this.renderRoot.querySelector<TeNewBudgetDialog>('te-new-budget-dialog')?.open();
  }

  private startRename(budget: Budget): void {
    this.renaming = true;
    this.renameDraft = budget.name;
  }

  private commitRename(budget: Budget): void {
    const trimmed = this.renameDraft.trim();
    this.renaming = false;
    if (!trimmed || trimmed === budget.name) return;
    emitLedgerCommand(this, {
      type: 'upsert-budget',
      budget: { ...budget, name: trimmed },
    });
  }

  private requestDeleteBudget(budget: Budget): void {
    requestActionConfirmation(this, {
      title: 'Delete Budget',
      message: `Delete "${budget.name}" (${budget.startDate} – ${budgetEndDate(budget.startDate)})? You can undo this action immediately if needed.`,
      confirmLabel: 'Delete Budget',
      onConfirm: () => {
        emitLedgerCommand(this, {
          type: 'delete-budget',
          budgetId: budget.id,
        });
      },
    });
  }

  private handleSaveAllocation(
    budget: Budget,
    accountId: string,
    allocation: BudgetAccountAllocation,
  ): void {
    emitLedgerCommand(this, {
      type: 'upsert-budget',
      budget: {
        ...budget,
        allocations: {
          ...budget.allocations,
          [accountId]: allocation,
        },
      },
    });
  }

  private handleClearAllocation(budget: Budget, accountId: string): void {
    const next = { ...budget.allocations };
    delete next[accountId];
    emitLedgerCommand(this, {
      type: 'upsert-budget',
      budget: {
        ...budget,
        allocations: next,
      },
    });
  }

  private openBudgetReport(budgetId: string): void {
    this.dispatchEvent(
      new CustomEvent('open-budget-vs-actual', {
        detail: { budgetId },
        bubbles: true,
        composed: true,
      }),
    );
  }

  protected render() {
    if (!this.ledgerState) return nothing;
    const budgetsMap = this.ledgerState.budgets ?? {};
    const budgets = Object.values(budgetsMap).sort((a, b) =>
      b.startDate.localeCompare(a.startDate),
    );
    const activeBudget = this.selectedBudgetId ? (budgetsMap[this.selectedBudgetId] ?? null) : null;
    const baseId = this.ledgerState.fileMeta.baseCurrencyId;
    const spec = currencySpecForCommodity(this.ledgerState, baseId);

    const allNodes = buildAccountHierarchyRows(this.ledgerState, {
      rootIds: [STANDARD_ACCOUNT_IDS.income, STANDARD_ACCOUNT_IDS.expense],
      includeRootNodes: false,
      includeClosed: false,
    });

    const q = this.filterQuery.trim().toLowerCase();
    const visibleNodes = q
      ? allNodes.filter((n) =>
          formatAccountPath(this.ledgerState.accounts, n.account.id).toLowerCase().includes(q),
        )
      : allNodes;

    const incomeNodes = visibleNodes.filter((n) => n.account.type === 'income');
    const expenseNodes = visibleNodes.filter((n) => n.account.type === 'expense');

    let totalIncome = ZERO_RATIONAL;
    let totalExpense = ZERO_RATIONAL;
    if (activeBudget) {
      for (const [acctId, alloc] of Object.entries(activeBudget.allocations)) {
        const acct = this.ledgerState.accounts[acctId];
        if (!acct) continue;
        const annual = annualBudgetAmountForAllocation(alloc, activeBudget.startDate);
        if (accountGroupForType(acct.type) === 'income') {
          totalIncome = addRational(totalIncome, annual);
        } else if (accountGroupForType(acct.type) === 'expense') {
          totalExpense = addRational(totalExpense, annual);
        }
      }
    }
    const netBudget = subRational(totalIncome, totalExpense);
    const selectedAccount = this.selectedAccountId
      ? (this.ledgerState.accounts[this.selectedAccountId] ?? null)
      : null;

    const renderGroupRows = (nodes: typeof incomeNodes) =>
      nodes.map((node) => {
        const alloc = activeBudget?.allocations[node.account.id];
        const annual =
          alloc && activeBudget
            ? annualBudgetAmountForAllocation(alloc, activeBudget.startDate)
            : null;
        const isSelected = node.account.id === this.selectedAccountId;
        const indentPx = Math.max(0, node.depth - 1) * 14;
        const modeLabel =
          alloc?.level === 'monthly'
            ? 'Mo'
            : alloc?.level === 'yearly'
              ? 'Yr'
              : alloc?.level === 'month-by-month'
                ? '12M'
                : null;

        return html`
          <tr
            class="cat-row ${isSelected ? 'selected' : ''}"
            data-testid="budget-cat-${node.account.id}"
            @click=${() => {
              this.selectedAccountId = node.account.id;
            }}
          >
            <td style="padding-inline-start: ${12 + indentPx}px">
              ${node.account.name}
              ${modeLabel ? html`<span class="badge">${modeLabel}</span>` : nothing}
              ${alloc?.includeSubaccounts ? html`<span class="badge">+Sub</span>` : nothing}
            </td>
            <td class="te-num">${annual ? formatMoney(annual, spec) : '—'}</td>
          </tr>
        `;
      });

    return html`
      <div class="wrap" data-testid="budgets-workspace">
        <div class="toolbar">
          <div class="tool-group">
            ${
              activeBudget && !this.renaming
                ? html`
                    <select
                      class="te-select"
                      aria-label="Active budget"
                      data-testid="budget-selector"
                      .value=${activeBudget.id}
                      @change=${(e: Event) => {
                        this.selectedBudgetId = (e.target as HTMLSelectElement).value;
                      }}
                    >
                      ${budgets.map(
                        (b) => html`<option value=${b.id}>${b.name} (${b.startDate})</option>`,
                      )}
                    </select>
                  `
                : activeBudget && this.renaming
                  ? html`
                      <span class="rename-inline">
                        <input
                          class="te-input"
                          type="text"
                          .value=${this.renameDraft}
                          @input=${(e: Event) => {
                            this.renameDraft = (e.target as HTMLInputElement).value;
                          }}
                          @keydown=${(e: KeyboardEvent) => {
                            if (e.key === 'Enter') this.commitRename(activeBudget);
                            if (e.key === 'Escape') this.renaming = false;
                          }}
                        />
                        <button
                          type="button"
                          class="te-btn te-btn-primary"
                          @click=${() => this.commitRename(activeBudget)}
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          class="te-btn"
                          @click=${() => {
                            this.renaming = false;
                          }}
                        >
                          Cancel
                        </button>
                      </span>
                    `
                  : html`<strong>Budgets</strong>`
            }

            <button
              type="button"
              class="te-btn te-btn-primary"
              data-testid="new-budget-btn"
              @click=${() => this.openNewBudgetDialog()}
            >
              + New Budget
            </button>
            ${
              activeBudget && !this.renaming
                ? html`
                    <button
                      type="button"
                      class="te-btn"
                      @click=${() => this.startRename(activeBudget)}
                    >
                      Rename
                    </button>
                    <button
                      type="button"
                      class="te-btn te-btn-danger"
                      @click=${() => this.requestDeleteBudget(activeBudget)}
                    >
                      Delete
                    </button>
                  `
                : nothing
            }
          </div>

          ${
            activeBudget
              ? html`
                  <button
                    type="button"
                    class="te-btn"
                    data-testid="open-budget-report-btn"
                    @click=${() => this.openBudgetReport(activeBudget.id)}
                  >
                    Budget vs. Actual Report →
                  </button>
                `
              : nothing
          }
        </div>

        ${
          !activeBudget
            ? html`
                <div class="empty-state">
                  <h2>No Budgets Yet</h2>
                  <p>
                    Create a 12-month calendar or fiscal-year budget from scratch, or seed one
                    automatically from your prior-year actuals.
                  </p>
                  <button
                    type="button"
                    class="te-btn te-btn-primary"
                    @click=${() => this.openNewBudgetDialog()}
                  >
                    + Create Your First Budget
                  </button>
                </div>
              `
            : html`
                <div class="kpi-row">
                  <div class="kpi-card">
                    <div class="kpi-lbl">Budget Period</div>
                    <div class="kpi-val" style="font-size: 14px;">
                      ${activeBudget.startDate} → ${budgetEndDate(activeBudget.startDate)}
                    </div>
                  </div>
                  <div class="kpi-card">
                    <div class="kpi-lbl">Annual Budgeted Income</div>
                    <div class="kpi-val te-pos">${formatMoney(totalIncome, spec)}</div>
                  </div>
                  <div class="kpi-card">
                    <div class="kpi-lbl">Annual Budgeted Expenses</div>
                    <div class="kpi-val">${formatMoney(totalExpense, spec)}</div>
                  </div>
                  <div class="kpi-card">
                    <div class="kpi-lbl">Projected Net</div>
                    <div class="kpi-val ${netBudget.num < 0n ? 'te-neg' : 'te-pos'}">
                      ${formatMoney(netBudget, spec)}
                    </div>
                  </div>
                </div>

                <div class="split">
                  <div class="tree-card">
                    <div class="tree-head">
                      <strong>Categories</strong>
                      <input
                        class="te-input"
                        type="search"
                        placeholder="Filter categories…"
                        .value=${this.filterQuery}
                        @input=${(e: Event) => {
                          this.filterQuery = (e.target as HTMLInputElement).value;
                        }}
                      />
                    </div>
                    <table>
                      <thead>
                        <tr>
                          <th>Category</th>
                          <th class="te-num">Annual Budget</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr class="group-row">
                          <td colspan="2">Income (${incomeNodes.length})</td>
                        </tr>
                        ${renderGroupRows(incomeNodes)}
                        <tr class="group-row">
                          <td colspan="2">Expenses (${expenseNodes.length})</td>
                        </tr>
                        ${renderGroupRows(expenseNodes)}
                      </tbody>
                    </table>
                  </div>

                  <te-budget-allocation-editor
                    .ledgerState=${this.ledgerState}
                    .budget=${activeBudget}
                    .account=${selectedAccount}
                    .accountPath=${
                      selectedAccount
                        ? formatAccountPath(this.ledgerState.accounts, selectedAccount.id)
                        : ''
                    }
                    @save-allocation=${(
                      e: CustomEvent<{ accountId: string; allocation: BudgetAccountAllocation }>,
                    ) =>
                      this.handleSaveAllocation(
                        activeBudget,
                        e.detail.accountId,
                        e.detail.allocation,
                      )}
                    @clear-allocation=${(e: CustomEvent<{ accountId: string }>) =>
                      this.handleClearAllocation(activeBudget, e.detail.accountId)}
                  ></te-budget-allocation-editor>
                </div>
              `
        }

        <te-new-budget-dialog
          .ledgerState=${this.ledgerState}
          .referenceDate=${this.referenceDate}
          @budget-created=${(e: CustomEvent<{ budgetId?: string }>) => {
            if (e.detail.budgetId) {
              this.selectedBudgetId = e.detail.budgetId;
            }
          }}
        ></te-new-budget-dialog>
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-budgets-view': TeBudgetsView;
  }
}
