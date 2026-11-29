// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Optional inline Upcoming Scheduled Transactions preview strip (`<te-ledger-upcoming-strip>`)
 * rendered inside `<te-ledger-pane>` when the user enables the `Upcoming` checkbox.
 */

import {
  addDaysIso,
  currencySpecForCommodity,
  formatMoney,
  getScheduleOccurrencesInRange,
  isNegativeRational,
  smallestFractionForCommodity,
  todayIsoDate,
  type Account,
  type IsoDate,
  type LedgerState,
} from '@twinentry/core';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';

@customElement('te-ledger-upcoming-strip')
export class TeLedgerUpcomingStrip extends LitElement {
  static styles = [
    teTokensCss,
    css`
      :host {
        display: block;
        flex-shrink: 0;
      }

      .upcoming-strip {
        border: 1px dashed var(--_te-border-strong);
        border-radius: var(--_te-radius-sm);
        background: var(--_te-bg-subtle);
        max-height: 170px;
        overflow-y: auto;
      }

      .upcoming-strip-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 5px 10px;
        font-size: 11px;
        font-weight: 700;
        color: var(--_te-text-muted);
        border-bottom: 1px solid var(--_te-border);
      }

      .upcoming-strip-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 5px 10px;
        font-size: 12px;
        border-bottom: 1px solid var(--_te-border);
        opacity: 0.92;
      }

      .upcoming-strip-row:last-child {
        border-bottom: none;
      }

      .upcoming-strip-actions {
        display: flex;
        align-items: center;
        gap: 5px;
        flex-shrink: 0;
      }
    `,
  ];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ attribute: false })
  public account!: Account;

  @property({ type: String })
  public referenceDate: IsoDate = '';

  protected render() {
    if (!this.ledgerState || !this.account) return nothing;
    const ref = this.referenceDate || todayIsoDate();
    const acctUpcoming = getScheduleOccurrencesInRange(
      this.ledgerState,
      addDaysIso(ref, -365),
      addDaysIso(ref, 30),
      ref,
    ).filter((o) => o.touchedAccountIds.includes(this.account.id));

    return html`
      <div class="upcoming-strip" data-testid="ledger-upcoming-strip">
        <div class="upcoming-strip-head">
          <span>
            Upcoming Scheduled Transactions for ${this.account.name} (Through +30d ·
            ${acctUpcoming.length})
          </span>
        </div>
        ${
          acctUpcoming.length === 0
            ? html`<div class="upcoming-strip-row" style="color:var(--_te-text-muted)">
                No upcoming scheduled occurrences in the next 30 days.
              </div>`
            : acctUpcoming.map((occ) => {
                const oSpec = currencySpecForCommodity(this.ledgerState, occ.currencyId);
                const oSf = smallestFractionForCommodity(this.ledgerState, occ.currencyId);
                return html`
                  <div class="upcoming-strip-row">
                    <span>
                      <span class="te-num" style="margin-right:8px"> ${occ.adjustedDueDate} </span>
                      <strong>${occ.name}</strong>
                      ${
                        occ.isOverdue
                          ? html`<span class="te-badge te-badge-danger" style="margin-left:6px">
                              Overdue
                            </span>`
                          : html`<span class="te-badge" style="margin-left:6px"> Scheduled </span>`
                      }
                    </span>
                    <div class="upcoming-strip-actions">
                      <span
                        class="te-num ${isNegativeRational(occ.amount) ? 'te-neg' : 'te-pos'}"
                        style="font-weight:600;margin-right:4px"
                      >
                        ${formatMoney(occ.amount, oSpec, oSf)}
                      </span>
                      <button
                        type="button"
                        class="te-btn te-btn-primary te-btn-sm"
                        title=${
                          occ.fixed
                            ? 'Post this occurrence immediately with the scheduled date and amounts'
                            : 'Review and enter the exact amount for this variable occurrence'
                        }
                        data-testid="ledger-enter-sched-${occ.scheduleId}"
                        @click=${() =>
                          this.dispatchEvent(
                            new CustomEvent('enter-schedule', {
                              detail: occ,
                              bubbles: true,
                              composed: true,
                            }),
                          )}
                      >
                        ${occ.fixed ? 'Post' : 'Review & Post…'}
                      </button>
                      ${
                        occ.fixed
                          ? html`
                              <button
                                type="button"
                                class="te-btn te-btn-sm"
                                title="Adjust date, memo, or amounts before posting this occurrence"
                                @click=${() =>
                                  this.dispatchEvent(
                                    new CustomEvent('enter-schedule-edit', {
                                      detail: occ,
                                      bubbles: true,
                                      composed: true,
                                    }),
                                  )}
                              >
                                Adjust…
                              </button>
                            `
                          : nothing
                      }
                      <button
                        type="button"
                        class="te-btn te-btn-sm"
                        @click=${() =>
                          this.dispatchEvent(
                            new CustomEvent('skip-schedule', {
                              detail: occ,
                              bubbles: true,
                              composed: true,
                            }),
                          )}
                      >
                        Skip
                      </button>
                    </div>
                  </div>
                `;
              })
        }
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-ledger-upcoming-strip': TeLedgerUpcomingStrip;
  }
}
