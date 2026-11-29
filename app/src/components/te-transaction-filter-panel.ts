// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Shared 8-dimension transaction filter panel (`<te-transaction-filter-panel>`)
 * powering both Global Find Transactions (`<te-find-transactions-dialog>`) and
 * Report Configuration (`<te-report-config-dialog>`).
 */

import {
  addMonthsIso,
  formatAccountPath,
  formatDecimal,
  isCategoryAccountType,
  isEmptyTransactionFilter,
  isStandardRootAccountId,
  parseRational,
  startOfMonthIso,
  startOfYearIso,
  type IsoDate,
  type LedgerState,
  type Rational,
  type ReconcileState,
  type TransactionFilterSpec,
  type TransactionTypeFilter,
  type TransactionValidityFilter,
} from '@twinentry/core';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, html, nothing, type TemplateResult } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { teTransactionFilterPanelCss } from './te-transaction-filter-panel.css.js';

type FilterTab = 'text-date' | 'accounts' | 'categories' | 'payees-tags' | 'state-type';

interface ChecklistOption {
  readonly id: string;
  readonly label: string;
}

const RECONCILE_OPTIONS: ReadonlyArray<{ value: ReconcileState; label: string }> = [
  { value: 'not-reconciled', label: 'Not reconciled' },
  { value: 'cleared', label: 'Cleared (C)' },
  { value: 'reconciled', label: 'Reconciled (R)' },
  { value: 'frozen', label: 'Frozen (F)' },
];

const TYPE_OPTIONS: ReadonlyArray<{ value: TransactionTypeFilter; label: string }> = [
  { value: 'payment', label: 'Payments' },
  { value: 'deposit', label: 'Deposits' },
  { value: 'transfer', label: 'Transfers' },
];

@customElement('te-transaction-filter-panel')
export class TeTransactionFilterPanel extends LitElement {
  static styles = [teTokensCss, teTransactionFilterPanelCss];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ attribute: false })
  public filter: TransactionFilterSpec = {};

  @property({ type: String })
  public referenceDate: IsoDate = new Date().toISOString().slice(0, 10);

  @state() private activeTab: FilterTab = 'text-date';
  @state() private accountQuery = '';
  @state() private categoryQuery = '';
  @state() private payeeQuery = '';
  @state() private tagQuery = '';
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
    const merged: TransactionFilterSpec = { ...this.filter, ...patch };
    const cleaned: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(merged)) {
      if (v === undefined || v === '' || v === false) continue;
      if (Array.isArray(v) && v.length === 0) continue;
      if (k === 'validity' && v === 'any') continue;
      cleaned[k] = v;
    }
    this.emitFilter(cleaned as TransactionFilterSpec);
  }

  private toggleId(
    key: 'accountIds' | 'categoryIds' | 'payeeIds' | 'tagIds',
    id: string,
    checked: boolean,
  ): void {
    const current = new Set(this.filter[key] ?? []);
    if (checked) current.add(id);
    else current.delete(id);
    const next = Array.from(current);
    this.patchFilter({ [key]: next.length > 0 ? next : undefined });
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

  private renderSearchableChecklist(opts: {
    readonly title?: string;
    readonly placeholder: string;
    readonly emptyText: string;
    readonly query: string;
    readonly onQuery: (val: string) => void;
    readonly items: readonly ChecklistOption[];
    readonly selectedIds: ReadonlySet<string>;
    readonly onToggle: (id: string, checked: boolean) => void;
    readonly onClear: () => void;
    readonly clearLabel: string;
    readonly onSelectVisible?: (ids: string[]) => void;
    readonly listTestId?: string;
    readonly headerExtra?: TemplateResult | typeof nothing;
  }): TemplateResult {
    return html`
      <div class="checklist-box">
        ${opts.title ? html`<h4 class="section-title">${opts.title}</h4>` : nothing}
        <div class="checklist-toolbar">
          <input
            type="search"
            class="te-input"
            placeholder=${opts.placeholder}
            .value=${opts.query}
            @input=${(e: Event) => opts.onQuery((e.currentTarget as HTMLInputElement).value)}
          />
          ${
            opts.onSelectVisible
              ? html`<button
                  type="button"
                  class="te-btn te-btn-sm"
                  @click=${() => opts.onSelectVisible!(opts.items.map((i) => i.id))}
                >
                  Select Visible
                </button>`
              : nothing
          }
          <button type="button" class="te-btn te-btn-sm" @click=${opts.onClear}>
            ${opts.clearLabel}
          </button>
        </div>
        ${opts.headerExtra ?? nothing}
        <div class="checklist-scroll" data-testid=${opts.listTestId ?? ''}>
          ${
            opts.items.length === 0
              ? html`<div class="checklist-empty">${opts.emptyText}</div>`
              : opts.items.map(
                  (item) => html`
                    <label class="check-item">
                      <input
                        type="checkbox"
                        .checked=${opts.selectedIds.has(item.id)}
                        @change=${(e: Event) =>
                          opts.onToggle(item.id, (e.currentTarget as HTMLInputElement).checked)}
                      />
                      <span>${item.label}</span>
                    </label>
                  `,
                )
          }
        </div>
      </div>
    `;
  }

  private renderTextDateTab(): TemplateResult {
    const f = this.filter;
    const ref = this.referenceDate;
    return html`
      <div class="field" style="margin-bottom:10px">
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

      <div class="grid-2" style="margin-bottom:10px">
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

      <div class="preset-row" style="margin-bottom:12px">
        <span style="font-size:11px;color:var(--_te-text-muted)">Quick range:</span>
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
    const accounts = this.ledgerState?.accounts ?? {};
    const query = (kind === 'accounts' ? this.accountQuery : this.categoryQuery)
      .trim()
      .toLowerCase();
    const items: ChecklistOption[] = Object.values(accounts)
      .filter((a) => !isStandardRootAccountId(a.id))
      .filter((a) =>
        kind === 'accounts' ? !isCategoryAccountType(a.type) : isCategoryAccountType(a.type),
      )
      .map((a) => ({
        id: a.id,
        label: `${formatAccountPath(accounts, a.id)}${a.closed ? ' (Closed)' : ''}`,
      }))
      .filter((item) => !query || item.label.toLowerCase().includes(query))
      .sort((a, b) => a.label.localeCompare(b.label));

    const key = kind === 'accounts' ? 'accountIds' : 'categoryIds';
    return this.renderSearchableChecklist({
      placeholder: `Filter ${kind}…`,
      emptyText: `No matching ${kind}.`,
      query: kind === 'accounts' ? this.accountQuery : this.categoryQuery,
      onQuery: (v) => {
        if (kind === 'accounts') this.accountQuery = v;
        else this.categoryQuery = v;
      },
      items,
      selectedIds: new Set(this.filter[key] ?? []),
      onToggle: (id, checked) => this.toggleId(key, id, checked),
      onSelectVisible: (ids) => this.patchFilter({ [key]: ids }),
      onClear: () => this.patchFilter({ [key]: undefined }),
      clearLabel: 'All (Unfiltered)',
      listTestId: `filter-${kind}-list`,
    });
  }

  private renderPayeesTagsTab(): TemplateResult {
    const pq = this.payeeQuery.trim().toLowerCase();
    const tq = this.tagQuery.trim().toLowerCase();
    const payees = Object.values(this.ledgerState?.payees ?? {})
      .filter((p) => !pq || p.name.toLowerCase().includes(pq))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((p) => ({ id: p.id, label: p.name }));
    const tags = Object.values(this.ledgerState?.tags ?? {})
      .filter((t) => !tq || t.name.toLowerCase().includes(tq))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((t) => ({ id: t.id, label: t.name }));

    return html`
      <div class="grid-2">
        ${this.renderSearchableChecklist({
          title: 'Payees',
          placeholder: 'Filter payees…',
          emptyText: 'No matching payees.',
          query: this.payeeQuery,
          onQuery: (v) => {
            this.payeeQuery = v;
          },
          items: payees,
          selectedIds: new Set(this.filter.payeeIds ?? []),
          onToggle: (id, checked) => this.toggleId('payeeIds', id, checked),
          onClear: () => this.patchFilter({ payeeIds: undefined, includeNoPayee: undefined }),
          clearLabel: 'Clear',
          headerExtra: html`
            <label class="check-item">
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
          `,
        })}
        ${this.renderSearchableChecklist({
          title: 'Tags',
          placeholder: 'Filter tags…',
          emptyText: 'No matching tags.',
          query: this.tagQuery,
          onQuery: (v) => {
            this.tagQuery = v;
          },
          items: tags,
          selectedIds: new Set(this.filter.tagIds ?? []),
          onToggle: (id, checked) => this.toggleId('tagIds', id, checked),
          onClear: () => this.patchFilter({ tagIds: undefined }),
          clearLabel: 'Clear',
        })}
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
          <div style="display:flex;flex-direction:column;gap:6px">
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
          <div style="display:flex;flex-direction:column;gap:6px;margin-bottom:12px">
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

  private renderTabButton(tab: FilterTab, label: string, count: number): TemplateResult {
    return html`
      <button
        type="button"
        role="tab"
        aria-selected=${this.activeTab === tab ? 'true' : 'false'}
        class="tab-btn ${this.activeTab === tab ? 'active' : ''}"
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
    const textDateCount =
      (f.text?.trim() ? 1 : 0) +
      (f.dateFrom || f.dateTo ? 1 : 0) +
      (f.minAmount || f.maxAmount ? 1 : 0);
    const payeesTagsCount =
      (f.payeeIds?.length ?? 0) + (f.includeNoPayee ? 1 : 0) + (f.tagIds?.length ?? 0);
    const stateTypeCount =
      (f.reconcileStates?.length ?? 0) +
      (f.transactionTypes?.length ?? 0) +
      (f.validity && f.validity !== 'any' ? 1 : 0);

    return html`
      <div class="tabs" role="tablist" aria-label="Transaction filter dimensions">
        ${this.renderTabButton('text-date', 'Text, Date & Amount', textDateCount)}
        ${this.renderTabButton('accounts', 'Accounts', f.accountIds?.length ?? 0)}
        ${this.renderTabButton('categories', 'Categories', f.categoryIds?.length ?? 0)}
        ${this.renderTabButton('payees-tags', 'Payees & Tags', payeesTagsCount)}
        ${this.renderTabButton('state-type', 'State & Type', stateTypeCount)}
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
