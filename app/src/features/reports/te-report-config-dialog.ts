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
  type TransactionFilterSpec,
} from '@twinentry/core';
import '@twinentry/ui/define/te-modal';
import '@twinentry/ui/define/te-transaction-filter-panel';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { handleTablistKeydown } from 'stagebus/ui/keyboard';
import { teModalFormCss } from '../../shared/styles/modal-form.css.js';
import {
  renderReportConfigLayoutTab,
  type ReportConfigDraft,
} from './report-config-layout-fields.js';

export type { ReportConfigDraft } from './report-config-layout-fields.js';

/** Modal dialog (`<te-report-config-dialog>`) for configuring saved `<REPORT>` layout, chart, date lock, and filters. */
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

      .row-gap {
        margin-bottom: 10px;
      }

      .grid-start {
        align-items: start;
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
    accountBalanceGroupBy: 'type',
    hideTransactions: false,
    detailLevel: 'all',
    chartType: 'none',
    showChart: false,
    convertCurrency: true,
    showRowTotals: true,
    showColumnTotals: true,
    includeUnused: false,
    skipZero: false,
    negateExpenses: false,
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
        <div
          class="section-tabs"
          role="tablist"
          aria-label="Report configuration sections"
          @keydown=${(e: KeyboardEvent) => {
            handleTablistKeydown(e, {
              tabs: ['layout', 'filters'] as const,
              activeTab: this.activeTab,
              onSelect: (tab) => {
                this.activeTab = tab;
              },
              focusTab: (_tab, index) => {
                this.renderRoot
                  .querySelectorAll<HTMLButtonElement>('.section-tabs button[role="tab"]')
                  [index]?.focus();
              },
            });
          }}
        >
          <button
            type="button"
            role="tab"
            aria-selected=${this.activeTab === 'layout' ? 'true' : 'false'}
            tabindex=${this.activeTab === 'layout' ? '0' : '-1'}
            class="section-tab ${this.activeTab === 'layout' ? 'active' : ''}"
            data-testid="report-cfg-tab-layout"
            @click=${() => {
              this.activeTab = 'layout';
            }}
          >
            Report Layout &amp; Chart
          </button>
          <button
            type="button"
            role="tab"
            aria-selected=${this.activeTab === 'filters' ? 'true' : 'false'}
            tabindex=${this.activeTab === 'filters' ? '0' : '-1'}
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
            ? renderReportConfigLayoutTab({
                draft: this.draft,
                ledgerState: this.ledgerState,
                patchDraft: (p) => this.patchDraft(p),
              })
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
