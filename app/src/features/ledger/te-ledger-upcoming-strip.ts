// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Optional inline Upcoming Scheduled Transactions preview strip (`<te-ledger-upcoming-strip>`)
 * rendered inside `<te-ledger-pane>` when the user enables the `Upcoming` checkbox.
 */

import {
  addDaysIso,
  formatCommodityMoney,
  getScheduleOccurrencesInRange,
  isNegativeRational,
  todayIsoDate,
  type Account,
  type IsoDate,
  type LedgerState,
} from '@twinentry/core';
import '@twinentry/ui/define/te-schedule-occurrence-actions';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import {
  loadAppSettings,
  subscribeAppSettings,
  type AppSettings,
} from '../../state/app-settings.js';

/** Inline upcoming-schedules preview strip (`<te-ledger-upcoming-strip>`) inside `<te-ledger-pane>`. */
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

      .upcoming-strip-empty {
        color: var(--_te-text-muted);
      }

      .upcoming-due-date {
        margin-right: 8px;
      }

      .upcoming-status-badge {
        margin-left: 6px;
      }

      .upcoming-amount {
        font-weight: 600;
        margin-right: 4px;
      }
    `,
  ];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ attribute: false })
  public account!: Account;

  @property({ type: String })
  public referenceDate: IsoDate = '';

  @state()
  private appSettings: AppSettings = loadAppSettings();

  private unsubSettings?: () => void;

  public override connectedCallback(): void {
    super.connectedCallback();
    this.appSettings = loadAppSettings();
    this.unsubSettings = subscribeAppSettings((next) => {
      this.appSettings = next;
    });
  }

  public override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.unsubSettings?.();
    this.unsubSettings = undefined;
  }

  protected render() {
    if (!this.ledgerState || !this.account) return nothing;
    const ref = this.referenceDate || todayIsoDate();
    const previewDays = this.appSettings.schedulePreviewDays;
    const acctUpcoming = getScheduleOccurrencesInRange(
      this.ledgerState,
      addDaysIso(ref, -365),
      addDaysIso(ref, previewDays),
      ref,
      this.appSettings.holidayRegion,
    ).filter((o) => o.touchedAccountIds.includes(this.account.id));

    return html`
      <div class="upcoming-strip" data-testid="ledger-upcoming-strip">
        <div class="upcoming-strip-head">
          <span>
            Upcoming Scheduled Transactions for ${this.account.name} (Through +${previewDays}d ·
            ${acctUpcoming.length})
          </span>
        </div>
        ${
          acctUpcoming.length === 0
            ? html`<div class="upcoming-strip-row upcoming-strip-empty">
                No upcoming scheduled occurrences in the next ${previewDays} days.
              </div>`
            : acctUpcoming.map((occ) => {
                return html`
                  <div class="upcoming-strip-row">
                    <span>
                      <span class="te-num upcoming-due-date"> ${occ.adjustedDueDate} </span>
                      <strong>${occ.name}</strong>
                      ${
                        occ.isOverdue
                          ? html`<span class="te-badge te-badge-danger upcoming-status-badge">
                              Overdue
                            </span>`
                          : html`<span class="te-badge upcoming-status-badge"> Scheduled </span>`
                      }
                    </span>
                    <div class="upcoming-strip-actions">
                      <span
                        class="te-num upcoming-amount ${
                          isNegativeRational(occ.amount) ? 'te-neg' : 'te-pos'
                        }"
                      >
                        ${formatCommodityMoney(this.ledgerState, occ.currencyId, occ.amount)}
                      </span>
                      <te-schedule-occurrence-actions
                        .scheduleId=${occ.scheduleId}
                        .dueDate=${occ.rawDueDate}
                        .showAdjust=${occ.fixed}
                        .enterLabel=${occ.fixed ? 'Post' : 'Review & Post…'}
                        .adjustLabel=${'Adjust…'}
                        .enterTitle=${
                          occ.fixed
                            ? 'Post this occurrence immediately with the scheduled date and amounts'
                            : 'Review and enter the exact amount for this variable occurrence'
                        }
                        .adjustTitle=${'Adjust date, memo, or amounts before posting this occurrence'}
                        .enterTestId=${`ledger-enter-sched-${occ.scheduleId}`}
                        @enter-occurrence=${() =>
                          this.dispatchEvent(
                            new CustomEvent('enter-schedule', {
                              detail: occ,
                              bubbles: true,
                              composed: true,
                            }),
                          )}
                        @adjust-occurrence=${() =>
                          this.dispatchEvent(
                            new CustomEvent('enter-schedule-edit', {
                              detail: occ,
                              bubbles: true,
                              composed: true,
                            }),
                          )}
                        @skip-occurrence=${() =>
                          this.dispatchEvent(
                            new CustomEvent('skip-schedule', {
                              detail: occ,
                              bubbles: true,
                              composed: true,
                            }),
                          )}
                      ></te-schedule-occurrence-actions>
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
