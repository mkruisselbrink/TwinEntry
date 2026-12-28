// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Collapsible left Reports Catalog sidebar (`<te-reports-catalog>`) with instant
 * search, `★ Favorites`, and categorized groups mixing built-in and saved reports.
 */

import type { ReportKind, SavedReportConfig } from '@twinentry/core';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';

export type CatalogGroupId =
  'income-expense' | 'net-worth' | 'transactions' | 'budgets' | 'investments' | 'forecast';

interface BuiltinReportItem {
  readonly id: ReportKind;
  readonly label: string;
}

export const BUILTIN_REPORT_LABELS: Readonly<Record<ReportKind, string>> = {
  'income-expense': 'Income & Expenses',
  'cash-flow': 'Cash Flow (Liquidity)',
  'net-worth': 'Net Worth Over Time',
  'account-balances': 'Account Balances',
  'category-breakdown': 'Category Breakdown',
  'payee-summary': 'Transactions by Payee',
  'tag-summary': 'Transactions by Tag',
  transactions: 'Itemized Transactions',
  'tax-transactions': 'Tax Transactions',
  'investment-worth': 'Investment Performance',
  'investment-performance': 'Investment Holdings & IRR',
  'capital-gains': 'Capital Gains',
  'budget-vs-actual': 'Budget vs. Actual',
  reconciliation: 'Reconciliations',
  forecast: 'Cash Flow Forecast',
};

const CATALOG_GROUPS: ReadonlyArray<{
  readonly id: CatalogGroupId;
  readonly title: string;
  readonly items: ReadonlyArray<BuiltinReportItem>;
}> = [
  {
    id: 'income-expense',
    title: 'Income & Expenses',
    items: [
      { id: 'income-expense', label: 'Income & Expenses' },
      { id: 'category-breakdown', label: 'Category Breakdown' },
      { id: 'cash-flow', label: 'Cash Flow (Liquidity)' },
    ],
  },
  {
    id: 'net-worth',
    title: 'Net Worth & Balances',
    items: [
      { id: 'net-worth', label: 'Net Worth Over Time' },
      { id: 'account-balances', label: 'Account Balances' },
    ],
  },
  {
    id: 'transactions',
    title: 'Transactions & Audits',
    items: [
      { id: 'transactions', label: 'Itemized Transactions' },
      { id: 'tax-transactions', label: 'Tax Transactions' },
      { id: 'payee-summary', label: 'Transactions by Payee' },
      { id: 'tag-summary', label: 'Transactions by Tag' },
      { id: 'reconciliation', label: 'Reconciliations' },
    ],
  },
  {
    id: 'budgets',
    title: 'Budgets',
    items: [{ id: 'budget-vs-actual', label: 'Budget vs. Actual' }],
  },
  {
    id: 'investments',
    title: 'Investments',
    items: [
      { id: 'investment-worth', label: 'Investment Performance' },
      { id: 'investment-performance', label: 'Investment Holdings & IRR' },
      { id: 'capital-gains', label: 'Capital Gains' },
    ],
  },
  {
    id: 'forecast',
    title: 'Forecast',
    items: [{ id: 'forecast', label: 'Cash Flow Forecast' }],
  },
];

export function catalogGroupForSavedReport(rep: SavedReportConfig): CatalogGroupId {
  const g = (rep.group ?? '').toLowerCase();
  if (g) {
    if (g.includes('forecast')) return 'forecast';
    if (g.includes('budget')) return 'budgets';
    if (g.includes('investment') || g.includes('capital')) return 'investments';
    if (g.includes('net worth') || g.includes('balance') || g.includes('account')) {
      return 'net-worth';
    }
    if (
      g.includes('transaction') ||
      g.includes('tax') ||
      g.includes('audit') ||
      g.includes('payee') ||
      g.includes('tag') ||
      g.includes('reconcil')
    ) {
      return 'transactions';
    }
    if (g.includes('income') || g.includes('expense') || g.includes('cash flow')) {
      return 'income-expense';
    }
  }
  switch (rep.kind) {
    case 'net-worth':
    case 'account-balances':
      return 'net-worth';
    case 'budget-vs-actual':
      return 'budgets';
    case 'forecast':
      return 'forecast';
    case 'investment-worth':
    case 'investment-performance':
    case 'capital-gains':
      return 'investments';
    case 'transactions':
    case 'tax-transactions':
    case 'payee-summary':
    case 'tag-summary':
    case 'reconciliation':
      return 'transactions';
    case 'cash-flow':
    default:
      return 'income-expense';
  }
}

/** Categorized Reports Hub sidebar catalog (`<te-reports-catalog>`) with search, Favorites, and custom saved reports. */
@customElement('te-reports-catalog')
export class TeReportsCatalog extends LitElement {
  static styles = [
    teTokensCss,
    css`
      :host {
        display: flex;
        flex-direction: column;
        width: 248px;
        flex-shrink: 0;
        background: var(--_te-bg-subtle);
        border-right: 1px solid var(--_te-border);
        overflow: hidden;
      }

      :host([collapsed]) {
        display: none;
      }

      @media (max-width: 900px) {
        :host {
          width: 210px;
        }
      }

      @media print {
        :host {
          display: none !important;
        }
      }

      .catalog-head {
        padding: 10px 10px 8px;
        border-bottom: 1px solid var(--_te-border);
      }

      .catalog-head input {
        width: 100%;
      }

      .catalog-scroll {
        flex: 1;
        overflow-y: auto;
        padding: 8px 8px 18px;
        display: flex;
        flex-direction: column;
        gap: 12px;
      }

      .cat-group-title {
        font-size: 10px;
        font-weight: 800;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: var(--_te-text-muted);
        padding: 0 6px 4px;
      }

      .cat-list {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .cat-item-row {
        display: flex;
        align-items: center;
        gap: 4px;
      }

      .cat-item {
        flex: 1;
        min-width: 0;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        padding: 6px 8px;
        border: 1px solid transparent;
        border-radius: var(--_te-radius-sm);
        background: transparent;
        color: var(--_te-text);
        font: inherit;
        font-size: 12px;
        text-align: left;
        cursor: pointer;
      }

      .cat-item:hover {
        background: var(--_te-bg-hover);
      }

      .cat-item.active {
        background: var(--_te-bg-selected);
        border-color: var(--_te-accent);
        font-weight: 600;
      }

      .cat-item-label {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .cat-saved-pill {
        flex-shrink: 0;
        font-size: 10px;
        padding: 1px 5px;
        border-radius: 999px;
        background: var(--_te-bg-surface);
        border: 1px solid var(--_te-border);
        color: var(--_te-text-muted);
      }

      .cat-del-btn {
        padding: 2px 6px;
        border: none;
        border-radius: var(--_te-radius-sm);
        background: transparent;
        color: var(--_te-text-muted);
        font: inherit;
        font-size: 12px;
        cursor: pointer;
      }

      .cat-del-btn:hover {
        background: var(--_te-bg-hover);
        color: var(--_te-negative);
      }

      .cat-empty {
        font-size: 11px;
        color: var(--_te-text-muted);
        padding: 4px 8px;
        line-height: 1.4;
      }

      .catalog-aside {
        display: flex;
        flex-direction: column;
        height: 100%;
      }
    `,
  ];

  @property({ type: Boolean, reflect: true })
  public collapsed = false;

  @property({ attribute: false })
  public savedReports: readonly SavedReportConfig[] = [];

  @property({ type: String })
  public activeReportKind: ReportKind = 'income-expense';

  @property({ type: String })
  public activeSavedReportId: string | null = null;

  @state()
  private query = '';

  private emit(name: string, detail: unknown): void {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }

  private renderSavedItem(rep: SavedReportConfig, testIdPrefix: string) {
    return html`
      <div class="cat-item-row">
        <button
          type="button"
          class="cat-item ${this.activeSavedReportId === rep.id ? 'active' : ''}"
          data-testid="${testIdPrefix}-${rep.id}"
          title=${rep.comment || rep.name}
          @click=${() => this.emit('select-saved-report', { report: rep })}
        >
          <span class="cat-item-label"> ${rep.favorite ? '★ ' : ''}${rep.name} </span>
          <span class="cat-saved-pill">Saved</span>
        </button>
        <button
          type="button"
          class="cat-del-btn"
          title="Delete saved report"
          aria-label="Delete ${rep.name}"
          @click=${() => this.emit('delete-saved-report', { report: rep })}
        >
          ×
        </button>
      </div>
    `;
  }

  protected render() {
    const q = this.query.trim().toLowerCase();
    const filteredSaved = [...this.savedReports]
      .filter(
        (r) =>
          !q ||
          r.name.toLowerCase().includes(q) ||
          (r.comment ?? '').toLowerCase().includes(q) ||
          (r.group ?? '').toLowerCase().includes(q),
      )
      .sort((a, b) => a.name.localeCompare(b.name));

    const favorites = filteredSaved.filter((r) => Boolean(r.favorite));
    const savedByGroup = new Map<CatalogGroupId, SavedReportConfig[]>();
    for (const rep of filteredSaved) {
      const grpId = catalogGroupForSavedReport(rep);
      const list = savedByGroup.get(grpId) ?? [];
      list.push(rep);
      savedByGroup.set(grpId, list);
    }

    return html`
      <aside class="catalog-aside" aria-label="Reports catalog" data-testid="reports-catalog">
        <div class="catalog-head">
          <input
            type="search"
            class="te-input"
            data-testid="reports-catalog-search"
            aria-label="Search reports"
            placeholder="Search reports…"
            .value=${this.query}
            @input=${(e: Event) => {
              this.query = (e.currentTarget as HTMLInputElement).value;
            }}
          />
        </div>
        <div class="catalog-scroll">
          <div data-testid="catalog-group-favorites">
            <div class="cat-group-title">★ Favorites</div>
            <div class="cat-list">
              ${
                favorites.length === 0
                  ? html`<div class="cat-empty">Star a report to pin it here.</div>`
                  : favorites.map((rep) => this.renderSavedItem(rep, 'fav-report'))
              }
            </div>
          </div>

          ${CATALOG_GROUPS.map((grp) => {
            const visibleBuiltins = grp.items.filter(
              (item) =>
                !q || item.label.toLowerCase().includes(q) || grp.title.toLowerCase().includes(q),
            );
            const groupSaved = savedByGroup.get(grp.id) ?? [];
            if (visibleBuiltins.length === 0 && groupSaved.length === 0) return nothing;
            return html`
              <div data-testid="catalog-group-${grp.id}">
                <div class="cat-group-title">${grp.title}</div>
                <div class="cat-list">
                  ${visibleBuiltins.map(
                    (item) => html`
                      <button
                        type="button"
                        class="cat-item ${
                          !this.activeSavedReportId && this.activeReportKind === item.id
                            ? 'active'
                            : ''
                        }"
                        data-testid="report-tab-${item.id}"
                        @click=${() => this.emit('select-builtin-report', { kind: item.id })}
                      >
                        <span class="cat-item-label">${item.label}</span>
                      </button>
                    `,
                  )}
                  ${groupSaved.map((rep) => this.renderSavedItem(rep, 'saved-report'))}
                </div>
              </div>
            `;
          })}
        </div>
      </aside>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-reports-catalog': TeReportsCatalog;
  }
}
