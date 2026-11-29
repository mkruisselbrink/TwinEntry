// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Report Configuration & Save modal (`<te-report-config-dialog>`) reusing
 * `<te-modal>` and `<te-transaction-filter-panel>`, plus a Layout & Chart tab
 * for editing or saving `<REPORTS>` entries (`upsert-report`).
 */

import {
  todayIsoDate,
  type IsoDate,
  type LedgerState,
  type ReportChartType,
  type ReportDetailLevel,
  type ReportInterval,
  type ReportKind,
  type SavedReportConfig,
  type TransactionFilterSpec,
  type TransactionReportGroupBy,
} from '@twinentry/core';
import '@twinentry/ui';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { teModalFormCss } from '../../styles/modal-form.css.js';

export interface ReportConfigDraft {
  readonly id?: string;
  readonly name: string;
  readonly comment: string;
  readonly kind: ReportKind;
  readonly group?: string;
  readonly favorite: boolean;
  readonly dateLock?: string;
  readonly budgetId?: string;
  readonly interval: ReportInterval;
  readonly groupBy: TransactionReportGroupBy;
  readonly detailLevel: ReportDetailLevel;
  readonly chartType: ReportChartType;
  readonly showChart: boolean;
  readonly convertCurrency: boolean;
  readonly filter: TransactionFilterSpec;
  readonly kmyMeta?: SavedReportConfig['kmyMeta'];
}

@customElement('te-report-config-dialog')
export class TeReportConfigDialog extends LitElement {
  static styles = [
    teTokensCss,
    teModalFormCss,
    css`
      .section-tabs {
        display: flex;
        gap: 6px;
        margin-bottom: 12px;
        border-bottom: 1px solid var(--_te-border);
        padding-bottom: 8px;
      }

      .section-tab {
        padding: 6px 12px;
        border-radius: var(--_te-radius-sm);
        border: 1px solid var(--_te-border);
        background: var(--_te-bg-surface);
        color: var(--_te-text-muted);
        font: inherit;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
      }

      .section-tab.active {
        background: var(--_te-accent-strong);
        border-color: var(--_te-accent-strong);
        color: var(--_te-accent-fg);
      }

      .grid-2 {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 10px 14px;
      }

      @media (max-width: 640px) {
        .grid-2 {
          grid-template-columns: 1fr;
        }
      }

      .field {
        display: flex;
        flex-direction: column;
        gap: 4px;
      }

      .field label {
        font-size: 11px;
        font-weight: 600;
        color: var(--_te-text-muted);
      }

      .check-item {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 12px;
        cursor: pointer;
        user-select: none;
      }

      .checks-col {
        display: flex;
        flex-direction: column;
        gap: 8px;
        margin-top: 10px;
      }

      .footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 8px;
        margin-top: 16px;
        padding-top: 12px;
        border-top: 1px solid var(--_te-border);
      }

      .footer-group {
        display: flex;
        align-items: center;
        gap: 8px;
      }

      .error-msg {
        color: var(--_te-negative);
        font-size: 12px;
        margin-top: 6px;
      }
    `,
  ];

  @property({ type: Boolean })
  public open = false;

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ type: String })
  public referenceDate: IsoDate = todayIsoDate();

  @property({ attribute: false })
  public initialDraft?: ReportConfigDraft;

  @property({ type: String })
  public initialTab: 'layout' | 'filters' = 'layout';

  @state()
  private activeTab: 'layout' | 'filters' = 'layout';

  @state()
  private draft: ReportConfigDraft = {
    name: 'Custom Report',
    comment: '',
    kind: 'transactions',
    favorite: false,
    interval: 'month',
    groupBy: 'account',
    detailLevel: 'all',
    chartType: 'none',
    showChart: false,
    convertCurrency: true,
    filter: {},
  };

  @state()
  private validationError = '';

  protected willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('open') && this.open && this.initialDraft) {
      this.draft = {
        ...this.initialDraft,
        filter: { ...(this.initialDraft.filter ?? {}) },
      };
      this.activeTab = this.initialTab;
      this.validationError = '';
    }
  }

  private close(): void {
    this.dispatchEvent(new CustomEvent('close-report-config', { bubbles: true, composed: true }));
  }

  private emitApply(): void {
    this.dispatchEvent(
      new CustomEvent('apply-report-config', {
        detail: { draft: this.draft },
        bubbles: true,
        composed: true,
      }),
    );
    this.close();
  }

  private emitSave(saveAsNew: boolean): void {
    const trimmedName = this.draft.name.trim();
    if (!trimmedName) {
      this.activeTab = 'layout';
      this.validationError = 'Please enter a report name before saving.';
      return;
    }
    this.validationError = '';
    this.dispatchEvent(
      new CustomEvent('save-report-config', {
        detail: {
          draft: { ...this.draft, name: trimmedName },
          saveAsNew,
        },
        bubbles: true,
        composed: true,
      }),
    );
    this.close();
  }

  private patchDraft(patch: Partial<ReportConfigDraft>): void {
    this.draft = { ...this.draft, ...patch };
  }

  protected render() {
    if (!this.open || !this.ledgerState) {
      return html`<te-modal
        .open=${false}
        modalTitle="Configure Report"
        maxWidth="880px"
        dialogTestId="report-config-modal"
      ></te-modal>`;
    }

    const isExistingSaved = Boolean(this.draft.id);

    return html`
      <te-modal
        .open=${this.open}
        modalTitle=${isExistingSaved ? `Configure Report — ${this.draft.name}` : 'Configure Report'}
        maxWidth="880px"
        dialogTestId="report-config-modal"
        docRegion="report-config-modal"
        @close-modal=${() => this.close()}
      >
        <div class="section-tabs" role="tablist" aria-label="Report configuration sections">
          <button
            type="button"
            role="tab"
            aria-selected=${this.activeTab === 'layout' ? 'true' : 'false'}
            class="section-tab ${this.activeTab === 'layout' ? 'active' : ''}"
            data-testid="report-cfg-tab-layout"
            @click=${() => {
              this.activeTab = 'layout';
            }}
          >
            Report Layout & Chart
          </button>
          <button
            type="button"
            role="tab"
            aria-selected=${this.activeTab === 'filters' ? 'true' : 'false'}
            class="section-tab ${this.activeTab === 'filters' ? 'active' : ''}"
            data-testid="report-cfg-tab-filters"
            @click=${() => {
              this.activeTab = 'filters';
            }}
          >
            Filters (8 Dimensions)
          </button>
        </div>

        ${
          this.activeTab === 'layout'
            ? html`
                <div class="grid-2" style="margin-bottom:10px">
                  <div class="field">
                    <label for="te-rcfg-name">Report Name</label>
                    <input
                      id="te-rcfg-name"
                      type="text"
                      class="te-input"
                      data-testid="report-cfg-name"
                      .value=${this.draft.name}
                      @input=${(e: Event) =>
                        this.patchDraft({ name: (e.currentTarget as HTMLInputElement).value })}
                    />
                  </div>
                  <div class="field">
                    <label for="te-rcfg-kind">Report Type</label>
                    <select
                      id="te-rcfg-kind"
                      class="te-input"
                      data-testid="report-cfg-kind"
                      .value=${this.draft.kind}
                      @change=${(e: Event) => {
                        const nextKind = (e.currentTarget as HTMLSelectElement).value as ReportKind;
                        const nextChart =
                          nextKind === 'income-expense' &&
                          (this.draft.chartType === 'pie' || this.draft.chartType === 'ring')
                            ? 'bar'
                            : this.draft.chartType;
                        this.patchDraft({
                          kind: nextKind,
                          chartType: nextChart,
                          ...(nextKind !== this.draft.kind ? { group: undefined } : {}),
                        });
                      }}
                    >
                      <option value="transactions">Itemized Transactions</option>
                      <option value="income-expense">Income vs. Expenses</option>
                      <option value="net-worth">Net Worth Over Time</option>
                      <option value="category-breakdown">Category Breakdown</option>
                      <option value="payee-summary">Payee Summary</option>
                      <option value="tag-summary">Tag Summary</option>
                      <option value="budget-vs-actual">Budget vs. Actual</option>
                      <option value="capital-gains">Capital Gains &amp; Lots</option>
                      <option value="reconciliation">Reconciliation Summary</option>
                      <option value="investment-worth">Investments & Holdings</option>
                    </select>
                  </div>
                </div>

                <div class="field" style="margin-bottom:10px">
                  <label for="te-rcfg-comment">Comment / Description</label>
                  <input
                    id="te-rcfg-comment"
                    type="text"
                    class="te-input"
                    data-testid="report-cfg-comment"
                    placeholder="Optional note stored in <REPORT comment='...'>"
                    .value=${this.draft.comment}
                    @input=${(e: Event) =>
                      this.patchDraft({ comment: (e.currentTarget as HTMLInputElement).value })}
                  />
                </div>

                <div class="grid-2" style="margin-bottom:10px">
                  ${
                    this.draft.kind === 'transactions'
                      ? html`
                          <div class="field">
                            <label for="te-rcfg-groupby">Group Transactions By</label>
                            <select
                              id="te-rcfg-groupby"
                              class="te-input"
                              data-testid="report-cfg-group-by"
                              .value=${this.draft.groupBy}
                              @change=${(e: Event) =>
                                this.patchDraft({
                                  groupBy: (e.currentTarget as HTMLSelectElement)
                                    .value as TransactionReportGroupBy,
                                })}
                            >
                              <option value="account">Account (with Running Balance)</option>
                              <option value="category">Category</option>
                              <option value="payee">Payee</option>
                              <option value="tag">Tag</option>
                              <option value="month">Month</option>
                              <option value="reconcile-state">Reconcile State</option>
                              <option value="none">None (Flat List)</option>
                            </select>
                          </div>
                        `
                      : this.draft.kind === 'budget-vs-actual'
                        ? html`
                            <div class="field">
                              <label for="te-rcfg-budget">Budget</label>
                              <select
                                id="te-rcfg-budget"
                                class="te-input"
                                data-testid="report-cfg-budget"
                                .value=${this.draft.budgetId ?? ''}
                                @change=${(e: Event) =>
                                  this.patchDraft({
                                    budgetId:
                                      (e.currentTarget as HTMLSelectElement).value || undefined,
                                  })}
                              >
                                <option value="">(Active / Latest Budget)</option>
                                ${Object.values(this.ledgerState?.budgets ?? {}).map(
                                  (b) => html`<option value=${b.id}>${b.name}</option>`,
                                )}
                              </select>
                            </div>
                          `
                        : html`
                            <div class="field">
                              <label for="te-rcfg-interval">Time Interval</label>
                              <select
                                id="te-rcfg-interval"
                                class="te-input"
                                .value=${this.draft.interval}
                                @change=${(e: Event) =>
                                  this.patchDraft({
                                    interval: (e.currentTarget as HTMLSelectElement)
                                      .value as ReportInterval,
                                  })}
                              >
                                <option value="month">Monthly</option>
                                <option value="quarter">Quarterly</option>
                                <option value="year">Yearly</option>
                              </select>
                            </div>
                          `
                  }

                  <div class="field">
                    <label for="te-rcfg-detail">Detail Level</label>
                    <select
                      id="te-rcfg-detail"
                      class="te-input"
                      .value=${this.draft.detailLevel}
                      @change=${(e: Event) =>
                        this.patchDraft({
                          detailLevel: (e.currentTarget as HTMLSelectElement)
                            .value as ReportDetailLevel,
                        })}
                    >
                      <option value="all">All rows & subtotals</option>
                      <option value="top-level">Top-level accounts/categories</option>
                      <option value="groups">Group subtotals only</option>
                      <option value="total">Grand total only</option>
                    </select>
                  </div>
                </div>

                <div class="grid-2" style="align-items:start">
                  <div class="field">
                    <label for="te-rcfg-chart">Chart Type</label>
                    <select
                      id="te-rcfg-chart"
                      data-testid="report-cfg-chart"
                      class="te-input"
                      .value=${this.draft.chartType}
                      @change=${(e: Event) =>
                        this.patchDraft({
                          chartType: (e.currentTarget as HTMLSelectElement)
                            .value as ReportChartType,
                        })}
                    >
                      <option value="none">None (Table only)</option>
                      <option value="bar">Bar chart</option>
                      <option value="stacked-bar">Stacked bar chart</option>
                      <option value="line">Line chart</option>
                      ${
                        this.draft.kind !== 'income-expense'
                          ? html`
                              <option value="pie">Pie chart</option>
                              <option value="ring">Ring chart</option>
                            `
                          : nothing
                      }
                    </select>
                  </div>
                  <div class="checks-col">
                    <label class="check-item">
                      <input
                        type="checkbox"
                        data-testid="report-cfg-favorite"
                        .checked=${this.draft.favorite}
                        @change=${(e: Event) =>
                          this.patchDraft({
                            favorite: (e.currentTarget as HTMLInputElement).checked,
                          })}
                      />
                      ★ Pin to Favorites
                    </label>
                    <label class="check-item">
                      <input
                        type="checkbox"
                        .checked=${this.draft.showChart}
                        @change=${(e: Event) =>
                          this.patchDraft({
                            showChart: (e.currentTarget as HTMLInputElement).checked,
                          })}
                      />
                      Show chart by default
                    </label>
                    <label class="check-item">
                      <input
                        type="checkbox"
                        .checked=${this.draft.convertCurrency}
                        @change=${(e: Event) =>
                          this.patchDraft({
                            convertCurrency: (e.currentTarget as HTMLInputElement).checked,
                          })}
                      />
                      Convert values to base currency
                    </label>
                  </div>
                </div>
              `
            : html`
                <te-transaction-filter-panel
                  .ledgerState=${this.ledgerState}
                  .filter=${this.draft.filter}
                  .referenceDate=${this.referenceDate}
                  @filter-change=${(e: CustomEvent<{ filter: TransactionFilterSpec }>) =>
                    this.patchDraft({ filter: e.detail.filter })}
                ></te-transaction-filter-panel>
              `
        }
        ${this.validationError ? html`<div class="error-msg">${this.validationError}</div>` : nothing}

        <div class="footer">
          <div class="footer-group">
            <button
              type="button"
              class="te-btn te-btn-sm"
              data-testid="report-cfg-apply-btn"
              @click=${() => this.emitApply()}
            >
              Apply (Preview)
            </button>
          </div>
          <div class="footer-group">
            <button type="button" class="te-btn te-btn-sm" @click=${() => this.close()}>
              Cancel
            </button>
            ${
              isExistingSaved
                ? html`<button
                    type="button"
                    class="te-btn te-btn-sm"
                    data-testid="report-cfg-save-copy-btn"
                    @click=${() => this.emitSave(true)}
                  >
                    Save As Copy…
                  </button>`
                : nothing
            }
            <button
              type="button"
              class="te-btn te-btn-primary te-btn-sm"
              data-testid="report-cfg-save-btn"
              @click=${() => this.emitSave(!isExistingSaved)}
            >
              ${isExistingSaved ? 'Save Changes' : 'Save Report'}
            </button>
          </div>
        </div>
      </te-modal>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-report-config-dialog': TeReportConfigDialog;
  }
}
