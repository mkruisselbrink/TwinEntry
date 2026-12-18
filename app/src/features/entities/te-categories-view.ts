// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Hierarchical Income & Expense Categories view (`<te-categories-view>`) with collapsible
 * category trees, own vs. subcategory rollup totals, register jump links, and
 * `<te-account-dialog>` creation/editing.
 */

import {
  STANDARD_ACCOUNT_IDS,
  buildAccountHierarchyRows,
  computeAccountBalances,
  formatCommodityMoney,
  isStandardRootAccountId,
  type IsoDate,
  type LedgerState,
} from '@twinentry/core';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { emitOpenAccountLedger, teEntitiesSharedCss } from './entities-shared.css.js';
import './te-category-dialog.js';
import type { TeCategoryDialog } from './te-category-dialog.js';

/**
 * Hierarchical Income and Expense Categories directory view (`<te-categories-view>`).
 *
 * @fires open-account-ledger - Dispatched via `emitOpenAccountLedger` when opening a category's ledger.
 */
@customElement('te-categories-view')
export class TeCategoriesView extends LitElement {
  static styles = [teTokensCss, teEntitiesSharedCss];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ type: String })
  public referenceDate: IsoDate = '';

  @state()
  private collapsedCategoryIds: ReadonlySet<string> = new Set();

  private get categoryDialog(): TeCategoryDialog | null {
    return this.renderRoot.querySelector<TeCategoryDialog>('te-category-dialog');
  }

  private toggleCollapsedCategory(id: string): void {
    const next = new Set(this.collapsedCategoryIds);
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    this.collapsedCategoryIds = next;
  }

  @state()
  private showClosed = false;

  protected render() {
    if (!this.ledgerState) return nothing;

    const summary = computeAccountBalances(this.ledgerState, this.referenceDate);
    const baseCcy = summary.baseCurrencyId;
    const categoryRoots = [STANDARD_ACCOUNT_IDS.expense, STANDARD_ACCOUNT_IDS.income];
    const treeRows = buildAccountHierarchyRows(this.ledgerState, {
      rootIds: categoryRoots,
      includeRootNodes: true,
      includeClosed: this.showClosed,
      collapsedIds: this.collapsedCategoryIds,
    });
    const allCollapsibleCatIds = buildAccountHierarchyRows(this.ledgerState, {
      rootIds: categoryRoots,
      includeRootNodes: true,
      includeClosed: this.showClosed,
    })
      .filter((n) => n.hasVisibleChildren)
      .map((n) => n.account.id);

    return html`
      <div class="wrap">
        <div class="head-row">
          <h1 class="head-title">Income & Expense Categories</h1>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <label
              style="display:inline-flex;align-items:center;gap:5px;font-size:12px;color:var(--_te-text-muted);cursor:pointer"
            >
              <input
                type="checkbox"
                data-testid="categories-show-closed"
                .checked=${this.showClosed}
                @change=${(e: Event) => {
                  this.showClosed = (e.currentTarget as HTMLInputElement).checked;
                }}
              />
              Show closed
            </label>
            <button
              type="button"
              class="te-btn te-btn-sm"
              @click=${() => {
                this.collapsedCategoryIds = new Set();
              }}
            >
              Expand All
            </button>
            <button
              type="button"
              class="te-btn te-btn-sm"
              @click=${() => {
                this.collapsedCategoryIds = new Set(
                  allCollapsibleCatIds.filter((id) => !isStandardRootAccountId(id)),
                );
              }}
            >
              Collapse Subcategories
            </button>
            <button
              type="button"
              class="te-btn te-btn-primary te-btn-sm"
              data-testid="new-category-btn"
              @click=${() => this.categoryDialog?.openNew('expense')}
            >
              + New Category
            </button>
          </div>
        </div>

        <div class="card">
          <table>
            <thead>
              <tr>
                <th scope="col">Category Hierarchy</th>
                <th scope="col">Group</th>
                <th scope="col" class="te-num">Transactions</th>
                <th scope="col" class="te-num">Own Total</th>
                <th scope="col" class="te-num">Total (incl. Subcategories)</th>
                <th scope="col" class="te-num">Actions</th>
              </tr>
            </thead>
            <tbody>
              ${treeRows.map((node) => {
                const cat = node.account;
                const bal = summary.byAccount[cat.id];
                if (node.isRootGroup) {
                  return html`
                    <tr class="tree-root-row" data-testid="cat-tree-row-${cat.id}">
                      <td>
                        <span class="tree-cell">
                          <button
                            type="button"
                            class="tree-toggle"
                            data-testid="cat-tree-toggle-${cat.id}"
                            aria-expanded=${node.isCollapsed ? 'false' : 'true'}
                            aria-label="${node.isCollapsed ? 'Expand' : 'Collapse'} ${cat.name}"
                            @click=${() => this.toggleCollapsedCategory(cat.id)}
                          >
                            ${node.isCollapsed ? '▸' : '▾'}
                          </button>
                          <span>${cat.name}</span>
                        </span>
                      </td>
                      <td><span class="te-badge">${cat.type}</span></td>
                      <td class="te-num">—</td>
                      <td class="te-num">—</td>
                      <td class="te-num">
                        ${formatCommodityMoney(this.ledgerState, baseCcy, bal.rollupBaseTotal)}
                      </td>
                      <td></td>
                    </tr>
                  `;
                }

                const indentPx = Math.max(0, (node.depth - 1) * 18);
                return html`
                  <tr data-testid="cat-tree-row-${cat.id}">
                    <td style="padding-inline-start:${12 + indentPx}px">
                      <span class="tree-cell">
                        ${
                          node.hasVisibleChildren
                            ? html`<button
                                type="button"
                                class="tree-toggle"
                                data-testid="cat-tree-toggle-${cat.id}"
                                aria-expanded=${node.isCollapsed ? 'false' : 'true'}
                                aria-label="${node.isCollapsed ? 'Expand' : 'Collapse'} ${cat.name}"
                                @click=${() => this.toggleCollapsedCategory(cat.id)}
                              >
                                ${node.isCollapsed ? '▸' : '▾'}
                              </button>`
                            : html`<span class="tree-spacer"></span>`
                        }
                        ${node.depth > 1 ? html`<span class="tree-branch">└</span>` : nothing}
                        <button
                          type="button"
                          class="ledger-link"
                          style="color:var(--_te-text);font-weight:${
                            node.hasVisibleChildren ? '700' : '600'
                          }"
                          title=${node.fullPath}
                          @click=${() => emitOpenAccountLedger(this, cat.id)}
                        >
                          ${cat.name}
                        </button>
                      </span>
                    </td>
                    <td><span class="te-badge">${cat.type}</span></td>
                    <td class="te-num">${bal.transactionCount}</td>
                    <td class="te-num">
                      ${formatCommodityMoney(this.ledgerState, baseCcy, bal.baseTotal)}
                    </td>
                    <td class="te-num" style="font-weight:600">
                      ${formatCommodityMoney(this.ledgerState, baseCcy, bal.rollupBaseTotal)}
                    </td>
                    <td class="te-num" style="white-space:nowrap">
                      <button
                        type="button"
                        class="te-btn te-btn-sm"
                        @click=${() => emitOpenAccountLedger(this, cat.id)}
                      >
                        Open Ledger
                      </button>
                      <button
                        type="button"
                        class="te-btn te-btn-sm"
                        data-testid="edit-category-btn-${cat.id}"
                        @click=${() => this.categoryDialog?.openEdit(cat.id)}
                      >
                        Edit
                      </button>
                    </td>
                  </tr>
                `;
              })}
            </tbody>
          </table>
        </div>
      </div>

      <te-category-dialog
        .ledgerState=${this.ledgerState}
        .referenceDate=${this.referenceDate}
      ></te-category-dialog>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-categories-view': TeCategoriesView;
  }
}
