// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Book Consistency Check modal (`<te-consistency-check-dialog>`) auditing double-entry
 * split balance, entity referential integrity, commodity/FX price coverage, scheduled
 * transaction templates, and statement reconciliation dates, with 1-click navigation
 * and undoable auto-repair.
 */

import {
  buildConsistencyRepairCommand,
  checkLedgerConsistency,
  todayIsoDate,
  type ConsistencyCategory,
  type ConsistencyFinding,
  type ConsistencyNavigationTarget,
  type IsoDate,
  type LedgerState,
} from '@twinentry/core';
import '@twinentry/ui';
import { teDataTableCss, teSurfaceCss, teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { emitLedgerCommand } from '../state/command-event.js';

const CATEGORY_LABELS: Readonly<Record<ConsistencyCategory, string>> = {
  'unbalanced-transaction': 'Unbalanced',
  'dangling-reference': 'Dangling Refs',
  'missing-price': 'Missing Prices',
  'orphaned-schedule': 'Schedules',
  'reconciliation-anomaly': 'Reconciliation',
};

const CATEGORY_ORDER: readonly ConsistencyCategory[] = [
  'unbalanced-transaction',
  'dangling-reference',
  'missing-price',
  'orphaned-schedule',
  'reconciliation-anomaly',
];

@customElement('te-consistency-check-dialog')
export class TeConsistencyCheckDialog extends LitElement {
  static styles = [
    teTokensCss,
    teSurfaceCss,
    teDataTableCss,
    css`
      .summary-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 10px;
        padding: 10px 12px;
        border-radius: var(--_te-radius-sm);
        background: var(--_te-bg-subtle);
        border: 1px solid var(--_te-border);
        font-size: 12px;
      }

      .summary-meta {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 8px;
      }

      .summary-counts {
        color: var(--_te-text-muted);
        font-variant-numeric: tabular-nums;
      }

      .filter-strip {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 6px;
        margin-top: 10px;
      }

      .filter-chip {
        padding: 3px 9px;
        border-radius: 999px;
        border: 1px solid var(--_te-border);
        background: var(--_te-bg-surface);
        color: var(--_te-text-muted);
        font: inherit;
        font-size: 11px;
        font-weight: 600;
        cursor: pointer;
      }

      .filter-chip:hover {
        background: var(--_te-bg-hover);
        color: var(--_te-text);
      }

      .filter-chip[aria-pressed='true'] {
        background: var(--_te-bg-selected);
        border-color: var(--_te-accent);
        color: var(--_te-text);
      }

      .clean-card {
        margin-top: 12px;
        padding: 16px;
        border-radius: var(--_te-radius-md);
        border: 1px solid var(--_te-border);
        background: var(--_te-bg-surface);
      }

      .clean-title {
        margin: 0 0 8px;
        font-size: 13px;
        font-weight: 700;
        color: var(--_te-positive);
      }

      .clean-list {
        margin: 0;
        padding-inline-start: 18px;
        color: var(--_te-text-muted);
        font-size: 12px;
        line-height: 1.6;
      }

      .table-wrap {
        margin-top: 10px;
        max-height: 360px;
        overflow-y: auto;
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-sm);
      }

      table {
        width: 100%;
        border-collapse: collapse;
        font-size: 12px;
      }

      th {
        position: sticky;
        top: 0;
        z-index: 1;
        background: var(--_te-bg-subtle);
      }

      td {
        vertical-align: top;
      }

      .finding-title {
        font-weight: 600;
        color: var(--_te-text);
      }

      .finding-detail {
        margin-top: 2px;
        color: var(--_te-text-muted);
        font-size: 11px;
        line-height: 1.4;
      }

      .action-cell {
        white-space: nowrap;
        text-align: right;
      }

      .action-group {
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }

      .sr-only {
        position: absolute;
        width: 1px;
        height: 1px;
        padding: 0;
        margin: -1px;
        overflow: hidden;
        clip: rect(0, 0, 0, 0);
        white-space: nowrap;
        border: 0;
      }
    `,
  ];

  @property({ type: Boolean })
  public open = false;

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ type: String })
  public referenceDate: IsoDate = todayIsoDate();

  @state()
  private categoryFilter: 'all' | ConsistencyCategory = 'all';

  protected willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('open') && this.open) {
      this.categoryFilter = 'all';
    }
  }

  private close(): void {
    this.dispatchEvent(
      new CustomEvent('close-consistency-check', { bubbles: true, composed: true }),
    );
  }

  private openTarget(target: ConsistencyNavigationTarget): void {
    this.dispatchEvent(
      new CustomEvent('open-consistency-target', {
        detail: { target },
        bubbles: true,
        composed: true,
      }),
    );
    this.close();
  }

  private repairSingle(finding: ConsistencyFinding): void {
    const cmd = buildConsistencyRepairCommand(this.ledgerState, {
      findingIds: new Set([finding.id]),
      asOfDate: this.referenceDate,
    });
    if (!cmd) return;
    const out = emitLedgerCommand(this, cmd);
    if (out.ok) {
      this.dispatchEvent(
        new CustomEvent('consistency-repaired', {
          detail: { count: 1 },
          bubbles: true,
          composed: true,
        }),
      );
    }
  }

  private repairAll(repairableCount: number): void {
    const cmd = buildConsistencyRepairCommand(this.ledgerState, {
      asOfDate: this.referenceDate,
    });
    if (!cmd) return;
    const out = emitLedgerCommand(this, cmd);
    if (out.ok) {
      this.dispatchEvent(
        new CustomEvent('consistency-repaired', {
          detail: { count: repairableCount },
          bubbles: true,
          composed: true,
        }),
      );
    }
  }

  protected render() {
    if (!this.open || !this.ledgerState) {
      return html`<te-modal
        .open=${false}
        modalTitle="Check Book Consistency"
        maxWidth="760px"
        dialogTestId="consistency-check-modal"
        docRegion="consistency-check-modal"
      ></te-modal>`;
    }

    const report = checkLedgerConsistency(this.ledgerState, { asOfDate: this.referenceDate });
    const countsByCat = new Map<ConsistencyCategory, number>();
    for (const f of report.findings) {
      countsByCat.set(f.category, (countsByCat.get(f.category) ?? 0) + 1);
    }

    const effectiveCat =
      this.categoryFilter !== 'all' && (countsByCat.get(this.categoryFilter) ?? 0) === 0
        ? 'all'
        : this.categoryFilter;
    const visibleFindings =
      effectiveCat === 'all'
        ? report.findings
        : report.findings.filter((f) => f.category === effectiveCat);
    const c = report.checkedCounts;

    return html`
      <te-modal
        .open=${true}
        modalTitle="Check Book Consistency"
        maxWidth="760px"
        closedBy="any"
        dialogTestId="consistency-check-modal"
        docRegion="consistency-check-modal"
        @close-modal=${() => this.close()}
      >
        <div class="summary-bar" role="status" data-testid="consistency-summary-bar">
          <div class="summary-meta">
            ${
              report.findings.length === 0
                ? html`<span class="te-badge te-badge-ok" data-testid="consistency-status-ok">
                    0 issues found
                  </span>`
                : nothing
            }
            ${
              report.errorCount > 0
                ? html`<span class="te-badge te-badge-danger" data-testid="consistency-error-count">
                    ${report.errorCount} ${report.errorCount === 1 ? 'error' : 'errors'}
                  </span>`
                : nothing
            }
            ${
              report.warningCount > 0
                ? html`<span class="te-badge te-badge-warn" data-testid="consistency-warning-count">
                    ${report.warningCount} ${report.warningCount === 1 ? 'warning' : 'warnings'}
                  </span>`
                : nothing
            }
            <span class="summary-counts">
              Audited ${c.accounts} accounts · ${c.transactions} transactions (${c.splits} splits) ·
              ${c.schedules} schedules · ${c.prices} prices
            </span>
          </div>

          ${
            report.repairableCount > 0
              ? html`<button
                  type="button"
                  class="te-btn te-btn-primary te-btn-sm"
                  data-testid="consistency-repair-all-btn"
                  @click=${() => this.repairAll(report.repairableCount)}
                >
                  Repair All (${report.repairableCount})
                </button>`
              : nothing
          }
        </div>

        ${
          report.findings.length === 0
            ? html`
                <div class="clean-card" data-testid="consistency-clean-state">
                  <p class="clean-title">Book consistency verified — zero issues found.</p>
                  <ul class="clean-list">
                    <li>Every double-entry transaction balances to zero in exact Rational math.</li>
                    <li>
                      All accounts, splits, payees, tags, budgets, and saved reports resolve
                      cleanly.
                    </li>
                    <li>
                      Foreign-currency and security splits have historical price coverage as of
                      ${this.referenceDate}.
                    </li>
                    <li>
                      Scheduled transaction templates and statement reconciliation dates are
                      consistent.
                    </li>
                  </ul>
                </div>
              `
            : html`
                <div class="filter-strip" role="group" aria-label="Filter findings by check">
                  <button
                    type="button"
                    class="filter-chip"
                    aria-pressed=${effectiveCat === 'all' ? 'true' : 'false'}
                    @click=${() => {
                      this.categoryFilter = 'all';
                    }}
                  >
                    All (${report.findings.length})
                  </button>
                  ${CATEGORY_ORDER.map((cat) => {
                    const count = countsByCat.get(cat) ?? 0;
                    if (count === 0) return nothing;
                    return html`
                      <button
                        type="button"
                        class="filter-chip"
                        aria-pressed=${effectiveCat === cat ? 'true' : 'false'}
                        @click=${() => {
                          this.categoryFilter = cat;
                        }}
                      >
                        ${CATEGORY_LABELS[cat]} (${count})
                      </button>
                    `;
                  })}
                </div>

                <div class="table-wrap">
                  <table data-testid="consistency-findings-table">
                    <caption class="sr-only">
                      Consistency check findings
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Severity</th>
                        <th scope="col">Check</th>
                        <th scope="col">Finding</th>
                        <th scope="col" class="action-cell">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${visibleFindings.map(
                        (f) => html`
                          <tr>
                            <td style="white-space:nowrap">
                              <span
                                class="te-badge ${
                                  f.severity === 'error' ? 'te-badge-danger' : 'te-badge-warn'
                                }"
                              >
                                ${f.severity === 'error' ? 'Error' : 'Warning'}
                              </span>
                            </td>
                            <td style="white-space:nowrap">
                              <span class="te-badge">${CATEGORY_LABELS[f.category]}</span>
                            </td>
                            <td>
                              <div class="finding-title">${f.title}</div>
                              <div class="finding-detail">${f.detail}</div>
                            </td>
                            <td class="action-cell">
                              <div class="action-group">
                                ${
                                  f.target
                                    ? html`<button
                                        type="button"
                                        class="te-btn te-btn-sm"
                                        aria-label="Open — ${f.title}"
                                        data-testid="consistency-open-${f.id}"
                                        @click=${() => this.openTarget(f.target!)}
                                      >
                                        Open
                                      </button>`
                                    : nothing
                                }
                                ${
                                  f.repairable
                                    ? html`<button
                                        type="button"
                                        class="te-btn te-btn-primary te-btn-sm"
                                        aria-label="${f.repairLabel ?? 'Repair'} — ${f.title}"
                                        data-testid="consistency-repair-${f.id}"
                                        @click=${() => this.repairSingle(f)}
                                      >
                                        ${f.repairLabel ?? 'Repair'}
                                      </button>`
                                    : nothing
                                }
                              </div>
                            </td>
                          </tr>
                        `,
                      )}
                    </tbody>
                  </table>
                </div>
              `
        }
      </te-modal>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-consistency-check-dialog': TeConsistencyCheckDialog;
  }
}
