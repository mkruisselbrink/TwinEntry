// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Shared 8-dimension transaction filter panel (`<te-transaction-filter-panel>`)
 * powering both Global Find Transactions (`<te-find-transactions-dialog>`) and
 * Report Configuration (`<te-report-config-dialog>`).
 */

import {
  addMonthsIso,
  formatDecimal,
  isEmptyTransactionFilter,
  parseRational,
  startOfMonthIso,
  startOfYearIso,
  todayIsoDate,
  type IsoDate,
  type LedgerState,
  type Rational,
  type TransactionFilterSpec,
  type TransactionValidityFilter,
} from '@twinentry/core';
import { LitElement, html, nothing, type TemplateResult } from 'lit';
import { property, state } from 'lit/decorators.js';
import { handleTablistKeydown } from 'stagebus/ui/keyboard';
import { teTransactionFilterPanelCss } from './te-transaction-filter-panel.css.js';
import { teTokensCss } from './tokens.css.js';
import {
  FILTER_TABS,
  RECONCILE_OPTIONS,
  TYPE_OPTIONS,
  buildFilterAccountChecklistOptions,
  buildFilterPayeeAndTagOptions,
  computeFilterTabCounts,
  mergeTransactionFilterPatch,
  type FilterTab,
} from './transaction-filter-options.js';

/** Shared 8-dimension transaction filter panel (`<te-transaction-filter-panel>`) for reports and global search. */
export class TeTransactionFilterPanel extends LitElement {
  static styles = [teTokensCss, teTransactionFilterPanelCss];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ attribute: false })
  public filter: TransactionFilterSpec = {};

  @property({ type: String })
  public referenceDate: IsoDate = todayIsoDate();

  @state() private activeTab: FilterTab = 'text-date';
  @state() private minAmountDraft?: string;
  @state() private maxAmountDraft?: string;
  @state() private amountError = '';

  private emitFilter(next: TransactionFilterSpec): void {
    this.dispatchEvent(
      new CustomEvent('filter-change', {
        detail: { filter: next },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private patchFilter(patch: Partial<TransactionFilterSpec>): void {
    this.emitFilter(mergeTransactionFilterPatch(this.filter, patch));
  }

  private toggleEnum<T extends string>(
    key: 'reconcileStates' | 'transactionTypes',
    val: T,
    checked: boolean,
  ): void {
    const current = new Set((this.filter[key] ?? []) as readonly T[]);
    if (checked) current.add(val);
    else current.delete(val);
    const next = Array.from(current);
    this.patchFilter({
      [key]: next.length > 0 ? next : undefined,
    } as Partial<TransactionFilterSpec>);
  }

  private handleAmountInput(bound: 'minAmount' | 'maxAmount', raw: string): void {
    if (bound === 'minAmount') this.minAmountDraft = raw;
    else this.maxAmountDraft = raw;

    const trimmed = raw.trim();
    if (!trimmed) {
      this.amountError = '';
      this.patchFilter({ [bound]: undefined });
      return;
    }
    try {
      const parsed: Rational = parseRational(trimmed);
      this.amountError = '';
      this.patchFilter({ [bound]: parsed });
    } catch {
      this.amountError = 'Enter a valid decimal number (e.g., 25.50).';
    }
  }

  private formatAmountField(bound: 'minAmount' | 'maxAmount'): string {
    const draft = bound === 'minAmount' ? this.minAmountDraft : this.maxAmountDraft;
    if (draft !== undefined) return draft;
    const val = this.filter[bound];
    return val ? formatDecimal(val, 2) : '';
  }

  private renderTextDateTab(): TemplateResult {
    const f = this.filter;
    const ref = this.referenceDate;
    return html`
      <div class="field mb-10">
        <label for="te-filter-text"
          >Search Text (Payee, Memo, Number, Category, Account, Tag)</label
        >
        <input
          id="te-filter-text"
          type="search"
          class="te-input"
          data-testid="filter-text-input"
          placeholder="Type keyword or regex…"
          .value=${f.text ?? ''}
          @input=${(e: Event) =>
            this.patchFilter({ text: (e.currentTarget as HTMLInputElement).value })}
        />
        <div class="checks-row">
          <label class="check-item">
            <input
              type="checkbox"
              .checked=${Boolean(f.textInvert)}
              @change=${(e: Event) =>
                this.patchFilter({ textInvert: (e.currentTarget as HTMLInputElement).checked })}
            />
            Does not contain
          </label>
          <label class="check-item">
            <input
              type="checkbox"
              .checked=${Boolean(f.textCaseSensitive)}
              @change=${(e: Event) =>
                this.patchFilter({
                  textCaseSensitive: (e.currentTarget as HTMLInputElement).checked,
                })}
            />
            Case sensitive
          </label>
          <label class="check-item">
            <input
              type="checkbox"
              .checked=${Boolean(f.textRegex)}
              @change=${(e: Event) =>
                this.patchFilter({ textRegex: (e.currentTarget as HTMLInputElement).checked })}
            />
            Regular expression
          </label>
        </div>
      </div>

      <div class="grid-2 mb-10">
        <div class="field">
          <label for="te-filter-date-from">Date From</label>
          <input
            id="te-filter-date-from"
            type="date"
            class="te-input"
            data-testid="filter-date-from"
            .value=${f.dateFrom ?? ''}
            @change=${(e: Event) =>
              this.patchFilter({
                dateFrom: ((e.currentTarget as HTMLInputElement).value as IsoDate) || undefined,
              })}
          />
        </div>
        <div class="field">
          <label for="te-filter-date-to">Date To</label>
          <input
            id="te-filter-date-to"
            type="date"
            class="te-input"
            data-testid="filter-date-to"
            .value=${f.dateTo ?? ''}
            @change=${(e: Event) =>
              this.patchFilter({
                dateTo: ((e.currentTarget as HTMLInputElement).value as IsoDate) || undefined,
              })}
          />
        </div>
      </div>

      <div class="preset-row mb-12">
        <span class="preset-label">Quick range:</span>
        <button
          type="button"
          class="te-btn te-btn-sm"
          @click=${() => this.patchFilter({ dateFrom: startOfYearIso(ref), dateTo: ref })}
        >
          YTD
        </button>
        <button
          type="button"
          class="te-btn te-btn-sm"
          @click=${() => this.patchFilter({ dateFrom: startOfMonthIso(ref), dateTo: ref })}
        >
          This Month
        </button>
        <button
          type="button"
          class="te-btn te-btn-sm"
          @click=${() => this.patchFilter({ dateFrom: addMonthsIso(ref, -3), dateTo: ref })}
        >
          Last 3 Months
        </button>
        ${
          f.dateFrom || f.dateTo
            ? html`<button
                type="button"
                class="te-btn te-btn-sm"
                @click=${() => this.patchFilter({ dateFrom: undefined, dateTo: undefined })}
              >
                Clear Dates
              </button>`
            : nothing
        }
      </div>

      <div class="grid-2">
        <div class="field">
          <label for="te-filter-min-amt">Min Amount (absolute)</label>
          <input
            id="te-filter-min-amt"
            type="text"
            inputmode="decimal"
            class="te-input te-num"
            data-testid="filter-min-amount"
            placeholder="0.00"
            .value=${this.formatAmountField('minAmount')}
            @input=${(e: Event) =>
              this.handleAmountInput('minAmount', (e.currentTarget as HTMLInputElement).value)}
          />
        </div>
        <div class="field">
          <label for="te-filter-max-amt">Max Amount (absolute)</label>
          <input
            id="te-filter-max-amt"
            type="text"
            inputmode="decimal"
            class="te-input te-num"
            data-testid="filter-max-amount"
            placeholder="Any"
            .value=${this.formatAmountField('maxAmount')}
            @input=${(e: Event) =>
              this.handleAmountInput('maxAmount', (e.currentTarget as HTMLInputElement).value)}
          />
        </div>
      </div>
      ${this.amountError ? html`<div class="input-error">${this.amountError}</div>` : nothing}
    `;
  }

  private renderAccountChecklist(kind: 'accounts' | 'categories'): TemplateResult {
    const items = buildFilterAccountChecklistOptions(this.ledgerState, kind);
    const key = kind === 'accounts' ? 'accountIds' : 'categoryIds';
    return html`
      <te-searchable-checklist
        .listKey=${kind}
        .options=${items}
        .selectedIds=${this.filter[key] ?? []}
        placeholder="Filter ${kind}…"
        emptyMessage="No matching ${kind}."
        selectAllLabel="Select Visible"
        clearLabel="All (Unfiltered)"
        listTestId="filter-${kind}-list"
        @selection-change=${(e: CustomEvent<{ selectedIds: readonly string[] }>) =>
          this.patchFilter({
            [key]: e.detail.selectedIds.length > 0 ? [...e.detail.selectedIds] : undefined,
          })}
      ></te-searchable-checklist>
    `;
  }

  private renderPayeesTagsTab(): TemplateResult {
    const { payees, tags } = buildFilterPayeeAndTagOptions(this.ledgerState);

    return html`
      <div class="grid-2">
        <div>
          <h4 class="section-title">Payees</h4>
          <te-searchable-checklist
            .options=${payees}
            .selectedIds=${this.filter.payeeIds ?? []}
            placeholder="Filter payees…"
            emptyMessage="No matching payees."
            .showSelectAll=${false}
            clearLabel="Clear"
            @selection-change=${(
              e: CustomEvent<{ selectedIds: readonly string[]; cleared?: boolean }>,
            ) => {
              const ids = e.detail.selectedIds;
              if (e.detail.cleared) {
                this.patchFilter({ payeeIds: undefined, includeNoPayee: undefined });
              } else {
                this.patchFilter({ payeeIds: ids.length > 0 ? [...ids] : undefined });
              }
            }}
          >
            <label slot="header-extra" class="check-item">
              <input
                type="checkbox"
                .checked=${Boolean(this.filter.includeNoPayee)}
                @change=${(e: Event) =>
                  this.patchFilter({
                    includeNoPayee: (e.currentTarget as HTMLInputElement).checked,
                  })}
              />
              Include transactions with no payee
            </label>
          </te-searchable-checklist>
        </div>
        <div>
          <h4 class="section-title">Tags</h4>
          <te-searchable-checklist
            .options=${tags}
            .selectedIds=${this.filter.tagIds ?? []}
            placeholder="Filter tags…"
            emptyMessage="No matching tags."
            .showSelectAll=${false}
            clearLabel="Clear"
            @selection-change=${(e: CustomEvent<{ selectedIds: readonly string[] }>) => {
              const ids = e.detail.selectedIds;
              this.patchFilter({ tagIds: ids.length > 0 ? [...ids] : undefined });
            }}
          ></te-searchable-checklist>
        </div>
      </div>
    `;
  }

  private renderStateTypeTab(): TemplateResult {
    const selectedStates = new Set(this.filter.reconcileStates ?? []);
    const selectedTypes = new Set(this.filter.transactionTypes ?? []);

    return html`
      <div class="grid-2">
        <div>
          <h4 class="section-title">Reconcile State</h4>
          <div class="check-stack">
            ${RECONCILE_OPTIONS.map(
              (opt) => html`
                <label class="check-item">
                  <input
                    type="checkbox"
                    .checked=${selectedStates.has(opt.value)}
                    @change=${(e: Event) =>
                      this.toggleEnum(
                        'reconcileStates',
                        opt.value,
                        (e.currentTarget as HTMLInputElement).checked,
                      )}
                  />
                  ${opt.label}
                </label>
              `,
            )}
          </div>
        </div>
        <div>
          <h4 class="section-title">Transaction Type</h4>
          <div class="check-stack mb-12">
            ${TYPE_OPTIONS.map(
              (opt) => html`
                <label class="check-item">
                  <input
                    type="checkbox"
                    .checked=${selectedTypes.has(opt.value)}
                    @change=${(e: Event) =>
                      this.toggleEnum(
                        'transactionTypes',
                        opt.value,
                        (e.currentTarget as HTMLInputElement).checked,
                      )}
                  />
                  ${opt.label}
                </label>
              `,
            )}
          </div>
          <div class="field">
            <label for="te-filter-validity">Split Validity</label>
            <select
              id="te-filter-validity"
              class="te-input"
              .value=${this.filter.validity ?? 'any'}
              @change=${(e: Event) =>
                this.patchFilter({
                  validity: (e.currentTarget as HTMLSelectElement)
                    .value as TransactionValidityFilter,
                })}
            >
              <option value="any">Any</option>
              <option value="valid">Balanced only</option>
              <option value="unbalanced">Unbalanced only</option>
            </select>
          </div>
        </div>
      </div>
    `;
  }

  private readonly handleTablistKeyDown = (e: KeyboardEvent): void => {
    handleTablistKeydown(e, {
      tabs: FILTER_TABS,
      activeTab: this.activeTab,
      onSelect: (tab) => {
        this.activeTab = tab;
      },
      focusTab: (tab) => {
        this.renderRoot.querySelector<HTMLButtonElement>(`[data-tab="${tab}"]`)?.focus();
      },
    });
  };

  private renderTabButton(tab: FilterTab, label: string, count: number): TemplateResult {
    const active = this.activeTab === tab;
    return html`
      <button
        type="button"
        role="tab"
        data-tab=${tab}
        tabindex=${active ? '0' : '-1'}
        aria-selected=${active ? 'true' : 'false'}
        class="tab-btn ${active ? 'active' : ''}"
        data-testid="filter-tab-${tab}"
        @click=${() => {
          this.activeTab = tab;
        }}
      >
        <span>${label}</span>
        ${count > 0 ? html`<span class="tab-badge">${count}</span>` : nothing}
      </button>
    `;
  }

  protected render() {
    const f = this.filter;
    const counts = computeFilterTabCounts(f);

    return html`
      <div
        class="tabs"
        role="tablist"
        aria-label="Transaction filter dimensions"
        @keydown=${this.handleTablistKeyDown}
      >
        ${this.renderTabButton('text-date', 'Text, Date & Amount', counts.textDate)}
        ${this.renderTabButton('accounts', 'Accounts', counts.accounts)}
        ${this.renderTabButton('categories', 'Categories', counts.categories)}
        ${this.renderTabButton('payees-tags', 'Payees & Tags', counts.payeesTags)}
        ${this.renderTabButton('state-type', 'State & Type', counts.stateType)}
      </div>

      <div role="tabpanel">
        ${
          this.activeTab === 'text-date'
            ? this.renderTextDateTab()
            : this.activeTab === 'accounts'
              ? this.renderAccountChecklist('accounts')
              : this.activeTab === 'categories'
                ? this.renderAccountChecklist('categories')
                : this.activeTab === 'payees-tags'
                  ? this.renderPayeesTagsTab()
                  : this.renderStateTypeTab()
        }
      </div>

      ${
        !isEmptyTransactionFilter(f)
          ? html`
              <div class="summary-bar">
                <span>Active filter criteria applied.</span>
                <button
                  type="button"
                  class="te-btn te-btn-sm"
                  data-testid="filter-clear-all-btn"
                  @click=${() => {
                    this.minAmountDraft = undefined;
                    this.maxAmountDraft = undefined;
                    this.amountError = '';
                    this.emitFilter({});
                  }}
                >
                  Clear All Filters
                </button>
              </div>
            `
          : nothing
      }
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-transaction-filter-panel': TeTransactionFilterPanel;
  }
}
