// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Shared Upcoming & Consolidated-Overdue Scheduled Occurrences table (`<te-upcoming-occurrences>`)
 * reused across `<te-home-view>` and `<te-schedules-view>`.
 */

import {
  formatCommodityMoney,
  isNegativeRational,
  type LedgerState,
  type UpcomingScheduleOccurrence,
} from '@twinentry/core';
import '@twinentry/ui/define/te-schedule-occurrence-actions';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';

/** Reusable upcoming and overdue scheduled-occurrences table (`<te-upcoming-occurrences>`). */
@customElement('te-upcoming-occurrences')
export class TeUpcomingOccurrences extends LitElement {
  static styles = [
    teTokensCss,
    css`
      :host {
        display: block;
      }

      table {
        width: 100%;
        border-collapse: collapse;
        font-size: 12px;
      }

      th {
        padding: 7px 12px;
        text-align: left;
        font-weight: 600;
        color: var(--_te-text-muted);
        border-bottom: 1px solid var(--_te-border);
        background: var(--_te-bg-surface);
      }

      th.te-num {
        text-align: right;
      }

      td {
        padding: 7px 12px;
        border-bottom: 1px solid var(--_te-border);
      }

      tr:last-child td {
        border-bottom: none;
      }

      .actions-cell {
        display: flex;
        justify-content: flex-end;
        gap: 6px;
      }

      .empty {
        padding: 18px;
        color: var(--_te-text-muted);
        font-size: 12px;
      }

      td.due-date-cell {
        text-align: left;
      }

      .occ-payee {
        color: var(--_te-text-muted);
      }
    `,
  ];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ attribute: false })
  public occurrences: readonly UpcomingScheduleOccurrence[] = [];

  @property({ type: Boolean })
  public showCounterAccount = false;

  @property({ type: String })
  public enterButtonLabel = 'Post';

  @property({ type: String })
  public enterTestIdPrefix = 'enter-schedule-';

  @property({ type: String })
  public emptyMessage = 'No scheduled transactions due in this horizon.';

  private emitEnter(occ: UpcomingScheduleOccurrence): void {
    this.dispatchEvent(
      new CustomEvent('enter-schedule', { detail: occ, bubbles: true, composed: true }),
    );
  }

  private emitEnterEdit(occ: UpcomingScheduleOccurrence): void {
    this.dispatchEvent(
      new CustomEvent('enter-schedule-edit', {
        detail: occ,
        bubbles: true,
        composed: true,
      }),
    );
  }

  private emitSkip(occ: UpcomingScheduleOccurrence): void {
    this.dispatchEvent(
      new CustomEvent('skip-schedule', { detail: occ, bubbles: true, composed: true }),
    );
  }

  protected render() {
    if (!this.ledgerState) return nothing;
    if (this.occurrences.length === 0) {
      return html`<div class="empty">${this.emptyMessage}</div>`;
    }

    return html`
      <table>
        <thead>
          <tr>
            <th scope="col">Due Date</th>
            <th scope="col">Status</th>
            <th scope="col">Schedule / Payee</th>
            <th scope="col">${this.showCounterAccount ? 'Account → Counter' : 'Account'}</th>
            <th scope="col" class="te-num">Amount</th>
            <th scope="col" class="te-num">Actions</th>
          </tr>
        </thead>
        <tbody>
          ${this.occurrences.map((occ) => {
            const acctName =
              this.ledgerState.accounts[occ.primaryAccountId]?.name ?? occ.primaryAccountId;
            const statusBadge = occ.isOverdue
              ? html`<span class="te-badge te-badge-danger">
                    Overdue ${Math.abs(occ.daysFromReference)}d
                  </span>
                  ${
                    occ.overdueCount > 1
                      ? html`<span class="te-badge te-badge-warn">
                          ${occ.overdueCount} transactions
                        </span>`
                      : nothing
                  }`
              : occ.daysFromReference === 0
                ? html`<span class="te-badge te-badge-warn">Due today</span>`
                : html`<span class="te-badge">In ${occ.daysFromReference}d</span>`;

            return html`
              <tr>
                <td class="te-num due-date-cell">${occ.adjustedDueDate}</td>
                <td>${statusBadge}</td>
                <td>
                  <strong>${occ.name}</strong>
                  ${
                    occ.payeeName
                      ? html`<span class="occ-payee"> · ${occ.payeeName} </span>`
                      : nothing
                  }
                </td>
                <td>
                  ${
                    this.showCounterAccount && occ.counterAccountLabel
                      ? `${acctName} → ${occ.counterAccountLabel}`
                      : acctName
                  }
                </td>
                <td class="te-num ${isNegativeRational(occ.amount) ? 'te-neg' : 'te-pos'}">
                  ${formatCommodityMoney(this.ledgerState, occ.currencyId, occ.amount)}
                </td>
                <td>
                  <div class="actions-cell">
                    <te-schedule-occurrence-actions
                      .scheduleId=${occ.scheduleId}
                      .dueDate=${occ.rawDueDate}
                      .showAdjust=${occ.fixed}
                      .enterLabel=${occ.fixed ? this.enterButtonLabel : 'Review & Post…'}
                      .adjustLabel=${'Adjust & Post…'}
                      .enterTitle=${
                        occ.fixed
                          ? 'Post this occurrence immediately with the scheduled date and amounts'
                          : 'Review and enter the exact amount for this variable occurrence'
                      }
                      .adjustTitle=${'Adjust date, memo, or amounts before posting this occurrence (does not edit the recurring schedule)'}
                      .enterTestId=${`${this.enterTestIdPrefix}${occ.scheduleId}`}
                      .adjustTestId=${`${this.enterTestIdPrefix}edit-${occ.scheduleId}`}
                      @enter-occurrence=${() => this.emitEnter(occ)}
                      @adjust-occurrence=${() => this.emitEnterEdit(occ)}
                      @skip-occurrence=${() => this.emitSkip(occ)}
                    ></te-schedule-occurrence-actions>
                  </div>
                </td>
              </tr>
            `;
          })}
        </tbody>
      </table>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-upcoming-occurrences': TeUpcomingOccurrences;
  }
}
