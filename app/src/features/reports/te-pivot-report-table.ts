// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Interactive 2D KMyMoney Pivot Table component (`<te-pivot-report-table>`) rendering
 * chronological period columns across the top and hierarchical categories/accounts,
 * parent subtotals, section totals, and grand total down the left with cell/row drilldown.
 */

import {
  formatCommodityMoney,
  type IsoDate,
  type LedgerState,
  type PivotColumn,
  type PivotReportGrid,
  type PivotRow,
  type PivotSection,
  type Rational,
} from '@twinentry/core';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, html, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import type { LedgerFilterSpec } from '../../state/workspace-state.js';
import { tePivotReportTableCss } from './te-pivot-report-table.css.js';

/** Hierarchical 2D financial pivot table (`<te-pivot-report-table>`) for Income & Expenses and Net Worth reports. */
@customElement('te-pivot-report-table')
export class TePivotReportTable extends LitElement {
  static styles = [teTokensCss, tePivotReportTableCss];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ attribute: false })
  public grid!: PivotReportGrid;

  @property({ type: String })
  public startDate: IsoDate = '';

  @property({ type: String })
  public endDate: IsoDate = '';

  private emitDrilldown(filter: LedgerFilterSpec): void {
    this.dispatchEvent(
      new CustomEvent<LedgerFilterSpec>('pivot-drilldown', {
        detail: filter,
        bubbles: true,
        composed: true,
      }),
    );
  }

  private emitOpenAccount(accountId: string): void {
    this.dispatchEvent(
      new CustomEvent<{ accountId: string }>('pivot-open-account', {
        detail: { accountId },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private onActivateKey(ev: KeyboardEvent, action: () => void): void {
    if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      action();
    }
  }

  private handleRowLabelClick(row: PivotRow, secKey: PivotSection['key']): void {
    if (!row.accountId) return;
    if (this.grid.mode === 'net-worth' || secKey === 'transfer') {
      this.emitOpenAccount(row.accountId);
    } else {
      this.emitDrilldown({
        categoryId: row.accountId,
        includeSubcategories:
          this.grid.detailLevel === 'top-level' || row.kind === 'group-header' ? true : undefined,
        startDate: this.startDate,
        endDate: this.endDate,
      });
    }
  }

  private handleCellClick(row: PivotRow, col: PivotColumn, secKey: PivotSection['key']): void {
    if (!row.accountId) return;
    if (this.grid.mode === 'net-worth' || secKey === 'transfer') {
      this.emitOpenAccount(row.accountId);
    } else {
      this.emitDrilldown({
        categoryId: row.accountId,
        includeSubcategories: this.grid.detailLevel === 'top-level' ? true : undefined,
        startDate: col.startDate,
        endDate: col.endDate,
      });
    }
  }

  private handlePeriodTotalClick(col: PivotColumn): void {
    if (this.grid.mode === 'net-worth') {
      this.emitDrilldown({ endDate: col.endDate });
    } else {
      this.emitDrilldown({ startDate: col.startDate, endDate: col.endDate });
    }
  }

  private renderAmountCell(
    val: Rational | null,
    commodityId: string,
    extraClass: string,
    onClick?: () => void,
  ) {
    if (val === null) {
      return html`<td class="num muted-zero ${extraClass}">—</td>`;
    }
    const text = formatCommodityMoney(this.ledgerState, commodityId, val);
    const zeroCls = val.num === 0n ? 'muted-zero' : val.num < 0n ? 'te-neg' : '';
    if (!onClick) {
      return html`<td class="num ${zeroCls} ${extraClass}">${text}</td>`;
    }
    return html`
      <td
        class="num clickable ${zeroCls} ${extraClass}"
        tabindex="0"
        @click=${onClick}
        @keydown=${(e: KeyboardEvent) => this.onActivateKey(e, onClick)}
      >
        ${text}
      </td>
    `;
  }

  private renderSection(sec: PivotSection) {
    const g = this.grid;
    const baseCcy = g.baseCurrencyId;
    const secCcy = sec.commodityId === '__mixed__' ? baseCcy : sec.commodityId;
    const totalColSpan = 1 + g.columns.length + (g.showRowTotals ? 1 : 0);
    const showDetailRows = g.detailLevel !== 'groups' && g.detailLevel !== 'total';
    const showSecTotal = g.detailLevel !== 'total';

    return html`
      <tbody data-testid="pivot-tbody-${sec.key}">
        ${
          showDetailRows
            ? html`
                <tr class="section-banner" data-testid="pivot-section-${sec.key}">
                  <th scope="rowgroup" colspan=${totalColSpan}>${sec.title}</th>
                </tr>
                ${sec.rows.map((row) => {
                  const rowClass =
                    row.kind === 'group-header'
                      ? 'group-header-row'
                      : row.kind === 'subtotal'
                        ? 'subtotal-row'
                        : 'item-row';
                  const canClickRow = Boolean(row.accountId && row.kind !== 'subtotal');
                  const indentPx = 10 + row.depth * 16;
                  return html`
                    <tr class=${rowClass} data-testid="pivot-row-${row.id}">
                      <th
                        scope="row"
                        class="row-label ${canClickRow ? 'clickable' : ''}"
                        style="padding-inline-start:${indentPx}px"
                        title=${row.fullPath}
                        tabindex=${canClickRow ? '0' : nothing}
                        @click=${
                          canClickRow ? () => this.handleRowLabelClick(row, sec.key) : nothing
                        }
                        @keydown=${
                          canClickRow
                            ? (e: KeyboardEvent) =>
                                this.onActivateKey(e, () => this.handleRowLabelClick(row, sec.key))
                            : nothing
                        }
                      >
                        ${row.label}${row.unpriced ? ' *' : ''}
                      </th>
                      ${row.cells.map((cell, idx) =>
                        this.renderAmountCell(
                          cell,
                          row.commodityId,
                          '',
                          canClickRow && cell !== null
                            ? () => this.handleCellClick(row, g.columns[idx], sec.key)
                            : undefined,
                        ),
                      )}
                      ${
                        g.showRowTotals
                          ? this.renderAmountCell(
                              row.rowTotal,
                              row.commodityId,
                              'sticky-total',
                              canClickRow && row.rowTotal !== null
                                ? () => this.handleRowLabelClick(row, sec.key)
                                : undefined,
                            )
                          : nothing
                      }
                    </tr>
                  `;
                })}
              `
            : nothing
        }
        ${
          showSecTotal
            ? html`
                <tr class="section-total-row" data-testid="pivot-section-total-${sec.key}">
                  <th scope="row" class="row-label" style="font-weight:700">${sec.totalLabel}</th>
                  ${sec.sectionTotals.map((tot, idx) =>
                    this.renderAmountCell(tot, secCcy, '', () =>
                      this.handlePeriodTotalClick(g.columns[idx]),
                    ),
                  )}
                  ${
                    g.showRowTotals
                      ? this.renderAmountCell(sec.sectionRowTotal, secCcy, 'sticky-total')
                      : nothing
                  }
                </tr>
              `
            : nothing
        }
      </tbody>
    `;
  }

  protected render() {
    if (!this.ledgerState || !this.grid) return nothing;
    const g = this.grid;
    if (g.columns.length === 0 || (g.sections.length === 0 && g.detailLevel !== 'total')) {
      return html`<div class="empty-state">
        No matching accounts or category activity in the selected date range.
      </div>`;
    }

    const firstColLabel = g.mode === 'net-worth' ? 'Account' : 'Category';
    const showGrandRow =
      g.detailLevel === 'total' || (g.showColumnTotals && g.sections.length !== 1);

    return html`
      <div
        class="pivot-scroll"
        tabindex="0"
        role="region"
        aria-label="${g.mode === 'net-worth' ? 'Net Worth' : 'Income and Expenses'} pivot table"
        data-testid="pivot-report-table"
      >
        <table>
          <thead>
            <tr>
              <th scope="col" class="sticky-label">${firstColLabel}</th>
              ${g.columns.map((col) => html`<th scope="col" class="num">${col.label}</th>`)}
              ${
                g.showRowTotals
                  ? html`<th scope="col" class="num sticky-total">Total</th>`
                  : nothing
              }
            </tr>
          </thead>
          ${g.sections.map((sec) => this.renderSection(sec))}
          ${
            showGrandRow
              ? html`
                  <tbody class="grand-total-body">
                    <tr class="grand-total-row" data-testid="pivot-grand-total-row">
                      <th scope="row" class="row-label" style="font-weight:800">
                        ${g.grandTotalLabel}
                      </th>
                      ${g.grandTotals.map((val, idx) => {
                        const cls =
                          val && val.num < 0n ? 'te-neg' : val && val.num > 0n ? 'te-pos' : '';
                        return this.renderAmountCell(val, g.grandTotalCommodityId, cls, () =>
                          this.handlePeriodTotalClick(g.columns[idx]),
                        );
                      })}
                      ${
                        g.showRowTotals
                          ? this.renderAmountCell(
                              g.grandRowTotal,
                              g.grandTotalCommodityId,
                              `sticky-total ${
                                g.grandRowTotal && g.grandRowTotal.num < 0n
                                  ? 'te-neg'
                                  : g.grandRowTotal && g.grandRowTotal.num > 0n
                                    ? 'te-pos'
                                    : ''
                              }`,
                            )
                          : nothing
                      }
                    </tr>
                  </tbody>
                `
              : nothing
          }
        </table>
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-pivot-report-table': TePivotReportTable;
  }
}
