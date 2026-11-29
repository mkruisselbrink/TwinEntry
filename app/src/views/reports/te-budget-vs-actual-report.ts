// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Budget vs. Actual Report (`<te-budget-vs-actual-report>`) under
 * **Reports → Budget vs. Actual**, designed for both personal households and
 * PTA/nonprofit treasurers:
 * - Budget selector + Period selector (`Full Year`, `YTD`, or single month 1–12),
 * - "Show unbudgeted activity" toggle (on by default),
 * - Period Actual, YTD Actual, Period/Annual Budget, Variance/Remaining, `% Used`,
 * - Over-budget & Unbudgeted badges, click-to-drilldown into Ledgers,
 * - Export CSV and `@media print` PDF support.
 */

import {
  budgetMonthStarts,
  computeBudgetVsActual,
  currencySpecForCommodity,
  formatDecimal,
  formatMoney,
  mulRational,
  parseIsoDateParts,
  rational,
  type BudgetPeriodSelection,
  type BudgetVsActualReport,
  type BudgetVsActualRow,
  type IsoDate,
  type LedgerState,
} from '@twinentry/core';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import type { LedgerFilterSpec } from '../../state/workspace-state.js';

const MONTH_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

type PeriodChoice = 'full-year' | 'ytd' | `m:${number}`;

@customElement('te-budget-vs-actual-report')
export class TeBudgetVsActualReport extends LitElement {
  static styles = [
    teTokensCss,
    css`
      :host {
        display: flex;
        flex-direction: column;
        gap: 14px;
      }

      .controls {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 10px 14px;
        background: var(--_te-bg-surface);
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-md);
        font-size: 12px;
      }

      .ctrl-group {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
      }

      .toggle-lbl {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        color: var(--_te-text-muted);
        cursor: pointer;
      }

      .kpi-row {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(175px, 1fr));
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

      .kpi-sub {
        margin-top: 2px;
        font-size: 11px;
        color: var(--_te-text-muted);
        font-variant-numeric: tabular-nums;
      }

      .card {
        background: var(--_te-bg-surface);
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-md);
        overflow: hidden;
      }

      .card-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 9px 14px;
        background: var(--_te-bg-subtle);
        border-bottom: 1px solid var(--_te-border);
        font-size: 13px;
        font-weight: 700;
      }

      table {
        width: 100%;
        border-collapse: collapse;
        font-size: 12px;
      }

      th,
      td {
        padding: 7px 10px;
        border-bottom: 1px solid var(--_te-border);
        text-align: left;
      }

      th {
        font-weight: 600;
        color: var(--_te-text-muted);
        background: var(--_te-bg-subtle);
        border-bottom: 1px solid var(--_te-border-strong);
        white-space: nowrap;
      }

      th.te-num,
      td.te-num {
        text-align: right;
        font-variant-numeric: tabular-nums;
      }

      tr.drill-row {
        cursor: pointer;
      }

      tr.drill-row:hover td {
        background: var(--_te-bg-hover);
      }

      tr.total-row td {
        font-weight: 700;
        background: var(--_te-bg-subtle);
        border-top: 1px solid var(--_te-border-strong);
      }

      tr:last-child td {
        border-bottom: none;
      }

      .pill {
        display: inline-block;
        padding: 1px 6px;
        border-radius: 999px;
        font-size: 10px;
        font-weight: 700;
        margin-inline-start: 6px;
      }

      .pill-over {
        background: color-mix(in srgb, var(--_te-negative) 16%, transparent);
        color: var(--_te-negative);
      }

      .pill-unb {
        background: color-mix(in srgb, var(--_te-warning, #d97706) 18%, transparent);
        color: var(--_te-warning, #b45309);
      }

      .pill-sub {
        background: var(--_te-bg-subtle);
        border: 1px solid var(--_te-border);
        color: var(--_te-text-muted);
      }

      .empty {
        padding: 28px 18px;
        text-align: center;
        color: var(--_te-text-muted);
        background: var(--_te-bg-surface);
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-md);
        font-size: 12px;
      }

      @media print {
        :host {
          display: block !important;
        }
        .no-print {
          display: none !important;
        }
        .card {
          break-inside: auto;
          overflow: visible !important;
          margin-bottom: 14px;
        }
        tr {
          break-inside: avoid;
        }
      }
    `,
  ];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ type: String })
  public referenceDate: IsoDate = '2026-01-01';

  @property({ type: String })
  public initialBudgetId = '';

  @property({ type: Number })
  public targetSeq = 0;

  @state() private selectedBudgetId = '';
  @state() private periodChoice: PeriodChoice = 'ytd';
  @state() private includeUnbudgeted = true;

  protected willUpdate(changed: PropertyValues): void {
    const budgetsMap = this.ledgerState?.budgets ?? {};
    if (changed.has('targetSeq') && this.initialBudgetId && budgetsMap[this.initialBudgetId]) {
      this.selectedBudgetId = this.initialBudgetId;
    }
    if (changed.has('ledgerState') && this.ledgerState) {
      const budgets = Object.values(budgetsMap);
      if (!this.selectedBudgetId || !budgetsMap[this.selectedBudgetId]) {
        this.selectedBudgetId =
          (this.initialBudgetId && budgetsMap[this.initialBudgetId]
            ? this.initialBudgetId
            : budgets[0]?.id) ?? '';
      }
    }
  }

  private resolvePeriodSelection(): BudgetPeriodSelection {
    if (this.periodChoice === 'full-year') return { mode: 'full-year' };
    if (this.periodChoice === 'ytd') return { mode: 'ytd', asOfDate: this.referenceDate };
    const idx = Number(this.periodChoice.slice(2)) || 0;
    return { mode: 'month', monthIndex: idx };
  }

  private formatMonthLabel(monthIso: IsoDate): string {
    const p = parseIsoDateParts(monthIso);
    if (!p) return monthIso;
    return `${MONTH_SHORT[p.month - 1]} ${p.year}`;
  }

  private drillIntoRow(report: BudgetVsActualReport, row: BudgetVsActualRow): void {
    const filter: LedgerFilterSpec = {
      categoryId: row.accountId,
      includeSubcategories: row.includeSubaccounts,
      startDate: report.periodStart,
      endDate: report.periodEnd,
      globalAllAccounts: true,
    };
    this.dispatchEvent(
      new CustomEvent<LedgerFilterSpec>('report-drilldown', {
        detail: filter,
        bubbles: true,
        composed: true,
      }),
    );
  }

  private exportCsv(report: BudgetVsActualReport): void {
    const csvCell = (val: string) => (/[",\n]/.test(val) ? `"${val.replace(/"/g, '""')}"` : val);

    const lines = [
      [
        'Group',
        'Category',
        'Period Budget',
        'Period Actual',
        'Period Variance',
        'YTD Actual',
        'Annual Budget',
        'Percent Used',
        'Status',
      ].join(','),
    ];

    const pushRow = (r: BudgetVsActualRow) => {
      const status = r.isUnbudgeted ? 'Unbudgeted' : r.isOverBudget ? 'Over Budget' : 'On Track';
      lines.push(
        [
          r.group === 'income' ? 'Income' : 'Expense',
          csvCell(r.accountPath),
          formatDecimal(r.periodBudget, 2, { groupThousands: false }),
          formatDecimal(r.periodActual, 2, { groupThousands: false }),
          formatDecimal(r.periodVariance, 2, { groupThousands: false }),
          formatDecimal(r.ytdActual, 2, { groupThousands: false }),
          formatDecimal(r.annualBudget, 2, { groupThousands: false }),
          r.percentUsed !== null
            ? `${formatDecimal(mulRational(r.percentUsed, rational(100, 1)), 0, { groupThousands: false })}%`
            : '',
          status,
        ].join(','),
      );
    };

    for (const r of report.incomeRows) pushRow(r);
    for (const r of report.expenseRows) pushRow(r);

    const blob = new Blob([lines.join('\n') + '\n'], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `budget-vs-actual-${report.budgetName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  protected render() {
    const budgetsMap = this.ledgerState.budgets ?? {};
    const budgets = Object.values(budgetsMap).sort((a, b) =>
      b.startDate.localeCompare(a.startDate),
    );
    const activeBudget = this.selectedBudgetId ? (budgetsMap[this.selectedBudgetId] ?? null) : null;

    if (!activeBudget) {
      return html`
        <div class="empty">
          No budgets defined yet. Open the <strong>Budgets</strong> workspace in the left rail to
          create a budget.
        </div>
      `;
    }

    const months = budgetMonthStarts(activeBudget.startDate);
    const report = computeBudgetVsActual(this.ledgerState, activeBudget.id, {
      period: this.resolvePeriodSelection(),
      asOfDate: this.referenceDate,
      includeUnbudgeted: this.includeUnbudgeted,
    });
    if (!report) return nothing;

    const spec = currencySpecForCommodity(this.ledgerState, report.currencyId);

    const renderSection = (
      title: string,
      rows: readonly BudgetVsActualRow[],
      totals: BudgetVsActualReport['incomeTotals'],
      varianceHeader: string,
    ) => html`
      <div class="card">
        <div class="card-head">
          <span>${title}</span>
          <span style="font-size: 11px; font-weight: 500; color: var(--_te-text-muted);">
            Period: ${report.periodStart} → ${report.periodEnd}
          </span>
        </div>
        <table>
          <thead>
            <tr>
              <th>Category</th>
              <th class="te-num">Period Budget</th>
              <th class="te-num">Period Actual</th>
              <th class="te-num">${varianceHeader}</th>
              <th class="te-num">YTD Actual</th>
              <th class="te-num">Annual Budget</th>
              <th class="te-num">% Used</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map(
              (r) => html`
                <tr
                  class="drill-row"
                  tabindex="0"
                  data-testid="bva-row-${r.accountId}"
                  @click=${() => this.drillIntoRow(report, r)}
                  @keydown=${(e: KeyboardEvent) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      this.drillIntoRow(report, r);
                    }
                  }}
                >
                  <td>
                    ${r.accountPath}
                    ${
                      r.includeSubaccounts ? html`<span class="pill pill-sub">+Sub</span>` : nothing
                    }
                    ${
                      r.isUnbudgeted ? html`<span class="pill pill-unb">Unbudgeted</span>` : nothing
                    }
                    ${
                      r.isOverBudget && !r.isUnbudgeted
                        ? html`<span class="pill pill-over">Over</span>`
                        : nothing
                    }
                  </td>
                  <td class="te-num">${formatMoney(r.periodBudget, spec)}</td>
                  <td class="te-num">${formatMoney(r.periodActual, spec)}</td>
                  <td class="te-num ${r.periodVariance.num < 0n ? 'te-neg' : 'te-pos'}">
                    ${formatMoney(r.periodVariance, spec)}
                  </td>
                  <td class="te-num">${formatMoney(r.ytdActual, spec)}</td>
                  <td class="te-num">${formatMoney(r.annualBudget, spec)}</td>
                  <td class="te-num ${r.isOverBudget ? 'te-neg' : ''}">
                    ${
                      r.percentUsed !== null
                        ? `${formatDecimal(mulRational(r.percentUsed, rational(100, 1)), 0)}%`
                        : '—'
                    }
                  </td>
                </tr>
              `,
            )}
            <tr class="total-row">
              <td>Total ${title}</td>
              <td class="te-num">${formatMoney(totals.periodBudget, spec)}</td>
              <td class="te-num">${formatMoney(totals.periodActual, spec)}</td>
              <td class="te-num ${totals.periodVariance.num < 0n ? 'te-neg' : 'te-pos'}">
                ${formatMoney(totals.periodVariance, spec)}
              </td>
              <td class="te-num">${formatMoney(totals.ytdActual, spec)}</td>
              <td class="te-num">${formatMoney(totals.annualBudget, spec)}</td>
              <td class="te-num"></td>
            </tr>
          </tbody>
        </table>
      </div>
    `;

    return html`
      <div class="controls no-print" data-testid="bva-controls">
        <div class="ctrl-group">
          <label>
            Budget:
            <select
              class="te-select"
              aria-label="Select budget"
              data-testid="bva-budget-select"
              .value=${activeBudget.id}
              @change=${(e: Event) => {
                this.selectedBudgetId = (e.target as HTMLSelectElement).value;
              }}
            >
              ${budgets.map((b) => html`<option value=${b.id}>${b.name} (${b.startDate})</option>`)}
            </select>
          </label>

          <label>
            Period:
            <select
              class="te-select"
              aria-label="Select budget period"
              data-testid="bva-period-select"
              .value=${this.periodChoice}
              @change=${(e: Event) => {
                this.periodChoice = (e.target as HTMLSelectElement).value as PeriodChoice;
              }}
            >
              <option value="ytd">YTD (as of ${this.referenceDate})</option>
              <option value="full-year">
                Full Year (${report.budgetStart} → ${report.budgetEnd})
              </option>
              ${months.map(
                (m, idx) => html`<option value=${`m:${idx}`}>${this.formatMonthLabel(m)}</option>`,
              )}
            </select>
          </label>

          <label class="toggle-lbl">
            <input
              type="checkbox"
              data-testid="bva-show-unbudgeted"
              .checked=${this.includeUnbudgeted}
              @change=${(e: Event) => {
                this.includeUnbudgeted = (e.target as HTMLInputElement).checked;
              }}
            />
            Show unbudgeted activity
          </label>
        </div>

        <div class="ctrl-group">
          <button
            type="button"
            class="te-btn te-btn-sm"
            data-testid="bva-export-csv"
            @click=${() => this.exportCsv(report)}
          >
            Export CSV
          </button>
          <button type="button" class="te-btn te-btn-sm" @click=${() => window.print()}>
            Print / PDF
          </button>
        </div>
      </div>

      <div class="kpi-row">
        <div class="kpi-card">
          <div class="kpi-lbl">Income (Actual / Budget)</div>
          <div class="kpi-val te-pos">${formatMoney(report.incomeTotals.periodActual, spec)}</div>
          <div class="kpi-sub">of ${formatMoney(report.incomeTotals.periodBudget, spec)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-lbl">Expenses (Actual / Budget)</div>
          <div class="kpi-val">${formatMoney(report.expenseTotals.periodActual, spec)}</div>
          <div class="kpi-sub">of ${formatMoney(report.expenseTotals.periodBudget, spec)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-lbl">Net Actual</div>
          <div class="kpi-val ${report.netTotals.periodActual.num < 0n ? 'te-neg' : 'te-pos'}">
            ${formatMoney(report.netTotals.periodActual, spec)}
          </div>
          <div class="kpi-sub">
            Budgeted Net: ${formatMoney(report.netTotals.periodBudget, spec)}
          </div>
        </div>
        <div class="kpi-card">
          <div class="kpi-lbl">Net Variance</div>
          <div class="kpi-val ${report.netTotals.periodVariance.num < 0n ? 'te-neg' : 'te-pos'}">
            ${formatMoney(report.netTotals.periodVariance, spec)}
          </div>
          <div class="kpi-sub">Positive = favorable</div>
        </div>
      </div>

      ${renderSection('Income', report.incomeRows, report.incomeTotals, 'Variance')}
      ${renderSection('Expenses', report.expenseRows, report.expenseTotals, 'Remaining')}
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-budget-vs-actual-report': TeBudgetVsActualReport;
  }
}
