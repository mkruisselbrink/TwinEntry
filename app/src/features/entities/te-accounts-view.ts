// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Hierarchical Accounts directory view (`<te-accounts-view>`) with collapsible Asset,
 * Liability, and Equity subtrees, own vs. rollup balances, preferred-account toggles,
 * and `<te-account-dialog>` creation/editing.
 */

import {
  STANDARD_ACCOUNT_IDS,
  buildAccountHierarchyRows,
  computeAccountBalances,
  computeAllAccountReconciliationStatuses,
  evaluateAccountBalanceLimits,
  formatCommodityMoney,
  isCategoryAccountType,
  isLiabilityAccountType,
  isNegativeRational,
  isReconcilableAccount,
  isStandardRootAccountId,
  toDisplayAccountBalance,
  type IsoDate,
  type LedgerState,
} from '@twinentry/core';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { renderReconciliationStatusBadge } from '../../shared/reconciliation-status-badge.js';
import { emitLedgerCommand } from '../../state/command-event.js';
import '../../shared/te-reconciliations-dialog.js';
import type { TeReconciliationsDialog } from '../../shared/te-reconciliations-dialog.js';
import '../../shared/te-loan-dialog.js';
import type { TeLoanDialog } from '../../shared/te-loan-dialog.js';
import { emitOpenAccountLedger, teEntitiesSharedCss } from './entities-shared.css.js';
import './te-account-dialog.js';
import type { TeAccountDialog } from './te-account-dialog.js';

/**
 * Hierarchical Accounts directory view (`<te-accounts-view>`) with rollup balances and reconciliation status.
 *
 * @fires open-account-ledger - Dispatched via `emitOpenAccountLedger` when opening an account's ledger.
 * @fires filter-account-reconciliation - Bubbled from `<te-reconciliations-dialog>` when filtering by a reconciliation statement.
 */
@customElement('te-accounts-view')
export class TeAccountsView extends LitElement {
  static styles = [teTokensCss, teEntitiesSharedCss];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ type: String })
  public referenceDate: IsoDate = '';

  @property({ attribute: false })
  public inProgressReconciliationAccountIds: ReadonlySet<string> = new Set();

  @state()
  private showClosedAccounts = false;

  @state()
  private collapsedAccountIds: ReadonlySet<string> = new Set();

  private get accountDialog(): TeAccountDialog | null {
    return this.renderRoot.querySelector<TeAccountDialog>('te-account-dialog');
  }

  private get reconciliationsDialog(): TeReconciliationsDialog | null {
    return this.renderRoot.querySelector<TeReconciliationsDialog>('te-reconciliations-dialog');
  }

  private get loanDialog(): TeLoanDialog | null {
    return this.renderRoot.querySelector<TeLoanDialog>('te-loan-dialog');
  }

  private toggleCollapsedAccount(id: string): void {
    const next = new Set(this.collapsedAccountIds);
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    this.collapsedAccountIds = next;
  }

  protected render() {
    if (!this.ledgerState) return nothing;

    const summary = computeAccountBalances(this.ledgerState, this.referenceDate);
    const reconcileStatuses = computeAllAccountReconciliationStatuses(
      this.ledgerState,
      this.referenceDate,
      { inProgressAccountIds: this.inProgressReconciliationAccountIds },
    );
    const baseCcy = summary.baseCurrencyId;
    const accountRoots = [
      STANDARD_ACCOUNT_IDS.asset,
      STANDARD_ACCOUNT_IDS.liability,
      STANDARD_ACCOUNT_IDS.equity,
    ];
    const treeRows = buildAccountHierarchyRows(this.ledgerState, {
      rootIds: accountRoots,
      includeRootNodes: true,
      includeClosed: this.showClosedAccounts,
      collapsedIds: this.collapsedAccountIds,
    });
    const allCollapsibleIds = buildAccountHierarchyRows(this.ledgerState, {
      rootIds: accountRoots,
      includeRootNodes: true,
      includeClosed: this.showClosedAccounts,
    })
      .filter((n) => n.hasVisibleChildren)
      .map((n) => n.account.id);

    return html`
      <div class="wrap">
        <div class="head-row">
          <h1 class="head-title">Accounts Hierarchy</h1>
          <div class="head-actions">
            <label class="show-closed-label">
              <input
                type="checkbox"
                .checked=${this.showClosedAccounts}
                @change=${(e: Event) => {
                  this.showClosedAccounts = (e.currentTarget as HTMLInputElement).checked;
                }}
              />
              Show closed
            </label>
            <button
              type="button"
              class="te-btn te-btn-sm"
              @click=${() => {
                this.collapsedAccountIds = new Set();
              }}
            >
              Expand All
            </button>
            <button
              type="button"
              class="te-btn te-btn-sm"
              @click=${() => {
                this.collapsedAccountIds = new Set(
                  allCollapsibleIds.filter((id) => !isStandardRootAccountId(id)),
                );
              }}
            >
              Collapse Subtrees
            </button>
            <button
              type="button"
              class="te-btn te-btn-sm"
              data-testid="new-loan-btn"
              @click=${() => this.loanDialog?.openCreate()}
            >
              + New Loan
            </button>
            <button
              type="button"
              class="te-btn te-btn-primary te-btn-sm"
              data-testid="new-account-btn"
              @click=${() => this.accountDialog?.openNewAccount()}
            >
              + New Account
            </button>
          </div>
        </div>

        <div class="card">
          <table>
            <thead>
              <tr>
                <th scope="col" title="Preferred on Home Dashboard" aria-label="Preferred">★</th>
                <th scope="col">Account Hierarchy</th>
                <th scope="col">Institution</th>
                <th scope="col">Reconciled</th>
                <th scope="col" title="Currency">Ccy</th>
                <th scope="col" class="te-num" title="Transactions">Txns</th>
                <th scope="col" class="te-num">Own Balance</th>
                <th scope="col" class="te-num">Total (${summary.baseCurrencyId})</th>
                <th scope="col" class="te-num">Actions</th>
              </tr>
            </thead>
            <tbody>
              ${treeRows.map((node) => {
                const a = node.account;
                const bal = summary.byAccount[a.id];
                if (node.isRootGroup) {
                  const isLiabilityRoot = a.id === STANDARD_ACCOUNT_IDS.liability;
                  const rootRollup = isLiabilityRoot
                    ? toDisplayAccountBalance('liability', bal.rollupBaseTotal)
                    : bal.rollupBaseTotal;
                  const rootNegCls =
                    !isLiabilityRoot && isNegativeRational(rootRollup) ? 'te-neg' : '';
                  return html`
                    <tr class="tree-root-row" data-testid="acct-tree-row-${a.id}">
                      <td></td>
                      <td>
                        <span class="tree-cell">
                          <button
                            type="button"
                            class="tree-toggle"
                            data-testid="acct-tree-toggle-${a.id}"
                            aria-expanded=${node.isCollapsed ? 'false' : 'true'}
                            aria-label="${node.isCollapsed ? 'Expand' : 'Collapse'} ${a.name}"
                            @click=${() => this.toggleCollapsedAccount(a.id)}
                          >
                            ${node.isCollapsed ? '▸' : '▾'}
                          </button>
                          <span>${isLiabilityRoot ? `${a.name} (Owed)` : a.name}</span>
                        </span>
                      </td>
                      <td>—</td>
                      <td>—</td>
                      <td>${summary.baseCurrencyId}</td>
                      <td class="te-num">—</td>
                      <td class="te-num">—</td>
                      <td class="te-num ${rootNegCls}">
                        ${formatCommodityMoney(this.ledgerState, baseCcy, rootRollup)}
                      </td>
                      <td></td>
                    </tr>
                  `;
                }

                const instName = a.institutionId
                  ? (this.ledgerState.institutions[a.institutionId]?.name ?? '')
                  : '';
                const indentPx = Math.max(0, (node.depth - 1) * 18);
                const limitEval =
                  !isCategoryAccountType(a.type) && a.type !== 'stock'
                    ? evaluateAccountBalanceLimits(a, bal.nativeTotal)
                    : { level: 'ok' as const };
                const isLiability = isLiabilityAccountType(a.type);
                const dispOwn = toDisplayAccountBalance(a.type, bal.nativeTotal);
                const dispRollup = toDisplayAccountBalance(a.type, bal.rollupBaseTotal);
                const ownCls = isLiability
                  ? dispOwn.num < 0n
                    ? 'te-pos'
                    : ''
                  : isNegativeRational(dispOwn)
                    ? 'te-neg'
                    : '';
                const rollupCls = isLiability
                  ? dispRollup.num < 0n
                    ? 'te-pos'
                    : ''
                  : isNegativeRational(dispRollup)
                    ? 'te-neg'
                    : '';

                return html`
                  <tr data-testid="acct-tree-row-${a.id}">
                    <td>
                      <button
                        type="button"
                        class="te-btn te-btn-sm"
                        aria-label="${
                          a.favorite
                            ? `Remove ${a.name} from preferred accounts`
                            : `Mark ${a.name} as preferred account`
                        }"
                        title="Toggle preferred on Home Dashboard"
                        @click=${() =>
                          emitLedgerCommand(this, {
                            type: 'toggle-account-favorite',
                            accountId: a.id,
                          })}
                      >
                        ${a.favorite ? '★' : '☆'}
                      </button>
                    </td>
                    <td style="padding-inline-start:${12 + indentPx}px">
                      <span class="tree-cell">
                        ${
                          node.hasVisibleChildren
                            ? html`<button
                                type="button"
                                class="tree-toggle"
                                data-testid="acct-tree-toggle-${a.id}"
                                aria-expanded=${node.isCollapsed ? 'false' : 'true'}
                                aria-label="${node.isCollapsed ? 'Expand' : 'Collapse'} ${a.name}"
                                @click=${() => this.toggleCollapsedAccount(a.id)}
                              >
                                ${node.isCollapsed ? '▸' : '▾'}
                              </button>`
                            : html`<span class="tree-spacer"></span>`
                        }
                        ${node.depth > 1 ? html`<span class="tree-branch">└</span>` : nothing}
                        <button
                          type="button"
                          class="ledger-link ${
                            node.hasVisibleChildren ? 'tree-link-parent' : 'tree-link'
                          }"
                          @click=${() => emitOpenAccountLedger(this, a.id)}
                        >
                          ${a.name}
                        </button>
                        <span class="te-badge">${a.type}</span>
                        ${a.closed ? html`<span class="te-badge">Closed</span>` : nothing}
                        ${
                          limitEval.level !== 'ok'
                            ? html`<span
                                class="te-badge ${
                                  limitEval.level === 'absolute'
                                    ? 'te-badge-danger'
                                    : 'te-badge-warn'
                                }"
                                data-testid="account-limit-badge-${a.id}"
                                role="status"
                                aria-label=${limitEval.message ?? 'Balance limit warning'}
                                title=${limitEval.message ?? 'Balance limit warning'}
                              >
                                ${limitEval.level === 'absolute' ? 'Limit Exceeded' : 'Near Limit'}
                              </span>`
                            : nothing
                        }
                      </span>
                    </td>
                    <td>${instName || '—'}</td>
                    <td class="muted-cell nowrap">
                      ${
                        isReconcilableAccount(a)
                          ? html`
                              <span class="reconcile-cell">
                                <span>${a.lastReconciledDate || 'Never'}</span>
                                ${renderReconciliationStatusBadge(
                                  reconcileStatuses[a.id],
                                  `account-reconcile-badge-${a.id}`,
                                )}
                              </span>
                            `
                          : '—'
                      }
                    </td>
                    <td>${this.ledgerState.securities[a.currencyId]?.symbol || a.currencyId}</td>
                    <td class="te-num">${bal.transactionCount}</td>
                    <td class="te-num ${ownCls}">
                      ${formatCommodityMoney(this.ledgerState, a.currencyId, dispOwn)}
                    </td>
                    <td class="te-num ${rollupCls} total-strong">
                      ${
                        bal.unpriced && !node.hasVisibleChildren
                          ? html`<span class="te-badge te-badge-warn">Unpriced</span>`
                          : formatCommodityMoney(this.ledgerState, baseCcy, dispRollup)
                      }
                    </td>
                    <td class="te-num nowrap">
                      <button
                        type="button"
                        class="te-btn te-btn-sm"
                        title="Open account ledger"
                        @click=${() => emitOpenAccountLedger(this, a.id)}
                      >
                        Ledger
                      </button>
                      ${
                        !isCategoryAccountType(a.type) &&
                        a.type !== 'investment' &&
                        a.type !== 'stock' &&
                        a.type !== 'equity'
                          ? html`
                              <button
                                type="button"
                                class="te-btn te-btn-sm"
                                data-testid="account-reconciliations-btn-${a.id}"
                                @click=${() => this.reconciliationsDialog?.openForAccount(a.id)}
                              >
                                Reconciliations
                              </button>
                            `
                          : nothing
                      }
                      ${
                        a.type === 'loan' || a.type === 'asset-loan'
                          ? html`
                              <button
                                type="button"
                                class="te-btn te-btn-sm"
                                data-testid="account-loan-details-btn-${a.id}"
                                @click=${() => this.loanDialog?.openEdit(a.id)}
                              >
                                Loan Details
                              </button>
                            `
                          : nothing
                      }
                      <button
                        type="button"
                        class="te-btn te-btn-sm"
                        data-testid="edit-account-btn-${a.id}"
                        @click=${() => this.accountDialog?.openEdit(a.id)}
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

      <te-account-dialog
        .ledgerState=${this.ledgerState}
        .referenceDate=${this.referenceDate}
      ></te-account-dialog>
      <te-reconciliations-dialog .ledgerState=${this.ledgerState}></te-reconciliations-dialog>
      <te-loan-dialog
        .ledgerState=${this.ledgerState}
        .referenceDate=${this.referenceDate}
      ></te-loan-dialog>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-accounts-view': TeAccountsView;
  }
}
