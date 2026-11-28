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
import { LitElement, css, html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';

type FilterTab = 'text-date' | 'accounts' | 'categories' | 'payees-tags' | 'state-type';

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
  static styles = [
    teTokensCss,
    css`
      :host {
        display: block;
      }

      .tabs {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
        border-bottom: 1px solid var(--_te-border);
        padding-bottom: 8px;
        margin-bottom: 12px;
      }

      .tab-btn {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 5px 10px;
        border-radius: var(--_te-radius-sm);
        border: 1px solid var(--_te-border);
        background: var(--_te-bg-surface);
        color: var(--_te-text-muted);
        font: inherit;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
      }

      .tab-btn:hover {
        background: var(--_te-bg-hover);
        color: var(--_te-text);
      }

      .tab-btn.active {
        background: var(--_te-accent);
        border-color: var(--_te-accent);
        color: #fff;
      }

      .tab-badge {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-width: 16px;
        height: 16px;
        padding: 0 4px;
        border-radius: 999px;
        font-size: 10px;
        font-weight: 700;
        background: color-mix(in srgb, currentColor 18%, transparent);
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

      .checks-row {
        display: flex;
        flex-wrap: wrap;
        gap: 12px;
        align-items: center;
        margin-top: 6px;
      }

      .check-item {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 12px;
        cursor: pointer;
        user-select: none;
      }

      .preset-row {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        align-items: center;
        margin-top: 6px;
      }

      .checklist-box {
        display: flex;
        flex-direction: column;
        gap: 6px;
      }

      .checklist-toolbar {
        display: flex;
        gap: 6px;
        align-items: center;
      }

      .checklist-toolbar input {
        flex: 1;
        min-width: 0;
      }

      .checklist-scroll {
        max-height: 190px;
        overflow-y: auto;
        border: 1px solid var(--_te-border);
        border-radius: var(--_te-radius-sm);
        padding: 6px 8px;
        display: flex;
        flex-direction: column;
        gap: 4px;
        background: var(--_te-bg-subtle);
      }

      .checklist-empty {
        font-size: 12px;
        color: var(--_te-text-muted);
        padding: 8px 4px;
      }

      .summary-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin-top: 10px;
        padding-top: 8px;
        border-top: 1px dashed var(--_te-border);
        font-size: 11px;
        color: var(--_te-text-muted);
      }

      .section-title {
        font-size: 12px;
        font-weight: 700;
        margin: 0 0 6px;
        color: var(--_te-text);
      }

      .input-error {
        font-size: 11px;
        color: var(--_te-negative);
      }
    `,
  ];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @property({ attribute: false })
  public filter: TransactionFilterSpec = {};

  @property({ type: String })
  public referenceDate: IsoDate = new Date().toISOString().slice(0, 10);

  @state()
  private activeTab: FilterTab = 'text-date';

  @state()
  private accountQuery = '';

  @state()
  private categoryQuery = '';

  @state()
  private payeeQuery = '';

  @state()
  private tagQuery = '';

  @state()
  private minAmountDraft?: string;

  @state()
  private maxAmountDraft?: string;

  @state()
  private amountError = '';

  private emitFilter(next: TransactionFilterSpec): void {
    this.dispatchEvent(
      new CustomEvent('filter-change', {
        detail: { filter: next },
        bubbles: true,
        composed: true,
      })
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
    checked: boolean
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
    checked: boolean
  ): void {
    const current = new Set((this.filter[key] ?? []) as readonly T[]);
    if (checked) current.add(val);
    else current.delete(val);
    const next = Array.from(current);
    this.patchFilter({ [key]: next.length > 0 ? next : undefined } as Partial<TransactionFilterSpec>);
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

  private countTextDateActive(): number {
    let n = 0;
    if (this.filter.text?.trim()) n++;
    if (this.filter.dateFrom || this.filter.dateTo) n++;
    if (this.filter.minAmount || this.filter.maxAmount) n++;
    return n;
  }

  private countPayeesTagsActive(): number {
    return (
      (this.filter.payeeIds?.length ?? 0) +
      (this.filter.includeNoPayee ? 1 : 0) +
      (this.filter.tagIds?.length ?? 0)
    );
  }

  private countStateTypeActive(): number {
    return (
      (this.filter.reconcileStates?.length ?? 0) +
      (this.filter.transactionTypes?.length ?? 0) +
      (this.filter.validity && this.filter.validity !== 'any' ? 1 : 0)
    );
  }

  private renderTabButton(tab: FilterTab, label: string, count: number) {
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

  private renderTextDateTab() {
    const f = this.filter;
    const ref = this.referenceDate;
    return html`
      <div class="field" style="margin-bottom:10px">
        <label for="te-filter-text">Search Text (Payee, Memo, Number, Category, Account, Tag)</label>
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
        ${f.dateFrom || f.dateTo
          ? html`<button
              type="button"
              class="te-btn te-btn-sm"
              @click=${() => this.patchFilter({ dateFrom: undefined, dateTo: undefined })}
            >
              Clear Dates
            </button>`
          : nothing}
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

  private renderAccountChecklist(kind: 'accounts' | 'categories') {
    const accounts = this.ledgerState?.accounts ?? {};
    const query = (kind === 'accounts' ? this.accountQuery : this.categoryQuery)
      .trim()
      .toLowerCase();
    const items = Object.values(accounts)
      .filter((a) => !isStandardRootAccountId(a.id))
      .filter((a) =>
        kind === 'accounts' ? !isCategoryAccountType(a.type) : isCategoryAccountType(a.type)
      )
      .map((a) => ({ id: a.id, path: formatAccountPath(accounts, a.id), closed: Boolean(a.closed) }))
      .filter((item) => !query || item.path.toLowerCase().includes(query))
      .sort((a, b) => a.path.localeCompare(b.path));

    const key = kind === 'accounts' ? 'accountIds' : 'categoryIds';
    const selected = new Set(this.filter[key] ?? []);

    return html`
      <div class="checklist-box">
        <div class="checklist-toolbar">
          <input
            type="search"
            class="te-input"
            placeholder="Filter ${kind}…"
            .value=${kind === 'accounts' ? this.accountQuery : this.categoryQuery}
            @input=${(e: Event) => {
              const v = (e.currentTarget as HTMLInputElement).value;
              if (kind === 'accounts') this.accountQuery = v;
              else this.categoryQuery = v;
            }}
          />
          <button
            type="button"
            class="te-btn te-btn-sm"
            @click=${() => this.patchFilter({ [key]: items.map((i) => i.id) })}
          >
            Select Visible
          </button>
          <button
            type="button"
            class="te-btn te-btn-sm"
            @click=${() => this.patchFilter({ [key]: undefined })}
          >
            All (Unfiltered)
          </button>
        </div>
        <div class="checklist-scroll" data-testid="filter-${kind}-list">
          ${items.length === 0
            ? html`<div class="checklist-empty">No matching ${kind}.</div>`
            : items.map(
                (item) => html`
                  <label class="check-item">
                    <input
                      type="checkbox"
                      .checked=${selected.has(item.id)}
                      @change=${(e: Event) =>
                        this.toggleId(key, item.id, (e.currentTarget as HTMLInputElement).checked)}
                    />
                    <span>${item.path}${item.closed ? ' (Closed)' : ''}</span>
                  </label>
                `
              )}
        </div>
      </div>
    `;
  }

  private renderPayeesTagsTab() {
    const payees = Object.values(this.ledgerState?.payees ?? {})
      .filter((p) => !this.payeeQuery.trim() || p.name.toLowerCase().includes(this.payeeQuery.trim().toLowerCase()))
      .sort((a, b) => a.name.localeCompare(b.name));
    const tags = Object.values(this.ledgerState?.tags ?? {})
      .filter((t) => !this.tagQuery.trim() || t.name.toLowerCase().includes(this.tagQuery.trim().toLowerCase()))
      .sort((a, b) => a.name.localeCompare(b.name));

    const selectedPayees = new Set(this.filter.payeeIds ?? []);
    const selectedTags = new Set(this.filter.tagIds ?? []);

    return html`
      <div class="grid-2">
        <div class="checklist-box">
          <h4 class="section-title">Payees</h4>
          <div class="checklist-toolbar">
            <input
              type="search"
              class="te-input"
              placeholder="Filter payees…"
              .value=${this.payeeQuery}
              @input=${(e: Event) => {
                this.payeeQuery = (e.currentTarget as HTMLInputElement).value;
              }}
            />
            <button
              type="button"
              class="te-btn te-btn-sm"
              @click=${() => this.patchFilter({ payeeIds: undefined, includeNoPayee: undefined })}
            >
              Clear
            </button>
          </div>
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
          <div class="checklist-scroll">
            ${payees.length === 0
              ? html`<div class="checklist-empty">No matching payees.</div>`
              : payees.map(
                  (p) => html`
                    <label class="check-item">
                      <input
                        type="checkbox"
                        .checked=${selectedPayees.has(p.id)}
                        @change=${(e: Event) =>
                          this.toggleId(
                            'payeeIds',
                            p.id,
                            (e.currentTarget as HTMLInputElement).checked
                          )}
                      />
                      <span>${p.name}</span>
                    </label>
                  `
                )}
          </div>
        </div>

        <div class="checklist-box">
          <h4 class="section-title">Tags</h4>
          <div class="checklist-toolbar">
            <input
              type="search"
              class="te-input"
              placeholder="Filter tags…"
              .value=${this.tagQuery}
              @input=${(e: Event) => {
                this.tagQuery = (e.currentTarget as HTMLInputElement).value;
              }}
            />
            <button
              type="button"
              class="te-btn te-btn-sm"
              @click=${() => this.patchFilter({ tagIds: undefined })}
            >
              Clear
            </button>
          </div>
          <div class="checklist-scroll">
            ${tags.length === 0
              ? html`<div class="checklist-empty">No matching tags.</div>`
              : tags.map(
                  (t) => html`
                    <label class="check-item">
                      <input
                        type="checkbox"
                        .checked=${selectedTags.has(t.id)}
                        @change=${(e: Event) =>
                          this.toggleId(
                            'tagIds',
                            t.id,
                            (e.currentTarget as HTMLInputElement).checked
                          )}
                      />
                      <span>${t.name}</span>
                    </label>
                  `
                )}
          </div>
        </div>
      </div>
    `;
  }

  private renderStateTypeTab() {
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
                        (e.currentTarget as HTMLInputElement).checked
                      )}
                  />
                  ${opt.label}
                </label>
              `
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
                        (e.currentTarget as HTMLInputElement).checked
                      )}
                  />
                  ${opt.label}
                </label>
              `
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

  protected render() {
    const hasFilter = !isEmptyTransactionFilter(this.filter);
    return html`
      <div class="tabs" role="tablist" aria-label="Transaction filter dimensions">
        ${this.renderTabButton('text-date', 'Text, Date & Amount', this.countTextDateActive())}
        ${this.renderTabButton('accounts', 'Accounts', this.filter.accountIds?.length ?? 0)}
        ${this.renderTabButton('categories', 'Categories', this.filter.categoryIds?.length ?? 0)}
        ${this.renderTabButton('payees-tags', 'Payees & Tags', this.countPayeesTagsActive())}
        ${this.renderTabButton('state-type', 'State & Type', this.countStateTypeActive())}
      </div>

      <div role="tabpanel">
        ${this.activeTab === 'text-date'
          ? this.renderTextDateTab()
          : this.activeTab === 'accounts'
            ? this.renderAccountChecklist('accounts')
            : this.activeTab === 'categories'
              ? this.renderAccountChecklist('categories')
              : this.activeTab === 'payees-tags'
                ? this.renderPayeesTagsTab()
                : this.renderStateTypeTab()}
      </div>

      ${hasFilter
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
        : nothing}
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-transaction-filter-panel': TeTransactionFilterPanel;
  }
}
