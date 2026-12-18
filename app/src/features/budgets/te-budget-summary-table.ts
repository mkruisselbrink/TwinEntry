// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Filterable Income & Expense category budget tree table (`<te-budget-summary-table>`)
 * embedded inside `<te-budgets-view>`.
 */

import {
  STANDARD_ACCOUNT_IDS,
  annualBudgetAmountForAllocation,
  buildAccountHierarchyRows,
  currencySpecForCommodity,
  formatAccountPath,
  formatMoney,
  type Budget,
  type LedgerState,
} from '@twinentry/core';
import { teDataTableCss, teSurfaceCss, teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';

/**
 * Filterable category hierarchy table (`<te-budget-summary-table>`) displaying annual budget totals.
 *
 * @fires select-category - Fired with `{ accountId }` when a category row is clicked.
 */
@customElement('te-budget-summary-table')
export class TeBudgetSummaryTable extends LitElement {
  static styles = [
    teTokensCss,
    teSurfaceCss,
    teDataTableCss,
    css`
      :host {
        display: block;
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
    `,
  ];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ attribute: false })
  public budget: Budget | null = null;

  @property({ type: String })
  public selectedAccountId = '';

  @state()
  private filterQuery = '';

  private selectCategory(accountId: string): void {
    this.dispatchEvent(
      new CustomEvent<{ accountId: string }>('select-category', {
        detail: { accountId },
        bubbles: true,
        composed: true,
      }),
    );
  }

  protected render() {
    if (!this.ledgerState || !this.budget) return nothing;

    const budget = this.budget;
    const spec = currencySpecForCommodity(
      this.ledgerState,
      this.ledgerState.fileMeta.baseCurrencyId,
    );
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

    const renderGroupRows = (nodes: typeof incomeNodes) =>
      nodes.map((node) => {
        const alloc = budget.allocations[node.account.id];
        const annual = alloc ? annualBudgetAmountForAllocation(alloc, budget.startDate) : null;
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
            @click=${() => this.selectCategory(node.account.id)}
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
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-budget-summary-table': TeBudgetSummaryTable;
  }
}
