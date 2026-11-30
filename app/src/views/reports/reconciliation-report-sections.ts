// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure Lit line-item schedule renderer for `<te-reconciliation-report>`.
 */

import {
  absRational,
  formatMoney,
  type CurrencyFormatSpec,
  type ReconciliationReportLineItem,
} from '@twinentry/core';
import { html, nothing, type TemplateResult } from 'lit';

export interface ReconciliationLineItemsSectionParams {
  readonly title: string;
  readonly accountId: string;
  readonly items: readonly ReconciliationReportLineItem[];
  readonly totalMagnitude: string;
  readonly ccySpec: CurrencyFormatSpec;
  readonly sf: number;
  readonly testId: string;
  readonly collapseWhenEmpty?: boolean;
  readonly onOpenTransaction: (accountId: string, item: ReconciliationReportLineItem) => void;
}

export function renderReconciliationLineItemsSection(
  params: ReconciliationLineItemsSectionParams,
): TemplateResult {
  const { title, accountId, items, totalMagnitude, ccySpec, sf, testId, onOpenTransaction } =
    params;

  if (items.length === 0 && params.collapseWhenEmpty) {
    return html`
      <div class="empty-sec" data-testid=${testId}>
        <strong>${title}</strong>
        <span class="te-num">Total: <strong>${totalMagnitude}</strong></span>
      </div>
    `;
  }

  return html`
    <div class="section-block" data-testid=${testId}>
      <h3 class="section-heading">
        <span>${title} (${items.length})</span>
      </h3>
      ${
        items.length === 0
          ? html`
              <div class="empty-sec">
                <span>None</span>
                <span class="te-num">Total: <strong>${totalMagnitude}</strong></span>
              </div>
            `
          : html`
              <div class="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th scope="col" style="width:105px">Date</th>
                      <th scope="col" style="width:80px">Number</th>
                      <th scope="col" style="width:26%">Payee</th>
                      <th scope="col">Category / Description</th>
                      <th scope="col" class="te-num" style="width:125px">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${items.map(
                      (item) => html`
                        <tr
                          tabindex="0"
                          class="drill-row"
                          @click=${() => onOpenTransaction(accountId, item)}
                          @keydown=${(e: KeyboardEvent) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              onOpenTransaction(accountId, item);
                            }
                          }}
                        >
                          <td class="te-num">${item.postDate}</td>
                          <td>${item.number || '—'}</td>
                          <td>${item.payeeName || '—'}</td>
                          <td>
                            <span>${item.categoryOrTransferLabel}</span>
                            ${
                              item.memo
                                ? html`<span style="color:var(--_te-text-muted)">
                                    · ${item.memo}
                                  </span>`
                                : nothing
                            }
                            ${
                              item.laterReconciledDate
                                ? html`<span
                                    class="te-badge"
                                    style="margin-inline-start:6px"
                                    title="Cleared on a subsequent statement"
                                  >
                                    Cleared ${item.laterReconciledDate}
                                  </span>`
                                : nothing
                            }
                          </td>
                          <td class="te-num">
                            ${formatMoney(absRational(item.amount), ccySpec, sf)}
                          </td>
                        </tr>
                      `,
                    )}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colspan="4">Total ${title}</td>
                      <td class="te-num">${totalMagnitude}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            `
      }
    </div>
  `;
}
